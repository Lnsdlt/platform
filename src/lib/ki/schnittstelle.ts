import { KonfigurationsFehler } from "@/lib/konfiguration";
import { KANAELE, TONLAGEN, type Kanal, type Tonlage } from "@/lib/material/texte";
import type { Umgebung } from "@/lib/umgebung";
import { ersatzAnbieter } from "./ersatz";

// Schnittstelle zur KI für Textvorschläge (Plan 3, Abschnitt 6). Die KI formuliert nur einen
// Rahmen mit Platzhaltern. Sie bekommt nur Kanal, Tonlage und die Namen der Platzhalter, alles
// aus festen Wertelisten: keine Fan-Daten (Regel 3), keine Daten der Ansprechperson, keine Namen
// von Verein oder Sponsor und keine freie Eingabe. So gibt es keinen Weg für versteckte Anweisungen.

/** Die einzigen Felder, die an die KI gehen. */
export interface KiEingabe {
  readonly kanal: Kanal;
  readonly tonlage: Tonlage;
  /** Namen der Pflicht-Platzhalter ohne Klammern, etwa "betrag". */
  readonly platzhalter: readonly string[];
}

export interface KiAnbieter {
  /** Kennung des Modells. Sie wird mit jedem KI-Text gespeichert. */
  readonly modell: string;
  /** Liefert einen Rahmentext. Das Signal bricht den Aufruf nach der Höchstdauer ab. */
  textvorschlagen(eingabe: KiEingabe, signal: AbortSignal): Promise<string>;
}

const PLATZHALTER_NAME = /^[a-z_]{1,40}$/;

/**
 * Baut die Eingabe an die KI. Alles kommt aus festen Wertelisten; ein anderer Wert ist ein
 * Programmierfehler und wird nie an die KI geschickt.
 */
export function kiEingabe(kanal: Kanal, tonlage: Tonlage, platzhalter: readonly string[]): KiEingabe {
  if (!KANAELE.includes(kanal) || !TONLAGEN.includes(tonlage)) throw new Error("Unbekannter Kanal oder Tonlage.");
  if (platzhalter.length === 0 || platzhalter.some((p) => !PLATZHALTER_NAME.test(p))) {
    throw new Error("Ungültiger Platzhaltername.");
  }
  return Object.freeze({ kanal, tonlage, platzhalter: Object.freeze([...platzhalter]) });
}

export const KI_ANBIETER_WERTE = ["ersatz", "bedrock"] as const;

/**
 * Liest KI_ANBIETER. Fehlt der Wert, gibt es nur feste Vorlagen (null), ohne Startfehler.
 * "ersatz" gilt nur lokal und in Tests. "bedrock" bleibt ausgeschaltet (null), bis das Konto da
 * ist und der Anschluss eigens gebaut und begründet wird. Nur im Vereinsbereich gelesen.
 */
export function leseKiAnbieter(env: Record<string, string | undefined>, umgebung: Umgebung): KiAnbieter | null {
  const wert = env.KI_ANBIETER;
  if (wert === undefined || wert === "") return null;
  if (wert === "ersatz") {
    if (umgebung !== "lokal" && umgebung !== "test") {
      throw new KonfigurationsFehler("KI_ANBIETER=ersatz gilt nur lokal und in der Testumgebung.");
    }
    return ersatzAnbieter;
  }
  if (wert === "bedrock") return null;
  throw new KonfigurationsFehler(`KI_ANBIETER hat einen unbekannten Wert. Erlaubt: ${KI_ANBIETER_WERTE.join(", ")}.`);
}
