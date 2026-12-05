// Richtet die lokale Entwicklungsdatenbank ein: Supabase-Nachbau und alle Migrationen.
// Aufruf: npm run db:vorbereiten
// Läuft direkt mit Node (Typen werden entfernt), deshalb relative Importe mit Endung.
import postgres from "postgres";
import { MIGRATIONEN_ORDNER, wendeMigrationenAn } from "../src/lib/db/migrationen.ts";
import {
  MIGRATIONSPASSWORT,
  MIGRATIONSROLLE,
  setzeLokalesAppPasswort,
  wendeSupabaseNachbauAn,
} from "../src/lib/db/supabase-nachbau.ts";
import { leseLokalesZiel } from "../src/lib/db/ziel.ts";
import { leseUmgebung } from "../src/lib/umgebung.ts";

const DATENBANK = "hometurf";

const adminUrl = process.env.TEST_DATABASE_URL;
if (!adminUrl) {
  console.error("TEST_DATABASE_URL fehlt. Vorlage: .env.example, Werte in .env.local.");
  process.exit(1);
}
const ziel = leseLokalesZiel(adminUrl, leseUmgebung(process.env.APP_UMGEBUNG));

// Der Treiber bekommt nur die geprüften Einzelangaben, nie die Adresse selbst.
const admin = postgres({ ...ziel, max: 1, onnotice: () => {} });
try {
  const vorhanden = await admin`select 1 from pg_database where datname = ${DATENBANK}`;
  if (vorhanden.length === 0) {
    await admin.unsafe(`create database ${DATENBANK}`);
    console.log(`Datenbank "${DATENBANK}" angelegt.`);
  }
} finally {
  await admin.end();
}

const sql = postgres({ ...ziel, database: DATENBANK, max: 1, onnotice: () => {} });
try {
  await wendeSupabaseNachbauAn(sql);
} finally {
  await sql.end();
}

// Migrationen laufen wie bei der Supabase-CLI als Rolle postgres, hier nachgebaut.
const migrationsSql = postgres({
  ...ziel,
  database: DATENBANK,
  user: MIGRATIONSROLLE,
  password: MIGRATIONSPASSWORT,
  max: 1,
  onnotice: () => {},
});
try {
  const angewendet = await wendeMigrationenAn(migrationsSql, MIGRATIONEN_ORDNER);
  console.log(
    angewendet.length === 0
      ? "Keine ausstehenden Migrationen."
      : `Angewendet: ${angewendet.join(", ")}`,
  );
} finally {
  await migrationsSql.end();
}

// Die Login-Rolle der Anwendung legen die Migrationen ohne Passwort an. Lokal bekommt
// sie den unkritischen Beispielwert, auf Supabase setzt ihn der Inhaber selbst.
const passwortSql = postgres({ ...ziel, database: DATENBANK, max: 1, onnotice: () => {} });
try {
  await setzeLokalesAppPasswort(passwortSql);
} finally {
  await passwortSql.end();
}
