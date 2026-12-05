// Gemeinsames der Vereinsskripte. Läuft direkt mit Node, ohne Laufzeit-Importe über "@/".

const STANDARD_DATENBANK = "hometurf";

/** Datenbank des Skripts: die Entwicklungsdatenbank, in Tests eine eigene. */
export function skriptDatenbank(name: string | undefined): string {
  const datenbank = name ?? STANDARD_DATENBANK;
  if (!/^[a-z0-9_]+$/.test(datenbank)) throw new Error("Der Name der Datenbank ist ungültig.");
  return datenbank;
}

/**
 * Meldung für die Konsole. Fehler der Datenbank können Personendaten im Detail tragen, deshalb
 * nur ihr Code (Regel 2). Eigene Fehler und Fehler der Einstellung nennen keine Werte.
 */
export function fehlerMeldung(fehler: unknown): string {
  const code = typeof fehler === "object" && fehler !== null && "code" in fehler ? String(fehler.code) : null;
  if (code === "23505") return "Diese Adresse ist schon bei einer aktiven Ansprechperson eingetragen (P6).";
  if (code === "P0002") return "Die Ansprechperson ist nicht aktiv.";
  if (code !== null) return `Fehler: ${code}`;
  return fehler instanceof Error ? fehler.message : "Fehler: unbekannt";
}
