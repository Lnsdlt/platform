import type { TransactionSql } from "postgres";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { baueEinladungsmail } from "@/lib/mail/vereinsmail";
import type { Mail } from "@/lib/mail/versand";
import type { AnsprechpersonAuskunft } from "@/lib/verein/ansprechperson";
import { SchriftzeichenFehler, pruefeSchriftzeichen } from "@/lib/material/zeichen";
import { istTokenForm, neuesToken, vereinLinkPruefwert } from "@/lib/sicherheit/pruefwerte";
import { adresseInForm } from "./adressen";
import { betreiberSitzungPruefwert, herkunftErlaubt, type BetriebsAbhaengigkeiten } from "./zugang";

// Vereine und Ansprechpersonen im Betreiberbereich (Plan 4a, Abschnitt 3). Jede Handlung prüft
// Sperre und Herkunft hier, Sitzung und zweiten Faktor die Hülle in der Datenbank, die auch den
// Protokolleintrag schreibt. Fehlermeldungen nennen nie Personendaten.

export type VereinsAbhaengigkeiten = BetriebsAbhaengigkeiten & {
  /** Für den Prüfwert des Einladungslinks, wie im Vereinsbereich. */
  sitzungSchluessel: string;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VereinInListe {
  id: string;
  name: string;
  kurzname: string;
  wappen: boolean;
  farbe: boolean;
  aktionen: number;
  ansprechperson: boolean;
}

export interface VereinSeite {
  id: string;
  name: string;
  kurzname: string;
  ansprechperson: { id: string; vorname: string; nachname: string; email: string; erstellt_am: string } | null;
  fruehere: { id: string; erstellt_am: string; ersetzt_am: string; daten_entfernt_am: string | null }[];
  /** Je Aktion des Vereins: Name, Kennung, Zusage-Zustand und Rückzug (Abschnitt 8). */
  aktionen: AktionDesVereins[];
}

export interface AktionDesVereins {
  aktion_je_verein_id: string;
  titel: string;
  kennung: string;
  status: "entwurf" | "freigeschaltet";
  zugesagt: boolean;
  zurueckgezogen: { zeitpunkt: string; grund: RueckzugGrund } | null;
  rueckzug_moeglich: boolean;
}

/** Feste Liste der Gründe eines Rückzugs. Kein Freitext, damit keine Personendaten hineingeraten. */
export const RUECKZUG_GRUENDE = ["wunsch_des_vereins", "verein_nicht_erreichbar", "sonstiges"] as const;
export type RueckzugGrund = (typeof RUECKZUG_GRUENDE)[number];

/** Gründe, aus denen eine Handlung nicht geschieht. Keiner nennt Personendaten. */
export type Ablehnung =
  | "gesperrt"
  | "abgelehnt"
  | "ungueltig"
  | "eingabe_fehler"
  | "schriftzeichen"
  | "betreiber_adresse"
  | "adresse_vergeben"
  | "schon_aktiv"
  | "keine_person"
  | "nicht_gefunden"
  | "schon_zurueckgezogen"
  | "zu_spaet"
  | "schon_freigeschaltet"
  | "sponsor_geaendert"
  | "beendet"
  | "hoechstzahl"
  | "schon_dabei"
  | "abhaengig"
  | "kennung_vergeben"
  | "ohne_geld"
  | "ohne_verein"
  | "ohne_freigabe"
  | "entwurf"
  | "zu_frueh"
  | "passt_nicht"
  | "schon_eingefroren"
  | "einfrieren_zu_frueh"
  | "summe_negativ"
  | "datum_fehler"
  | "keine_verlosung"
  | "nicht_eingefroren"
  | "schon_ausgelost"
  | "auslosen_vorbei"
  | "los_nicht_aktiv"
  | "frist_gewinner_vorbei"
  | "daten_geloescht"
  | "antwortfrist_laeuft"
  | "mail_fehler"
  | "schon_benachrichtigt"
  | "nicht_freigeschaltet"
  | "bericht_vorbei"
  | "regeln_fehlen"
  | "regeln_gesperrt"
  | "stand_geaendert";

export type Ergebnis<T = unknown> = ({ art: "erledigt" } & T) | { art: Ablehnung };

// ---- Eingaben ----

function text(wert: unknown, max: number): string | null {
  if (typeof wert !== "string") return null;
  const t = wert.normalize("NFC").trim();
  return t.length >= 1 && [...t].length <= max && !/[\p{Cc}\p{Cf}]/u.test(t) ? t : null;
}

function adresse(wert: unknown): string | null {
  if (typeof wert !== "string") return null;
  const a = wert.normalize("NFC").trim();
  return adresseInForm(a) ? a : null;
}

export function kennung(wert: unknown): string | null {
  return typeof wert === "string" && UUID.test(wert) ? wert : null;
}

interface Person {
  vorname: string;
  nachname: string;
  email: string;
}

function person(e: { vorname: unknown; nachname: unknown; email: unknown }): Person | null {
  const vorname = text(e.vorname, 100);
  const nachname = text(e.nachname, 100);
  const email = adresse(e.email);
  return vorname && nachname && email ? { vorname, nachname, email } : null;
}

/** Name und Kurzname erscheinen im Material als Bild, deshalb die Zeichen der Schrift. */
function vereinsnamen(e: { name: unknown; kurzname: unknown }): { name: string; kurzname: string } | Ablehnung {
  const name = text(e.name, 200);
  const kurzname = text(e.kurzname, 60);
  if (!name || !kurzname) return "eingabe_fehler";
  try {
    pruefeSchriftzeichen(name, "Der Vereinsname");
    pruefeSchriftzeichen(kurzname, "Der Kurzname");
  } catch (fehler) {
    if (fehler instanceof SchriftzeichenFehler) return "schriftzeichen";
    throw fehler;
  }
  return { name, kurzname };
}

// ---- Ablauf ----

export interface Grundlage {
  token: unknown;
  origin: string | null;
}

export function vorpruefung(d: BetriebsAbhaengigkeiten, e: Grundlage): { art: Ablehnung } | string {
  if (istGesperrt(d.umgebung)) return { art: "gesperrt" };
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return { art: "abgelehnt" };
  if (!istTokenForm(e.token)) return { art: "ungueltig" };
  return betreiberSitzungPruefwert(d.betreiberSchluessel, e.token);
}

/** Erwartete Fehler der Hüllen als Ablehnung, alles andere wirft weiter. */
function ablehnungAus(fehler: unknown): Ablehnung | null {
  if (typeof fehler !== "object" || fehler === null || !("code" in fehler)) return null;
  const code = String(fehler.code);
  const constraint = "constraint_name" in fehler ? String(fehler.constraint_name) : "";
  if (code === "HTF06") return "betreiber_adresse";
  if (code === "HTF07") return "keine_person";
  if (code === "HTF09") return "schon_aktiv";
  if (["HTF01", "HTF08", "HTF10", "HTF11", "HTF20", "P0002"].includes(code)) return "nicht_gefunden";
  if (code === "HTF12") return "schon_zurueckgezogen";
  if (code === "HTF13") return "zu_spaet";
  if (code === "HTF14") return "sponsor_geaendert";
  if (code === "HTF15") return "schon_freigeschaltet";
  if (code === "HTF16") return "beendet";
  if (code === "HTF17") return "hoechstzahl";
  if (code === "HTF18") return "abhaengig";
  if (code === "HTF19") return "schon_dabei";
  if (code === "HTF03") return "eingabe_fehler";
  // Kurzer Entwurf (docs/plan-pilot.md): Vereine, Freigabe und Freischalten erst mit allen Regeln.
  if (code === "HTF45") return "regeln_fehlen";
  if (code === "HTF46") return "regeln_gesperrt";
  if (code === "23514" && constraint === "aktion_frei_nur_vollstaendig") return "regeln_fehlen";
  if (code === "23505" && constraint === "ansprechperson_aktiv_je_mail") return "adresse_vergeben";
  if (code === "23505" && constraint === "ansprechperson_aktiv_je_verein") return "schon_aktiv";
  if (code === "23514") return "eingabe_fehler";
  return null;
}

/**
 * Führt eine Hülle aus. Erwartete Fehler werden zur Ablehnung, alles andere wirft weiter.
 * `zusatz` ordnet Fehler zu, die nur bei bestimmten Hüllen erwartet sind, und hat Vorrang.
 */
export async function huelle<T>(
  d: BetriebsAbhaengigkeiten,
  arbeit: (tx: TransactionSql) => Promise<T>,
  zusatz?: (code: string, constraint: string) => Ablehnung | null,
) {
  try {
    return { wert: await imBetreiberzugang(d.sql, arbeit) };
  } catch (fehler) {
    const f = fehler as { code?: unknown; constraint_name?: unknown };
    // Der Zusatz einer Hülle geht vor: Er ordnet Codes ein, die dort anders gemeint sind.
    const ablehnung = zusatz?.(String(f?.code ?? ""), String(f?.constraint_name ?? "")) ?? ablehnungAus(fehler);
    if (ablehnung) return { ablehnung };
    throw fehler;
  }
}

export interface MailDaten {
  ansprechperson_id: string;
  email: string;
  verein: string;
  gueltig_stunden: number;
  hinweis_version: number;
  hinweis_text: string;
  /** Nur bei einer Einladung im Rahmen einer Aktion. */
  aktion?: { titel: string; sponsor: string };
}

export function einladungsmail(d: VereinsAbhaengigkeiten, m: MailDaten, token: string): Mail {
  return baueEinladungsmail({
    an: m.email,
    verein: m.verein,
    basisUrl: d.basisUrl,
    token,
    gueltigStunden: m.gueltig_stunden,
    datenschutzhinweis: { version: m.hinweis_version, text: m.hinweis_text },
    aktion: m.aktion,
  });
}

// ---- Lesen ----

/** Liste bekannter Vereine ohne Personendaten, oder null ohne gültige Sitzung. */
export async function vereineLesen(d: BetriebsAbhaengigkeiten, token: string | undefined): Promise<VereinInListe[] | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(token)) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ liste }] = await tx`select intern.betreiber_vereine(${pw}, ${d.adressen}) as liste`;
    return (liste as VereinInListe[] | null) ?? null;
  });
}

/**
 * Seite eines Vereins mit Name und Mail der aktiven Ansprechperson. Schreibt den Eintrag
 * "angezeigt". Null ohne gültige Sitzung oder ohne diesen Verein.
 */
export async function vereinLesen(
  d: BetriebsAbhaengigkeiten,
  token: string | undefined,
  vereinId: unknown,
): Promise<VereinSeite | null> {
  const id = kennung(vereinId);
  if (istGesperrt(d.umgebung) || !istTokenForm(token) || !id) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ seite }] = await tx`select intern.betreiber_verein(${pw}, ${d.adressen}, ${id}) as seite`;
    return (seite as VereinSeite | null) ?? null;
  });
}

// ---- Handlungen ----

export async function vereinAnlegen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { name: unknown; kurzname: unknown; vorname: unknown; nachname: unknown; email: unknown },
): Promise<Ergebnis<{ vereinId: string }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const namen = vereinsnamen(e);
  if (typeof namen === "string") return { art: namen };
  const p = person(e);
  if (!p) return { art: "eingabe_fehler" };
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_verein_anlegen(${pw}, ${d.adressen}, ${namen.name}, ${namen.kurzname},
        ${p.vorname}, ${p.nachname}, ${p.email}) as x`;
    return x as { verein_id: string } | null;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", vereinId: r.wert.verein_id } : { art: "ungueltig" };
}

export async function vereinAendern(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { vereinId: unknown; name: unknown; kurzname: unknown },
): Promise<Ergebnis> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.vereinId);
  if (!id) return { art: "nicht_gefunden" };
  const namen = vereinsnamen(e);
  if (typeof namen === "string") return { art: namen };
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_verein_aendern(${pw}, ${d.adressen}, ${id}, ${namen.name}, ${namen.kurzname}) as x`;
    return x;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt" } : { art: "ungueltig" };
}

/** Einladen per Knopf. Die Mail geht erst nach der Antwort, das Token steht nur in ihr. */
export async function einladen(
  d: VereinsAbhaengigkeiten,
  e: Grundlage & { vereinId: unknown; aktionJeVereinId?: unknown },
): Promise<Ergebnis<{ mail: Mail }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.vereinId);
  if (!id) return { art: "nicht_gefunden" };
  // Ohne Angabe die Einladung ohne Aktion (Seite des Vereins), sonst im Rahmen der Aktion.
  const av = e.aktionJeVereinId === undefined || e.aktionJeVereinId === "" ? null : kennung(e.aktionJeVereinId);
  if (av === null && e.aktionJeVereinId !== undefined && e.aktionJeVereinId !== "") return { art: "nicht_gefunden" };
  const linkToken = neuesToken();
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_einladen(${pw}, ${d.adressen}, ${id},
        ${vereinLinkPruefwert(d.sitzungSchluessel, linkToken)}, ${av}) as x`;
    return x as MailDaten | null;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", mail: einladungsmail(d, r.wert, linkToken) } : { art: "ungueltig" };
}

export async function ansprechpersonEinsetzen(
  d: VereinsAbhaengigkeiten,
  e: Grundlage & { vereinId: unknown; vorname: unknown; nachname: unknown; email: unknown },
): Promise<Ergebnis<{ mail: Mail }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.vereinId);
  if (!id) return { art: "nicht_gefunden" };
  const p = person(e);
  if (!p) return { art: "eingabe_fehler" };
  const linkToken = neuesToken();
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_ansprechperson_einsetzen(${pw}, ${d.adressen}, ${id},
        ${p.vorname}, ${p.nachname}, ${p.email}, ${vereinLinkPruefwert(d.sitzungSchluessel, linkToken)}) as x`;
    return x as MailDaten | null;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", mail: einladungsmail(d, r.wert, linkToken) } : { art: "ungueltig" };
}

export async function ansprechpersonErsetzen(
  d: VereinsAbhaengigkeiten,
  e: Grundlage & { ansprechpersonId: unknown; vorname: unknown; nachname: unknown; email: unknown; datenEntfernen: boolean },
): Promise<Ergebnis<{ mail: Mail }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.ansprechpersonId);
  if (!id) return { art: "nicht_gefunden" };
  const p = person(e);
  if (!p) return { art: "eingabe_fehler" };
  const linkToken = neuesToken();
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_ansprechperson_ersetzen(${pw}, ${d.adressen}, ${id},
        ${p.vorname}, ${p.nachname}, ${p.email}, ${e.datenEntfernen},
        ${vereinLinkPruefwert(d.sitzungSchluessel, linkToken)}) as x`;
    return x as MailDaten | null;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", mail: einladungsmail(d, r.wert, linkToken) } : { art: "ungueltig" };
}

export async function ansprechpersonLoeschen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { ansprechpersonId: unknown },
): Promise<Ergebnis> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.ansprechpersonId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_ansprechperson_loeschen(${pw}, ${d.adressen}, ${id}) as x`;
    return x;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt" } : { art: "ungueltig" };
}

/** Auskunft als Daten für die Datei. Nur über POST aufrufen (Abschnitt 3). */
export async function ansprechpersonAuskunft(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { ansprechpersonId: unknown },
): Promise<Ergebnis<{ auskunft: AnsprechpersonAuskunft }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.ansprechpersonId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_ansprechperson_auskunft(${pw}, ${d.adressen}, ${id}) as x`;
    return x as AnsprechpersonAuskunft | null;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", auskunft: r.wert } : { art: "ungueltig" };
}

/**
 * Rückzug einer Zusage eintragen (Abschnitt 7). Der Verein hat ihn per Mail gemeldet. Der Grund
 * kommt nur aus der festen Liste. Unumkehrbar: keine Wiederaufnahme in derselben Aktion.
 */
export async function rueckzugEintragen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionJeVereinId: unknown; grund: unknown },
): Promise<Ergebnis<{ vereinId: string }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.aktionJeVereinId);
  if (!id) return { art: "nicht_gefunden" };
  const grund = RUECKZUG_GRUENDE.find((g) => g === e.grund);
  if (!grund) return { art: "eingabe_fehler" };
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_rueckzug(${pw}, ${d.adressen}, ${id}, ${grund}) as x`;
    return x as { verein_id: string } | null;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", vereinId: r.wert.verein_id } : { art: "ungueltig" };
}
