import { KonfigurationsFehler } from "@/lib/konfiguration";

// Gemeinsamer Bericht für Sponsor und Betreiber (Plan 4b, Abschnitt 10): vor dem Stichtag der
// Zwischenstand, danach der Abschlussbericht. Nur Zahlen je Verein, nie Namen, Adressen oder
// Zeitpunkte einzelner Teilnahmen und keine Gründe von Korrekturen (Regel 7). Gezählt hat die
// Datenbank aus den Teilnahmen (Regel 10); hier werden nur Summen über die Vereine gebildet.

export interface BerichtKopf {
  titel: string;
  sponsor: string;
  beginn: string;
  ende: string;
  /** Ende der Nachfrist: bis dahin zählen Bestätigungen. */
  zaehlt_bis: string;
}

export interface ZwischenstandZeile {
  name: string;
  zurueckgezogen: boolean;
  bestaetigt: number;
  betrag_cent: number;
}

export interface AbschlussZeile {
  name: string;
  zurueckgezogen: boolean;
  gezaehlt: number;
  gestrichen: number;
  grundbetrag_cent: number;
  /** Summe der Korrekturen nach dem Stichtag, ohne Grund. 0 ohne Korrektur. */
  korrekturen_cent: number;
}

/** Nur Tage (JJJJ-MM-TT, Europe/Berlin), keine Uhrzeiten. */
export interface VerlosungImBericht {
  ausgelost_am: string | null;
  uebergeben_am: string[];
}

/**
 * Werbe-Einwilligungen über alle Vereine zusammen (docs/plan-pilot.md, Entscheidung 4): wie viele
 * der gezählten Teilnahmen eine Werbe-Einwilligung bei der Teilnahme bestätigt haben. Keine
 * Aufteilung je Verein (Regel 7).
 */
export interface WerbungImBericht {
  /** Die Einwilligung war in dieser Aktion Voraussetzung. */
  pflicht: boolean;
  teilnahmen: number;
  einwilligungen: number;
}

/**
 * Anteil in ganzen Prozent, kaufmännisch gerundet, null ohne Teilnahmen. 100 % nur, wenn alle
 * eingewilligt haben, 0 % nur, wenn keiner. Nur Ganzzahlen.
 */
export function anteilProzent(w: WerbungImBericht): number | null {
  if (w.teilnahmen === 0) return null;
  const p = Math.floor((w.einwilligungen * 200 + w.teilnahmen) / (w.teilnahmen * 2));
  if (w.einwilligungen > 0 && p === 0) return 1;
  if (w.einwilligungen < w.teilnahmen && p === 100) return 99;
  return p;
}

export type Bericht =
  | {
      art: "zwischenstand";
      kopf: BerichtKopf;
      vereine: ZwischenstandZeile[];
      summe: { bestaetigt: number; betrag_cent: number };
      werbung: WerbungImBericht;
    }
  | {
      art: "abschluss";
      kopf: BerichtKopf;
      stichtag: string;
      vereine: AbschlussZeile[];
      summe: { gezaehlt: number; gestrichen: number; grundbetrag_cent: number; korrekturen_cent: number };
      /** Null ohne Verlosung. */
      verlosung: VerlosungImBericht | null;
      werbung: WerbungImBericht;
    };

/** Rohform aus intern.aktion_bericht. */
export interface BerichtRoh extends BerichtKopf {
  stichtag: string | null;
  vereine: (ZwischenstandZeile | AbschlussZeile)[];
  verlosung: VerlosungImBericht | null;
  werbung: WerbungImBericht;
}

function zahl(roh: unknown): number {
  if (typeof roh !== "number" || !Number.isSafeInteger(roh)) throw new KonfigurationsFehler("Unerwartete Zahl im Bericht.");
  return roh;
}

function summe<T>(zeilen: T[], wert: (z: T) => number): number {
  return zeilen.reduce((s, z) => s + zahl(wert(z)), 0);
}

export function berichtAufbereiten(roh: BerichtRoh): Bericht {
  const kopf: BerichtKopf = {
    titel: roh.titel,
    sponsor: roh.sponsor,
    beginn: roh.beginn,
    ende: roh.ende,
    zaehlt_bis: roh.zaehlt_bis,
  };
  const werbung: WerbungImBericht = {
    pflicht: roh.werbung.pflicht === true,
    teilnahmen: zahl(roh.werbung.teilnahmen),
    einwilligungen: zahl(roh.werbung.einwilligungen),
  };
  if (werbung.einwilligungen > werbung.teilnahmen) throw new KonfigurationsFehler("Mehr Einwilligungen als Teilnahmen im Bericht.");
  if (roh.stichtag === null) {
    const vereine = roh.vereine as ZwischenstandZeile[];
    return {
      art: "zwischenstand",
      kopf,
      vereine,
      summe: { bestaetigt: summe(vereine, (z) => z.bestaetigt), betrag_cent: summe(vereine, (z) => z.betrag_cent) },
      werbung,
    };
  }
  const vereine = roh.vereine as AbschlussZeile[];
  return {
    art: "abschluss",
    kopf,
    stichtag: roh.stichtag,
    vereine,
    summe: {
      gezaehlt: summe(vereine, (z) => z.gezaehlt),
      gestrichen: summe(vereine, (z) => z.gestrichen),
      grundbetrag_cent: summe(vereine, (z) => z.grundbetrag_cent),
      korrekturen_cent: summe(vereine, (z) => z.korrekturen_cent),
    },
    verlosung: roh.verlosung,
    werbung,
  };
}
