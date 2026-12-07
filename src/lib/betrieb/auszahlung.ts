import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { istTokenForm } from "@/lib/sicherheit/pruefwerte";
import { datum, euroMitVorzeichenInCent } from "./eingaben";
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

/** Summen kommen aus jsonb als bigint-Zahl. Größer als 2^53 werden sie nie (Spalten integer). */
function zahlen(z: AuszahlungsZeile): AuszahlungsZeile {
  return {
    ...z,
    korrekturen_cent: Number(z.korrekturen_cent),
    summe_cent: Number(z.summe_cent),
    vermerkt_cent: Number(z.vermerkt_cent),
    offen_cent: Number(z.offen_cent),
  };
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
  if (!liste) return null;
  return { ...liste, vereine: liste.vereine?.map(zahlen) ?? null };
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
  const grund = e.grund;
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

// ---- CSV (Abschnitt 8) ----

const TAG_BERLIN = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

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

/** "JJJJ-MM-TT" als "TT.MM.JJJJ". */
function tag(iso: string): string {
  const [j, m, t] = iso.split("-");
  return `${t}.${m}.${j}`;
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
        z.letzter_vermerk ? tag(z.letzter_vermerk.datum) : "",
        csvBetrag(z.offen_cent),
      ].join(";"),
    );
  }
  return `﻿${zeilen.join("\r\n")}\r\n`;
}

/** Dateiname mit Kennung der Aktion und dem Tag des Einfrierens in Berlin. */
export function csvDateiname(liste: Auszahlungsliste): string {
  const stichtag = liste.eingefroren_am ? TAG_BERLIN.format(new Date(liste.eingefroren_am)) : "offen";
  return `auszahlung-${liste.aktion_id}-${stichtag}.csv`;
}
