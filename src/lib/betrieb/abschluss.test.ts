import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ladeAktionsseite } from "@/lib/aktion/aktionsseite";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeFanAn,
  legeSponsorAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinAn,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { imFristenzugang, imVereinsvorgang, imVorgang } from "@/lib/db/vereinsvorgang";
import type { Mail } from "@/lib/mail/versand";
import { neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { vereinsAktionen } from "@/lib/verein/zusage";
import { abrechnungEinfrieren } from "./abrechnung";
import { benachrichtigungenLesen, benachrichtigungenVersenden } from "./benachrichtigungen";
import { streichen, streichungAufheben } from "./streichen";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Sicht nach dem Stichtag (Plan 4b, Abschnitte 5, 6 und 11, Zeile C2) gegen eine echte
// Testdatenbank: Abschlussseite des Fans, Stand des Vereins, Mail "abrechnung" und Auskunft.
// Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const TAG = 24 * 3600 * 1000;
const ORIGIN = "http://localhost:3000";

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

async function betreiber() {
  const mail = `betrieb-abschluss-${++nummer}@beispiel.invalid`;
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, 'sitzung', now() + interval '1 hour')`;
  const d = {
    sql: db.appSql,
    schluessel: S,
    betreiberSchluessel: BS,
    adressen: [mail],
    umgebung: "lokal",
    basisUrl: ORIGIN,
    sitzungSchluessel: SITZUNG,
  } as unknown as BetriebsAbhaengigkeiten;
  return { id: id as string, token, d, g: { token, origin: ORIGIN } };
}

/** Freigeschaltete Aktion: vor 10 Tagen begonnen, vor 3 Tagen beendet, 3 € je Teilnahme, höchstens 10 €. */
async function beendet() {
  return legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`),
    texte,
    beginn: new Date(Date.now() - 10 * TAG),
    ende: new Date(Date.now() - 3 * TAG),
    nachfristStunden: 24,
    betragCent: 300,
    obergrenzeCent: 1000,
  });
}

/**
 * Verein mit zugesagter Fassung, Ansprechperson und Sitzung. Ohne Person: Die für die Zusage
 * angelegte Person ist danach ersetzt, also gibt es keine aktive.
 */
async function verein(aktion: string, mitPerson = true) {
  const name = `SV Abschluss ${++nummer}`;
  const v = await legeVereinAn(db.sql, name);
  const person = await legeAnsprechpersonAn(db.sql, v, `vorstand-abschluss-${nummer}@beispiel.invalid`);
  const av = await legeAktionJeVereinAn(db.sql, aktion, v, true);
  const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${av}`;
  let token: string | null = null;
  if (mitPerson) {
    token = neuesToken();
    await db.sql`
      insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
      values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${v}, now() + interval '7 days')`;
  } else {
    await db.sql`update ansprechperson set ersetzt_am = now() where id = ${person}`;
  }
  return { v, av, name, kennung: kennung as string, token };
}

async function teilnahme(av: string, v: string) {
  const fan = await legeFanAn(db.sql, v);
  const id = await legeTeilnahmeAn(db.sql, av, fan, false);
  const bestaetigt = new Date(Date.now() - 5 * TAG);
  await db.sql`
    update teilnahme set angemeldet_am = ${new Date(bestaetigt.getTime() - 600_000)}, bestaetigt_am = ${bestaetigt}
    where id = ${id}`;
  return { id, fan };
}

function sammler() {
  const mails: Mail[] = [];
  return { mails, senden: async (m: Mail) => void mails.push(m) };
}

/**
 * Szenario: Verein A mit 5 Teilnahmen, davon 2 gestrichen (Wegwerf, Häufung), also 3 gezählt
 * und 9 €. Verein B ohne Teilnahme (0 €). Danach eingefroren.
 */
async function szenario() {
  const b = await betreiber();
  const aktion = await beendet();
  const a = await verein(aktion);
  const vb = await verein(aktion);
  const t = [];
  for (let i = 0; i < 5; i++) t.push(await teilnahme(a.av, a.v));
  expect(await streichen(b.d, { ...b.g, aktionJeVereinId: a.av, teilnahmen: [t[0].id], grund: "wegwerf" })).toMatchObject({
    art: "erledigt",
  });
  expect(await streichen(b.d, { ...b.g, aktionJeVereinId: a.av, teilnahmen: [t[1].id], grund: "haeufung" })).toMatchObject({
    art: "erledigt",
  });
  expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });
  return { b, aktion, a, vb, t };
}

async function benachrichtigungen(av: string) {
  return db.sql`select art, zustand from benachrichtigung where aktion_je_verein_id = ${av} and art = 'abrechnung'`;
}

describe("Abschlussseite des Fans (Abschnitt 6)", () => {
  it("zeigt nach dem Einfrieren nur den eingefrorenen Betrag, ohne Anzahl", async () => {
    const aktion = await beendet();
    const a = await verein(aktion);
    for (let i = 0; i < 2; i++) await teilnahme(a.av, a.v);
    const vorher = await ladeAktionsseite({ sql: db.appSql, schluessel: S, umgebung: "lokal" }, a.kennung);
    expect(vorher.art).toBe("beendet");
    await db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`;
    // Eine spätere Teilnahme zählt nicht mehr: Die Seite zeigt den eingefrorenen Wert.
    await teilnahme(a.av, a.v);
    const nachher = await ladeAktionsseite({ sql: db.appSql, schluessel: S, umgebung: "lokal" }, a.kennung);
    expect(nachher).toEqual({
      art: "abgerechnet",
      kopf: expect.objectContaining({ verein: a.name }),
      betragCent: 600,
    });
    expect(JSON.stringify(nachher)).not.toMatch(/teilnahmen|gezaehlt|gestrichen/);
  });

  it("intern.abschluss_verein liefert nur im Vorgang des eigenen Vereins einen Wert", async () => {
    const s = await szenario();
    const wert = (verein: string, av: string) =>
      imVereinsvorgang(db.appSql, verein, async (tx) => (await tx`select intern.abschluss_verein(${av}) as x`)[0].x);
    expect(await wert(s.a.v, s.a.av)).toBe(900);
    expect(await wert(s.vb.v, s.a.av)).toBeNull();
    expect(await wert(s.a.v, s.vb.av)).toBeNull();
    expect(await imVorgang(db.appSql, async (tx) => (await tx`select intern.abschluss_verein(${s.a.av}) as x`)[0].x)).toBeNull();
  });

  it("zeigt den Betrag auch einem nach der Freischaltung zurückgezogenen Verein", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const z = await verein(aktion);
    await teilnahme(z.av, z.v);
    await db.sql`
      insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
      values (${z.av}, true, 'sonstiges', ${b.id})`;
    await db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`;
    const seite = await ladeAktionsseite({ sql: db.appSql, schluessel: S, umgebung: "lokal" }, z.kennung);
    expect(seite).toMatchObject({ art: "abgerechnet", betragCent: 300 });
  });

  it("vor dem Einfrieren null", async () => {
    const aktion = await beendet();
    const a = await verein(aktion);
    await teilnahme(a.av, a.v);
    const x = await imVereinsvorgang(db.appSql, a.v, async (tx) => (await tx`select intern.abschluss_verein(${a.av}) as x`)[0].x);
    expect(x).toBeNull();
  });
});

describe("Stand des Vereins (Abschnitt 6)", () => {
  it("zeigt gezählt, gestrichen je Grund und Grundbetrag nur für den eigenen Verein", async () => {
    const s = await szenario();
    const [a] = (await vereinsAktionen({ sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung: "lokal", basisUrl: ORIGIN }, s.a.token!))!;
    expect(a.abrechnung).toEqual({
      gezaehlt: 3,
      gestrichen: 2,
      grundbetragCent: 900,
      gestrichenNachGrund: { wegwerf: 1, haeufung: 1 },
      korrekturen: [],
      summeCent: 900,
      offenCent: 900,
      letzterVermerk: null,
    });
    const [b] = (await vereinsAktionen({ sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung: "lokal", basisUrl: ORIGIN }, s.vb.token!))!;
    expect(b.abrechnung).toMatchObject({ gezaehlt: 0, gestrichen: 0, grundbetragCent: 0, gestrichenNachGrund: {} });
    // Keine Kennungen oder Kurznummern von Teilnahmen in der Antwort.
    const roh = await db.sql`select intern.verein_aktionen(${sitzungPruefwert(SITZUNG, s.a.token!)}) as x`;
    const text = JSON.stringify(roh[0].x);
    for (const t of s.t) {
      expect(text).not.toContain(t.id);
      expect(text).not.toContain(t.id.slice(0, 6));
    }
  });

  it("zählt je Grund nur den letzten Stand: aufgehobene nicht, neu gestrichene mit neuem Grund", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const a = await verein(aktion);
    const t = [];
    for (let i = 0; i < 4; i++) t.push(await teilnahme(a.av, a.v));
    const st = (id: string, grund: string) => streichen(b.d, { ...b.g, aktionJeVereinId: a.av, teilnahmen: [id], grund });
    const auf = (id: string) => streichungAufheben(b.d, { ...b.g, teilnahme: id });
    await st(t[0].id, "wegwerf");
    await auf(t[0].id);
    await st(t[1].id, "wegwerf");
    await auf(t[1].id);
    await st(t[1].id, "muster");
    await st(t[2].id, "hinweis");
    await db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`;
    const [x] = (await vereinsAktionen({ sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung: "lokal", basisUrl: ORIGIN }, a.token!))!;
    expect(x.abrechnung).toMatchObject({ gezaehlt: 2, gestrichen: 2, grundbetragCent: 600, gestrichenNachGrund: { muster: 1, hinweis: 1 } });
    const summe = Object.values(x.abrechnung!.gestrichenNachGrund).reduce((p, n) => p + n, 0);
    expect(summe).toBe(x.abrechnung!.gestrichen);
  });

  it("vor dem Einfrieren ohne Abrechnung", async () => {
    const aktion = await beendet();
    const a = await verein(aktion);
    const [x] = (await vereinsAktionen({ sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung: "lokal", basisUrl: ORIGIN }, a.token!))!;
    expect(x.abrechnung).toBeNull();
  });
});

describe("Mail an die Vereine (Abschnitt 5)", () => {
  it("legt je Verein genau eine Benachrichtigung an, auch für zurückgezogene", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const a = await verein(aktion);
    const z = await verein(aktion);
    await db.sql`
      insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
      values (${z.av}, true, 'sonstiges', ${b.id})`;
    await db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`;
    expect(await benachrichtigungen(a.av)).toEqual([{ art: "abrechnung", zustand: "offen" }]);
    expect(await benachrichtigungen(z.av)).toEqual([{ art: "abrechnung", zustand: "offen" }]);
    // Ein zweiter Versuch einzufrieren legt nichts an.
    await expect(db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`).rejects.toThrow();
    expect(await benachrichtigungen(a.av)).toHaveLength(1);
  });

  it("legt die Benachrichtigung auch beim Einfrieren durch den täglichen Lauf an", async () => {
    const aktion = await legeAktionAn(db.sql, {
      sponsorId: await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`),
      texte,
      beginn: new Date(Date.now() - 10 * TAG),
      ende: new Date(Date.now() - 3 * TAG - 3600 * 1000),
      nachfristStunden: 24,
      pruefFristTage: 3,
      loeschfristOhneWerbungTage: 3,
      betragCent: 300,
      obergrenzeCent: 1000,
    });
    const a = await verein(aktion);
    await imFristenzugang(db.appSql, (tx) => tx`select intern.fristen('abrechnung')`);
    expect(await benachrichtigungen(a.av)).toEqual([{ art: "abrechnung", zustand: "offen" }]);
  });

  it("verschickt genau einmal, mit Zahlen und Gründen, mit Bankbitte nur über 0 €", async () => {
    const s = await szenario();
    const post = sammler();
    expect(await benachrichtigungenVersenden(s.b.d, s.b.g, post.senden)).toMatchObject({ art: "erledigt" });
    const an = async (av: string) => {
      const [{ email }] = await db.sql`
        select p.email from ansprechperson p join aktion_je_verein av on av.verein_id = p.verein_id
        where av.id = ${av} and p.ersetzt_am is null`;
      return post.mails.filter((m) => m.an === email);
    };
    const [ma] = await an(s.a.av);
    expect(ma.betreff).toContain("abgerechnet");
    expect(ma.text).toContain("Bestätigte Teilnahmen: 5");
    expect(ma.text).toContain("Davon gezählt: 3");
    expect(ma.text).toContain("Davon gestrichen: 2 (Wegwerf-Adresse: 1, Häufung derselben IP: 1)");
    expect(ma.text).toContain("Betrag: 9,00 €");
    expect(ma.text).toMatch(/Bankverbindung/);
    const [mb] = await an(s.vb.av);
    expect(mb.text).toContain("Betrag: 0,00 €");
    expect(mb.text).not.toMatch(/Bankverbindung|überweist/);
    expect(await benachrichtigungen(s.a.av)).toEqual([{ art: "abrechnung", zustand: "versendet" }]);
    // Ein zweiter Klick verschickt nichts mehr.
    const nochmal = sammler();
    await benachrichtigungenVersenden(s.b.d, s.b.g, nochmal.senden);
    expect(nochmal.mails.filter((m) => m.betreff.includes("abgerechnet"))).toHaveLength(0);
  });

  it("geht an zurückgezogene Vereine hinaus", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const z = await verein(aktion);
    await teilnahme(z.av, z.v);
    await db.sql`
      insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
      values (${z.av}, true, 'sonstiges', ${b.id})`;
    await db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`;
    const post = sammler();
    await benachrichtigungenVersenden(b.d, b.g, post.senden);
    expect(post.mails.filter((m) => m.text.includes(z.name))).toHaveLength(1);
    expect(await benachrichtigungen(z.av)).toEqual([{ art: "abrechnung", zustand: "versendet" }]);
  });

  it("wartet ohne Ansprechperson und bleibt offen", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const ohne = await verein(aktion, false);
    await db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`;
    await benachrichtigungenVersenden(b.d, b.g, sammler().senden);
    expect(await benachrichtigungen(ohne.av)).toEqual([{ art: "abrechnung", zustand: "offen" }]);
    const liste = await benachrichtigungenLesen(b.d, b.token);
    expect(liste!.find((x) => x.verein === ohne.name)).toMatchObject({ art: "abrechnung", wartet_auf_person: true });
  });
});

describe("Auskunft mit Streichung (Abschnitt 11)", () => {
  it("nennt die Streichungen nur der eigenen Teilnahmen", async () => {
    const s = await szenario();
    const email = async (fan: string) => (await db.sql`select email from fan where id = ${fan}`)[0].email as string;
    const auskunft = async (fan: string) =>
      imVorgang(db.appSql, async (tx) => (await tx`select intern.auskunft(${await email(fan)}, '{}'::text[], null) as x`)[0].x);
    const eigene = await auskunft(s.t[0].fan);
    expect(eigene.fans).toHaveLength(1);
    expect(eigene.fans[0].teilnahmen).toEqual([
      expect.objectContaining({ streichungen: [expect.objectContaining({ art: "gestrichen", grund: "wegwerf" })] }),
    ]);
    const ungestrichen = await auskunft(s.t[2].fan);
    expect(ungestrichen.fans[0].teilnahmen).toEqual([expect.objectContaining({ streichungen: [] })]);
    // Die Streichungen anderer Fans desselben Vereins fehlen.
    expect(JSON.stringify(ungestrichen)).not.toMatch(/"gestrichen"|"haeufung"|"grund":"wegwerf"/);
  });
});
