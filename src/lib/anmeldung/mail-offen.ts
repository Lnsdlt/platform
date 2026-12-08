import type { Sql } from "postgres";
import { imVorgang } from "@/lib/db/vereinsvorgang";
import type { Mail, MailVersand } from "@/lib/mail/versand";

// Bestätigungsmail mit Eintrag "Mail offen" (Plan Bauschritt 5, 5-D2). Die Anmeldung legt den
// Eintrag in ihrer Transaktion an. Erst nach dem Versand wird er erledigt. Bricht die Funktion
// vorher ab oder scheitert der Versand, bleibt er offen, und der Betreiber holt ihn nach.

export async function bestaetigungsmailVersenden(
  d: { sql: Sql; versand: MailVersand },
  mail: Mail,
  kennung: string,
): Promise<void> {
  await d.versand.senden(mail);
  await imVorgang(d.sql, (tx) => tx`select intern.mail_versendet(${kennung})`);
}
