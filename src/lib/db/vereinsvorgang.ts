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

/** Rolle des Betreiberbereichs (Bauschritt 4a). Sie hat kein Recht an Tabellen. */
export const BETREIBERROLLE = "betreiber_zugang";

/** Rolle der Freigabeseite des Sponsors (Bauschritt 4a). Sie hat kein Recht an Tabellen. */
export const SPONSORROLLE = "sponsor_zugang";

/** Rolle des Fristenlaufs (Bauschritt 4a). Sie hat kein Recht an Tabellen. */
export const FRISTENROLLE = "fristen_zugang";

/** Die Rollen ohne Recht an Tabellen, die nur einzeln freigegebene Funktionen in intern ausführen. */
export type Zugangsrolle = typeof ZUGANGSROLLE | typeof BETREIBERROLLE | typeof SPONSORROLLE | typeof FRISTENROLLE;

/**
 * Führt Arbeit in einer Transaktion in einer der Zugangsrollen aus. Nur feste Konstanten, nie
 * eine Eingabe. Die Rolle gilt bis zum Ende der Transaktion.
 */
export async function imZugang<T>(
  sql: Sql,
  rolle: Zugangsrolle,
  arbeit: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  const ergebnis = await sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${rolle}`);
    return arbeit(tx);
  });
  return ergebnis as T;
}

/**
 * Führt Arbeit für den Zugang eines Vereins in einer Transaktion in der Rolle verein_zugang
 * aus. Diese Rolle liest keine Tabelle, auch keine Fan-Daten (Regel 7, V6). Alles läuft über
 * Funktionen in intern, die den Verein selbst aus dem Prüfwert der Sitzung ermitteln. Einen
 * Verein setzt dieser Helfer deshalb nicht.
 */
export function imVereinszugang<T>(sql: Sql, arbeit: (tx: TransactionSql) => Promise<T>): Promise<T> {
  return imZugang(sql, ZUGANGSROLLE, arbeit);
}

/**
 * Führt Arbeit für den Betreiberbereich in der Rolle betreiber_zugang aus. Wie verein_zugang
 * liest sie keine Tabelle. Sitzung und zweiten Faktor prüfen die Funktionen selbst (ab A2).
 */
export function imBetreiberzugang<T>(sql: Sql, arbeit: (tx: TransactionSql) => Promise<T>): Promise<T> {
  return imZugang(sql, BETREIBERROLLE, arbeit);
}

/**
 * Führt Arbeit des Fristenlaufs in der Rolle fristen_zugang aus. Die Rolle darf nur die Fristen
 * ausführen (ab A2 auch den Abgleich der Betreiber), sonst nichts.
 */
export function imFristenzugang<T>(sql: Sql, arbeit: (tx: TransactionSql) => Promise<T>): Promise<T> {
  return imZugang(sql, FRISTENROLLE, arbeit);
}
