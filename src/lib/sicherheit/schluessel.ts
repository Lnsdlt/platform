import { KonfigurationsFehler } from "@/lib/konfiguration";
import type { Umgebung } from "@/lib/umgebung";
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
