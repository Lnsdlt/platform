import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { legeAktionAn, legeBetriebseinstellungAn, legeSponsorAn, legeTexteAn, type Texte } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { imZugang, SPONSORROLLE } from "@/lib/db/vereinsvorgang";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "@/lib/freigabe/fassungen";
import { protokolliereFehler } from "@/lib/server/fehler";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import {
  freigabeAnfragen,
  freigabeAuskunft,
  freigabeNameEntfernen,
  freigabenLesen,
  freigabeWiderrufen,
  personenname,
} from "./freigabe";
import { betreiberSitzungPruefwert, sponsorLinkPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Freigabe durch den Sponsor im Betreiberbereich (Plan 4a, Abschnitt 5, Zeile D1) gegen eine
// echte Testdatenbank: Mail mit Link im Fragment und Datenschutzhinweis, Schutz jeder Handlung,
// keine Personendaten in Logs. Die Datenbank selbst prüft src/lib/db/sponsor-freigabe.test.ts.
// Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const BASIS = "http://localhost:3000";
const TAG = 24 * 3600 * 1000;

let db: Testdatenbank;
let texte: Texte;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;

function abh(adressen: string[], umgebung: "lokal" | "produktion" = "lokal"): BetriebsAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, betreiberSchluessel: BS, adressen, umgebung, basisUrl: BASIS };
}

async function betreiber() {
  const mail = `betrieb-${++nummer}@beispiel.invalid`;
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, 'sitzung', now() + interval '1 hour')`;
  return { token, d: abh([mail]), g: { token, origin: BASIS } };
}

async function entwurf(): Promise<string> {
  return legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`),
    texte,
    beginn: new Date(Date.now() + 7 * TAG),
    ende: new Date(Date.now() + 35 * TAG),
    freischalten: false,
  });
}

const PERSON = { name: "Erika Beispiel", email: "erika@sponsor.invalid" };

describe("Freigabe anfragen", () => {
  it("liefert die Mail mit Link im Fragment und Datenschutzhinweis, gespeichert ist nur der Prüfwert", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    const r = await freigabeAnfragen(b.d, { ...b.g, aktionId, ...PERSON });
    if (r.art !== "erledigt") throw new Error(r.art);
    expect(r.mail.an).toBe(PERSON.email);
    expect(r.mail.text).toMatch(/^ENTWURF, nicht rechtsgeprüft\./);
    expect(r.mail.text).toContain("Hallo Erika Beispiel,");
    expect(r.mail.text).toContain("--- Datenschutzhinweis, Version 1 ---");
    const link = r.mail.text.match(/http:\/\/localhost:3000\/sponsor\/freigabe#([A-Za-z0-9_-]+)/);
    expect(link).not.toBeNull();
    const token = link![1];
    const [a] = await db.sql`select pruefwert from sponsor_freigabe_anfrage where aktion_id = ${aktionId}`;
    expect(a.pruefwert).toBe(sponsorLinkPruefwert(BS, token));
    expect(a.pruefwert).not.toContain(token);
    // Das Token aus der Mail gibt frei.
    const [{ s }] = await db.sql`select intern.aktion_stand(${aktionId}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) ->> 'pruefwert' as s`;
    await imZugang(db.appSql, SPONSORROLLE, (tx) =>
      tx`select intern.sponsor_freigeben(${sponsorLinkPruefwert(BS, token)}, 'Erika Beispiel', ${s}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG})`);
  });

  it("kürzt den Namen an den Rändern und weist ungültige Eingaben ab", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    for (const e of [
      { name: "", email: PERSON.email },
      { name: "Erika​", email: PERSON.email },
      { name: "x".repeat(201), email: PERSON.email },
      { name: 5, email: PERSON.email },
      { name: PERSON.name, email: "keine-adresse" },
    ]) {
      expect(await freigabeAnfragen(b.d, { ...b.g, aktionId, ...e })).toEqual({ art: "eingabe_fehler" });
    }
    expect(personenname("  Erika Beispiel  ")).toBe("Erika Beispiel");
    expect(personenname("x".repeat(200))).toHaveLength(200);
    expect(await freigabeAnfragen(b.d, { ...b.g, aktionId: "keine", ...PERSON })).toEqual({ art: "nicht_gefunden" });
  });

  it("ordnet die Fehler der Datenbank zu", async () => {
    const b = await betreiber();
    const frei = await legeAktionAn(db.sql, { sponsorId: await legeSponsorAn(db.sql, "Sponsor frei"), texte });
    expect(await freigabeAnfragen(b.d, { ...b.g, aktionId: frei, ...PERSON })).toEqual({ art: "schon_freigeschaltet" });
    expect(
      await freigabeAnfragen(b.d, { ...b.g, aktionId: "00000000-0000-4000-8000-000000000000", ...PERSON }),
    ).toEqual({ art: "nicht_gefunden" });
  });

  it("prüft Sperre, Herkunft und Sitzung und legt dann nichts an", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    const fehler = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(await freigabeAnfragen(abh(b.d.adressen, "produktion"), { ...b.g, aktionId, ...PERSON })).toEqual({
        art: "gesperrt",
      });
      expect(await freigabeAnfragen(b.d, { token: b.token, origin: "https://fremd.invalid", aktionId, ...PERSON })).toEqual({
        art: "abgelehnt",
      });
      expect(await freigabeAnfragen(b.d, { token: b.token, origin: null, aktionId, ...PERSON })).toEqual({ art: "abgelehnt" });
      expect(await freigabeAnfragen(b.d, { token: neuesToken(), origin: BASIS, aktionId, ...PERSON })).toEqual({
        art: "ungueltig",
      });
      expect(await freigabeAnfragen(b.d, { token: "kurz", origin: BASIS, aktionId, ...PERSON })).toEqual({ art: "ungueltig" });
      // Fremde Adresse: Die Sitzung gilt nur mit dem Betreiber in der Liste.
      expect(await freigabeAnfragen(abh(["andere@beispiel.invalid"]), { ...b.g, aktionId, ...PERSON })).toEqual({
        art: "ungueltig",
      });
      const [{ n }] = await db.sql`select count(*)::int as n from sponsor_freigabe_anfrage where aktion_id = ${aktionId}`;
      expect(n).toBe(0);
      const logs = JSON.stringify(fehler.mock.calls);
      expect(logs).not.toContain("Erika");
      expect(logs).not.toContain("sponsor.invalid");
    } finally {
      fehler.mockRestore();
    }
  });
});

describe("Keine Personendaten des Sponsors im Log", () => {
  it("ein echter Datenbankfehler mit Name und Mail im Detail landet nur als Code im Log", async () => {
    const aktionId = await entwurf();
    let fehler: unknown;
    try {
      // Verletzt die Prüfregel der Mail. Postgres nennt die ganze Zeile im Detail.
      await db.sql`
        insert into sponsor_freigabe_anfrage (aktion_id, name, mail, pruefwert, gueltig_bis, hinweis_version)
        values (${aktionId}, 'Erika Beispiel', 'erika sponsor.invalid', 'pw', now() + interval '1 day', 1)`;
    } catch (f) {
      fehler = f;
    }
    expect(JSON.stringify(fehler)).toContain("Erika Beispiel");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // So loggen die Server Actions (src/app/betrieb/handlung.ts) jeden unerwarteten Fehler.
      protokolliereFehler("betrieb_freigabe_anfragen", fehler);
      expect(log.mock.calls).toEqual([["Fehler in betrieb_freigabe_anfragen: 23514"]]);
    } finally {
      log.mockRestore();
    }
  });
});

describe("Widerrufen, Name entfernen, Auskunft und Liste", () => {
  it("widerruft, entfernt den Namen und gibt Auskunft nur über POST-Handlungen mit Sitzung", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    const r = await freigabeAnfragen(b.d, { ...b.g, aktionId, ...PERSON });
    if (r.art !== "erledigt") throw new Error(r.art);
    const token = r.mail.text.match(/#([A-Za-z0-9_-]+)/)![1];

    const liste = await freigabenLesen(b.d, b.token, aktionId);
    expect(liste?.anfragen.map((a) => a.zustand)).toEqual(["offen"]);
    const anfrageId = liste!.anfragen[0].id;

    const auskunft = await freigabeAuskunft(b.d, { ...b.g, anfrageId });
    if (auskunft.art !== "erledigt") throw new Error(auskunft.art);
    expect(auskunft.auskunft.anfrage.name).toBe(PERSON.name);
    expect(auskunft.auskunft.freigabe).toBeNull();

    const [{ s }] = await db.sql`select intern.aktion_stand(${aktionId}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) ->> 'pruefwert' as s`;
    const [{ x }] = await imZugang(db.appSql, SPONSORROLLE, (tx) =>
      tx`select intern.sponsor_freigeben(${sponsorLinkPruefwert(BS, token)}, 'Erika Beispiel', ${s}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) as x`);
    const freigabeId = (x as { freigabe_id: string }).freigabe_id;

    const nachher = await freigabenLesen(b.d, b.token, aktionId);
    expect(nachher?.freigaben).toEqual([
      expect.objectContaining({ id: freigabeId, anfrage_id: anfrageId, passt: true, name_vorhanden: true }),
    ]);
    expect(JSON.stringify(nachher)).not.toContain("Erika");

    expect(await freigabeNameEntfernen(b.d, { ...b.g, freigabeId })).toEqual({ art: "erledigt", entfernt: true });
    expect((await freigabenLesen(b.d, b.token, aktionId))?.freigaben[0].name_vorhanden).toBe(false);
    // Die Anfrage ist verbraucht, Widerrufen ändert nichts mehr.
    expect(await freigabeWiderrufen(b.d, { ...b.g, anfrageId })).toEqual({ art: "erledigt", widerrufen: false });
    expect(await freigabeWiderrufen(b.d, { ...b.g, anfrageId: "00000000-0000-4000-8000-000000000000" })).toEqual({
      art: "nicht_gefunden",
    });
    expect(await freigabeNameEntfernen(b.d, { ...b.g, freigabeId: "keine" })).toEqual({ art: "nicht_gefunden" });
    expect(await freigabeAuskunft(b.d, { ...b.g, anfrageId: "00000000-0000-4000-8000-000000000000" })).toEqual({
      art: "nicht_gefunden",
    });
  });

  it("jede Handlung prüft Sperre, Herkunft und Sitzung", async () => {
    const b = await betreiber();
    const id = "00000000-0000-4000-8000-000000000000";
    const prod = abh(b.d.adressen, "produktion");
    const fremd = { token: b.token, origin: "https://fremd.invalid" };
    const ohne = { token: neuesToken(), origin: BASIS };
    for (const f of [
      (d: BetriebsAbhaengigkeiten, g: typeof fremd) => freigabeWiderrufen(d, { ...g, anfrageId: id }),
      (d: BetriebsAbhaengigkeiten, g: typeof fremd) => freigabeNameEntfernen(d, { ...g, freigabeId: id }),
      (d: BetriebsAbhaengigkeiten, g: typeof fremd) => freigabeAuskunft(d, { ...g, anfrageId: id }),
    ]) {
      expect(await f(prod, b.g)).toEqual({ art: "gesperrt" });
      expect(await f(b.d, fremd)).toEqual({ art: "abgelehnt" });
      expect(await f(b.d, ohne)).toEqual({ art: "ungueltig" });
    }
    expect(await freigabenLesen(prod, b.token, id)).toBeNull();
    expect(await freigabenLesen(b.d, neuesToken(), id)).toBeNull();
  });
});
