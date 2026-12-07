import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ERGEBNIS_TEXT } from "@/app/bestaetigen/texte";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import { anmelden, type Abhaengigkeiten } from "./anmelden";
import { bestaetige } from "./bestaetigen";

// Bestätigung nach dem Rückzug des Vereins (Plan 4a, Abschnitt 7, P4): Ergebnis "zurueckgezogen",
// ohne Kennung, also ohne Stand und ohne Teilen-Knopf auf der Seite danach. Erfundene Daten (Regel 2).
const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BASIS = "http://localhost:3000";

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

function abh(): Abhaengigkeiten {
  return { sql: db.appSql, schluessel: S, umgebung: "lokal", basisUrl: BASIS };
}

describe("Bestätigen nach dem Rückzug", () => {
  it("liefert zurueckgezogen ohne Kennung und zeigt nur den Text aus P4", async () => {
    const sponsor = await legeSponsorAn(db.sql, "Beispiel Stadtwerke");
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte: await legeTexteAn(db.sql) });
    const verein = await legeVereinAn(db.sql, "TSV Beispiel Rückzug");
    const av = await legeAktionJeVereinAn(db.sql, aktion, verein);
    const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${av}`;
    const ergebnis = await anmelden(abh(), {
      kennung,
      vorname: "Erika",
      nachname: "Beispiel",
      email: "fan-rueckzug@beispiel.invalid",
      werbung: false,
      alter: false,
      falle: "",
      marke: formularMarke(S, kennung, new Date(Date.now() - 10_000)),
      ip: "203.0.113.10",
    });
    if (ergebnis.art !== "angenommen" || !ergebnis.mail) throw new Error("Mail fehlt");
    const token = new RegExp(`${BASIS}/bestaetigen#([A-Za-z0-9_-]+)`).exec(ergebnis.mail.text)![1];

    const [{ id: betreiber }] = await db.sql`
      insert into betreiber (mail, totp_schluessel, eingerichtet_am)
      values ('betrieb-rueckzug@beispiel.invalid', 'v1.erfunden', now()) returning id`;
    await db.sql`
      insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
      values (${av}, true, 'sonstiges', ${betreiber})`;

    expect(await bestaetige(abh(), token)).toEqual({ ergebnis: "zurueckgezogen", kennung: null });
    const [{ n }] = await db.sql`
      select count(*)::int as n from teilnahme where aktion_je_verein_id = ${av} and bestaetigt_am is not null`;
    expect(n).toBe(0);
    expect(ERGEBNIS_TEXT.zurueckgezogen).toBe("Hier sind keine Anmeldungen mehr möglich.");
  });
});
