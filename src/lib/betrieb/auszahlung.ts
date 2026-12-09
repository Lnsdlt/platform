import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { istTokenForm } from "@/lib/sicherheit/pruefwerte";
import { berlinTag, tagText } from "@/lib/tag";
import { datum, euroInCent, euroMitVorzeichenInCent } from "./eingaben";
import { KORREKTUR_GRUENDE, type KorrekturGrund } from "./korrekturgruende";
import { huelle, kennung, vorpruefung, type Ablehnung, type Ergebnis, type Grundlage } from "./vereine";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Korrekturen nach dem Stichtag und Auszahlungsliste (Plan 4b, Abschnitte 7 und 8). Gerechnet
// wird nur in der Datenbank, immer aus den Einträgen (Regel 10). Ein Vermerk ist keine Zahlung,
// Bankdaten gibt es hier nicht (Regel 13).

export interface Korrektur {
  betrag_cent: number;
  grund: KorrekturGrund;
  zeitpunkt: string;
}

export interface Vermerk {
  datum: string;
  betrag_cent: number;
  zeitpunkt: string;
}

export interface AuszahlungsZeile {
  abrechnung_verein_id: string;
  verein: string;
  kennung: string;
  gezaehlt: number;
  gestrichen: number;
  grundbetrag_cent: number;
  korrekturen_cent: number;
  summe_cent: number;
  vermerkt_cent: number;
  offen_cent: number;
  letzter_vermerk: { datum: string; betrag_cent: number } | null;
  korrekturen: Korrektur[];
  vermerke: Vermerk[];
}

export interface Auszahlungsliste {
  aktion_id: string;
  titel: string;
  /** Zeitpunkt des Einfrierens, vorher null. */
  eingefroren_am: string | null;
  /** Vor dem Einfrieren null, danach je Verein der Abrechnung eine Zeile, auch mit 0 €. */
  vereine: AuszahlungsZeile[] | null;
}

/** Auszahlungsliste einer Aktion. Null ohne gültige Sitzung, für eine unbekannte Aktion oder bei Sperre. */
export async function auszahlungslisteLesen(
  d: BetriebsAbhaengigkeiten,
  token: string | undefined,
  aktionId: unknown,
): Promise<Auszahlungsliste | null> {
  const id = kennung(aktionId);
  if (istGesperrt(d.umgebung) || !istTokenForm(token) || !id) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  const liste = await imBetreiberzugang(d.sql, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_auszahlungsliste(${pw}, ${d.adressen}, ${id}) as x`;
    return x as Auszahlungsliste | null;
  });
  return liste;
}

/** Fehlercodes von Korrektur und Vermerk. */
function auszahlungZusatz(code: string): Ablehnung | null {
  if (code === "HTF26") return "nicht_gefunden";
  if (code === "HTF31") return "summe_negativ";
  if (code === "HTF32") return "datum_fehler";
  return null;
}

function istKorrekturGrund(wert: unknown): wert is KorrekturGrund {
  return typeof wert === "string" && (KORREKTUR_GRUENDE as readonly string[]).includes(wert);
}

/** Korrektur je Verein der Abrechnung: Betrag mit Vorzeichen, nie 0, Grund aus der Liste. */
export async function korrekturEintragen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { abrechnungVereinId: unknown; betrag: unknown; grund: unknown },
): Promise<Ergebnis> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.abrechnungVereinId);
  if (!id) return { art: "nicht_gefunden" };
  const cent = euroMitVorzeichenInCent(e.betrag);
  if (cent === null || !istKorrekturGrund(e.grund)) return { art: "eingabe_fehler" };
  return korrekturCent(d, pw, id, cent, e.grund);
}

async function korrekturCent(d: BetriebsAbhaengigkeiten, pw: string, id: string, cent: number, grund: KorrekturGrund): Promise<Ergebnis> {
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_korrektur_eintragen(${pw}, ${d.adressen}, ${id}, ${cent}, ${grund}) as x`;
      return x as { id: string } | null;
    },
    auszahlungZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt" } : { art: "ungueltig" };
}

/** Vermerk zur Auszahlung: Datum und Betrag mit Vorzeichen, nie 0. Plus ausgezahlt, minus zurückerhalten. */
export async function auszahlungVermerken(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { abrechnungVereinId: unknown; betrag: unknown; datum: unknown },
): Promise<Ergebnis> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.abrechnungVereinId);
  if (!id) return { art: "nicht_gefunden" };
  const cent = euroMitVorzeichenInCent(e.betrag);
  const tag = datum(e.datum);
  if (cent === null || !tag) return { art: "eingabe_fehler" };
  return vermerkCent(d, pw, id, cent, tag);
}

async function vermerkCent(d: BetriebsAbhaengigkeiten, pw: string, id: string, cent: number, tag: string): Promise<Ergebnis> {
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_auszahlung_vermerken(${pw}, ${d.adressen}, ${id}, ${cent}, ${tag}::date) as x`;
      return x as { id: string } | null;
    },
    auszahlungZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt" } : { art: "ungueltig" };
}

// ---- Buchung ohne Vorzeichen (docs/plan-pilot.md, PR 6) ----

/**
 * Was der Betreiber tut, statt ein Vorzeichen zu wählen: Auszahlung oder Rückzahlung vermerken
 * (Vermerk plus oder minus), Anspruch kürzen oder erhöhen (Korrektur minus oder plus, mit Grund,
 * Regel 12: immer ein neuer Eintrag).
 */
export const BUCHUNGSARTEN = ["auszahlung", "kuerzen", "rueckzahlung", "erhoehen"] as const;
export type Buchungsart = (typeof BUCHUNGSARTEN)[number];

/** Gründe, die zur Richtung einer Korrektur passen. */
export const GRUENDE_JE_ART: Record<"kuerzen" | "erhoehen", readonly KorrekturGrund[]> = {
  kuerzen: ["rueckforderung", "fehler_abrechnung", "sonstiges"],
  erhoehen: ["nachzahlung", "fehler_abrechnung", "sonstiges"],
};

export function istBuchungsart(x: unknown): x is Buchungsart {
  return typeof x === "string" && (BUCHUNGSARTEN as readonly string[]).includes(x);
}

/** Betrag mit Vorzeichen in Cent aus Art und positivem Betrag. */
export function vorzeichenCent(art: Buchungsart, cent: number): number {
  return art === "auszahlung" || art === "erhoehen" ? cent : -cent;
}

export interface Vorschau {
  anspruch_cent: number;
  ausgezahlt_cent: number;
  offen_cent: number;
  /** Der Anspruch fiele unter 0 €; die Datenbank lehnt das ab (HTF31). */
  anspruchNegativ: boolean;
  /** Es würde mehr ausgezahlt als offen ist. Erlaubt, aber auffällig. */
  mehrAlsOffen: boolean;
  /** Mehr zurück, als bisher ausgezahlt war. Erlaubt, aber auffällig. */
  mehrZurueckAlsAusgezahlt: boolean;
}

/**
 * Stand des Vereins nach der Buchung, nur zur Anzeige vor dem Speichern. Gespeichert und gerechnet
 * wird danach in der Datenbank aus den Einträgen (Regel 10); ganze Cent (Regel 14).
 */
export function vorschauNach(z: Pick<AuszahlungsZeile, "summe_cent" | "vermerkt_cent">, art: Buchungsart, cent: number): Vorschau {
  const wert = vorzeichenCent(art, cent);
  const anspruch = art === "kuerzen" || art === "erhoehen" ? z.summe_cent + wert : z.summe_cent;
  const ausgezahlt = art === "auszahlung" || art === "rueckzahlung" ? z.vermerkt_cent + wert : z.vermerkt_cent;
  return {
    anspruch_cent: anspruch,
    ausgezahlt_cent: ausgezahlt,
    offen_cent: anspruch - ausgezahlt,
    anspruchNegativ: anspruch < 0,
    mehrAlsOffen: art === "auszahlung" && cent > z.summe_cent - z.vermerkt_cent,
    mehrZurueckAlsAusgezahlt: art === "rueckzahlung" && ausgezahlt < 0,
  };
}

/** Eine geprüfte Buchung: positiver Betrag in Cent und je nach Art Grund oder Datum. */
export interface Buchung {
  art: Buchungsart;
  betrag: string;
  cent: number;
  grund: KorrekturGrund | null;
  datum: string | null;
}

/**
 * Prüft die Eingabe einer Buchung. Dieselbe Prüfung für die Vorschau und das Speichern, damit beide
 * nicht auseinanderlaufen. Ob das Datum zwischen Einfrieren und heute liegt, prüft die Datenbank.
 */
export function buchungPruefen(e: { art: unknown; betrag: unknown; grund: unknown; datum: unknown }): Buchung | null {
  const cent = euroInCent(e.betrag);
  if (!istBuchungsart(e.art) || cent === null || cent <= 0) return null;
  if (e.art === "kuerzen" || e.art === "erhoehen") {
    if (!istKorrekturGrund(e.grund) || !GRUENDE_JE_ART[e.art].includes(e.grund)) return null;
    return { art: e.art, betrag: String(e.betrag).trim(), cent, grund: e.grund, datum: null };
  }
  const tag = datum(e.datum);
  if (!tag) return null;
  return { art: e.art, betrag: String(e.betrag).trim(), cent, grund: null, datum: tag };
}

/** Stand eines Vereins für die Vorschau: Zahl seiner Einträge. Ändert er sich, gilt die Vorschau nicht mehr. */
export function stand(z: Pick<AuszahlungsZeile, "korrekturen" | "vermerke">): number {
  return z.korrekturen.length + z.vermerke.length;
}

/**
 * Buchung speichern, nur wenn der Stand noch der aus der Vorschau ist (HTF47, gegen doppeltes
 * Speichern). Gibt die Aktion der Zeile zurück, damit die Oberfläche dorthin zurückführt.
 */
export async function buchen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { abrechnungVereinId: unknown; art: unknown; betrag: unknown; grund: unknown; datum: unknown; stand: unknown },
): Promise<Ergebnis<{ aktionId: string }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.abrechnungVereinId);
  if (!id) return { art: "nicht_gefunden" };
  const b = buchungPruefen(e);
  const st = typeof e.stand === "string" && /^\d{1,6}$/.test(e.stand) ? Number(e.stand) : null;
  if (!b || st === null) return { art: "eingabe_fehler" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_buchen(${pw}, ${d.adressen}, ${id}, ${b.art}, ${b.cent}, ${b.grund}, ${b.datum}::date, ${st}) as x`;
      return x as { id: string; aktion_id: string } | null;
    },
    (code) => (code === "HTF47" ? "stand_geaendert" : auszahlungZusatz(code)),
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", aktionId: r.wert.aktion_id } : { art: "ungueltig" };
}

// ---- CSV (Abschnitt 8) ----

/** Betrag für Tabellenprogramme: Komma, zwei Nachkommastellen, ohne Tausenderpunkt und ohne €. */
export function csvBetrag(cent: number): string {
  if (!Number.isSafeInteger(cent)) throw new RangeError("Ein Geldbetrag muss eine ganze Zahl in Cent sein.");
  const b = Math.abs(cent);
  return `${cent < 0 ? "-" : ""}${Math.trunc(b / 100)},${String(b % 100).padStart(2, "0")}`;
}

/**
 * Textzelle: Hochkomma vor =, +, -, @, Tabulator und Wagenrücklauf am Anfang, damit kein
 * Tabellenprogramm sie als Formel ausführt. In Anführungszeichen nach RFC 4180, wenn sie ;, "
 * oder einen Zeilenumbruch enthält.
 */
export function csvText(wert: string): string {
  const sicher = /^[=+\-@\t\r]/.test(wert) ? `'${wert}` : wert;
  return /[;"\r\n]/.test(sicher) ? `"${sicher.replaceAll('"', '""')}"` : sicher;
}

const KOPF = ["Verein", "Kennung", "Gezählt", "Gestrichen", "Grundbetrag", "Korrekturen", "Summe", "Letzter Vermerk", "Offen"];

/** CSV der Auszahlungsliste: UTF-8 mit BOM, Semikolon, Zeilenende CRLF. Leer vor dem Einfrieren. */
export function auszahlungsCsv(liste: Auszahlungsliste): string {
  const zeilen = [KOPF.map(csvText).join(";")];
  for (const z of liste.vereine ?? []) {
    zeilen.push(
      [
        csvText(z.verein),
        csvText(z.kennung),
        String(z.gezaehlt),
        String(z.gestrichen),
        csvBetrag(z.grundbetrag_cent),
        csvBetrag(z.korrekturen_cent),
        csvBetrag(z.summe_cent),
        z.letzter_vermerk ? tagText(z.letzter_vermerk.datum) : "",
        csvBetrag(z.offen_cent),
      ].join(";"),
    );
  }
  return `﻿${zeilen.join("\r\n")}\r\n`;
}

/** Dateiname mit Kennung der Aktion und dem Tag des Einfrierens in Berlin. */
export function csvDateiname(liste: Auszahlungsliste): string {
  const stichtag = liste.eingefroren_am ? berlinTag(new Date(liste.eingefroren_am)) : "offen";
  return `auszahlung-${liste.aktion_id}-${stichtag}.csv`;
}
