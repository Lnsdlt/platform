// Ohne Laufzeit-Importe über "@/": Die Skripte unter scripts/ laden diese Datei
// direkt mit Node.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Sql } from "postgres";

/** Nachbau der Rolle postgres von Supabase: kein Superuser. Migrationen laufen lokal unter ihr. */
export const MIGRATIONSROLLE = "nachbau_postgres";
/** Unkritischer Beispielwert aus db/lokal/supabase-nachbau.sql, gilt nur für localhost. */
export const MIGRATIONSPASSWORT = "nachbau_postgres";

/** Login-Rolle der Anwendung, angelegt von den Migrationen. */
export const APP_ROLLE = "hometurf_server";
/**
 * Passwort der Login-Rolle der Anwendung, nur lokal und in der Prüfkette.
 * Unkritischer Beispielwert. Auf Supabase setzt der Inhaber das Passwort selbst (Regel 1).
 */
export const APP_LOKALPASSWORT = "hometurf_server_lokal";

/**
 * Setzt lokal das Passwort der Login-Rolle der Anwendung, wenn die Migrationen sie schon
 * angelegt haben. Rollen gelten für den ganzen Server, deshalb nur aus einem einzigen
 * Ablauf aufrufen (globalSetup der Tests oder scripts/db-vorbereiten.ts).
 */
export async function setzeLokalesAppPasswort(sql: Sql): Promise<void> {
  await sql.unsafe(`
    do $$
    begin
      if exists (select 1 from pg_roles where rolname = '${APP_ROLLE}') then
        alter role ${APP_ROLLE} password '${APP_LOKALPASSWORT}';
      end if;
    end
    $$;`);
}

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
