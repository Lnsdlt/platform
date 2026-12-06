import type { Tonlage } from "@/lib/material/texte";
import type { KiAnbieter, KiEingabe } from "./schnittstelle";

// Ersatz für die KI, nur lokal und in Tests (Plan 3, Abschnitt 6). Liefert feste Antworten ohne
// Aufruf nach außen. Sie bestehen die Prüfung wie ein guter Vorschlag der echten KI.

export const ERSATZ_MODELL = "ersatz";

const GELD_JE_TEILNAHME = ["verein", "sponsor", "zeitraum", "link", "betrag", "obergrenze"];

const TEXTE: Record<Tonlage, string> = {
  locker:
    "Gemeinsam für {verein}: {sponsor} legt für jede bestätigte Teilnahme {betrag} in unsere Vereinskasse, insgesamt bis zu {obergrenze}. Mitmachen lohnt sich im Zeitraum {zeitraum}. Hier geht es los: {link}",
  sachlich:
    "{sponsor} fördert {verein} mit {betrag} je bestätigter Teilnahme, höchstens {obergrenze}. Die Aktion läuft im Zeitraum {zeitraum}. Teilnahme unter {link}",
};

function gleicheMenge(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

export const ersatzAnbieter: KiAnbieter = {
  modell: ERSATZ_MODELL,
  async textvorschlagen(eingabe: KiEingabe): Promise<string> {
    if (gleicheMenge(eingabe.platzhalter, GELD_JE_TEILNAHME)) return TEXTE[eingabe.tonlage];
    // Andere Kampagnentypen: ein schlichter Rahmen mit allen Platzhaltern.
    return `Mach mit: ${eingabe.platzhalter.map((p) => `{${p}}`).join(" – ")}`;
  },
};
