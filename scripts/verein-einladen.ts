// Lädt einen erfundenen Verein mit Ansprechperson zu einer Aktion ein (Plan 3, Abschnitt 1).
// Aufruf: npm run verein:einladen -- [--aktion <uuid>] [--verein <name>] [--email <adresse>]
// Nur lokal: verbindet über ziel.ts nur mit localhost und nie in Produktion (Regel 8).
// Das Token steht nur in der Mail-Datei unter .mails/, nie auf der Konsole.
// Läuft direkt mit Node (Typen werden entfernt), deshalb relative Importe mit Endung.
import { parseArgs } from "node:util";
import postgres from "postgres";
import { leseLokalesZiel } from "../src/lib/db/ziel.ts";
import { pruefeBasisUrl } from "../src/lib/mail/bestaetigungsmail.ts";
import { DateiVersand, MAIL_ORDNER } from "../src/lib/mail/versand.ts";
import { leseSchluessel, leseSitzungsSchluessel } from "../src/lib/sicherheit/schluessel.ts";
import { leseUmgebung } from "../src/lib/umgebung.ts";
import { ladeEin } from "../src/lib/verein/einladen.ts";

const STANDARD_DATENBANK = "hometurf";

try {
  const umgebung = leseUmgebung(process.env.APP_UMGEBUNG);
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) throw new Error("TEST_DATABASE_URL fehlt. Vorlage: .env.example, Werte in .env.local.");
  // Zuerst das Ziel: bricht in Produktion und bei fremdem Host ab, bevor irgendetwas passiert.
  const ziel = leseLokalesZiel(adminUrl, umgebung);
  const { values } = parseArgs({
    options: {
      aktion: { type: "string" },
      verein: { type: "string" },
      email: { type: "string" },
      // Für Tests: eine andere lokale Datenbank als die Entwicklungsdatenbank.
      datenbank: { type: "string" },
    },
  });
  const datenbank = values.datenbank ?? STANDARD_DATENBANK;
  if (!/^[a-z0-9_]+$/.test(datenbank)) throw new Error("Der Name der Datenbank ist ungültig.");
  const sitzungSchluessel = leseSitzungsSchluessel(process.env, umgebung, leseSchluessel(process.env, umgebung));
  const basisUrl = pruefeBasisUrl(process.env.APP_BASIS_URL ?? "");

  const sql = postgres({ ...ziel, database: datenbank, max: 1, onnotice: () => {} });
  try {
    const einladung = await ladeEin(sql, {
      aktionId: values.aktion,
      vereinName: values.verein,
      email: values.email,
      sitzungSchluessel,
      basisUrl,
    });
    await new DateiVersand(MAIL_ORDNER).senden(einladung.mail);
    const z = einladung.zusammenfassung;
    if (z.betriebseinstellungAngelegt) console.log("Betriebseinstellung mit den Testwerten angelegt.");
    console.log(`Aktion: ${z.aktionId}`);
    console.log(`Verein: ${z.vereinId}`);
    console.log(`Aktion je Verein: ${z.aktionJeVereinId}`);
    console.log(`Ansprechperson: ${z.ansprechpersonId}`);
    console.log(`Die Einladung mit dem Link liegt als Datei in ${MAIL_ORDNER}/.`);
  } finally {
    await sql.end();
  }
} catch (fehler) {
  // Unique-Verletzung des Teilindex auf lower(email): Adresse schon bei einer aktiven Person.
  const code = typeof fehler === "object" && fehler !== null && "code" in fehler ? fehler.code : null;
  if (code === "23505") {
    console.error("Diese Adresse ist schon bei einer aktiven Ansprechperson eingetragen (P6).");
  } else {
    // Nur die Meldung, nie Werte aus der Umgebung oder ein Token.
    console.error(fehler instanceof Error && !("code" in fehler) ? fehler.message : `Fehler: ${code ?? "unbekannt"}`);
  }
  process.exitCode = 1;
}
