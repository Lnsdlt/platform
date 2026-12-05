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
}
