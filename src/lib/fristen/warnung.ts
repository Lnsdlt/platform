// Warnung zum letzten Lauf der Fristen (Plan 4a, Abschnitt 8). Ohne Importe, damit auch Texte
// der Oberfläche die Schwelle nutzen können.

/**
 * Ab so vielen Stunden ohne Lauf warnt die Startseite des Betreibers. Ein Tag plus Spielraum,
 * weil Vercel im Hobby-Tarif nur ungefähr in der angegebenen Stunde aufruft. Ein technischer
 * Schwellenwert des Betriebs, kein Produktwert einer Aktion.
 */
export const FRISTEN_WARNUNG_STUNDEN = 26;

/** Ob die Startseite warnen soll: kein Lauf oder der letzte länger als die Schwelle her. */
export function fristenWarnung(letzter: Date | null, jetzt: Date): boolean {
  return letzter === null || jetzt.getTime() - letzter.getTime() > FRISTEN_WARNUNG_STUNDEN * 3600_000;
}
