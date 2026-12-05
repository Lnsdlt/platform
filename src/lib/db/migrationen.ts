// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei
// direkt mit Node.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Sql } from "postgres";

/** Migrationen liegen im Format der Supabase-CLI und laufen dort später unverändert. */
export const MIGRATIONEN_ORDNER = fileURLToPath(
  new URL("../../../supabase/migrations", import.meta.url),
);

const DATEINAME = /^(\d{14})_([a-z0-9_]+)\.sql$/;

export interface Migration {
  version: string;
  name: string;
  sql: string;
}

/** Liest alle Migrationen eines Ordners, sortiert nach Version. Versteckte Dateien zählen nicht. */
export function leseMigrationen(ordner: string): Migration[] {
  const migrationen: Migration[] = [];
  const versionen = new Set<string>();

  for (const datei of readdirSync(ordner)) {
    if (datei.startsWith(".")) continue;
    const treffer = DATEINAME.exec(datei);
    if (!treffer) {
      throw new Error(
        `Migration "${datei}" hat keinen gültigen Namen. Erwartet: JJJJMMTThhmmss_name.sql`,
      );
    }
    const [, version, name] = treffer;
    if (versionen.has(version)) {
      throw new Error(`Die Version ${version} kommt in mehreren Migrationen vor.`);
    }
    versionen.add(version);
    migrationen.push({ version, name, sql: readFileSync(join(ordner, datei), "utf8") });
  }

  return migrationen.sort((a, b) => a.version.localeCompare(b.version));
}

/**
 * Wendet ausstehende Migrationen an, jede in einer eigenen Transaktion.
 * Sie laufen als die Rolle der Verbindung, lokal die nachgebaute Supabase-Rolle postgres.
 * Vermerkt werden sie in derselben Tabelle wie bei der Supabase-CLI.
 * Schlägt eine fehl, wird sie vollständig zurückgerollt und es geht nicht weiter.
 * Gibt die Versionen der angewendeten Migrationen zurück.
 */
export async function wendeMigrationenAn(sql: Sql, ordner: string): Promise<string[]> {
  const migrationen = leseMigrationen(ordner);

  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('hometurf_migrationen'))`;
    await tx.unsafe(`
      create schema if not exists supabase_migrations;
      create table if not exists supabase_migrations.schema_migrations (
        version text primary key,
        statements text[],
        name text
      );
    `);
  });

  const angewendet: string[] = [];
  for (const migration of migrationen) {
    const neu = await sql.begin(async (tx) => {
      // Sperre, damit zwei gleichzeitige Läufe eine Migration nicht doppelt anwenden.
      await tx`select pg_advisory_xact_lock(hashtext('hometurf_migrationen'))`;
      const vorhanden = await tx`
        select 1 from supabase_migrations.schema_migrations
        where version = ${migration.version}`;
      if (vorhanden.length > 0) return false;

      try {
        await tx.unsafe(migration.sql);
      } catch (fehler) {
        throw new Error(
          `Migration ${migration.version}_${migration.name} ist fehlgeschlagen: ` +
            (fehler as Error).message,
        );
      }
      await tx`
        insert into supabase_migrations.schema_migrations (version, name, statements)
        values (${migration.version}, ${migration.name}, ${[migration.sql]})`;
      return true;
    });
    if (neu) angewendet.push(migration.version);
  }
  return angewendet;
}
