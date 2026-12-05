// Ersetzt oder löscht eine Ansprechperson (Plan 3, Abschnitt 8).
// Ersetzen:  npm run verein:ersetzen -- --ansprechperson <uuid> --neu-email <adresse> [--neu-vorname <n>] [--neu-nachname <n>] [--loeschen]
// Löschen:   npm run verein:ersetzen -- --ansprechperson <uuid> --loeschen
// Beenden:   npm run verein:ersetzen -- --ansprechperson <uuid>
// --loeschen entfernt Name, Mail, Links und Sitzungen der bisherigen Person sofort, auch bei
// einer schon ersetzten. Nur lokal: verbindet über ziel.ts nur mit localhost und nie in
// Produktion (Regel 8). Die Einladung der neuen Person liegt nur als Datei unter .mails/.
// Läuft direkt mit Node (Typen werden entfernt), deshalb relative Importe mit Endung.
import { parseArgs } from "node:util";
import postgres from "postgres";
import { leseLokalesZiel } from "../src/lib/db/ziel.ts";
import { pruefeBasisUrl } from "../src/lib/mail/bestaetigungsmail.ts";
import { DateiVersand, MAIL_ORDNER } from "../src/lib/mail/versand.ts";
import { leseSchluessel, leseSitzungsSchluessel } from "../src/lib/sicherheit/schluessel.ts";
import { leseUmgebung } from "../src/lib/umgebung.ts";
import { ersetzeAnsprechperson } from "../src/lib/verein/ansprechperson.ts";
import { fehlerMeldung, skriptDatenbank } from "./skript-hilfe.ts";

try {
  const umgebung = leseUmgebung(process.env.APP_UMGEBUNG);
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) throw new Error("TEST_DATABASE_URL fehlt. Vorlage: .env.example, Werte in .env.local.");
  const ziel = leseLokalesZiel(adminUrl, umgebung);
  const { values } = parseArgs({
    options: {
      ansprechperson: { type: "string" },
      "neu-email": { type: "string" },
      "neu-vorname": { type: "string" },
      "neu-nachname": { type: "string" },
      loeschen: { type: "boolean" },
      datenbank: { type: "string" },
    },
  });
  if (!values.ansprechperson) throw new Error("--ansprechperson <uuid> fehlt.");
  if (!values["neu-email"] && (values["neu-vorname"] || values["neu-nachname"])) {
    throw new Error("Für eine neue Ansprechperson fehlt --neu-email.");
  }
  const sitzungSchluessel = leseSitzungsSchluessel(process.env, umgebung, leseSchluessel(process.env, umgebung));
  const basisUrl = pruefeBasisUrl(process.env.APP_BASIS_URL ?? "");

  const sql = postgres({ ...ziel, database: skriptDatenbank(values.datenbank), max: 1, onnotice: () => {} });
  try {
    const e = await ersetzeAnsprechperson(sql, {
      ansprechpersonId: values.ansprechperson,
      neu: values["neu-email"]
        ? {
            email: values["neu-email"],
            vorname: values["neu-vorname"] ?? "Max",
            nachname: values["neu-nachname"] ?? "Beispiel",
          }
        : undefined,
      datenEntfernen: values.loeschen ?? false,
      sitzungSchluessel,
      basisUrl,
    });
    if (e.mail) await new DateiVersand(MAIL_ORDNER).senden(e.mail);
    console.log(`Bisherige Ansprechperson beendet: ${e.zusammenfassung.bisherigeId}`);
    if (values.loeschen) console.log("Name, Mail, Links und Sitzungen der bisherigen Person sind entfernt.");
    if (e.zusammenfassung.neueId) {
      console.log(`Neue Ansprechperson: ${e.zusammenfassung.neueId}`);
      console.log(`Die Einladung mit dem Link liegt als Datei in ${MAIL_ORDNER}/.`);
    }
  } finally {
    await sql.end();
  }
} catch (fehler) {
  console.error(fehlerMeldung(fehler));
  process.exitCode = 1;
}
