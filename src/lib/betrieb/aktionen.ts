import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { KonfigurationsFehler } from "@/lib/konfiguration";
import type { Mail } from "@/lib/mail/versand";
import { SchriftzeichenFehler, pruefeSchriftzeichen } from "@/lib/material/zeichen";
import { protokolliereFehler } from "@/lib/server/fehler";
import { istTokenForm, neuesToken, vereinLinkPruefwert } from "@/lib/sicherheit/pruefwerte";
import { istKampagnentyp, kampagnentyp } from "@/kampagnentypen";
import { berlinZeit, euroInCent, ganzzahl } from "./eingaben";
import { KENNUNG_FORM, kennungBilden } from "./kennung";
import {
  einladungsmail,
  huelle,
  kennung as uuid,
  vorpruefung,
  type Ablehnung,
  type Ergebnis,
  type Grundlage,
  type MailDaten,
  type VereinsAbhaengigkeiten,
} from "./vereine";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Sponsor und Aktion anlegen und ändern, Vereine einer Aktion und Einladen je Aktion (Plan 4a,
// Abschnitte 3 und 4). Prüfreihenfolge wie bei den Vereinen: Sperre und Herkunft hier, Sitzung,
// zweiter Faktor und Protokolleintrag in der Hülle der Datenbank.

/** Ablehnungen nur der Aktion: Zeiten, die es wegen der Zeitumstellung nicht oder doppelt gibt. */
export type AktionsAblehnung = Ablehnung | "zeit_gibt_es_nicht" | "zeit_doppelt" | "betrag_fehler" | "fristen_fehler";

/** Formularfelder der Aktion, so wie sie aus dem Browser kommen. Keines hat einen Standardwert. */
export interface AktionsFelder {
  sponsor: unknown;
  titel: unknown;
  region: unknown;
  kampagnentyp: unknown;
  hoechstzahl: unknown;
  fristFreigabeName: unknown;
  beginn: unknown;
  ende: unknown;
  nachfrist: unknown;
  fristUnbestaetigt: unknown;
  pruefFrist: unknown;
  loeschfristOhneWerbung: unknown;
  werbeEinwilligung: unknown;
  altersabfrage: unknown;
  mindestalter: unknown;
  verlosung: unknown;
  gekoppelt: unknown;
  textDatenschutz: unknown;
  textWerbung: unknown;
  textVerlosung: unknown;
  verlosungPreis: unknown;
  verlosungGewinner: unknown;
  verlosungAntwortTage: unknown;
  fristGewinnerTage: unknown;
  betrag: unknown;
  obergrenze: unknown;
}

/** Werte wie im zusammengesetzten Typ intern.aktionswerte. */
export interface AktionsWerte {
  sponsor_id: string;
  titel: string;
  region: string | null;
  kampagnentyp: string;
  hoechstzahl_vereine: number | null;
  frist_freigabe_name_tage: number | null;
  beginn: string;
  ende: string;
  nachfrist_stunden: number | null;
  frist_unbestaetigt_tage: number | null;
  pruef_frist_tage: number | null;
  loeschfrist_ohne_werbung_tage: number | null;
  werbe_einwilligung: "pflicht" | "kuer" | null;
  altersabfrage: boolean | null;
  mindestalter: number | null;
  verlosung: boolean | null;
  verlosung_an_werbung_gekoppelt: boolean | null;
  text_datenschutz_id: string | null;
  text_werbung_id: string | null;
  text_verlosung_id: string | null;
  verlosung_preis: string | null;
  verlosung_gewinner: number | null;
  verlosung_antwort_tage: number | null;
  frist_gewinner_tage: number | null;
  betrag_cent: number;
  obergrenze_cent: number;
}

export interface Textversion {
  id: string;
  version: number;
}

export interface Auswahl {
  /** gesperrt: Umbenennen geht nicht, solange eine freigeschaltete Aktion an ihm hängt. */
  sponsoren: { id: string; name: string; gesperrt: boolean }[];
  texte: { datenschutz: Textversion[]; werbung: Textversion[]; verlosung: Textversion[] };
}

export type Zustand = "entwurf" | "freigeschaltet" | "laeuft" | "beendet";

export interface AktionInListe {
  id: string;
  titel: string;
  /** Null im kurzen Entwurf. */
  region: string | null;
  sponsor: string;
  zustand: Zustand;
  beginn: string;
  ende: string;
  vereine: number;
  /** Ab hier geht Einfrieren (intern.einfrieren_ab). */
  einfrieren_ab: string | null;
  abgerechnet: boolean;
  /** Vereine mit offenem Betrag nach der Abrechnung. */
  offene_auszahlungen: number;
}

export interface VereinDerAktion {
  aktion_je_verein_id: string;
  verein_id: string;
  name: string;
  kennung: string;
  zugesagt: boolean;
  zurueckgezogen: boolean;
  eingeladen: boolean;
  ansprechperson: boolean;
  /** Zählende Teilnahmen (Regel 10). */
  teilnahmen: number;
  /** Zählende Teilnahmen, bestätigt in den letzten 7 Tagen. */
  teilnahmen_7_tage: number;
  /** Offen auffällig: auffällige zählende Teilnahmen ohne Eintrag (nicht gestrichen, nicht aufgehoben, nicht als geprüft vermerkt). */
  auffaellig: number;
  /** Eingefrorene Zahlen des Vereins, oder null vor dem Einfrieren und ohne Platz in der Abrechnung. */
  abrechnung: { gezaehlt: number; gestrichen: number; grundbetrag_cent: number } | null;
  /** Zeitpunkt der letzten zählenden Teilnahme, oder null. */
  letzte_teilnahme: string | null;
}

export interface AktionSeite extends Auswahl {
  id: string;
  sponsor_id: string;
  sponsor: string;
  titel: string;
  region: string | null;
  kampagnentyp: string;
  status: "entwurf" | "freigeschaltet";
  zustand: Zustand;
  hoechstzahl_vereine: number | null;
  frist_freigabe_name_tage: number | null;
  beginn: string;
  ende: string;
  nachfrist_stunden: number | null;
  frist_unbestaetigt_tage: number | null;
  pruef_frist_tage: number | null;
  loeschfrist_ohne_werbung_tage: number | null;
  werbe_einwilligung: "pflicht" | "kuer" | null;
  altersabfrage: boolean | null;
  mindestalter: number | null;
  verlosung: boolean | null;
  verlosung_an_werbung_gekoppelt: boolean | null;
  text_datenschutz_id: string | null;
  text_werbung_id: string | null;
  text_verlosung_id: string | null;
  verlosung_preis: string | null;
  verlosung_gewinner: number | null;
  verlosung_antwort_tage: number | null;
  frist_gewinner_tage: number | null;
  betrag_cent: number | null;
  obergrenze_cent: number | null;
  vereine_gezaehlt: number;
  /** Ab hier geht Einfrieren: Ende plus Nachfrist plus 1 Stunde. Null im kurzen Entwurf. */
  einfrieren_ab: string | null;
  /** Ende der Prüffrist. Danach friert der tägliche Lauf ein (C1b). Null im kurzen Entwurf. */
  pruef_ende: string | null;
  abrechnung: { zeitpunkt: string; art: "hand" | "automatisch" } | null;
  vereine: VereinDerAktion[];
  verfuegbar: { id: string; name: string; kurzname: string }[];
}

/** Regeln, die im kurzen Entwurf leer sein dürfen (docs/plan-pilot.md), mit Namen für die Prüfliste. */
export const REGELN = {
  region: "Region",
  hoechstzahl_vereine: "Höchstzahl der Vereine",
  nachfrist_stunden: "Nachfrist",
  pruef_frist_tage: "Prüffrist",
  frist_freigabe_name_tage: "Frist für den Namen in der Freigabe",
  werbe_einwilligung: "Werbe-Einwilligung",
  text_werbung_id: "Text der Werbe-Einwilligung",
  text_datenschutz_id: "Datenschutzhinweis",
  altersabfrage: "Altersabfrage",
  frist_unbestaetigt_tage: "Löschfrist unbestätigter Anmeldungen",
  loeschfrist_ohne_werbung_tage: "Löschfrist ohne Werbe-Einwilligung",
  verlosung: "Verlosung",
  verlosung_an_werbung_gekoppelt: "Kopplung der Verlosung",
} as const;
export type Regel = keyof typeof REGELN;

/** Aktion mit allen Regeln. Freigeschaltete Aktionen sind es immer (CHECK aktion_frei_nur_vollstaendig). */
export type VollstaendigeAktion = AktionSeite & { [K in Regel]: NonNullable<AktionSeite[K]> } & {
  einfrieren_ab: string;
  pruef_ende: string;
};

/** Welche Regeln noch fehlen, in der Reihenfolge des Formulars. */
export function fehlendeRegeln(a: Pick<AktionSeite, Regel>): Regel[] {
  return (Object.keys(REGELN) as Regel[]).filter((k) => a[k] === null);
}

export function regelnVollstaendig(a: AktionSeite): a is VollstaendigeAktion {
  return fehlendeRegeln(a).length === 0 && a.einfrieren_ab !== null && a.pruef_ende !== null;
}

// ---- Eingaben ----

/** Größte Zahl für Fristen in Tagen oder Stunden. */
const GROESSTE_FRIST = 100_000;

function text(wert: unknown, max: number): string | null {
  if (typeof wert !== "string") return null;
  const t = wert.normalize("NFC").trim();
  return t.length >= 1 && [...t].length <= max && !/[\p{Cc}\p{Cf}]/u.test(t) ? t : null;
}

/** Ja oder nein aus einem Radioknopf. Fehlt die Auswahl, ist das ein Eingabefehler. */
function janein(wert: unknown): boolean | null {
  return wert === "ja" ? true : wert === "nein" ? false : null;
}

/**
 * Feld einer Regel, die im Entwurf leer sein darf: leer ergibt null, ein gültiger Wert den Wert,
 * ein ausgefüllter ungültiger Wert undefined (Eingabefehler).
 */
function wahlweise<T>(wert: unknown, pruefen: (x: unknown) => T | null): T | null | undefined {
  if (leer(wert)) return null;
  const w = pruefen(wert);
  return w === null ? undefined : w;
}

/** Nach der Prüfung auf undefined: nur noch Wert oder null. */
function gesetzt<T>(x: T | null | undefined): T | null {
  return x ?? null;
}

/** Leeres Feld als null, sonst der Wert, den die Prüfung erwartet. */
function leer(wert: unknown): boolean {
  return wert === "" || wert === null || wert === undefined;
}

type Verlosungswerte = Pick<
  AktionsWerte,
  "verlosung_preis" | "verlosung_gewinner" | "verlosung_antwort_tage" | "frist_gewinner_tage"
>;

/** Die vier Werte der Verlosung: mit Verlosung alle gesetzt (sonst null = Fehler), ohne Verlosung leer. */
function verlosungsWerte(f: AktionsFelder, verlosung: boolean | null): Verlosungswerte | null {
  if (verlosung !== true) {
    // Ausgeblendet ohne Verlosung: nicht gelesen.
    return { verlosung_preis: null, verlosung_gewinner: null, verlosung_antwort_tage: null, frist_gewinner_tage: null };
  }
  const w = {
    verlosung_preis: text(f.verlosungPreis, 200),
    verlosung_gewinner: ganzzahl(f.verlosungGewinner, 1, 10),
    verlosung_antwort_tage: ganzzahl(f.verlosungAntwortTage, 1, GROESSTE_FRIST),
    frist_gewinner_tage: ganzzahl(f.fristGewinnerTage, 1, GROESSTE_FRIST),
  };
  return Object.values(w).every((x) => x !== null) ? w : null;
}

/**
 * Prüft die Formularfelder und rechnet sie in die Werte der Datenbank um. Beträge in ganze Cent
 * (Regel 14), Zeiten als Ortszeit in Berlin. Betrag und Obergrenze prüft der Kampagnentyp.
 */
export function aktionsWerte(
  f: AktionsFelder,
): { art: "ok"; werte: AktionsWerte } | { art: "eingabe_fehler" | "zeit_gibt_es_nicht" | "zeit_doppelt" | "betrag_fehler" | "fristen_fehler" } {
  const fehler = { art: "eingabe_fehler" } as const;
  // Pflicht schon im Entwurf: Sponsor, Titel, Kampagnentyp, Geld und Zeitraum.
  const sponsor = uuid(f.sponsor);
  const titel = text(f.titel, 200);
  const typ = istKampagnentyp(f.kampagnentyp) ? f.kampagnentyp : null;
  const betrag = euroInCent(f.betrag);
  const obergrenze = euroInCent(f.obergrenze);
  if (!sponsor || !titel || !typ || betrag === null || obergrenze === null) return fehler;

  // Regeln: im Entwurf dürfen sie leer sein (kurzer Entwurf, docs/plan-pilot.md). Leer wird null,
  // nie ein Standardwert. Ein ausgefülltes, aber ungültiges Feld bleibt ein Eingabefehler.
  const region = wahlweise(f.region, (x) => text(x, 100));
  const hoechstzahl = wahlweise(f.hoechstzahl, (x) => ganzzahl(x, 1, 1000));
  const fristName = wahlweise(f.fristFreigabeName, (x) => ganzzahl(x, 0, GROESSTE_FRIST));
  const nachfrist = wahlweise(f.nachfrist, (x) => ganzzahl(x, 0, GROESSTE_FRIST));
  const fristUnbestaetigt = wahlweise(f.fristUnbestaetigt, (x) => ganzzahl(x, 1, GROESSTE_FRIST));
  const pruefFrist = wahlweise(f.pruefFrist, (x) => ganzzahl(x, 0, GROESSTE_FRIST));
  const loeschfrist = wahlweise(f.loeschfristOhneWerbung, (x) => ganzzahl(x, 0, GROESSTE_FRIST));
  const werbung = wahlweise(f.werbeEinwilligung, (x) => (x === "pflicht" || x === "kuer" ? x : null));
  const altersabfrage = wahlweise(f.altersabfrage, janein);
  const verlosung = wahlweise(f.verlosung, janein);
  const gekoppelt = wahlweise(f.gekoppelt, janein);
  const textDatenschutz = wahlweise(f.textDatenschutz, uuid);
  const textWerbung = wahlweise(f.textWerbung, uuid);
  if (
    [region, hoechstzahl, fristName, nachfrist, fristUnbestaetigt, pruefFrist, loeschfrist, werbung, altersabfrage, verlosung,
      gekoppelt, textDatenschutz, textWerbung].some((x) => x === undefined)
  ) {
    return fehler;
  }
  // Ab hier sind alle Regeln gesetzt oder null. Die Prüfungen greifen, sobald beide Seiten gesetzt
  // sind, wie die CHECK-Bedingungen auf aktion [H1]: ein Fenster zum Prüfen nach der Nachfrist,
  // und Fans ohne Werbe-Einwilligung erst nach dem Ende der Prüffrist löschen.
  const [nf, pf, lf] = [gesetzt(nachfrist), gesetzt(pruefFrist), gesetzt(loeschfrist)];
  if (pf !== null && nf !== null && pf * 24 <= nf + 1) return { art: "fristen_fehler" };
  if (lf !== null && pf !== null && lf < pf) return { art: "fristen_fehler" };
  // Mit Verlosung bleiben nach dem Einfrieren mindestens etwa 13 Tage zum Auslosen (Plan 4b, H1).
  if (verlosung === true && lf !== null && pf !== null && lf < pf + 14) return { art: "fristen_fehler" };
  // Felder, die nur mit „ja“ gelten, blendet das Formular sonst aus (docs/plan-pilot.md, PR 4).
  // Ohne „ja“ werden sie deshalb nicht gelesen, statt als Fehler zu gelten: Mindestalter nur mit
  // Altersabfrage; Kopplung, Text und Werte der Verlosung nur mit Verlosung.
  const mindestalter = altersabfrage === true ? ganzzahl(f.mindestalter, 1, 99) : null;
  if (altersabfrage === true && mindestalter === null) return fehler;
  const textVerlosung = verlosung === true ? uuid(f.textVerlosung) : null;
  if (verlosung === true && textVerlosung === null) return fehler;
  // Ohne Verlosung gibt es keine Kopplung: Das folgt aus „nein“ und ist kein Standardwert. Ist die
  // Verlosung noch offen, bleibt auch die Kopplung offen.
  const kopplung = verlosung === true ? gesetzt(gekoppelt) : verlosung === false ? false : null;
  const vl = verlosungsWerte(f, verlosung ?? null);
  if (!vl) return fehler;

  const beginn = berlinZeit(f.beginn);
  const ende = berlinZeit(f.ende);
  for (const z of [beginn, ende]) {
    if (z.art === "gibt_es_nicht") return { art: "zeit_gibt_es_nicht" };
    if (z.art === "doppelt") return { art: "zeit_doppelt" };
  }
  if (beginn.art !== "ok" || ende.art !== "ok" || ende.zeit <= beginn.zeit) return fehler;

  try {
    kampagnentyp(typ).einstellungenPruefen({ betragCent: betrag, obergrenzeCent: obergrenze });
  } catch (f) {
    if (f instanceof KonfigurationsFehler) return { art: "betrag_fehler" };
    throw f;
  }

  return {
    art: "ok",
    werte: {
      sponsor_id: sponsor,
      titel,
      region: gesetzt(region),
      kampagnentyp: typ,
      hoechstzahl_vereine: gesetzt(hoechstzahl),
      frist_freigabe_name_tage: gesetzt(fristName),
      beginn: beginn.zeit.toISOString(),
      ende: ende.zeit.toISOString(),
      nachfrist_stunden: gesetzt(nachfrist),
      frist_unbestaetigt_tage: gesetzt(fristUnbestaetigt),
      pruef_frist_tage: gesetzt(pruefFrist),
      loeschfrist_ohne_werbung_tage: gesetzt(loeschfrist),
      werbe_einwilligung: gesetzt(werbung),
      altersabfrage: gesetzt(altersabfrage),
      mindestalter,
      verlosung: gesetzt(verlosung),
      verlosung_an_werbung_gekoppelt: kopplung,
      text_datenschutz_id: gesetzt(textDatenschutz),
      text_werbung_id: gesetzt(textWerbung),
      text_verlosung_id: textVerlosung,
      ...vl,
      betrag_cent: betrag,
      obergrenze_cent: obergrenze,
    },
  };
}

/**
 * Fehler, die nur bei den Hüllen der Aktion erwartet sind: Prüfregeln und Pflichtwerte der
 * Aktion, unbekannte Einwilligungstexte, eine vergebene Kennung, der gesperrte Sponsorname.
 */
function aktionsFehler(code: string, constraint: string): Ablehnung | null {
  if (code === "23505" && constraint === "aktion_je_verein_kennung_key") return "kennung_vergeben";
  if (code === "23001") return "schon_freigeschaltet";
  if (["23502", "23503"].includes(code) || code.startsWith("22")) return "eingabe_fehler";
  return null;
}

// ---- Lesen ----

/** Aktionen mit Zustand und die Auswahl für die Formulare, oder null ohne gültige Sitzung. */
export async function aktionenLesen(
  d: BetriebsAbhaengigkeiten,
  token: string | undefined,
): Promise<({ aktionen: AktionInListe[] } & Auswahl) | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(token)) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ liste }] = await tx`select intern.betreiber_aktionen(${pw}, ${d.adressen}) as liste`;
    return (liste as ({ aktionen: AktionInListe[] } & Auswahl) | null) ?? null;
  });
}

/** Seite einer Aktion ohne Personendaten, oder null ohne gültige Sitzung oder ohne diese Aktion. */
export async function aktionLesen(
  d: BetriebsAbhaengigkeiten,
  token: string | undefined,
  aktionId: unknown,
): Promise<AktionSeite | null> {
  const id = uuid(aktionId);
  if (istGesperrt(d.umgebung) || !istTokenForm(token) || !id) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ seite }] = await tx`select intern.betreiber_aktion(${pw}, ${d.adressen}, ${id}) as seite`;
    return (seite as AktionSeite | null) ?? null;
  });
}

// ---- Handlungen ----

/** Sponsor anlegen (ohne sponsorId) oder umbenennen. Der Name erscheint im Material als Bild. */
export async function sponsorSpeichern(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { sponsorId: unknown; name: unknown },
): Promise<Ergebnis<{ sponsorId: string }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = leer(e.sponsorId) ? null : uuid(e.sponsorId);
  if (id === null && !leer(e.sponsorId)) return { art: "nicht_gefunden" };
  const name = text(e.name, 200);
  if (!name) return { art: "eingabe_fehler" };
  try {
    pruefeSchriftzeichen(name, "Der Name des Sponsors");
  } catch (fehler) {
    if (fehler instanceof SchriftzeichenFehler) return { art: "schriftzeichen" };
    throw fehler;
  }
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_sponsor_speichern(${pw}, ${d.adressen}, ${id}, ${name}) as x`;
    return x as { sponsor_id: string } | null;
  }, aktionsFehler);
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", sponsorId: r.wert.sponsor_id } : { art: "ungueltig" };
}

export async function aktionAnlegen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & AktionsFelder,
): Promise<Ergebnis<{ aktionId: string }> | { art: AktionsAblehnung }> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const w = aktionsWerte(e);
  if (w.art !== "ok") return w;
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_aktion_anlegen(${pw}, ${d.adressen}, ${tx.json(w.werte as never)}) as x`;
    return x as { aktion_id: string } | null;
  }, aktionsFehler);
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", aktionId: r.wert.aktion_id } : { art: "ungueltig" };
}

/** Alle Felder im Entwurf speichern. Danach sind die Einstellungen gesperrt. */
export async function aktionSpeichern(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & AktionsFelder & { aktionId: unknown },
): Promise<Ergebnis | { art: AktionsAblehnung }> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = uuid(e.aktionId);
  if (!id) return { art: "nicht_gefunden" };
  const w = aktionsWerte(e);
  if (w.art !== "ok") return w;
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_aktion_speichern(${pw}, ${d.adressen}, ${id}, ${tx.json(w.werte as never)}) as x`;
    return x;
  }, aktionsFehler);
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt" } : { art: "ungueltig" };
}

/** Versuche bei einer Kollision der Kennung (Abschnitt 4). */
const KENNUNG_VERSUCHE = 5;

/**
 * Verein hinzufügen, nach der Freischaltung mit Übernahme einer gültigen Zusage. Die Kennung
 * entsteht aus dem Kurznamen. Bei einer Kollision wird neu gezogen, höchstens fünfmal.
 */
export async function vereinHinzufuegen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionId: unknown; vereinId: unknown },
  zufall?: (max: number) => number,
): Promise<Ergebnis<{ uebernommen: boolean }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const aktion = uuid(e.aktionId);
  const verein = uuid(e.vereinId);
  if (!aktion || !verein) return { art: "nicht_gefunden" };
  // Den Kurznamen liefert die Seite der Aktion. Fehlt der Verein dort, entscheidet die Hülle, ob
  // er schon dabei ist oder es ihn nicht gibt; die Kennung ist dann gleichgültig.
  const seite = await imBetreiberzugang(d.sql, async (tx) => {
    const [{ seite }] = await tx`select intern.betreiber_aktion(${pw}, ${d.adressen}, ${aktion}) as seite`;
    return seite as AktionSeite | null;
  });
  const kurzname = seite?.verfuegbar.find((v) => v.id === verein)?.kurzname ?? "";
  for (let versuch = 0; versuch < KENNUNG_VERSUCHE; versuch++) {
    const r = await huelle(d, async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_verein_hinzufuegen(${pw}, ${d.adressen}, ${aktion}, ${verein},
          ${kennungBilden(kurzname, zufall)}) as x`;
      return x as { uebernommen: boolean } | null;
    }, aktionsFehler);
    if ("ablehnung" in r) {
      if (r.ablehnung === "kennung_vergeben") continue;
      return { art: r.ablehnung! };
    }
    return r.wert ? { art: "erledigt", uebernommen: r.wert.uebernommen } : { art: "ungueltig" };
  }
  throw new Error(`Keine freie Kennung nach ${KENNUNG_VERSUCHE} Versuchen.`);
}

/** Nur im Entwurf und nur ohne abhängige Zeilen. Sonst gilt der Rückzug. */
export async function vereinEntfernen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionJeVereinId: unknown },
): Promise<Ergebnis> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = uuid(e.aktionJeVereinId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_verein_entfernen(${pw}, ${d.adressen}, ${id}) as x`;
    return x;
  }, aktionsFehler);
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt" } : { art: "ungueltig" };
}

/** Kennung bis zur Freischaltung ändern, mit derselben Prüfung wie beim Bilden. */
export async function kennungAendern(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionJeVereinId: unknown; kennung: unknown },
): Promise<Ergebnis> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = uuid(e.aktionJeVereinId);
  if (!id) return { art: "nicht_gefunden" };
  const neu = typeof e.kennung === "string" ? e.kennung.trim() : "";
  if (!KENNUNG_FORM.test(neu) || neu === "muster-vorschau") return { art: "eingabe_fehler" };
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_kennung_aendern(${pw}, ${d.adressen}, ${id}, ${neu}) as x`;
    return x;
  }, aktionsFehler);
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt" } : { art: "ungueltig" };
}

/**
 * Lädt alle Vereine der Aktion ein, die noch keine Einladung im Rahmen dieser Aktion bekommen
 * haben, eine aktive Ansprechperson haben und nicht zurückgezogen sind. Je Verein eine eigene
 * Transaktion mit eigenem Protokolleintrag. Die Mails gehen erst danach hinaus.
 */
export async function alleEinladen(
  d: VereinsAbhaengigkeiten,
  e: Grundlage & { aktionId: unknown; auswahl: unknown[] },
): Promise<Ergebnis<{ mails: Mail[]; unvollstaendig: boolean }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const aktion = uuid(e.aktionId);
  if (!aktion) return { art: "nicht_gefunden" };
  // Genau die Vereine aus der Vorschau (docs/plan-pilot.md, PR 5). Wer seither eingeladen,
  // zurückgezogen oder ohne Ansprechperson ist, wird unten übersprungen.
  const auswahl = new Set(e.auswahl.map(uuid).filter((x): x is string => x !== null));
  if (auswahl.size === 0 || auswahl.size !== e.auswahl.length) return { art: "eingabe_fehler" };
  const seite = await imBetreiberzugang(d.sql, async (tx) => {
    const [{ seite }] = await tx`select intern.betreiber_aktion(${pw}, ${d.adressen}, ${aktion}) as seite`;
    return seite as AktionSeite | null;
  });
  if (!seite) {
    // Ohne gültige Sitzung null, ebenso ohne diese Aktion: Die Hülle des Einladens entscheidet nicht.
    const gueltig = await aktionenLesen(d, e.token as string);
    return { art: gueltig ? "nicht_gefunden" : "ungueltig" };
  }
  // Bricht ein späterer Verein ab, gehen die Mails der schon eingetragenen trotzdem hinaus:
  // Sie haben einen Link und gelten als eingeladen (Abschnitt 3).
  const mails: Mail[] = [];
  for (const v of seite.vereine) {
    if (!auswahl.has(v.aktion_je_verein_id) || v.eingeladen || v.zurueckgezogen || !v.ansprechperson) continue;
    const linkToken = neuesToken();
    let r: Awaited<ReturnType<typeof huelle<MailDaten | null>>>;
    try {
      r = await huelle(d, async (tx) => {
        const [{ x }] = await tx`
          select intern.betreiber_einladen(${pw}, ${d.adressen}, ${v.verein_id},
            ${vereinLinkPruefwert(d.sitzungSchluessel, linkToken)}, ${v.aktion_je_verein_id}) as x`;
        return x as MailDaten | null;
      });
    } catch (fehler) {
      if (mails.length === 0) throw fehler;
      // Die schon gebauten Mails gehen raus, der Fehler wird nur mit seinem SQLSTATE protokolliert.
      protokolliereFehler("betrieb_alle_einladen", fehler);
      return { art: "erledigt", mails, unvollstaendig: true };
    }
    if ("ablehnung" in r) {
      // Ein Verein, der sich seit dem Lesen geändert hat, wird übersprungen.
      if (["keine_person", "schon_zurueckgezogen", "nicht_gefunden"].includes(r.ablehnung!)) continue;
      return mails.length ? { art: "erledigt", mails, unvollstaendig: true } : { art: r.ablehnung! };
    }
    if (!r.wert) return mails.length ? { art: "erledigt", mails, unvollstaendig: true } : { art: "ungueltig" };
    mails.push(einladungsmail(d, r.wert, linkToken));
  }
  return { art: "erledigt", mails, unvollstaendig: false };
}
