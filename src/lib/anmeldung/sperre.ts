import type { Umgebung } from "@/lib/umgebung";

/**
 * Sperre für Produktion bis zur Abnahme (Bauschritt 5): kein Formular, keine Anmeldung,
 * keine Bestätigung. Aufheben kann sie nur der Inhaber mit einer Änderung im Code.
 */
export function istGesperrt(umgebung: Umgebung): boolean {
  return umgebung === "produktion";
}
