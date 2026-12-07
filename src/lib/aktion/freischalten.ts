// Ohne Laufzeit-Importe über "@/": Das Skript aktion:freischalten lädt diese Datei direkt mit Node.
import type { Sql } from "postgres";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "../freigabe/fassungen.ts";
import { benachrichtigungsMail, type ZuVersenden } from "../mail/benachrichtigungsmail.ts";
import type { Mail } from "../mail/versand.ts";
import { UUID } from "../verein/einladen.ts";

// Freischalten einer Aktion über das lokale Skript (Plan 3, Abschnitt 3; Plan 4a, Abschnitt 5).
// Die Datenbank verlangt eine gültige Freigabe des Sponsors und legt die Benachrichtigungen
// "start" und "uebernommen" an. Verschickt werden sie danach wie im Betreiberbereich, hier über
// die inneren Funktionen mit dem Verwaltungszugang, nur lokal.

/** Was auf die Konsole darf: nur Kennungen. */
export interface Freischaltung {
  aktionId: string;
  uebernommen: string[];
  start: string[];
}

export async function freischalteAktion(sql: Sql, aktionId: string): Promise<Freischaltung> {
  if (!UUID.test(aktionId)) throw new Error("Die Kennung der Aktion ist keine UUID.");
  const [{ x }] = await sql`
    select intern.aktion_freischalten(${aktionId}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) as x`;
  const e = x as { uebernommen: { aktion_je_verein_id: string }[]; start: string[] };
  return { aktionId, uebernommen: e.uebernommen.map((u) => u.aktion_je_verein_id), start: e.start };
}

/**
 * Verschickt alle offenen Benachrichtigungen mit `senden` und markiert jede erfolgreiche Mail.
 * Eine gescheiterte bleibt offen. Nur für das lokale Skript und Tests.
 */
export async function benachrichtigungenVersendenLokal(
  sql: Sql,
  basisUrl: string,
  senden: (m: Mail) => Promise<void>,
): Promise<{ versendet: number; gescheitert: number }> {
  const [{ x }] = await sql`select intern.benachrichtigungen_offen() as x`;
  let versendet = 0;
  let gescheitert = 0;
  for (const b of x as ZuVersenden[]) {
    try {
      await senden(benachrichtigungsMail(basisUrl, b));
    } catch {
      gescheitert++;
      continue;
    }
    await sql`select intern.benachrichtigung_versendet(${b.id})`;
    versendet++;
  }
  return { versendet, gescheitert };
}
