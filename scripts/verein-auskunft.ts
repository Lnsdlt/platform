// Auskunft für eine Ansprechperson, auch eine frühere ohne Zugang (Plan 3, Abschnitt 8).
// Aufruf: npm run verein:auskunft -- --ansprechperson <uuid>
// Die Auskunft enthält Personendaten. Sie steht deshalb nicht auf der Konsole, sondern nur in
// einer Datei unter .auskunft/, die nicht ins Repository kommt. Hometurf schickt sie der Person.
// Nur lokal: verbindet über ziel.ts nur mit localhost und nie in Produktion (Regel 8).
// Läuft direkt mit Node (Typen werden entfernt), deshalb relative Importe mit Endung.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import postgres from "postgres";
import { leseLokalesZiel } from "../src/lib/db/ziel.ts";
import { leseUmgebung } from "../src/lib/umgebung.ts";
import { auskunftAnsprechperson } from "../src/lib/verein/ansprechperson.ts";
import { fehlerMeldung, skriptDatenbank } from "./skript-hilfe.ts";

const ORDNER = ".auskunft";

try {
  const umgebung = leseUmgebung(process.env.APP_UMGEBUNG);
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) throw new Error("TEST_DATABASE_URL fehlt. Vorlage: .env.example, Werte in .env.local.");
  const ziel = leseLokalesZiel(adminUrl, umgebung);
  const { values } = parseArgs({
    options: { ansprechperson: { type: "string" }, datenbank: { type: "string" } },
  });
  if (!values.ansprechperson) throw new Error("--ansprechperson <uuid> fehlt.");

  const sql = postgres({ ...ziel, database: skriptDatenbank(values.datenbank), max: 1, onnotice: () => {} });
  try {
    const auskunft = await auskunftAnsprechperson(sql, values.ansprechperson);
    if (!auskunft) throw new Error("Eine Ansprechperson mit dieser Kennung gibt es nicht.");
    mkdirSync(ORDNER, { recursive: true });
    const datei = join(ORDNER, `ansprechperson-${values.ansprechperson}.json`);
    // Personendaten: nur für den Besitzer lesbar.
    writeFileSync(datei, JSON.stringify(auskunft, null, 2), { mode: 0o600 });
    console.log(`Die Auskunft liegt in ${datei}.`);
  } finally {
    await sql.end();
  }
} catch (fehler) {
  console.error(fehlerMeldung(fehler));
  process.exitCode = 1;
}
