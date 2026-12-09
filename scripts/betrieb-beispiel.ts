// Legt lokal erfundene Beispieldaten für den Betreiberbereich an, damit die Fotos für
// Gestaltungs-PRs (npm run pruefen:design) etwas zeigen: ein Entwurf, eine laufende, eine
// geplante und eine beendete Aktion mit Vereinen, Teilnahmen und offenen Benachrichtigungen.
// Aufruf: npm run betrieb:beispiel, einmal je frischer Datenbank (ein zweiter Lauf legt alles doppelt an).
// Titel und Ansprechperson werden direkt per SQL gesetzt, ohne die Fachlogik: nur für Beispielbilder.
// Nur lokal: verbindet über ziel.ts nur mit localhost und nie in Produktion (Regel 8).
// Alle Namen und Adressen sind erfunden (Regel 2), Adressen nur unter beispiel.invalid.
// Läuft direkt mit Node (Typen werden entfernt), deshalb relative Importe mit Endung.
import postgres, { type Sql } from "postgres";
import {
  freischaltenFuerTests,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeFanAn,
  legeSponsorAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinAn,
  testPruefwert,
  type Texte,
} from "../src/lib/db/testdaten.ts";
import { leseLokalesZiel } from "../src/lib/db/ziel.ts";
import { leseUmgebung } from "../src/lib/umgebung.ts";
import { fehlerMeldung, skriptDatenbank } from "./skript-hilfe.ts";

const TAG = 24 * 3600 * 1000;

async function aktion(
  sql: Sql,
  texte: Texte,
  sponsor: string,
  titel: string,
  beginnTage: number,
  endeTage: number,
) {
  const jetzt = Date.now();
  const id = await legeAktionAn(sql, {
    sponsorId: sponsor,
    texte,
    beginn: new Date(jetzt + beginnTage * TAG),
    ende: new Date(jetzt + endeTage * TAG),
    freischalten: false,
  });
  await sql`update aktion set titel = ${titel} where id = ${id}`;
  return id;
}

/** Verein mit Zusage zur Aktion, vor dem Freischalten. */
async function verein(sql: Sql, aktionId: string, name: string, zugesagt = true) {
  const id = await legeVereinAn(sql, name);
  return { verein: id, av: await legeAktionJeVereinAn(sql, aktionId, id, zugesagt) };
}

/** Bestätigte Teilnahmen erfundener Fans, nach dem Freischalten. */
async function teilnahmen(sql: Sql, aktionId: string, v: { verein: string; av: string }, anzahl: number, bestaetigtAm?: Date) {
  for (let i = 0; i < anzahl; i++) {
    const fan = await legeFanAn(sql, v.verein);
    const t = await legeTeilnahmeAn(sql, v.av, fan, true);
    if (bestaetigtAm) await sql`update teilnahme set bestaetigt_am = ${bestaetigtAm} where id = ${t}`;
    await sql`insert into adress_pruefwert (aktion_id, pruefwert, teilnahme_id) values (${aktionId}, ${testPruefwert()}, ${t})`;
  }
}

try {
  const umgebung = leseUmgebung(process.env.APP_UMGEBUNG);
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) throw new Error("TEST_DATABASE_URL fehlt. Vorlage: .env.example, Werte in .env.local.");
  const ziel = leseLokalesZiel(adminUrl, umgebung);
  const sql = postgres({ ...ziel, database: skriptDatenbank(undefined), max: 1, onnotice: () => {} });
  try {
    const texte = await legeTexteAn(sql);
    const kessler = await legeSponsorAn(sql, "Autohaus Kessler GmbH");
    const stadtwerke = await legeSponsorAn(sql, "Stadtwerke Talbrück");
    const brauerei = await legeSponsorAn(sql, "Brauerei Felsberg");
    const volksbank = await legeSponsorAn(sql, "Volksbank Mühlhofen eG");

    // Entwurf ohne Freigabe.
    const sommer = await aktion(sql, texte, kessler, "Sommercup 2027", 170, 200);
    await verein(sql, sommer, "FSV Ahrental");
    await verein(sql, sommer, "SV Haldenbrück 1912");
    await verein(sql, sommer, "TSG Hohenwald", false);

    // Laufende Aktion mit Teilnahmen und einem Verein ohne aktive Ansprechperson.
    const fruehling = await aktion(sql, texte, stadtwerke, "Vereinsfrühling 2027", -10, 20);
    const lindenhof = await verein(sql, fruehling, "SV Germania Lindenhof");
    const kesselbach = await verein(sql, fruehling, "VfR Kesselbach");
    const felsberg = await verein(sql, fruehling, "TuS Felsberg");
    await freischaltenFuerTests(sql, fruehling);
    await teilnahmen(sql, fruehling, lindenhof, 6);
    await teilnahmen(sql, fruehling, kesselbach, 4);
    await teilnahmen(sql, fruehling, felsberg, 2);
    // Die Startbenachrichtigungen legt das Freischalten an; TuS Felsberg wartet auf eine Ansprechperson.
    await sql`update ansprechperson set ersetzt_am = now() where verein_id = ${felsberg.verein} and ersetzt_am is null`;

    // Geplante Aktion.
    const maibaum = await aktion(sql, texte, brauerei, "Maibaum 2027", 20, 50);
    await verein(sql, maibaum, "TV Grünau 1888");
    await freischaltenFuerTests(sql, maibaum);

    // Beendet, die Prüffrist endet in vier Tagen: Punkt „Prüffrist“ in der Warnstufe „bald“.
    const winter = await aktion(sql, texte, volksbank, "Hallenwinter 2027", -60, -10);
    const kressbach = await verein(sql, winter, "SG Mühlhofen-Kressbach");
    await freischaltenFuerTests(sql, winter);
    await teilnahmen(sql, winter, kressbach, 5, new Date(Date.now() - 20 * TAG));

    console.log("Beispieldaten angelegt: 1 Entwurf, 1 laufende, 1 geplante, 1 beendete Aktion.");
  } finally {
    await sql.end();
  }
} catch (fehler) {
  console.error(fehlerMeldung(fehler));
  process.exitCode = 1;
}
