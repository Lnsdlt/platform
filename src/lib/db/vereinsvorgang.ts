import type { Sql, TransactionSql } from "postgres";

/** Rolle, in die jeder Vorgang der Anwendung wechselt. Was sie sieht, regelt RLS. */
export const VORGANGSROLLE = "fan_vorgang";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Führt Arbeit in einer Transaktion für genau einen Verein aus (Mandantentrennung, Regel 4).
 * Die Transaktion wechselt in die Rolle fan_vorgang und setzt den Verein, den die Regeln
 * der Datenbank prüfen. Beides gilt nur bis zum Ende der Transaktion.
 *
 * Den Verein bestimmt immer der Server, etwa aus der Kennung der aufgerufenen Seite,
 * nie eine Eingabe des Fans.
 */
export async function imVereinsvorgang<T>(
  sql: Sql,
  vereinId: string,
  arbeit: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  if (!UUID.test(vereinId)) {
    throw new Error("Ungültige Kennung des Vereins.");
  }
  const ergebnis = await sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${VORGANGSROLLE}`);
    await tx`select set_config('app.verein_id', ${vereinId}, true)`;
    return arbeit(tx);
  });
  return ergebnis as T;
}

/**
 * Führt Arbeit in der Rolle fan_vorgang aus, ohne Verein. Nur für die Funktionen, die erst
 * den Verein ermitteln (Aktionsseite, Link aus einer Mail) oder für den ganzen Betrieb
 * gelten (Ratenbegrenzung). Was Daten eines Vereins betrifft, läuft in imVereinsvorgang.
 */
export async function imVorgang<T>(sql: Sql, arbeit: (tx: TransactionSql) => Promise<T>): Promise<T> {
  const ergebnis = await sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${VORGANGSROLLE}`);
    return arbeit(tx);
  });
  return ergebnis as T;
}

/** Rolle des Zugangs der Vereine (Bauschritt 3). Sie hat kein Recht an Tabellen. */
export const ZUGANGSROLLE = "verein_zugang";

/**
 * Führt Arbeit für den Zugang eines Vereins in einer Transaktion in der Rolle verein_zugang
 * aus. Diese Rolle liest keine Tabelle, auch keine Fan-Daten (Regel 7, V6). Alles läuft über
 * Funktionen in intern, die den Verein selbst aus dem Prüfwert der Sitzung ermitteln. Einen
 * Verein setzt dieser Helfer deshalb nicht.
 */
export async function imVereinszugang<T>(
  sql: Sql,
  arbeit: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  const ergebnis = await sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${ZUGANGSROLLE}`);
    return arbeit(tx);
  });
  return ergebnis as T;
}
