import postgres, { type Sql } from "postgres";
import type { Abhaengigkeiten } from "@/lib/anmeldung/anmelden";
import { pruefeBasisUrl } from "@/lib/mail/bestaetigungsmail";
import { mailVersandFuer, type MailVersand } from "@/lib/mail/versand";
import { leseSchluessel } from "@/lib/sicherheit/schluessel";
import { leseUmgebung } from "@/lib/umgebung";

// Nur auf dem Server. Liest die Einstellungen aus der Umgebung (.env.local lokal, Vercel sonst).

let verbindung: Sql | undefined;

function datenbank(url: string): Sql {
  // prepare: false für den Transaktions-Pooler von Supabase. Angemeldet wird als
  // hometurf_server, nie als postgres oder service_role.
  verbindung ??= postgres(url, { prepare: false, max: 5, onnotice: () => {} });
  return verbindung;
}

export interface ServerAbhaengigkeiten extends Abhaengigkeiten {
  versand: MailVersand;
}

/**
 * Abhängigkeiten der Fan-Vorgänge, oder null, wenn die Datenbank noch nicht eingerichtet ist.
 * Dann zeigen die Seiten einen Hinweis statt eines Fehlers.
 */
export function serverAbhaengigkeiten(): ServerAbhaengigkeiten | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  const umgebung = leseUmgebung(process.env.APP_UMGEBUNG);
  return {
    sql: datenbank(url),
    schluessel: leseSchluessel(process.env),
    umgebung,
    basisUrl: pruefeBasisUrl(process.env.APP_BASIS_URL ?? ""),
    versand: mailVersandFuer(process.env.MAIL_VERSAND, umgebung),
  };
}
