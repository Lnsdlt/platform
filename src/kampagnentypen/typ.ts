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
  /**
   * Eckdaten für die Freigabe durch den Sponsor (Plan 4a, Abschnitt 5): die Werte des Typs, die
   * zum Stand gehören, und die Höchstsumme über alle Vereine, fertig für die Anzeige. Die
   * Datenbank berechnet dieselben Werte für den Prüfwert in intern.stand_<typ>.
   */
  eckdaten(einstellungen: Einstellungen, hoechstzahlVereine: number): { name: string; wert: string }[];
}
