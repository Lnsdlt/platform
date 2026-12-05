// Richtet die lokale Entwicklungsdatenbank ein: Supabase-Nachbau und alle Migrationen.
// Aufruf: npm run db:vorbereiten
// Läuft direkt mit Node (Typen werden entfernt), deshalb relative Importe mit Endung.
import postgres from "postgres";
import { MIGRATIONEN_ORDNER, wendeMigrationenAn } from "../src/lib/db/migrationen.ts";
import { MIGRATIONSROLLE, wendeSupabaseNachbauAn } from "../src/lib/db/supabase-nachbau.ts";
import { pruefeLokalesZiel } from "../src/lib/db/ziel.ts";
import { leseUmgebung } from "../src/lib/umgebung.ts";

const DATENBANK = "hometurf";

const adminUrl = process.env.TEST_DATABASE_URL;
if (!adminUrl) {
  console.error("TEST_DATABASE_URL fehlt. Vorlage: .env.example, Werte in .env.local.");
  process.exit(1);
}
pruefeLokalesZiel(adminUrl, leseUmgebung(process.env.APP_UMGEBUNG));

const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
try {
  const vorhanden = await admin`select 1 from pg_database where datname = ${DATENBANK}`;
  if (vorhanden.length === 0) {
    await admin.unsafe(`create database ${DATENBANK}`);
    console.log(`Datenbank "${DATENBANK}" angelegt.`);
  }
} finally {
  await admin.end();
}

const adresse = new URL(adminUrl);
adresse.pathname = `/${DATENBANK}`;
const sql = postgres(adresse.toString(), { max: 1, onnotice: () => {} });
try {
  await wendeSupabaseNachbauAn(sql);
  const angewendet = await wendeMigrationenAn(sql, MIGRATIONEN_ORDNER, {
    rolle: MIGRATIONSROLLE,
  });
  console.log(
    angewendet.length === 0
      ? "Keine ausstehenden Migrationen."
      : `Angewendet: ${angewendet.join(", ")}`,
  );
} finally {
  await sql.end();
}
