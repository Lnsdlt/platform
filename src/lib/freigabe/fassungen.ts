// Fassungen dessen, was der Sponsor freigibt (Plan 4a, Abschnitt 5): feste Texte und Aufbau der
// Aktionsseite (mit Bestätigungsseite und Bestätigungsmail) und des Materials. Beide gehören zum
// Prüfwert des Stands. Ändert sich eine der zählenden Dateien, schlägt fassungen.test.ts fehl,
// bis die Fassung steigt. Eine neue Fassung wirkt sofort auf laufende Aktionen: Der Pull Request
// muss das ausdrücklich nennen [P3].
// Ohne Importe: Das Skript aktion:freischalten lädt diese Datei direkt mit Node.

export const AKTIONSSEITE_FASSUNG = 10;
export const MATERIAL_FASSUNG = 7;
