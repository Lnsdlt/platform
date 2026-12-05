import type { BestaetigungsErgebnis } from "@/lib/anmeldung/bestaetigen";

/** Texte nach dem Klick. Gleich für "bestätigt" und "schon dabei", damit nichts verraten wird. */
export const ERGEBNIS_TEXT: Record<BestaetigungsErgebnis, string> = {
  bestaetigt: "Danke! Deine Adresse ist für diese Aktion bestätigt.",
  schon_dabei: "Danke! Deine Adresse ist für diese Aktion bestätigt.",
  abgelaufen: "Dieser Link ist abgelaufen. Melde dich bitte noch einmal auf der Aktionsseite an.",
  ungueltig: "Dieser Link ist ungültig.",
  gesperrt: "Anmeldungen sind hier noch nicht möglich.",
};
