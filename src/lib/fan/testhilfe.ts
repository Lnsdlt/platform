import type { Abhaengigkeiten } from "@/lib/anmeldung/anmelden";
import { anmelden, type AnmeldeEingabe } from "@/lib/anmeldung/anmelden";
import { bestaetige } from "@/lib/anmeldung/bestaetigen";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeVereinAn,
  type AktionsEinstellungen,
  type Texte,
} from "@/lib/db/testdaten";
import type { Testdatenbank } from "@/lib/db/testdatenbank";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";

// Gemeinsame Helfer für die Tests von Abschnitt E. Nur erfundene Daten (Regel 2).

export const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
export const BASIS = "http://localhost:3000";

export function abh(db: Testdatenbank, umgebung: Umgebung = "lokal"): Abhaengigkeiten {
  return { sql: db.appSql, schluessel: S, umgebung, basisUrl: BASIS };
}

let nummer = 0;
export function naechste(): number {
  return ++nummer;
}

export interface Seite {
  aktion: string;
  verein: string;
  av: string;
  kennung: string;
}

export async function seite(
  db: Testdatenbank,
  basis: { sponsor: string; texte: Texte },
  einstellungen: Partial<AktionsEinstellungen> = {},
  aktionId?: string,
  vereinId?: string,
): Promise<Seite> {
  const aktion =
    aktionId ?? (await legeAktionAn(db.sql, { sponsorId: basis.sponsor, texte: basis.texte, ...einstellungen }));
  const verein = vereinId ?? (await legeVereinAn(db.sql, `TSV Beispiel ${naechste()}`));
  const av = await legeAktionJeVereinAn(db.sql, aktion, verein);
  const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${av}`;
  return { aktion, verein, av, kennung: kennung as string };
}

export function eingabe(kennung: string, mehr: Partial<AnmeldeEingabe> = {}): AnmeldeEingabe {
  const n = naechste();
  return {
    kennung,
    vorname: "Erika",
    nachname: "Beispiel",
    email: `fan-${n}@beispiel.invalid`,
    werbung: false,
    alter: false,
    falle: "",
    marke: formularMarke(S, kennung, new Date(Date.now() - 10_000)),
    ip: `203.0.${n % 250}.${(n >> 8) % 250}`,
    ...mehr,
  };
}

export function tokenAus(text: string, pfad: string): string {
  const treffer = new RegExp(`${BASIS}/${pfad}/([A-Za-z0-9_-]+)`).exec(text);
  if (!treffer) throw new Error(`Kein Link ${pfad} in der Mail`);
  return treffer[1];
}

export interface Angemeldet {
  bestaetigen: string;
  abmelden: string;
  loeschen: string;
}

/** Meldet über die Anwendung an und bestätigt auf Wunsch. Gibt die Links aus der Mail zurück. */
export async function melde(
  db: Testdatenbank,
  s: Seite,
  mehr: Partial<AnmeldeEingabe> = {},
  bestaetigt = true,
): Promise<Angemeldet> {
  const r = await anmelden(abh(db), eingabe(s.kennung, mehr));
  if (r.art !== "angenommen" || !r.mail) throw new Error(`Keine Mail: ${r.art}`);
  const links = {
    bestaetigen: tokenAus(r.mail.text, "bestaetigen"),
    abmelden: tokenAus(r.mail.text, "abmelden"),
    loeschen: tokenAus(r.mail.text, "loeschen"),
  };
  if (bestaetigt) {
    const b = await bestaetige(abh(db), links.bestaetigen);
    if (b.ergebnis !== "bestaetigt") throw new Error(`Nicht bestätigt: ${b.ergebnis}`);
  }
  return links;
}
