// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei
// direkt mit Node.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Sql } from "postgres";

/** Nachbau der Rolle postgres von Supabase: kein Superuser. Migrationen laufen lokal unter ihr. */
export const MIGRATIONSROLLE = "nachbau_postgres";
/** Unkritischer Beispielwert aus db/lokal/supabase-nachbau.sql, gilt nur für localhost. */
export const MIGRATIONSPASSWORT = "nachbau_postgres";

const NACHBAU_DATEI = fileURLToPath(
  new URL("../../../db/lokal/supabase-nachbau.sql", import.meta.url),
);

/**
 * Bildet lokal und in der Prüfkette nach, was Supabase in jedem Projekt
 * schon mitbringt. Läuft nie gegen Supabase selbst und gehört nicht zu den Migrationen.
 */
export async function wendeSupabaseNachbauAn(sql: Sql): Promise<void> {
  await sql.unsafe(readFileSync(NACHBAU_DATEI, "utf8"));
}
