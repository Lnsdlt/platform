import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { kampagnentyp } from "@/kampagnentypen";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeBetriebseinstellungAn,
  legeFanAn,
  legeSponsorAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinAn,
  type AktionsEinstellungen,
  type Texte,
} from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { fristenAbarbeiten } from "@/lib/fan/fristen";
import { imFristenzugang } from "@/lib/db/vereinsvorgang";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { abrechnungEinfrieren } from "./abrechnung";
import { aktionLesen } from "./aktionen";
import { pruefansichtLesen, streichen, streichungAufheben } from "./streichen";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Einfrieren am Stichtag (Plan 4b, Abschnitte 1, 2 und 5, Zeile C1) gegen eine echte
// Testdatenbank. Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const TAG = 24 * 3600 * 1000;
const STUNDE = 3600 * 1000;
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
  const mail = `betrieb-abrechnung-${++nummer}@beispiel.invalid`;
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
  return { id: id as string, token, d, g: { token, origin: ORIGIN } };
}

/** Bestätigte Teilnahme mit festem Zeitpunkt der Bestätigung, oder unbestätigt mit null. */
async function teilnahme(av: string, verein: string, bestaetigt: Date | null = new Date(Date.now() - 5 * TAG)) {
  const id = await legeTeilnahmeAn(db.sql, av, await legeFanAn(db.sql, verein), false);
  if (bestaetigt) {
    await db.sql`
      update teilnahme set angemeldet_am = ${new Date(bestaetigt.getTime() - 600_000)}, bestaetigt_am = ${bestaetigt}
      where id = ${id}`;
  }
  return id;
}

/** Freigeschaltete Aktion: 10 Tage vor jetzt begonnen, vor 3 Tagen beendet, Nachfrist 24 Stunden. */
async function beendet(e: Partial<AktionsEinstellungen> = {}) {
  const sponsor = await legeSponsorAn(db.sql);
  return legeAktionAn(db.sql, {
    sponsorId: sponsor,
    texte,
    beginn: new Date(Date.now() - 10 * TAG),
    ende: new Date(Date.now() - 3 * TAG),
    nachfristStunden: 24,
    betragCent: 300,
    obergrenzeCent: 1000,
    ...e,
  });
}

async function verein(aktion: string, zugesagt = true) {
  const v = await legeVereinAn(db.sql, `TSV Abrechnung ${++nummer}`);
  return { v, av: await legeAktionJeVereinAn(db.sql, aktion, v, zugesagt) };
}

async function rueckzug(av: string, nachFreischaltung: boolean, betreiberId: string) {
  await db.sql`
    insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
    values (${av}, ${nachFreischaltung}, 'sonstiges', ${betreiberId})`;
}

async function zeilen(aktion: string) {
  return db.sql`
    select rv.aktion_je_verein_id as av, rv.gezaehlt, rv.gestrichen, rv.grundbetrag_cent as cent
    from abrechnung_verein rv join abrechnung r on r.id = rv.abrechnung_id
    where r.aktion_id = ${aktion}`;
}

describe("Grundbetrag: Datenbank und Kampagnentyp rechnen gleich (Regel 10)", () => {
  it("für viele Fälle, mit Obergrenze und großen Zahlen", async () => {
    const typ = kampagnentyp("geld_je_teilnahme");
    const faelle: [number, number, number][] = [];
    for (const betrag of [1, 2, 3, 50, 299, 300, 1000, 99_999, 2 ** 31 - 1]) {
      for (const obergrenze of [betrag, betrag + 1, 1000, 50_000, 2 ** 31 - 1].filter((o) => o >= betrag && o <= 2 ** 31 - 1)) {
        for (const n of [0, 1, 2, 3, 7, 333, 334, 1000, 100_000, 2 ** 31 - 1]) faelle.push([n, betrag, obergrenze]);
      }
    }
    const db_ = await db.sql`
      select intern.abrechnung_geld_je_teilnahme(f.n, f.b, f.o) as cent
      from unnest(${faelle.map((f) => f[0])}::int[], ${faelle.map((f) => f[1])}::int[], ${faelle.map((f) => f[2])}::int[])
        with ordinality as f(n, b, o, i)
      order by f.i`;
    expect(db_.length).toBe(faelle.length);
    faelle.forEach(([n, b, o], i) => {
      const e = typ.einstellungenPruefen({ betragCent: b, obergrenzeCent: o });
      expect(db_[i].cent, `${n} × ${b} bis ${o}`).toBe(typ.stand(e, n).erreichtCent);
    });
  });
});

describe("Einfrieren", () => {
  it("rechnet je Verein gezählt, gestrichen und Grundbetrag; nur Vereine mit Zusage, ohne Rückzug im Entwurf", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const a = await verein(aktion);
    const zurueck = await verein(aktion);
    const ohneZusage = await verein(aktion, false);
    const imEntwurf = await verein(aktion);
    const klein = await verein(aktion);
    const leer = await verein(aktion); // mit Zusage, ohne Teilnahme

    const jetzt = Date.now();
    const zaehlendA = [
      await teilnahme(a.av, a.v),
      await teilnahme(a.av, a.v),
      await teilnahme(a.av, a.v),
      await teilnahme(a.av, a.v),
      await teilnahme(a.av, a.v, new Date(jetzt - 3 * TAG + 12 * STUNDE)), // in der Nachfrist
      await teilnahme(a.av, a.v),
      await teilnahme(a.av, a.v),
    ];
    await teilnahme(a.av, a.v, null); // unbestätigt
    await teilnahme(a.av, a.v, new Date(jetzt - 11 * TAG)); // vor dem Beginn
    await teilnahme(a.av, a.v, new Date(jetzt - 3 * TAG + 25 * STUNDE)); // nach der Nachfrist
    // Zwei gestrichen, eine gestrichen und wieder aufgehoben.
    expect(await streichen(b.d, { ...b.g, aktionJeVereinId: a.av, teilnahmen: zaehlendA.slice(0, 3), grund: "wegwerf" }))
      .toMatchObject({ art: "erledigt" });
    expect(await streichungAufheben(b.d, { ...b.g, teilnahme: zaehlendA[2] })).toMatchObject({ art: "erledigt" });

    await teilnahme(zurueck.av, zurueck.v);
    await teilnahme(zurueck.av, zurueck.v);
    await rueckzug(zurueck.av, true, b.id);
    await rueckzug(imEntwurf.av, false, b.id);
    await teilnahme(klein.av, klein.v);

    expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion })).toEqual({ art: "erledigt", vereine: 4 });

    const z = new Map((await zeilen(aktion)).map((r) => [r.av, r]));
    expect([...z.keys()].sort()).toEqual([a.av, zurueck.av, klein.av, leer.av].sort());
    expect(z.has(ohneZusage.av)).toBe(false);
    expect(z.has(imEntwurf.av)).toBe(false);
    // A: 7 zählende, 2 gestrichen, 5 gezählt, 5 × 3 € = 15 €, Obergrenze 10 €.
    expect(z.get(a.av)).toMatchObject({ gezaehlt: 5, gestrichen: 2, cent: 1000 });
    expect(z.get(zurueck.av)).toMatchObject({ gezaehlt: 2, gestrichen: 0, cent: 600 });
    expect(z.get(klein.av)).toMatchObject({ gezaehlt: 1, gestrichen: 0, cent: 300 });
    expect(z.get(leer.av)).toMatchObject({ gezaehlt: 0, gestrichen: 0, cent: 0 });

    // Summe gezählt + gestrichen = alle zählenden Teilnahmen der Aktion.
    const [{ alle }] = await db.sql`
      select sum(intern.zaehlende_teilnahmen(av.id))::int as alle from aktion_je_verein av where av.aktion_id = ${aktion}`;
    const summe = [...z.values()].reduce((s, r) => s + r.gezaehlt + r.gestrichen, 0);
    expect(summe).toBe(alle);

    // Jederzeit aus teilnahme und teilnahme_streichung nachrechenbar.
    const nach = await db.sql`
      select av.id as av,
             count(*) filter (where s.art is distinct from 'gestrichen')::int as gezaehlt,
             count(*) filter (where s.art = 'gestrichen')::int as gestrichen
      from aktion_je_verein av
      join aktion x on x.id = av.aktion_id
      join teilnahme t on t.aktion_je_verein_id = av.id
      left join lateral (
        select ts.art from teilnahme_streichung ts where ts.teilnahme_id = t.id order by ts.nr desc limit 1) s on true
      where av.aktion_id = ${aktion} and t.bestaetigt_am >= x.beginn
        and t.bestaetigt_am < x.ende + make_interval(hours => x.nachfrist_stunden)
      group by av.id`;
    for (const r of nach) {
      if (!z.has(r.av)) continue;
      expect({ gezaehlt: z.get(r.av)!.gezaehlt, gestrichen: z.get(r.av)!.gestrichen }).toEqual({
        gezaehlt: r.gezaehlt,
        gestrichen: r.gestrichen,
      });
    }

    const [p] = await db.sql`
      select p.betreiber_id, p.objekte, r.art, r.betreiber_id as r_betreiber
      from betreiber_protokoll p join abrechnung r on r.id = p.objekte[2]
      where p.handlung = 'abrechnung_eingefroren' and p.objekte[1] = ${aktion}`;
    expect(p).toMatchObject({ betreiber_id: b.id, art: "hand", r_betreiber: b.id });
  });

  it("geht genau einmal, auch bei gleichzeitigem Aufruf", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const a = await verein(aktion);
    await teilnahme(a.av, a.v);
    const r = await Promise.all([
      abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion }),
      abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion }),
      abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion }),
    ]);
    expect(r.map((x) => x.art).sort()).toEqual(["erledigt", "schon_eingefroren", "schon_eingefroren"]);
    const [{ n }] = await db.sql`select count(*)::int as n from abrechnung where aktion_id = ${aktion}`;
    expect(n).toBe(1);
    expect(await zeilen(aktion)).toHaveLength(1);
  });

  it("eine gleichzeitige Streichung wartet auf die Sperre und wird danach abgelehnt", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const a = await verein(aktion);
    const t = await teilnahme(a.av, a.v);
    let streichung: Promise<{ art: string }> | undefined;
    await db.sql.begin(async (tx) => {
      await tx`select intern.abrechnung_einfrieren(${aktion}, 'hand', ${b.id})`;
      streichung = streichen(b.d, { ...b.g, aktionJeVereinId: a.av, teilnahmen: [t], grund: "hinweis" });
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(await streichung).toEqual({ art: "schon_eingefroren" });
    expect(await zeilen(aktion)).toEqual([expect.objectContaining({ gezaehlt: 1, gestrichen: 0 })]);
    const [{ n }] = await db.sql`select count(*)::int as n from teilnahme_streichung where teilnahme_id = ${t}`;
    expect(n).toBe(0);
  });

  it("lehnt ab: zu früh, im Entwurf, unbekannt, ohne Sitzung", async () => {
    const b = await betreiber();
    // Ende plus Nachfrist vorbei, aber die Stunde Abstand noch nicht [H4].
    const knapp = await beendet({ ende: new Date(Date.now() - 24 * STUNDE - 30 * 60_000) });
    expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: knapp })).toEqual({ art: "einfrieren_zu_frueh" });
    const laufend = await beendet({ ende: new Date(Date.now() + TAG) });
    expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: laufend })).toEqual({ art: "einfrieren_zu_frueh" });
    const entwurf = await beendet({ freischalten: false });
    expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: entwurf })).toEqual({ art: "einfrieren_zu_frueh" });
    expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: crypto.randomUUID() })).toEqual({ art: "nicht_gefunden" });
    expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: "x" })).toEqual({ art: "nicht_gefunden" });
    expect(await abrechnungEinfrieren(b.d, { ...b.g, token: neuesToken(), aktionId: knapp })).toEqual({ art: "ungueltig" });
    expect(await abrechnungEinfrieren(b.d, { ...b.g, origin: "https://fremd.invalid", aktionId: knapp })).toEqual({
      art: "abgelehnt",
    });
    const [{ n }] = await db.sql`select count(*)::int as n from abrechnung where aktion_id in (${knapp}, ${laufend}, ${entwurf})`;
    expect(n).toBe(0);
  });

  it("danach: kein Streichen und Aufheben, die Prüfansicht zeigt nur noch Zahlen", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const a = await verein(aktion);
    const t1 = await teilnahme(a.av, a.v);
    const t2 = await teilnahme(a.av, a.v);
    await streichen(b.d, { ...b.g, aktionJeVereinId: a.av, teilnahmen: [t1], grund: "muster" });
    await abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion });
    expect(await streichen(b.d, { ...b.g, aktionJeVereinId: a.av, teilnahmen: [t2], grund: "muster" })).toEqual({
      art: "schon_eingefroren",
    });
    expect(await streichungAufheben(b.d, { ...b.g, teilnahme: t1 })).toEqual({ art: "schon_eingefroren" });
    const p = await pruefansichtLesen(b.d, b.token, a.av);
    expect(p).toMatchObject({ abgerechnet: true, teilnahmen: [], gestrichen_nach_grund: { muster: 1 } });
  });

  it("zeigt die Abrechnung auf der Seite der Aktion", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const a = await verein(aktion);
    await teilnahme(a.av, a.v);
    const vorher = await aktionLesen(b.d, b.token, aktion);
    expect(vorher!.abrechnung).toBeNull();
    const zeile = (x: typeof vorher) => x!.vereine.find((v) => v.aktion_je_verein_id === a.av)!;
    expect(zeile(vorher).abrechnung).toBeNull();
    const [{ ab, pe }] = await db.sql`
      select ende + make_interval(hours => nachfrist_stunden + 1) as ab, ende + make_interval(days => pruef_frist_tage) as pe
      from aktion where id = ${aktion}`;
    expect(new Date(vorher!.einfrieren_ab!).getTime()).toBe(ab.getTime());
    expect(new Date(vorher!.pruef_ende!).getTime()).toBe(pe.getTime());
    await abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion });
    const nachher = await aktionLesen(b.d, b.token, aktion);
    expect(nachher!.abrechnung).toMatchObject({ art: "hand" });
    expect(zeile(nachher).abrechnung).toEqual({ gezaehlt: 1, gestrichen: 0, grundbetrag_cent: 300 });
  });
});

describe("Täglicher Lauf, Teil abrechnung (C1b)", () => {
  /** Aktion, deren Prüffrist vor einer Stunde endete: Ende vor 3 Tagen plus Stunde, Prüffrist 3 Tage. */
  async function faellig() {
    return beendet({ ende: new Date(Date.now() - 3 * TAG - STUNDE), pruefFristTage: 3, loeschfristOhneWerbungTage: 3 });
  }
  async function abrechnungVon(aktion: string) {
    const [r] = await db.sql`select art, betreiber_id from abrechnung where aktion_id = ${aktion}`;
    return r;
  }

  it("friert nach dem Ende der Prüffrist ein, als erster Teil vor dem Löschen", async () => {
    const aktion = await faellig();
    const a = await verein(aktion);
    const t = await teilnahme(a.av, a.v, new Date(Date.now() - 4 * TAG));
    await db.sql`update teilnahme set pruef_domain = 'beispiel.invalid', pruef_ip_wert = 'erfunden' where id = ${t}`;
    // Noch in der Prüffrist: nichts.
    const vorher = await beendet({ ende: new Date(Date.now() - 2 * TAG), pruefFristTage: 3, loeschfristOhneWerbungTage: 3 });
    const bericht = await fristenAbarbeiten({ sql: db.appSql });
    expect(bericht.abrechnung).toBeGreaterThanOrEqual(1);
    expect(await abrechnungVon(aktion)).toEqual({ art: "automatisch", betreiber_id: null });
    expect(await abrechnungVon(vorher)).toBeUndefined();
    expect(await zeilen(aktion)).toEqual([expect.objectContaining({ av: a.av, gezaehlt: 1, gestrichen: 0, cent: 300 })]);
    // Im selben Lauf danach: pruefung leert die Merkmale, die Teilnahme bleibt gezählt.
    const [z] = await db.sql`select pruef_domain, pruef_ip_wert, bestaetigt_am from teilnahme where id = ${t}`;
    expect([z.pruef_domain, z.pruef_ip_wert]).toEqual([null, null]);
    expect(z.bestaetigt_am).not.toBeNull();
    // Schlüssel des Berichts: abrechnung zuerst.
    expect(Object.keys(bericht)[0]).toBe("abrechnung");
    // Ein zweiter Lauf friert nichts mehr ein.
    await fristenAbarbeiten({ sql: db.appSql });
    const [{ n }] = await db.sql`select count(*)::int as n from abrechnung where aktion_id = ${aktion}`;
    expect(n).toBe(1);
  });

  it("eine scheiternde Aktion hält den Lauf nicht auf und bleibt ohne Abrechnung", async () => {
    // Der Lauf geht nach Kennung vor: die kleinste und die größte scheitern, die mittlere nicht.
    // So liegt die gute Aktion sicher hinter einer gescheiterten.
    const [erste, gut, letzte] = (await Promise.all([faellig(), faellig(), faellig()])).sort();
    const merkmal = async (aktion: string) => {
      const a = await verein(aktion);
      const t = await teilnahme(a.av, a.v, new Date(Date.now() - 4 * TAG));
      // IP-Prüfwert statt Domain: Die Domain entfernt schon das Löschen des Fans nach der Löschfrist.
      await db.sql`update teilnahme set pruef_ip_wert = 'erfunden' where id = ${t}`;
      return t;
    };
    const tKaputt = await merkmal(erste);
    const tGut = await merkmal(gut);
    // Nur in der Testdatenbank: Betrag und Obergrenze fehlen, das Einfrieren scheitert.
    await db.sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from aktion_geld_je_teilnahme where aktion_id in (${erste}, ${letzte})`;
    });
    // Der ganze Lauf: Er endet ohne Fehler, und die Teile nach abrechnung laufen weiter.
    const bericht = await fristenAbarbeiten({ sql: db.appSql });
    expect(bericht.abrechnung).toBeGreaterThanOrEqual(1);
    expect(await abrechnungVon(erste)).toBeUndefined();
    expect(await abrechnungVon(letzte)).toBeUndefined();
    expect(await abrechnungVon(gut)).toMatchObject({ art: "automatisch" });
    // Ohne Abrechnung bleiben die Prüfmerkmale; mit ihr löscht sie der Teil pruefung im selben Lauf.
    const ip = async (t: string) => (await db.sql`select pruef_ip_wert from teilnahme where id = ${t}`)[0].pruef_ip_wert;
    expect(await ip(tKaputt)).toBe("erfunden");
    expect(await ip(tGut)).toBeNull();
  });

  it("lässt Entwürfe und schon eingefrorene Aktionen in Ruhe", async () => {
    const b = await betreiber();
    const entwurf = await beendet({
      ende: new Date(Date.now() - 3 * TAG - STUNDE), pruefFristTage: 3, loeschfristOhneWerbungTage: 3, freischalten: false,
    });
    const hand = await faellig();
    await db.sql`select intern.abrechnung_einfrieren(${hand}, 'hand', ${b.id})`;
    await imFristenzugang(db.appSql, (tx) => tx`select intern.fristen('abrechnung')`);
    expect(await abrechnungVon(entwurf)).toBeUndefined();
    expect(await abrechnungVon(hand)).toEqual({ art: "hand", betreiber_id: b.id });
  });
});

describe("Tabellen abrechnung und abrechnung_verein", () => {
  it("werden nur angefügt: kein Ändern, Löschen oder Leeren", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    const a = await verein(aktion);
    await teilnahme(a.av, a.v);
    await abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion });
    await expect(db.sql`update abrechnung set art = 'automatisch' where aktion_id = ${aktion}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`delete from abrechnung where aktion_id = ${aktion}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`update abrechnung_verein set gezaehlt = 99 where aktion_je_verein_id = ${a.av}`).rejects.toThrow(
      /nur angefügt/,
    );
    await expect(db.sql`delete from abrechnung_verein where aktion_je_verein_id = ${a.av}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate abrechnung_verein cascade`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate abrechnung cascade`).rejects.toThrow(/nur angefügt/);
  });

  it("Art und Betreiber passen zusammen; automatisch ohne Betreiber, ins Protokoll mit leerer betreiber_id", async () => {
    const b = await betreiber();
    const aktion = await beendet();
    await expect(
      db.sql`insert into abrechnung (aktion_id, art, betreiber_id) values (${aktion}, 'automatisch', ${b.id})`,
    ).rejects.toThrow(/check/);
    await expect(db.sql`insert into abrechnung (aktion_id, art) values (${aktion}, 'hand')`).rejects.toThrow(/check/);
    await db.sql`select intern.abrechnung_einfrieren(${aktion}, 'automatisch', null)`;
    const [p] = await db.sql`
      select betreiber_id from betreiber_protokoll where handlung = 'abrechnung_eingefroren' and objekte[1] = ${aktion}`;
    expect(p.betreiber_id).toBeNull();
  });

  it("sind für keine Rolle der Anwendung lesbar; die inneren Funktionen ruft keine Rolle direkt", async () => {
    for (const rolle of [
      "anon", "authenticated", "service_role", "hometurf_server",
      "fan_vorgang", "verein_zugang", "betreiber_zugang", "sponsor_zugang", "fristen_zugang",
    ]) {
      for (const t of ["public.abrechnung", "public.abrechnung_verein"]) {
        const [{ darf }] = await db.sql`select has_table_privilege(${rolle}, ${t}, 'select, insert, update, delete') as darf`;
        expect(darf, `${rolle} ${t}`).toBe(false);
      }
      for (const f of [
        "intern.abrechnung_einfrieren(uuid, text, uuid)",
        "intern.abrechnung_geld_je_teilnahme(integer, integer, integer)",
        "intern.pruef_ende(uuid)",
        "intern.einfrieren_ab(uuid)",
      ]) {
        const [{ x }] = await db.sql`select has_function_privilege(${rolle}, ${f}, 'execute') as x`;
        expect(x, `${rolle} ${f}`).toBe(false);
      }
    }
  });
});

describe("Bedingungen an die Aktion [H1]", () => {
  it("verlangen Prüffrist × 24 > Nachfrist + 1 und Löschfrist ohne Werbung ≥ Prüffrist", async () => {
    await expect(beendet({ pruefFristTage: 2, nachfristStunden: 47 })).rejects.toMatchObject({
      constraint_name: "aktion_pruef_frist_check",
    });
    await expect(beendet({ pruefFristTage: 0, nachfristStunden: 0 })).rejects.toMatchObject({
      constraint_name: "aktion_pruef_frist_check",
    });
    await expect(beendet({ pruefFristTage: 31, loeschfristOhneWerbungTage: 30 })).rejects.toMatchObject({
      constraint_name: "aktion_loeschfrist_check",
    });
    // Grenzfälle, die gehen.
    await beendet({ pruefFristTage: 2, nachfristStunden: 46 });
    await beendet({ pruefFristTage: 30, loeschfristOhneWerbungTage: 30 });
  });
});
