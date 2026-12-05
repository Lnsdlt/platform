import postgres, { type Sql } from "postgres";
import { MIGRATIONEN_ORDNER, wendeMigrationenAn } from "@/lib/db/migrationen";
import {
  APP_LOKALPASSWORT,
  APP_ROLLE,
  MIGRATIONSPASSWORT,
  MIGRATIONSROLLE,
  wendeSupabaseNachbauAn,
} from "@/lib/db/supabase-nachbau";
import { STANDARD_ADMIN_URL, testdatenbankName } from "@/lib/db/test-vorbereitung";
import { leseLokalesZiel, type LokalesZiel } from "@/lib/db/ziel";
import { leseUmgebung } from "@/lib/umgebung";

export interface Testdatenbank {
  name: string;
  ziel: LokalesZiel;
  /** Verbindung als Superuser, für Aufbau und Nachsehen in Tests. */
  sql: Sql;
  /** Verbindung als nachgebaute Supabase-Rolle postgres, wie die Supabase-CLI bei Migrationen. */
  migrationsSql: Sql;
  /** Verbindung als Login-Rolle der Anwendung (hometurf_server), wie später auf Vercel. */
  appSql: Sql;
  entfernen(): Promise<void>;
}

interface Optionen {
  /** Verwaltungszugang zum lokalen Postgres. Standard: TEST_DATABASE_URL. */
  adminUrl?: string;
  /** Nur den Supabase-Nachbau anwenden, keine Migrationen. */
  ohneMigrationen?: boolean;
}

/**
 * Legt eine frische, eigene Datenbank für einen Test an, mit Supabase-Nachbau
 * und allen Migrationen. So stören sich parallel laufende Tests nicht.
 * Verbindet nur mit localhost und nie in Produktion (Regel 8).
 */
export async function erzeugeTestdatenbank(optionen: Optionen = {}): Promise<Testdatenbank> {
  const admin = leseLokalesZiel(
    optionen.adminUrl ?? process.env.TEST_DATABASE_URL ?? STANDARD_ADMIN_URL,
    leseUmgebung(process.env.APP_UMGEBUNG),
  );

  const name = testdatenbankName();
  await mitAdmin(admin, (a) => a.unsafe(`create database ${name}`));

  const ziel: LokalesZiel = { ...admin, database: name };

  // Der Nachbau läuft über eine eigene, danach geschlossene Verbindung. Er setzt den
  // Suchpfad der Datenbank, und das gilt nur für Verbindungen, die danach entstehen.
  try {
    await mitAdmin(ziel, (a) => wendeSupabaseNachbauAn(a));
  } catch (fehler) {
    await mitAdmin(admin, (a) => a.unsafe(`drop database if exists ${name} with (force)`));
    throw fehler;
  }

  const sql = postgres({ ...ziel, max: 4, onnotice: () => {} });
  const migrationsSql = postgres({
    ...ziel,
    user: MIGRATIONSROLLE,
    password: MIGRATIONSPASSWORT,
    max: 4,
    onnotice: () => {},
  });
  const appSql = postgres({
    ...ziel,
    user: APP_ROLLE,
    password: APP_LOKALPASSWORT,
    max: 4,
    onnotice: () => {},
  });
  const entfernen = async () => {
    await appSql.end();
    await migrationsSql.end();
    await sql.end();
    await mitAdmin(admin, (a) => a.unsafe(`drop database if exists ${name} with (force)`));
  };

  try {
    if (!optionen.ohneMigrationen) {
      await wendeMigrationenAn(migrationsSql, MIGRATIONEN_ORDNER);
    }
  } catch (fehler) {
    await entfernen();
    throw fehler;
  }

  return { name, ziel, sql, migrationsSql, appSql, entfernen };
}

async function mitAdmin<T>(ziel: LokalesZiel, arbeit: (admin: Sql) => Promise<T>): Promise<T> {
  const admin = postgres({ ...ziel, max: 1, onnotice: () => {} });
  try {
    return await arbeit(admin);
  } finally {
    await admin.end();
  }
}
