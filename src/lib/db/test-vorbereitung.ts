import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { leseLokalesZiel, type LokalesZiel } from "@/lib/db/ziel";
import { leseUmgebung } from "@/lib/umgebung";

/** Lokaler Postgres aus docker-compose.yml. Unkritischer Beispielwert, nur für localhost. */
export const STANDARD_ADMIN_URL = "postgres://postgres:postgres@localhost:54322/postgres";

const NAME = /^hometurf_test_(\d{10})_[0-9a-f]{12}$/;
const MINDESTALTER_SEKUNDEN = 60 * 60;

/** Verwaltungszugang für Tests, geprüft gegen die Sperre aus Regel 8. */
export function testAdminZiel(): LokalesZiel {
  return leseLokalesZiel(
    process.env.TEST_DATABASE_URL ?? STANDARD_ADMIN_URL,
    leseUmgebung(process.env.APP_UMGEBUNG),
  );
}

/** Name einer Testdatenbank: Zeitpunkt des Anlegens in Sekunden und Zufall. */
export function testdatenbankName(zeitpunkt: Date = new Date()): string {
  const sekunden = Math.floor(zeitpunkt.getTime() / 1000);
  return `hometurf_test_${sekunden}_${randomBytes(6).toString("hex")}`;
}

/**
 * Entfernt Testdatenbanken, die ein abgebrochener Lauf hinterlassen hat. Nur solche,
 * die älter als eine Stunde sind und keine offene Verbindung haben. Datenbanken
 * eines gleichzeitig laufenden Testlaufs bleiben so unberührt.
 */
export async function raeumeAlteTestdatenbankenAuf(ziel: LokalesZiel): Promise<void> {
  const grenze = Math.floor(Date.now() / 1000) - MINDESTALTER_SEKUNDEN;
  const admin = postgres({ ...ziel, max: 1, onnotice: () => {} });
  try {
    const alle = await admin`select datname from pg_database where datname like 'hometurf_test_%'`;
    for (const { datname } of alle) {
      const treffer = NAME.exec(datname);
      if (!treffer || Number(treffer[1]) > grenze) continue;
      try {
        await admin.unsafe(`drop database ${datname}`);
      } catch {
        // noch in Benutzung
      }
    }
  } finally {
    await admin.end();
  }
}

/** Vitest globalSetup: läuft einmal vor allen Tests. */
export default async function setup(): Promise<void> {
  await raeumeAlteTestdatenbankenAuf(testAdminZiel());
}
