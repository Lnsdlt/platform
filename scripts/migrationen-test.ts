// Wendet alle ausstehenden Migrationen auf Supabase Test an (Plan 5-F, erster Teil).
// Aufruf nur aus dem GitHub-Ablauf "Migrationen Test" mit APP_UMGEBUNG=test und TEST_MIGRATION_URL.
// Läuft direkt mit Node (Typen werden entfernt), deshalb relative Importe mit Endung.
import postgres from "postgres";
import { MIGRATIONEN_ORDNER, wendeMigrationenAn } from "../src/lib/db/migrationen.ts";
import { leseTestZiel } from "../src/lib/db/ziel.ts";
import { leseUmgebung } from "../src/lib/umgebung.ts";
import { fehlerMeldung } from "./skript-hilfe.ts";

const url = process.env.TEST_MIGRATION_URL;
if (!url) {
  console.error("TEST_MIGRATION_URL fehlt. In GitHub unter Settings → Secrets and variables → Actions anlegen.");
  process.exit(1);
}

let ziel;
try {
  ziel = leseTestZiel(url, leseUmgebung(process.env.APP_UMGEBUNG));
} catch (fehler) {
  console.error(fehler instanceof Error ? fehler.message : "TEST_MIGRATION_URL ist ungültig.");
  process.exit(1);
}

// Der Treiber bekommt nur die geprüften Einzelangaben, nie die Adresse selbst. Supabase verlangt TLS.
const sql = postgres({ ...ziel, ssl: "require", max: 1, onnotice: () => {} });
try {
  const [rolle] = await sql<{ rolbypassrls: boolean }[]>`
    select rolbypassrls from pg_roles where rolname = current_user`;
  if (!rolle?.rolbypassrls) {
    throw new Error("Die Rolle der Migrationen hat kein BYPASSRLS. Die Migrationen setzen das voraus (docs/umgebungen.md).");
  }
  const angewendet = await wendeMigrationenAn(sql, MIGRATIONEN_ORDNER);
  console.log(angewendet.length === 0 ? "Keine ausstehenden Migrationen." : `Angewendet: ${angewendet.join(", ")}`);
} catch (fehler) {
  // Nur Code oder eigene Meldung, nie Details der Datenbank (Regel 2).
  console.error(fehlerMeldung(fehler));
  process.exitCode = 1;
} finally {
  await sql.end();
}
