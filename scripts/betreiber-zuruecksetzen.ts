// Setzt den zweiten Faktor eines Betreibers zurück (Plan 4a, Abschnitt 1): Schlüssel, Sperre und
// Fehlversuche weg, Sitzungen und Links beendet. Beim nächsten Login wird er neu eingerichtet.
// Aufruf:  npm run betreiber:zuruecksetzen -- --mail <adresse>
// Nur lokal: verbindet über ziel.ts nur mit localhost und nie in Produktion (Regel 8). In Test und
// Produktion macht das der Inhaber im SQL-Editor, siehe docs/umgebungen.md.
// Läuft direkt mit Node (Typen werden entfernt), deshalb relative Importe mit Endung.
import { parseArgs } from "node:util";
import postgres from "postgres";
import { leseLokalesZiel } from "../src/lib/db/ziel.ts";
import { leseUmgebung } from "../src/lib/umgebung.ts";
import { fehlerMeldung, skriptDatenbank } from "./skript-hilfe.ts";

try {
  const umgebung = leseUmgebung(process.env.APP_UMGEBUNG);
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) throw new Error("TEST_DATABASE_URL fehlt. Vorlage: .env.example, Werte in .env.local.");
  const ziel = leseLokalesZiel(adminUrl, umgebung);
  const { values } = parseArgs({ options: { mail: { type: "string" }, datenbank: { type: "string" } } });
  if (!values.mail) throw new Error("--mail <adresse> fehlt.");

  const sql = postgres({ ...ziel, database: skriptDatenbank(values.datenbank), max: 1, onnotice: () => {} });
  try {
    const [{ meldung }] = await sql`select intern.betreiber_zuruecksetzen(${values.mail}) as meldung`;
    // Die Meldung der Datenbank nennt keine Adresse (Regel 2).
    console.log(meldung);
  } finally {
    await sql.end();
  }
} catch (fehler) {
  console.error(fehlerMeldung(fehler));
  process.exitCode = 1;
}
