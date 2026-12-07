// Schaltet eine Aktion frei und übernimmt gültige Zusagen der Vereine (Plan 3, Abschnitt 3).
// Aufruf: npm run aktion:freischalten -- --aktion <uuid>
// Nur lokal: verbindet über ziel.ts nur mit localhost und nie in Produktion (Regel 8).
// Verlangt eine gültige Freigabe des Sponsors. Danach gehen alle offenen Benachrichtigungen
// ("start", "uebernommen" und ältere) als Dateien nach .mails/. Auf der Konsole stehen nur
// Kennungen und Zahlen.
// Läuft direkt mit Node (Typen werden entfernt), deshalb relative Importe mit Endung.
import { parseArgs } from "node:util";
import postgres from "postgres";
import { benachrichtigungenVersendenLokal, freischalteAktion } from "../src/lib/aktion/freischalten.ts";
import { leseLokalesZiel } from "../src/lib/db/ziel.ts";
import { pruefeBasisUrl } from "../src/lib/mail/bestaetigungsmail.ts";
import { DateiVersand, MAIL_ORDNER } from "../src/lib/mail/versand.ts";
import { leseUmgebung } from "../src/lib/umgebung.ts";
import { fehlerMeldung, skriptDatenbank } from "./skript-hilfe.ts";

try {
  const umgebung = leseUmgebung(process.env.APP_UMGEBUNG);
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) throw new Error("TEST_DATABASE_URL fehlt. Vorlage: .env.example, Werte in .env.local.");
  // Zuerst das Ziel: bricht in Produktion und bei fremdem Host ab, bevor irgendetwas passiert.
  const ziel = leseLokalesZiel(adminUrl, umgebung);
  const { values } = parseArgs({
    options: {
      aktion: { type: "string" },
      // Für Tests: eine andere lokale Datenbank als die Entwicklungsdatenbank.
      datenbank: { type: "string" },
    },
  });
  if (!values.aktion) throw new Error("--aktion <uuid> fehlt.");
  const basisUrl = pruefeBasisUrl(process.env.APP_BASIS_URL ?? "");

  const sql = postgres({ ...ziel, database: skriptDatenbank(values.datenbank), max: 1, onnotice: () => {} });
  try {
    const f = await freischalteAktion(sql, values.aktion);
    console.log(`Aktion freigeschaltet: ${f.aktionId}`);
    console.log(`Übernommene Zusagen: ${f.uebernommen.length}`);
    for (const av of f.uebernommen) console.log(`  Aktion je Verein: ${av}`);
    console.log(`Start-Benachrichtigungen: ${f.start.length}`);
    const versand = new DateiVersand(MAIL_ORDNER);
    const v = await benachrichtigungenVersendenLokal(sql, basisUrl, (m) => versand.senden(m));
    console.log(`Benachrichtigungen verschickt: ${v.versendet}, gescheitert: ${v.gescheitert}`);
    if (v.versendet > 0) console.log(`Die Mails an die Ansprechpersonen liegen als Dateien in ${MAIL_ORDNER}/.`);
  } finally {
    await sql.end();
  }
} catch (fehler) {
  console.error(fehlerMeldung(fehler));
  process.exitCode = 1;
}
