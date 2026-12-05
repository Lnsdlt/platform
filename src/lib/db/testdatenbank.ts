import { randomBytes } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { MIGRATIONEN_ORDNER, wendeMigrationenAn } from "@/lib/db/migrationen";
import { MIGRATIONSROLLE, wendeSupabaseNachbauAn } from "@/lib/db/supabase-nachbau";
import { pruefeLokalesZiel } from "@/lib/db/ziel";
import { leseUmgebung } from "@/lib/umgebung";

/** Lokaler Postgres aus docker-compose.yml. Unkritischer Beispielwert, nur für localhost. */
const STANDARD_ADMIN_URL = "postgres://postgres:postgres@localhost:54322/postgres";

export interface Testdatenbank {
  name: string;
  url: string;
  sql: Sql;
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
  const adminUrl = optionen.adminUrl ?? process.env.TEST_DATABASE_URL ?? STANDARD_ADMIN_URL;
  pruefeLokalesZiel(adminUrl, leseUmgebung(process.env.APP_UMGEBUNG));

  const name = `hometurf_test_${randomBytes(6).toString("hex")}`;
  await mitAdmin(adminUrl, (admin) => admin.unsafe(`create database ${name}`));

  const adresse = new URL(adminUrl);
  adresse.pathname = `/${name}`;
  const url = adresse.toString();
  const sql = postgres(url, { max: 4, onnotice: () => {} });

  try {
    await wendeSupabaseNachbauAn(sql);
    if (!optionen.ohneMigrationen) {
      await wendeMigrationenAn(sql, MIGRATIONEN_ORDNER, { rolle: MIGRATIONSROLLE });
    }
  } catch (fehler) {
    await sql.end();
    await mitAdmin(adminUrl, (admin) => admin.unsafe(`drop database if exists ${name} with (force)`));
    throw fehler;
  }

  return {
    name,
    url,
    sql,
    async entfernen() {
      await sql.end();
      await mitAdmin(adminUrl, (admin) =>
        admin.unsafe(`drop database if exists ${name} with (force)`),
      );
    },
  };
}

async function mitAdmin<T>(adminUrl: string, arbeit: (admin: Sql) => Promise<T>): Promise<T> {
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    return await arbeit(admin);
  } finally {
    await admin.end();
  }
}
