import postgres from "postgres";
import { pruefeLokalesZiel } from "@/lib/db/ziel";
import { leseUmgebung } from "@/lib/umgebung";

const STANDARD_ADMIN_URL = "postgres://postgres:postgres@localhost:54322/postgres";

/**
 * Läuft einmal vor allen Tests (Vitest globalSetup). Entfernt Testdatenbanken,
 * die ein abgebrochener Lauf hinterlassen hat. Datenbanken mit offenen
 * Verbindungen, etwa eines gleichzeitigen Laufs, bleiben unberührt.
 */
export default async function setup(): Promise<void> {
  const adminUrl = process.env.TEST_DATABASE_URL ?? STANDARD_ADMIN_URL;
  pruefeLokalesZiel(adminUrl, leseUmgebung(process.env.APP_UMGEBUNG));

  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    const alte = await admin`
      select datname from pg_database where datname ~ '^hometurf_test_[0-9a-f]{12}$'`;
    for (const { datname } of alte) {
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
