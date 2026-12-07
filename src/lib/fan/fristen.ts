import type { Sql } from "postgres";
import { imFristenzugang } from "@/lib/db/vereinsvorgang";

// Fristen (Plan 4.9). Läuft auch in Produktion: Löschen nach Frist ist Pflicht und gibt nichts
// heraus. Den Zeitplan, der sie regelmäßig aufruft, gibt es erst mit dem Hosting.

export interface FristenBericht {
  /**
   * Eingefrorene Aktionen nach dem Ende der Prüffrist (Plan 4b, Abschnitt 1). Läuft als erster
   * Teil, damit pruefung im selben Lauf die Merkmale der gerade eingefrorenen Aktionen löscht
   * (pruefung trifft nur Aktionen mit Abrechnung), und vor fans, damit die Prüfansicht bis zum
   * Einfrieren die Domains zeigen kann.
   */
  abrechnung: number;
  /** Gelöschte unbestätigte Teilnahmen. */
  unbestaetigteTeilnahmen: number;
  /** Entfernte Fans ohne geltende Werbe-Einwilligung. */
  fans: number;
  /** Gelöschte Prüfwerte, geleerte Prüfmerkmale und gelöschte Nachweise nach der Prüffrist. */
  pruefung: number;
  /** Gelöschte Zähler der Ratenbegrenzung. */
  zaehler: number;
  /**
   * Vereinszugang (Plan 3, Abschnitt 8): entfernte Daten ersetzter Ansprechpersonen und
   * gelöschte abgelaufene Links und Sitzungen.
   */
  verein: number;
  /**
   * Betreiber (Plan 4a, Abschnitt 9): geleerte Mails entfernter Betreiber nach der Frist und
   * gelöschte abgelaufene oder beendete Links und Sitzungen.
   */
  betreiber: number;
  /**
   * Sponsor (Plan 4a, Abschnitt 5): Name und Mail verbrauchter, widerrufener oder abgelaufener
   * Freigabe-Anfragen und der eingetippte Name einer Freigabe nach ihrer Frist.
   */
  sponsor: number;
}

const TEILE = [
  ["abrechnung", "abrechnung"],
  ["unbestaetigteTeilnahmen", "unbestaetigt"],
  ["fans", "fans"],
  ["pruefung", "pruefung"],
  ["zaehler", "zaehler"],
  ["verein", "verein"],
  ["betreiber", "betreiber"],
  ["sponsor", "sponsor"],
] as const;

/**
 * Arbeitet alle fälligen Fristen ab, in dieser Reihenfolge und jeden Teil in einer eigenen
 * Transaktion. So hält kein Teil die Sperren eines anderen, und ein Abbruch trifft nur ihn.
 * Der Bericht enthält nur Zahlen.
 */
export async function fristenAbarbeiten(d: { sql: Sql }): Promise<FristenBericht> {
  const bericht = {} as FristenBericht;
  for (const [feld, teil] of TEILE) {
    const [{ anzahl }] = await imFristenzugang(d.sql, (tx) => tx`select intern.fristen(${teil}) as anzahl`);
    bericht[feld] = Number(anzahl);
  }
  return bericht;
}
