import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeFanAn,
  legeSponsorAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinAn,
  testPruefwert,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { imVereinsvorgang } from "@/lib/db/vereinsvorgang";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { aktionLesen } from "./aktionen";
import {
  behalten,
  gruppen,
  pruefansichtLesen,
  streichen,
  streichungAufheben,
  type GepruefteTeilnahme,
} from "./streichen";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Prüfen und Streichen (Plan 4b, Abschnitt 4, Zeile B) gegen eine echte Testdatenbank.
// Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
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
  const mail = `betrieb-streichen-${++nummer}@beispiel.invalid`;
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
    sitzungSchluessel: "test-sitzung-schluessel-nur-fuer-tests-0000004",
  } as unknown as BetriebsAbhaengigkeiten;
  return { id: id as string, token, d };
}

interface Art {
  bestaetigt?: Date | null;
  angemeldet?: Date;
  ip?: string;
  wegwerf?: boolean;
  domain?: string;
}

/** Teilnahme mit festen Zeitpunkten und erfundenen Prüfwerten. */
async function teilnahme(av: string, verein: string, a: Art = {}) {
  const id = await legeTeilnahmeAn(db.sql, av, await legeFanAn(db.sql, verein), false);
  const bestaetigt = a.bestaetigt === undefined ? new Date(Date.now() - 3600 * 1000) : a.bestaetigt;
  const angemeldet = a.angemeldet ?? (bestaetigt ? new Date(bestaetigt.getTime() - 600 * 1000) : new Date());
  await db.sql`
    update teilnahme set angemeldet_am = ${angemeldet}, bestaetigt_am = ${bestaetigt},
      pruef_ip_wert = ${a.ip ?? null}, pruef_wegwerf = ${a.wegwerf ?? false}, pruef_domain = ${a.domain ?? "beispiel.invalid"}
    where id = ${id}`;
  return id;
}

/** Freigeschaltete laufende Aktion mit zwei Vereinen. */
async function laufend(o: { freischalten?: boolean; beginn?: Date; ende?: Date } = {}) {
  const sponsor = await legeSponsorAn(db.sql);
  const aktion = await legeAktionAn(db.sql, {
    sponsorId: sponsor,
    texte,
    beginn: o.beginn ?? new Date(Date.now() - 10 * TAG),
    ende: o.ende,
    freischalten: o.freischalten,
  });
  const a = await legeVereinAn(db.sql, `TSV Prüfung A ${++nummer}`);
  const b = await legeVereinAn(db.sql, `TSV Prüfung B ${nummer}`);
  return {
    aktion,
    a,
    b,
    avA: await legeAktionJeVereinAn(db.sql, aktion, a),
    avB: await legeAktionJeVereinAn(db.sql, aktion, b),
  };
}

async function zaehlend(av: string) {
  const [{ n }] = await db.sql`select intern.zaehlende_teilnahmen(${av}) as n`;
  return n as number;
}

async function stand(teilnahme: string) {
  const [z] = await db.sql`select * from intern.streichung(${teilnahme})`;
  return z ? { art: z.art, grund: z.grund } : null;
}

describe("Prüfansicht", () => {
  it("zeigt nur zählende Teilnahmen der Fassung, mit Auffälligkeiten, ohne Namen, Adressen und IP-Prüfwert", async () => {
    const b = await betreiber();
    const x = await laufend();
    const ip = `erfundene-ip-${nummer}`;
    const jetzt = Date.now();
    const wegwerf = await teilnahme(x.avA, x.a, { wegwerf: true, domain: "wegwerf.invalid" });
    const ip1 = await teilnahme(x.avA, x.a, { ip, bestaetigt: new Date(jetzt - 5 * 3600 * 1000) });
    const ip2 = await teilnahme(x.avA, x.a, { ip, bestaetigt: new Date(jetzt - 4 * 3600 * 1000) });
    // Die dritte Teilnahme derselben IP gehört zum anderen Verein: Gehäuft wird über die ganze Aktion.
    await teilnahme(x.avB, x.b, { ip, bestaetigt: new Date(jetzt - 3 * 3600 * 1000) });
    const best = new Date(jetzt - 2 * 3600 * 1000);
    const schnell = await teilnahme(x.avA, x.a, { bestaetigt: best, angemeldet: new Date(best.getTime() - 5000) });
    const unauffaellig = await teilnahme(x.avA, x.a);
    await teilnahme(x.avA, x.a, { bestaetigt: null }); // unbestätigt: nicht in der Ansicht
    await teilnahme(x.avA, x.a, { bestaetigt: new Date(jetzt - 11 * TAG), ip }); // vor dem Beginn

    const p = await pruefansichtLesen(b.d, b.token, x.avA);
    expect(p).not.toBeNull();
    expect(Object.keys(p!).sort()).toEqual(
      [
        "abgerechnet", "aktion", "aktion_id", "aktion_je_verein_id", "beginn", "gestrichen_nach_grund", "status",
        "teilnahmen", "verein",
      ].sort(),
    );
    expect(p!.teilnahmen.map((t) => t.id).sort()).toEqual([wegwerf, ip1, ip2, schnell, unauffaellig].sort());
    for (const t of p!.teilnahmen) {
      expect(Object.keys(t).sort()).toEqual(
        [
          "angemeldet_am", "bestaetigt_am", "domain", "grund", "id", "ip_anzahl", "ip_erste", "ip_gruppe",
          "ip_haeufung", "ip_letzte", "kurznummer", "schnell", "streichung", "wegwerf",
        ].sort(),
      );
      expect(t.kurznummer).toBe(t.id.slice(0, 6));
    }
    const text = JSON.stringify(p);
    expect(text).not.toContain("Erika");
    expect(text).not.toContain("Beispiel\"");
    expect(text).not.toContain("@");
    expect(text).not.toContain(ip);

    const nach = new Map(p!.teilnahmen.map((t) => [t.id, t]));
    expect(nach.get(wegwerf)).toMatchObject({ wegwerf: true, ip_haeufung: false, schnell: false, domain: "wegwerf.invalid" });
    expect(nach.get(ip1)).toMatchObject({ ip_haeufung: true, ip_anzahl: 3, ip_gruppe: 1 });
    expect(nach.get(ip2)).toMatchObject({ ip_haeufung: true, ip_anzahl: 3, ip_gruppe: 1 });
    expect(nach.get(schnell)).toMatchObject({ schnell: true, ip_haeufung: false });
    expect(nach.get(unauffaellig)).toMatchObject({ wegwerf: false, ip_haeufung: false, schnell: false, ip_gruppe: null });

    const g = gruppen(p!.teilnahmen);
    expect(g.map((x) => x.art)).toEqual(["wegwerf", "ip", "schnell"]);
    expect(g[1].teilnahmen.map((t) => t.id).sort()).toEqual([ip1, ip2].sort());
    expect(g[1].anzahlInAktion).toBe(3);
  });

  it("misst schnell ab der letzten Anmeldung; nach der Bestätigung ändert eine Anmeldung nichts mehr", async () => {
    const b = await betreiber();
    const x = await laufend();
    const email = `fan-schnell-${nummer}@beispiel.invalid`;
    const anmelden = async () => {
      const link = testPruefwert();
      await imVereinsvorgang(db.appSql, x.a, (tx) => tx`
        select intern.anmelden(${x.avA}, 'Erika', 'Beispiel', ${email}, ${email}, false, null,
          'beispiel.invalid', false, ${testPruefwert()}, ${link}, ${testPruefwert()}, ${testPruefwert()}, ${testPruefwert()})`);
      return link;
    };
    await anmelden();
    const [{ id }] = await db.sql`
      update teilnahme set angemeldet_am = now() - interval '1 hour'
      where aktion_je_verein_id = ${x.avA} returning id`;
    // Erneute Anmeldung setzt angemeldet_am auf jetzt (greatest(alt, now())); sofort bestätigt: schnell.
    const link = await anmelden();
    const [{ ergebnis }] = await imVereinsvorgang(db.appSql, x.a, (tx) => tx`
      select intern.bestaetigen(${link}, ${testPruefwert()}) as ergebnis`);
    expect(ergebnis).toBe("bestaetigt");
    expect((await pruefansichtLesen(b.d, b.token, x.avA))!.teilnahmen.find((t) => t.id === id)!.schnell).toBe(true);
    // Nach der Bestätigung bleibt angemeldet_am stehen; eine Bestätigung vor der Anmeldung ist nie schnell.
    const [vorher] = await db.sql`select angemeldet_am from teilnahme where id = ${id}`;
    await anmelden();
    const [nachher] = await db.sql`select angemeldet_am from teilnahme where id = ${id}`;
    expect(nachher.angemeldet_am).toEqual(vorher.angemeldet_am);
    await db.sql`update teilnahme set angemeldet_am = bestaetigt_am + interval '1 hour' where id = ${id}`;
    expect((await pruefansichtLesen(b.d, b.token, x.avA))!.teilnahmen.find((t) => t.id === id)!.schnell).toBe(false);
  });

  it("hält die Schwellen fest [H3]: IP ab 3 in der Aktion, schnell unter 10 Sekunden", async () => {
    const b = await betreiber();
    const x = await laufend();
    const ip = `erfundene-ip-zwei-${nummer}`;
    const zwei = [await teilnahme(x.avA, x.a, { ip }), await teilnahme(x.avB, x.b, { ip })];
    const best = new Date(Date.now() - 3600 * 1000);
    const genau10 = await teilnahme(x.avA, x.a, { bestaetigt: best, angemeldet: new Date(best.getTime() - 10_000) });
    const knapp = await teilnahme(x.avA, x.a, { bestaetigt: best, angemeldet: new Date(best.getTime() - 9_999) });
    const p = await pruefansichtLesen(b.d, b.token, x.avA);
    const nach = new Map(p!.teilnahmen.map((t) => [t.id, t]));
    expect(nach.get(zwei[0])).toMatchObject({ ip_haeufung: false, ip_gruppe: null });
    expect(nach.get(genau10)!.schnell).toBe(false);
    expect(nach.get(knapp)!.schnell).toBe(true);
  });

  it("schreibt beim Anzeigen einen Protokolleintrag, höchstens einen je 5 Sekunden", async () => {
    const b = await betreiber();
    const x = await laufend();
    await pruefansichtLesen(b.d, b.token, x.avA);
    await pruefansichtLesen(b.d, b.token, x.avA);
    const eintraege = await db.sql`
      select objekte from betreiber_protokoll where betreiber_id = ${b.id} and handlung = 'pruefansicht_angezeigt'`;
    expect(eintraege.map((e) => e.objekte)).toEqual([[x.a, x.avA]]);
  });

  it("gibt ohne gültige Sitzung und für eine unbekannte Fassung null", async () => {
    const b = await betreiber();
    const x = await laufend();
    expect(await pruefansichtLesen(b.d, neuesToken(), x.avA)).toBeNull();
    expect(await pruefansichtLesen(b.d, b.token, crypto.randomUUID())).toBeNull();
    expect(await pruefansichtLesen(b.d, b.token, "keine-kennung")).toBeNull();
  });
});

describe("Streichen und Aufheben", () => {
  it("streicht genau die gezeigten Kennungen einer Gruppe; eine später hinzugekommene bleibt", async () => {
    const b = await betreiber();
    const x = await laufend();
    const ip = `erfundene-ip-${nummer}`;
    const t1 = await teilnahme(x.avA, x.a, { ip });
    const t2 = await teilnahme(x.avA, x.a, { ip });
    const t3 = await teilnahme(x.avA, x.a, { ip });
    const gezeigt = gruppen((await pruefansichtLesen(b.d, b.token, x.avA))!.teilnahmen)[0].teilnahmen.map((t) => t.id);
    expect(gezeigt.sort()).toEqual([t1, t2, t3].sort());
    const spaeter = await teilnahme(x.avA, x.a, { ip });

    const r = await streichen(b.d, { token: b.token, origin: ORIGIN, aktionJeVereinId: x.avA, teilnahmen: gezeigt, grund: "haeufung" });
    expect(r).toEqual({ art: "erledigt", gestrichen: 3 });
    for (const t of [t1, t2, t3]) expect(await stand(t)).toEqual({ art: "gestrichen", grund: "haeufung" });
    expect(await stand(spaeter)).toBeNull();

    const [p] = await db.sql`
      select objekte from betreiber_protokoll where betreiber_id = ${b.id} and handlung = 'teilnahme_gestrichen'`;
    expect(p.objekte).toEqual([x.a, x.avA, ...[t1, t2, t3].sort()]);
  });

  it("lässt den Zähler unverändert: Streichungen wirken erst in der Abrechnung", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t = await teilnahme(x.avA, x.a, { wegwerf: true });
    await teilnahme(x.avA, x.a);
    expect(await zaehlend(x.avA)).toBe(2);
    await streichen(b.d, { token: b.token, origin: ORIGIN, aktionJeVereinId: x.avA, teilnahmen: [t], grund: "wegwerf" });
    expect(await zaehlend(x.avA)).toBe(2);
    // Der Geldzähler des Vereins ist intern.zaehlende_teilnahmen; auch die Aktion zeigt weiter 2.
    const seite = await aktionLesen(b.d, b.token, x.aktion);
    expect(seite!.vereine.find((v) => v.verein_id === x.a)!.teilnahmen).toBe(2);
  });

  it("es gilt der Eintrag mit der höchsten nr: streichen, aufheben, wieder streichen", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t = await teilnahme(x.avA, x.a);
    const e = { token: b.token, origin: ORIGIN };
    expect(await streichen(b.d, { ...e, aktionJeVereinId: x.avA, teilnahmen: [t], grund: "muster" })).toMatchObject({ art: "erledigt" });
    expect(await streichungAufheben(b.d, { ...e, teilnahme: t })).toEqual({ art: "erledigt", aktionJeVereinId: x.avA });
    expect(await stand(t)).toEqual({ art: "aufgehoben", grund: null });
    expect(await streichungAufheben(b.d, { ...e, teilnahme: t })).toEqual({ art: "passt_nicht" });
    expect(await streichen(b.d, { ...e, aktionJeVereinId: x.avA, teilnahmen: [t], grund: "hinweis" })).toMatchObject({ art: "erledigt" });
    expect(await stand(t)).toEqual({ art: "gestrichen", grund: "hinweis" });
    const p = await pruefansichtLesen(b.d, b.token, x.avA);
    expect(p!.teilnahmen[0]).toMatchObject({ streichung: "gestrichen", grund: "hinweis" });
    // Es zählt die nr, nicht der Zeitpunkt: ein späterer Eintrag mit älterem Zeitpunkt gilt trotzdem.
    await db.sql`
      insert into teilnahme_streichung (teilnahme_id, art, betreiber_id, zeitpunkt)
      values (${t}, 'aufgehoben', ${b.id}, now() - interval '1 day')`;
    expect(await stand(t)).toEqual({ art: "aufgehoben", grund: null });
    const eintraege = await db.sql`select art from teilnahme_streichung where teilnahme_id = ${t} order by nr`;
    expect(eintraege.map((z) => z.art)).toEqual(["gestrichen", "aufgehoben", "gestrichen", "aufgehoben"]);
    const [h] = await db.sql`
      select objekte from betreiber_protokoll where betreiber_id = ${b.id} and handlung = 'streichung_aufgehoben'`;
    expect(h.objekte).toEqual([x.a, x.avA, t]);
  });

  it("lehnt ab: fremde Fassung, nicht zählend, schon gestrichen (HTF28); unbekannt (HTF26); vor Beginn oder Entwurf (HTF27)", async () => {
    const b = await betreiber();
    const x = await laufend();
    const e = { token: b.token, origin: ORIGIN };
    const eigene = await teilnahme(x.avA, x.a);
    const fremde = await teilnahme(x.avB, x.b);
    const offen = await teilnahme(x.avA, x.a, { bestaetigt: null });
    const s = (teilnahmen: unknown, av = x.avA) => streichen(b.d, { ...e, aktionJeVereinId: av, teilnahmen, grund: "hinweis" });
    expect(await s([eigene, fremde])).toEqual({ art: "passt_nicht" });
    expect(await s([offen])).toEqual({ art: "passt_nicht" });
    // Bestätigt, aber nicht zählend: vor dem Beginn bestätigt.
    const vorBeginn = await teilnahme(x.avA, x.a, { bestaetigt: new Date(Date.now() - 11 * TAG) });
    expect(await s([vorBeginn])).toEqual({ art: "passt_nicht" });
    expect(await stand(eigene)).toBeNull(); // nichts halb gestrichen
    expect(await s([eigene])).toMatchObject({ art: "erledigt" });
    expect(await s([eigene])).toEqual({ art: "passt_nicht" });
    expect(await s([eigene], crypto.randomUUID())).toEqual({ art: "nicht_gefunden" });
    expect(await streichungAufheben(b.d, { ...e, teilnahme: crypto.randomUUID() })).toEqual({ art: "nicht_gefunden" });

    const entwurf = await laufend({ freischalten: false });
    const te = await teilnahme(entwurf.avA, entwurf.a);
    expect(await s([te], entwurf.avA)).toEqual({ art: "zu_frueh" });
    const zukunft = await laufend({ beginn: new Date(Date.now() + TAG) });
    const tz = await teilnahme(zukunft.avA, zukunft.a, { bestaetigt: new Date() });
    expect(await s([tz], zukunft.avA)).toEqual({ art: "zu_frueh" });
    expect(await streichungAufheben(b.d, { ...e, teilnahme: te })).toEqual({ art: "zu_frueh" });
  });

  it("prüft Eingaben vor der Datenbank: Grund aus der Liste, Kennungen als UUID, Herkunft, Sitzung", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t = await teilnahme(x.avA, x.a);
    const e = { token: b.token, origin: ORIGIN, aktionJeVereinId: x.avA };
    expect(await streichen(b.d, { ...e, teilnahmen: [t], grund: "frei erfunden" })).toEqual({ art: "eingabe_fehler" });
    expect(await streichen(b.d, { ...e, teilnahmen: [], grund: "hinweis" })).toEqual({ art: "eingabe_fehler" });
    expect(await streichen(b.d, { ...e, teilnahmen: ["x"], grund: "hinweis" })).toEqual({ art: "eingabe_fehler" });
    expect(await streichen(b.d, { ...e, origin: "https://fremd.invalid", teilnahmen: [t], grund: "hinweis" })).toEqual({
      art: "abgelehnt",
    });
    expect(await streichen(b.d, { ...e, token: neuesToken(), teilnahmen: [t], grund: "hinweis" })).toEqual({ art: "ungueltig" });
    expect(await stand(t)).toBeNull();
    // Eine einzelne Kennung als Text (ein Feld im Formular) geht auch.
    expect(await streichen(b.d, { ...e, teilnahmen: t, grund: "hinweis" })).toEqual({ art: "erledigt", gestrichen: 1 });
  });
});

describe("Tabelle teilnahme_streichung", () => {
  it("wird nur angefügt: kein Ändern, Löschen oder Leeren", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t = await teilnahme(x.avA, x.a);
    await streichen(b.d, { token: b.token, origin: ORIGIN, aktionJeVereinId: x.avA, teilnahmen: [t], grund: "hinweis" });
    await expect(db.sql`update teilnahme_streichung set grund = 'muster' where teilnahme_id = ${t}`).rejects.toThrow(
      /nur angefügt/,
    );
    await expect(db.sql`delete from teilnahme_streichung where teilnahme_id = ${t}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate teilnahme_streichung cascade`).rejects.toThrow(/nur angefügt/);
  });

  it("verlangt einen Grund aus der Liste genau beim Streichen", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t = await teilnahme(x.avA, x.a);
    await expect(
      db.sql`insert into teilnahme_streichung (teilnahme_id, art, grund, betreiber_id) values (${t}, 'gestrichen', null, ${b.id})`,
    ).rejects.toThrow(/check/);
    await expect(
      db.sql`insert into teilnahme_streichung (teilnahme_id, art, grund, betreiber_id) values (${t}, 'gestrichen', 'freitext', ${b.id})`,
    ).rejects.toThrow(/check/);
    await expect(
      db.sql`insert into teilnahme_streichung (teilnahme_id, art, grund, betreiber_id) values (${t}, 'aufgehoben', 'muster', ${b.id})`,
    ).rejects.toThrow(/check/);
  });

  it("ist für keine Rolle der Anwendung lesbar; die inneren Funktionen ruft keine Rolle direkt", async () => {
    for (const rolle of [
      "anon", "authenticated", "service_role", "hometurf_server",
      "fan_vorgang", "verein_zugang", "betreiber_zugang", "sponsor_zugang", "fristen_zugang",
    ]) {
      const [{ darf }] = await db.sql`
        select has_table_privilege(${rolle}, 'public.teilnahme_streichung', 'select, insert, update, delete') as darf`;
      expect(darf, rolle).toBe(false);
      for (const f of ["intern.streichung(uuid)", "intern.auffaelligkeiten(uuid)"]) {
        const [{ x }] = await db.sql`select has_function_privilege(${rolle}, ${f}, 'execute') as x`;
        expect(x, `${rolle} ${f}`).toBe(false);
      }
    }
  });
});

describe("Aktion im Betreiberbereich", () => {
  it("zählt je Verein offene Auffälligkeiten; gestrichene und aufgehobene fallen heraus", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t = await teilnahme(x.avA, x.a, { wegwerf: true });
    await teilnahme(x.avA, x.a, { wegwerf: true });
    await teilnahme(x.avA, x.a);
    const auffaellig = async () => (await aktionLesen(b.d, b.token, x.aktion))!.vereine.find((v) => v.verein_id === x.a)!.auffaellig;
    expect(await auffaellig()).toBe(2);
    await streichen(b.d, { token: b.token, origin: ORIGIN, aktionJeVereinId: x.avA, teilnahmen: [t], grund: "wegwerf" });
    expect(await auffaellig()).toBe(1);
    // Aufgehoben heißt geprüft und behalten: zählt nicht mehr als offen.
    await streichungAufheben(b.d, { token: b.token, origin: ORIGIN, teilnahme: t });
    expect(await auffaellig()).toBe(1);
  });
});

describe("gruppen", () => {
  const basis: GepruefteTeilnahme = {
    id: "", kurznummer: "", domain: null, angemeldet_am: "", bestaetigt_am: "",
    wegwerf: false, ip_haeufung: false, ip_gruppe: null, ip_anzahl: null, ip_erste: null, ip_letzte: null,
    schnell: false, streichung: null, grund: null,
  };
  it("zeigt nur offene: lässt gestrichene, aufgehobene und als geprüft vermerkte weg und ordnet IP-Gruppen nach Nummer", () => {
    const g = gruppen([
      { ...basis, id: "a", ip_haeufung: true, ip_gruppe: 2, ip_anzahl: 4 },
      { ...basis, id: "b", ip_haeufung: true, ip_gruppe: 1, ip_anzahl: 3 },
      { ...basis, id: "c", ip_haeufung: true, ip_gruppe: 1, ip_anzahl: 3, streichung: "gestrichen", grund: "haeufung" },
      { ...basis, id: "d", wegwerf: true, streichung: "aufgehoben" },
      { ...basis, id: "e" },
      { ...basis, id: "f", wegwerf: true, streichung: "behalten" },
      { ...basis, id: "g", wegwerf: true },
    ]);
    expect(g.map((x) => [x.art, x.nummer, x.teilnahmen.map((t) => t.id)])).toEqual([
      ["wegwerf", undefined, ["g"]],
      ["ip", 1, ["b"]],
      ["ip", 2, ["a"]],
    ]);
  });
});

describe("Geprüft, bleibt", () => {
  it("vermerkt offene Teilnahmen als geprüft: sie zählen weiter, sind nicht mehr offen auffällig, mit Protokoll", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t1 = await teilnahme(x.avA, x.a, { wegwerf: true });
    const t2 = await teilnahme(x.avA, x.a, { wegwerf: true });
    const e = { token: b.token, origin: ORIGIN };
    const r = await behalten(b.d, { ...e, aktionJeVereinId: x.avA, teilnahmen: [t1] });
    expect(r).toEqual({ art: "erledigt", behalten: 1 });
    expect(await stand(t1)).toEqual({ art: "behalten", grund: null });
    expect(await stand(t2)).toBeNull();
    expect(await zaehlend(x.avA)).toBe(2);
    const seite = await aktionLesen(b.d, b.token, x.aktion);
    const verein = seite!.vereine.find((v) => v.verein_id === x.a)!;
    expect(verein.teilnahmen).toBe(2);
    expect(verein.auffaellig).toBe(1);
    const p = await pruefansichtLesen(b.d, b.token, x.avA);
    expect(p!.teilnahmen.find((t) => t.id === t1)).toMatchObject({ streichung: "behalten", grund: null });
    expect(gruppen(p!.teilnahmen).flatMap((g) => g.teilnahmen.map((t) => t.id))).toEqual([t2]);
    const [h] = await db.sql`
      select objekte from betreiber_protokoll where betreiber_id = ${b.id} and handlung = 'teilnahme_behalten'`;
    expect(h.objekte).toEqual([x.a, x.avA, t1]);
  });

  it("nur offene: zweites Vermerken, Gestrichene und Aufgehobene lehnt es ab; Streichen geht danach weiter", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t = await teilnahme(x.avA, x.a);
    const e = { token: b.token, origin: ORIGIN };
    const v = (teilnahmen: unknown) => behalten(b.d, { ...e, aktionJeVereinId: x.avA, teilnahmen });
    expect(await v([t])).toMatchObject({ art: "erledigt" });
    expect(await v([t])).toEqual({ art: "passt_nicht" });
    expect(await streichen(b.d, { ...e, aktionJeVereinId: x.avA, teilnahmen: [t], grund: "hinweis" })).toMatchObject({
      art: "erledigt",
    });
    expect(await stand(t)).toEqual({ art: "gestrichen", grund: "hinweis" });
    expect(await v([t])).toEqual({ art: "passt_nicht" });
    await streichungAufheben(b.d, { ...e, teilnahme: t });
    expect(await v([t])).toEqual({ art: "passt_nicht" });
    const eintraege = await db.sql`select art from teilnahme_streichung where teilnahme_id = ${t} order by nr`;
    expect(eintraege.map((z) => z.art)).toEqual(["behalten", "gestrichen", "aufgehoben"]);
  });

  it("lehnt ab: fremde Fassung oder nicht zählend (HTF28), unbekannt, vor Beginn oder Entwurf (HTF27), nach dem Einfrieren (HTF29)", async () => {
    const b = await betreiber();
    const x = await laufend();
    const e = { token: b.token, origin: ORIGIN };
    const eigene = await teilnahme(x.avA, x.a);
    const fremde = await teilnahme(x.avB, x.b);
    const unbestaetigt = await teilnahme(x.avA, x.a, { bestaetigt: null });
    const v = (teilnahmen: unknown, av = x.avA) => behalten(b.d, { ...e, aktionJeVereinId: av, teilnahmen });
    expect(await v([eigene, fremde])).toEqual({ art: "passt_nicht" });
    expect(await v([unbestaetigt])).toEqual({ art: "passt_nicht" });
    expect(await stand(eigene)).toBeNull(); // nichts halb vermerkt
    expect(await v([eigene], crypto.randomUUID())).toEqual({ art: "nicht_gefunden" });

    const entwurf = await laufend({ freischalten: false });
    expect(await v([await teilnahme(entwurf.avA, entwurf.a)], entwurf.avA)).toEqual({ art: "zu_frueh" });
    const zukunft = await laufend({ beginn: new Date(Date.now() + TAG) });
    const tz = await teilnahme(zukunft.avA, zukunft.a, { bestaetigt: new Date() });
    expect(await v([tz], zukunft.avA)).toEqual({ art: "zu_frueh" });

    const beendet = await laufend({ beginn: new Date(Date.now() - 20 * TAG), ende: new Date(Date.now() - 5 * TAG) });
    const tb = await teilnahme(beendet.avA, beendet.a, { bestaetigt: new Date(Date.now() - 10 * TAG) });
    await db.sql`select intern.abrechnung_einfrieren(${beendet.aktion}, 'hand', ${b.id})`;
    expect(await v([tb], beendet.avA)).toEqual({ art: "schon_eingefroren" });
  });

  it("zählt in der Abrechnung als gezählt, nur Gestrichene fallen heraus (Regel 10)", async () => {
    const b = await betreiber();
    const x = await laufend({ beginn: new Date(Date.now() - 20 * TAG), ende: new Date(Date.now() - 5 * TAG) });
    const zeit = { bestaetigt: new Date(Date.now() - 10 * TAG) };
    const geprueft = await teilnahme(x.avA, x.a, { ...zeit, wegwerf: true });
    const gestrichen = await teilnahme(x.avA, x.a, { ...zeit, wegwerf: true });
    await teilnahme(x.avA, x.a, zeit);
    const e = { token: b.token, origin: ORIGIN, aktionJeVereinId: x.avA };
    expect(await behalten(b.d, { ...e, teilnahmen: [geprueft] })).toMatchObject({ art: "erledigt" });
    expect(await streichen(b.d, { ...e, teilnahmen: [gestrichen], grund: "wegwerf" })).toMatchObject({ art: "erledigt" });
    await db.sql`select intern.abrechnung_einfrieren(${x.aktion}, 'hand', ${b.id})`;
    const [z] = await db.sql`
      select v.gezaehlt, v.gestrichen from abrechnung_verein v where v.aktion_je_verein_id = ${x.avA}`;
    expect(z).toEqual({ gezaehlt: 2, gestrichen: 1 });
  });

  it("prüft Eingaben vor der Datenbank: Kennungen als UUID, Herkunft, Sitzung", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t = await teilnahme(x.avA, x.a);
    const e = { token: b.token, origin: ORIGIN, aktionJeVereinId: x.avA };
    expect(await behalten(b.d, { ...e, teilnahmen: [] })).toEqual({ art: "eingabe_fehler" });
    expect(await behalten(b.d, { ...e, teilnahmen: ["x"] })).toEqual({ art: "eingabe_fehler" });
    expect(await behalten(b.d, { ...e, origin: "https://fremd.invalid", teilnahmen: [t] })).toEqual({ art: "abgelehnt" });
    expect(await behalten(b.d, { ...e, token: neuesToken(), teilnahmen: [t] })).toEqual({ art: "ungueltig" });
    expect(await stand(t)).toBeNull();
    expect(await behalten(b.d, { ...e, teilnahmen: t })).toEqual({ art: "erledigt", behalten: 1 });
  });

  it("verlangt beim Vermerk keinen Grund und lässt keinen zu", async () => {
    const b = await betreiber();
    const x = await laufend();
    const t = await teilnahme(x.avA, x.a);
    await expect(
      db.sql`insert into teilnahme_streichung (teilnahme_id, art, grund, betreiber_id) values (${t}, 'behalten', 'muster', ${b.id})`,
    ).rejects.toThrow(/check/);
    await expect(
      db.sql`insert into teilnahme_streichung (teilnahme_id, art, grund, betreiber_id) values (${t}, 'unbekannt', null, ${b.id})`,
    ).rejects.toThrow(/check/);
  });
});
