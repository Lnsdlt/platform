/**
 * Feste Schnittstelle eines Kampagnentyps. Ein Typ prüft die Einstellungen einer Aktion und
 * berechnet den Stand eines Vereins immer aus der Zahl seiner bestätigten Teilnahmen (Regel 10).
 * Welche Teilnahmen zählen (bestätigt, im Zeitraum plus Nachfrist), entscheidet die Abfrage,
 * nicht der Typ.
 */
export interface Kampagnentyp<Einstellungen, Stand> {
  /** Name wie in der Spalte aktion.kampagnentyp. */
  readonly name: string;
  /** Prüft die Einstellungen aus der Datenbank. Wirft KonfigurationsFehler, ohne Standardwerte. */
  einstellungenPruefen(roh: unknown): Einstellungen;
  /** Stand für einen Verein aus der Zahl seiner zählenden Teilnahmen. */
  stand(einstellungen: Einstellungen, teilnahmen: number): Stand;
  /** Namen der Platzhalter, die der Typ für Texte im Materialpaket liefert, etwa betrag. */
  readonly platzhalterNamen: readonly string[];
  /** Werte dieser Platzhalter, fertig für die Anzeige. Beträge erst hier von Cent in Euro (Regel 14). */
  platzhalter(einstellungen: Einstellungen): Record<string, string>;
}
