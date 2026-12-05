// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei direkt mit Node.
import { KonfigurationsFehler } from "../konfiguration.ts";
import type { Umgebung } from "../umgebung.ts";

/** Geheime Schlüssel für Prüfwerte. Sie liegen nur in .env.local, Vercel und GitHub (Regel 1). */
export interface Schluessel {
  /** Prüfwert der Adresse je Aktion [H Z1]. */
  pruefwert: string;
  /** Prüfwerte der Links aus Mails und Marke des Formulars. */
  token: string;
  /** Prüfwerte für die Ratenbegrenzung und die Prüfmerkmale. */
  raten: string;
}

const MINDESTLAENGE = 32;
/** So beginnen die öffentlich bekannten Beispielwerte aus .env.example. */
const BEISPIEL = "nur-lokal";

function lies(umgebung: Record<string, string | undefined>, name: string): string {
  const wert = umgebung[name];
  if (!wert || wert.length < MINDESTLAENGE) {
    // Der Wert selbst steht nie in der Meldung.
    throw new KonfigurationsFehler(`${name} fehlt oder ist kürzer als ${MINDESTLAENGE} Zeichen.`);
  }
  return wert;
}

/**
 * Liest die drei Schlüssel. Außerhalb von "lokal" werden die Beispielwerte aus .env.example
 * abgewiesen, damit nie mit öffentlich bekannten Schlüsseln gearbeitet wird (Regel 1).
 */
export function leseSchluessel(
  umgebung: Record<string, string | undefined>,
  art: Umgebung,
): Schluessel {
  if (art !== "lokal") {
    for (const name of ["PRUEFWERT_SCHLUESSEL", "TOKEN_SCHLUESSEL", "RATEN_SCHLUESSEL"]) {
      if (umgebung[name]?.startsWith(BEISPIEL)) {
        throw new KonfigurationsFehler(`${name} ist ein Beispielwert und gilt nur lokal.`);
      }
    }
  }
  const schluessel: Schluessel = {
    pruefwert: lies(umgebung, "PRUEFWERT_SCHLUESSEL"),
    token: lies(umgebung, "TOKEN_SCHLUESSEL"),
    raten: lies(umgebung, "RATEN_SCHLUESSEL"),
  };
  if (new Set(Object.values(schluessel)).size !== 3) {
    throw new KonfigurationsFehler("PRUEFWERT_SCHLUESSEL, TOKEN_SCHLUESSEL und RATEN_SCHLUESSEL müssen verschieden sein.");
  }
  return schluessel;
}

/**
 * Schlüssel für Prüfwerte der Sitzungen und Links der Vereine (Plan 3, Abschnitt 12). Nur der
 * Vereinsbereich liest ihn, damit ein fehlender Wert die Seiten der Fans nicht lahmlegt. Er
 * durchläuft dieselben Prüfungen wie die anderen Schlüssel und muss von ihnen verschieden sein.
 */
export function leseSitzungsSchluessel(
  umgebung: Record<string, string | undefined>,
  art: Umgebung,
  andere: Schluessel,
): string {
  if (art !== "lokal" && umgebung.SITZUNG_SCHLUESSEL?.startsWith(BEISPIEL)) {
    throw new KonfigurationsFehler("SITZUNG_SCHLUESSEL ist ein Beispielwert und gilt nur lokal.");
  }
  const wert = lies(umgebung, "SITZUNG_SCHLUESSEL");
  if (Object.values(andere).includes(wert)) {
    throw new KonfigurationsFehler("SITZUNG_SCHLUESSEL muss von den anderen Schlüsseln verschieden sein.");
  }
  return wert;
}
