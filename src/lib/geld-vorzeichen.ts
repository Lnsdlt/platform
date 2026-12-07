import { euro } from "./geld";

// Beträge mit Vorzeichen für Korrekturen, Vermerke und "offen" (Plan 4b, Abschnitte 7 und 8).
// euro() lehnt negative Beträge ab und bleibt so. Eigene Datei, damit sich die Prüfsummen der
// Fassungen von Aktionsseite und Material nicht ändern (geld.ts zählt dort mit).

/** Wie euro(), mit Minus vor negativen Beträgen, etwa -3,50 €. Plus nur mit `plus`. */
export function euroMitVorzeichen(cent: number, plus = false): string {
  if (!Number.isSafeInteger(cent)) throw new RangeError("Ein Geldbetrag muss eine ganze Zahl in Cent sein.");
  if (cent < 0) return `-${euro(-cent)}`;
  return `${plus && cent > 0 ? "+" : ""}${euro(cent)}`;
}
