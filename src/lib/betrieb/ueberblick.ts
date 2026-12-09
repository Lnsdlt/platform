import { kampagnentyp } from "@/kampagnentypen";
import type { AktionSeite, VereinDerAktion } from "./aktionen";

// Überblick während der Laufzeit (Plan 4b, Abschnitt 3). Reine Rechnung über Zahlen aus der
// Datenbank: Die zählenden Teilnahmen kommen aus intern.zaehlende_teilnahme_ids (Regel 10), Betrag
// und Obergrenze rechnet der Kampagnentyp wie im Geldzähler. Keine Personendaten.

const TAG = 24 * 3600 * 1000;

/** Freigeschaltete Aktion auf der Startseite, wie intern.betreiber_startseite sie liefert. */
export interface StartAktion {
  id: string;
  titel: string;
  kampagnentyp: string;
  beginn: string;
  ende: string;
  nachfrist_stunden: number;
  pruef_frist_tage: number;
  betrag_cent: number | null;
  obergrenze_cent: number | null;
  /** Zählende Teilnahmen je Verein der Aktion. */
  teilnahmen: number[];
}

export type FristArt = "ende" | "nachfrist" | "pruefung";

export interface AktionUeberblick {
  teilnahmen: number;
  /** Betrag bis jetzt, je Verein höchstens die Obergrenze, in ganzen Cent (Regel 14). */
  betragCent: number;
  naechsteFrist: { art: FristArt; zeitpunkt: Date } | null;
}

/** Erreichter Betrag eines Vereins nach dem Kampagnentyp, oder 0 ohne Einstellungen. */
function erreicht(a: { kampagnentyp: string; betrag_cent: number | null; obergrenze_cent: number | null }, n: number) {
  if (a.betrag_cent == null || a.obergrenze_cent == null) return { cent: 0, grenze: false };
  const typ = kampagnentyp(a.kampagnentyp);
  const e = typ.einstellungenPruefen({ betragCent: a.betrag_cent, obergrenzeCent: a.obergrenze_cent });
  const s = typ.stand(e, n);
  return { cent: s.erreichtCent, grenze: s.obergrenzeErreicht };
}

export function aktionUeberblick(a: StartAktion, jetzt: Date): AktionUeberblick {
  const ende = new Date(a.ende).getTime();
  // Zeitangaben wie in der Datenbank: Stunden und Tage zu 24 Stunden, in UTC gerechnet.
  const fristen: [FristArt, number][] = [
    ["ende", ende],
    ["nachfrist", ende + a.nachfrist_stunden * 3600 * 1000],
    ["pruefung", pruefEndeVon(a).getTime()],
  ];
  const naechste = fristen.find(([, t]) => jetzt.getTime() < t);
  return {
    teilnahmen: a.teilnahmen.reduce((x, y) => x + y, 0),
    betragCent: a.teilnahmen.reduce((summe, n) => summe + erreicht(a, n).cent, 0),
    naechsteFrist: naechste ? { art: naechste[0], zeitpunkt: new Date(naechste[1]) } : null,
  };
}

/** Ende der Prüffrist wie intern.pruef_ende: Ende plus Tage zu 24 Stunden. */
export function pruefEndeVon(a: Pick<StartAktion, "ende" | "pruef_frist_tage">): Date {
  return new Date(new Date(a.ende).getTime() + a.pruef_frist_tage * TAG);
}

/** Tage vor dem Ende der Prüffrist, ab denen die Startseite warnt (Plan 4b, Abschnitt 1, B3). */
export const WARNUNG_TAGE = 7;

export type PruefWarnung = "bald" | "faellig" | "vorbei";

/** Abstand nach dem Ende der Prüffrist, ab dem ein Lauf sicher nach dem Ende begonnen hat. */
const LAUF_ABSTAND = 60 * 60 * 1000;

/**
 * Warnung zur Prüffrist einer Aktion ohne Abrechnung (die Startseite zeigt nur solche): "bald" ab
 * 7 Tagen vor dem Ende der Prüffrist; danach "faellig", bis ein Lauf der Fristen mindestens eine
 * Stunde nach dem Ende der Prüffrist eingetragen wurde, und erst dann "vorbei", weil das Einfrieren
 * im Lauf gescheitert ist. Der Abstand deckt die Dauer des Laufs: Eingetragen wird er am Ende,
 * eingefroren am Anfang. Sonst null.
 */
export function pruefWarnung(
  a: Pick<StartAktion, "ende" | "pruef_frist_tage">,
  jetzt: Date,
  letzterFristenlauf: Date | null,
): PruefWarnung | null {
  const pruefEnde = pruefEndeVon(a).getTime();
  if (jetzt.getTime() >= pruefEnde) {
    return letzterFristenlauf && letzterFristenlauf.getTime() >= pruefEnde + LAUF_ABSTAND ? "vorbei" : "faellig";
  }
  if (jetzt.getTime() >= pruefEnde - WARNUNG_TAGE * TAG) return "bald";
  return null;
}

export const SORTIERUNGEN = ["name", "teilnahmen", "letzte", "sieben_tage"] as const;
export type Sortierung = (typeof SORTIERUNGEN)[number];

/** Sortierung aus dem Parameter der Adresse. Alles Unbekannte heißt: nach Name. */
export function sortierungLesen(roh: unknown): Sortierung {
  return typeof roh === "string" && (SORTIERUNGEN as readonly string[]).includes(roh) ? (roh as Sortierung) : "name";
}

export interface VereinsZeile {
  v: VereinDerAktion;
  /** Volle Tage seit der letzten zählenden Teilnahme, oder null ohne Teilnahme. */
  tageSeitLetzter: number | null;
  obergrenzeErreicht: boolean;
  /** Betrag bis jetzt nach dem Kampagnentyp, höchstens die Obergrenze, in ganzen Cent (Regel 14). */
  betragCent: number;
}

/** Zeilen der Vereinstabelle mit den Spalten des Überblicks, sortiert. */
export function vereinsZeilen(
  a: Pick<AktionSeite, "kampagnentyp" | "betrag_cent" | "obergrenze_cent" | "vereine">,
  sortierung: Sortierung,
  jetzt: Date,
): VereinsZeile[] {
  const zeilen = a.vereine.map((v) => ({
    v,
    tageSeitLetzter:
      v.letzte_teilnahme == null ? null : Math.max(0, Math.floor((jetzt.getTime() - new Date(v.letzte_teilnahme).getTime()) / TAG)),
    obergrenzeErreicht: erreicht(a, v.teilnahmen).grenze,
    betragCent: erreicht(a, v.teilnahmen).cent,
  }));
  const nachName = (x: VereinsZeile, y: VereinsZeile) => x.v.name.localeCompare(y.v.name, "de");
  const letzte = (x: VereinsZeile) => (x.v.letzte_teilnahme == null ? -Infinity : new Date(x.v.letzte_teilnahme).getTime());
  const vergleich: Record<Sortierung, (x: VereinsZeile, y: VereinsZeile) => number> = {
    name: nachName,
    teilnahmen: (x, y) => y.v.teilnahmen - x.v.teilnahmen || nachName(x, y),
    letzte: (x, y) => letzte(y) - letzte(x) || nachName(x, y),
    sieben_tage: (x, y) => y.v.teilnahmen_7_tage - x.v.teilnahmen_7_tage || nachName(x, y),
  };
  return zeilen.sort(vergleich[sortierung]);
}

/** Hinweise je Verein in der Vereinstabelle (Entwurf BV5), in fester Reihenfolge. */
export type VereinsHinweis = "ohne_ansprechperson" | "nicht_eingeladen" | "keine_zusage" | "zurueckgezogen" | "obergrenze";

/**
 * Je Zeile ein Hinweis zum nächsten fehlenden Schritt (BV5): erst die Ansprechperson, dann die
 * Einladung, dann die Zusage. Dazu „Obergrenze erreicht“, wenn sie erreicht ist.
 */
export function vereinsHinweise(z: Pick<VereinsZeile, "v" | "obergrenzeErreicht">): VereinsHinweis[] {
  if (z.v.zurueckgezogen) return ["zurueckgezogen"];
  const h: VereinsHinweis[] = [];
  if (!z.v.ansprechperson) h.push("ohne_ansprechperson");
  else if (!z.v.eingeladen) h.push("nicht_eingeladen");
  else if (!z.v.zugesagt) h.push("keine_zusage");
  if (z.obergrenzeErreicht) h.push("obergrenze");
  return h;
}

/**
 * Filter „Braucht Aufmerksamkeit“ (BV5): ohne Ansprechperson, nicht eingeladen, keine Zusage
 * (ohne Rückzug) oder mindestens eine offen auffällige Teilnahme. Ein Verein, dessen
 * Auffälligkeiten alle als geprüft vermerkt sind, fällt heraus.
 */
export function brauchtAufmerksamkeit(z: Pick<VereinsZeile, "v">): boolean {
  if (z.v.auffaellig > 0) return true;
  if (z.v.zurueckgezogen) return false;
  return !z.v.ansprechperson || !z.v.eingeladen || !z.v.zugesagt;
}

export const FILTER = ["alle", "aufmerksamkeit"] as const;
export type Filter = (typeof FILTER)[number];

/** Filter aus dem Parameter der Adresse. Alles Unbekannte heißt: alle. */
export function filterLesen(roh: unknown): Filter {
  return roh === "aufmerksamkeit" ? "aufmerksamkeit" : "alle";
}
