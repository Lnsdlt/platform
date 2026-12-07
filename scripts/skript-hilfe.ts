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
  // Eigene Codes von intern.aktion_freischalten.
  if (code === "HTF01") return "Eine Aktion mit dieser Kennung gibt es nicht.";
  if (code === "HTF02") return "Die Aktion ist schon freigeschaltet.";
  if (code === "HTF03") return "Ohne Betrag und Obergrenze lässt sich die Aktion nicht freischalten.";
  if (code === "HTF04") return "Der Sponsor der Aktion hat sich gerade geändert. Bitte neu versuchen.";
  if (code === "HTF16") return "Die Aktion ist beendet.";
  if (code === "HTF17") return "Die Aktion hat mehr Vereine als die Höchstzahl.";
  if (code === "HTF24") return "Ohne Verein lässt sich die Aktion nicht freischalten.";
  if (code === "HTF25") return "Ohne gültige Freigabe des Sponsors lässt sich die Aktion nicht freischalten.";
  // Eigener Code von intern.betreiber_zuruecksetzen.
  if (code === "HTF05") return "Zu dieser Adresse gibt es keinen Betreiber.";
  if (code !== null) return `Fehler: ${code}`;
  return fehler instanceof Error ? fehler.message : "Fehler: unbekannt";
}
