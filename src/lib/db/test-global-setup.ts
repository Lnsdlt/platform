import { setzeLokalesAppPasswort } from "@/lib/db/supabase-nachbau";
import { raeumeAlteTestdatenbankenAuf, testAdminZiel } from "@/lib/db/test-vorbereitung";
import { erzeugeTestdatenbank } from "@/lib/db/testdatenbank";

/**
 * Vitest globalSetup: läuft einmal vor allen Tests.
 * Räumt alte Testdatenbanken auf und legt über eine Probedatenbank die Rollen aus den
 * Migrationen an. Das lokale Passwort der Anwendung wird hier einmal gesetzt, weil Rollen
 * für den ganzen Server gelten und gleichzeitige Änderungen sich stören würden.
 */
export default async function setup(): Promise<void> {
  await raeumeAlteTestdatenbankenAuf(testAdminZiel());
  const probe = await erzeugeTestdatenbank();
  try {
    await setzeLokalesAppPasswort(probe.sql);
  } finally {
    await probe.entfernen();
  }
}
