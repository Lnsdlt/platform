import { ZURUECKGEZOGEN_TEXT } from "@/app/aktion/[kennung]/texte";
import type { BestaetigungsErgebnis } from "@/lib/anmeldung/bestaetigen";

/** Texte nach dem Klick. Gleich für "bestätigt" und "schon dabei", damit nichts verraten wird. */
export const ERGEBNIS_TEXT: Record<BestaetigungsErgebnis, string> = {
  bestaetigt: "Danke! Deine Adresse ist für diese Aktion bestätigt.",
  schon_dabei: "Danke! Deine Adresse ist für diese Aktion bestätigt.",
  abgelaufen:
    "Dieser Link ist abgelaufen. Nimm den Link aus deiner neuesten Mail oder melde dich noch einmal auf der Aktionsseite an.",
  ungueltig: "Dieser Link ist ungültig.",
  // Ohne Stand, ohne Teilen-Knopf, ohne Hinweis auf eine Einwilligung (Plan 4a, P4).
  zurueckgezogen: ZURUECKGEZOGEN_TEXT,
  gesperrt: "Anmeldungen sind hier noch nicht möglich.",
  fehler: "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.",
};

/**
 * Was die Server Action dem Browser zurückgibt. "schon_dabei" wird zu "bestaetigt", damit auch
 * die Antwort selbst nicht verrät, dass die Adresse schon bei einem anderen Verein zählt.
 */
export function fuerBrowser(ergebnis: BestaetigungsErgebnis): BestaetigungsErgebnis {
  return ergebnis === "schon_dabei" ? "bestaetigt" : ergebnis;
}
