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

function lies(umgebung: Record<string, string | undefined>, name: string): string {
  const wert = umgebung[name];
  if (!wert || wert.length < MINDESTLAENGE) {
    // Der Wert selbst steht nie in der Meldung.
    throw new Error(`${name} fehlt oder ist kürzer als ${MINDESTLAENGE} Zeichen.`);
  }
  return wert;
}

export function leseSchluessel(umgebung: Record<string, string | undefined>): Schluessel {
  const schluessel: Schluessel = {
    pruefwert: lies(umgebung, "PRUEFWERT_SCHLUESSEL"),
    token: lies(umgebung, "TOKEN_SCHLUESSEL"),
    raten: lies(umgebung, "RATEN_SCHLUESSEL"),
  };
  if (new Set(Object.values(schluessel)).size !== 3) {
    throw new Error("PRUEFWERT_SCHLUESSEL, TOKEN_SCHLUESSEL und RATEN_SCHLUESSEL müssen verschieden sein.");
  }
  return schluessel;
}
