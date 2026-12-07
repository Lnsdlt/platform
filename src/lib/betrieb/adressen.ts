// Wer Betreiber ist (Plan 4a, Abschnitt 1, E9): die Adressen aus BETREIBER_ADRESSEN, durch
// Komma getrennt. Fehlt die Variable, ist sie leer oder ist ein Eintrag fehlerhaft, ist der
// Betreiberbereich aus und es läuft kein Abgleich. So löscht ein Fehler beim Deployment nie die
// TOTP-Schlüssel.

const MAX_ADRESSEN = 20;
const MAX_LAENGE = 254;

/** Grobe Form einer Adresse: eine Zeile ohne Leer- und Steuerzeichen, mit "@" nicht vorne. */
export function adresseInForm(wert: string): boolean {
  const laenge = [...wert].length;
  return laenge >= 3 && laenge <= MAX_LAENGE && wert.indexOf("@") > 0 && !/[\s\p{Cc}\p{Cf}]/u.test(wert);
}

/**
 * Liest BETREIBER_ADRESSEN. Ergebnis: die Adressen klein geschrieben, ohne Doppelte, oder null,
 * wenn der Bereich aus ist. Die Adressen selbst stehen nie in einer Meldung.
 */
export function leseBetreiberAdressen(umgebung: Record<string, string | undefined>): string[] | null {
  const roh = umgebung.BETREIBER_ADRESSEN;
  if (!roh || roh.trim() === "") return null;
  const adressen = roh.split(",").map((a) => a.trim().normalize("NFC").toLowerCase());
  if (adressen.length > MAX_ADRESSEN || adressen.some((a) => !adresseInForm(a))) return null;
  return [...new Set(adressen)];
}
