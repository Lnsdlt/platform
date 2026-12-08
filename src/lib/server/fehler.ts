// Fehler aus Datenbank und Bibliotheken können Personendaten enthalten, etwa im Detail einer
// verletzten Prüfbedingung. Ins Log kommt deshalb nur der SQLSTATE (Regel 2).

import { KonfigurationsFehler } from "@/lib/konfiguration";
import { VersandFehler } from "@/lib/mail/versand";

const SQLSTATE = /^[0-9A-Z]{5}$/;

export function fehlerCode(fehler: unknown): string {
  if (typeof fehler === "object" && fehler !== null && "code" in fehler) {
    const code = (fehler as { code: unknown }).code;
    if (typeof code === "string" && SQLSTATE.test(code)) return code;
  }
  return "unbekannt";
}

export function protokolliereFehler(ort: string, fehler: unknown): void {
  // Fehler in der Einstellung nennen nur den Namen der Variable und helfen beim Beheben.
  if (fehler instanceof KonfigurationsFehler) {
    console.error(`Fehler in ${ort}: Einstellung: ${fehler.message}`);
    return;
  }
  // Nur der Status, ohne Adresse und ohne Antwort von Brevo.
  if (fehler instanceof VersandFehler) {
    console.error(`Fehler in ${ort}: ${fehler.message}`);
    return;
  }
  console.error(`Fehler in ${ort}: ${fehlerCode(fehler)}`);
}
