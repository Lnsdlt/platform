import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
import { imVereinsvorgang } from "@/lib/db/vereinsvorgang";
import { neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { vereinsAktionen } from "@/lib/verein/zusage";
import { abrechnungEinfrieren } from "./abrechnung";
import { aktionenLesen } from "./aktionen";
import {
  auszahlungsCsv,
  auszahlungslisteLesen,
  buchen,
  buchungPruefen,
  csvBetrag,
  csvDateiname,
  csvText,
  vorschauNach,
  type Auszahlungsliste,
} from "./auszahlung";
import { betreiberSitzungPruefwert, betriebsStartseite, type BetriebsAbhaengigkeiten } from "./zugang";

// Korrekturen und Auszahlungsliste (Plan 4b, Abschnitte 7 und 8, Zeile D) gegen eine echte
// Testdatenbank. Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const TAG = 24 * 3600 * 1000;
const ORIGIN = "http://localhost:3000";
const BERLIN = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" });
const heute = () => BERLIN.format(new Date());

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
  const mail = `betrieb-auszahlung-${++nummer}@beispiel.invalid`;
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
  } as unknown as BetriebsAbhaengigkeiten;
  return { id: id as string, token, d, g: { token, origin: ORIGIN } };
}

type Betreiber = Awaited<ReturnType<typeof betreiber>>;

async function verein(aktion: string) {
  const name = `SV Auszahlung ${++nummer}`;
  const v = await legeVereinAn(db.sql, name);
  const person = await legeAnsprechpersonAn(db.sql, v, `vorstand-auszahlung-${nummer}@beispiel.invalid`);
  const av = await legeAktionJeVereinAn(db.sql, aktion, v, true);
  const token = neuesToken();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${v}, now() + interval '7 days')`;
  return { v, av, name, token };
}

async function teilnahme(av: string, v: string) {
  const fan = await legeFanAn(db.sql, v);
  const id = await legeTeilnahmeAn(db.sql, av, fan, false);
  const bestaetigt = new Date(Date.now() - 5 * TAG);
  await db.sql`
    update teilnahme set angemeldet_am = ${new Date(bestaetigt.getTime() - 600_000)}, bestaetigt_am = ${bestaetigt}
    where id = ${id}`;
}

/** Beendete Aktion mit 3 € je Teilnahme: Verein A mit 3 Teilnahmen (9 €), Verein B ohne (0 €). */
async function szenario(einfrieren = true) {
  const b = await betreiber();
  const aktion = await legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Bäckerei ${++nummer}`),
    texte,
    beginn: new Date(Date.now() - 10 * TAG),
    ende: new Date(Date.now() - 3 * TAG),
    nachfristStunden: 24,
    betragCent: 300,
    obergrenzeCent: 1000,
  });
  const a = await verein(aktion);
  const vb = await verein(aktion);
  for (let i = 0; i < 3; i++) await teilnahme(a.av, a.v);
  if (einfrieren) expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });
  return { b, aktion, a, vb };
}

async function liste(b: Betreiber, aktion: string): Promise<Auszahlungsliste> {
  return (await auszahlungslisteLesen(b.d, b.token, aktion))!;
}

async function zeile(b: Betreiber, aktion: string, name: string) {
  return (await liste(b, aktion)).vereine!.find((z) => z.verein === name)!;
}

/** Aktueller Stand eines Vereins wie in der Vorschau: Zahl seiner Einträge. */
async function standJetzt(rv: string) {
  const [{ n }] = await db.sql`
    select (select count(*) from abrechnung_korrektur where abrechnung_verein_id = ${rv}::uuid)
         + (select count(*) from auszahlung_vermerk where abrechnung_verein_id = ${rv}::uuid) as n`;
  return String(n);
}

/** Buchung wie aus der Oberfläche, mit aktuellem Stand. Ohne die Aktion im Ergebnis. */
async function buche(
  b: Betreiber,
  rv: string,
  art: string,
  betrag: string,
  mehr: { grund?: string; datum?: string; stand?: string } = {},
): Promise<{ art: string }> {
  const r = await buchen(b.d, {
    ...b.g,
    abrechnungVereinId: rv,
    art,
    betrag,
    grund: mehr.grund ?? null,
    datum: mehr.datum ?? null,
    stand: mehr.stand ?? (kennungsform(rv) ? await standJetzt(rv) : "0"),
  });
  return { art: r.art };
}
const kennungsform = (x: string) => /^[0-9a-f-]{36}$/.test(x);
/** Korrektur mit Vorzeichen: minus kürzt, plus erhöht. */
const korrektur = (b: Betreiber, rv: string, betrag: string, grund = "nachzahlung") =>
  betrag.startsWith("-")
    ? buche(b, rv, "kuerzen", betrag.slice(1), { grund })
    : buche(b, rv, "erhoehen", betrag, { grund });
/** Vermerk mit Vorzeichen: plus ausgezahlt, minus zurückerhalten. */
const vermerk = (b: Betreiber, rv: string, betrag: string, tag = heute()) =>
  betrag.startsWith("-")
    ? buche(b, rv, "rueckzahlung", betrag.slice(1), { datum: tag })
    : buche(b, rv, "auszahlung", betrag, { datum: tag });

describe("Auszahlungsliste (Abschnitt 8)", () => {
  it("eine Zeile je Verein der Abrechnung, auch mit 0 €, nur Zahlen und Namen", async () => {
    const s = await szenario();
    const l = await liste(s.b, s.aktion);
    expect(l.aktion_id).toBe(s.aktion);
    expect(l.eingefroren_am).not.toBeNull();
    expect(l.vereine).toHaveLength(2);
    const a = l.vereine!.find((z) => z.verein === s.a.name)!;
    const b = l.vereine!.find((z) => z.verein === s.vb.name)!;
    expect(a).toMatchObject({
      gezaehlt: 3,
      gestrichen: 0,
      grundbetrag_cent: 900,
      korrekturen_cent: 0,
      summe_cent: 900,
      vermerkt_cent: 0,
      offen_cent: 900,
      letzter_vermerk: null,
      korrekturen: [],
      vermerke: [],
    });
    expect(b).toMatchObject({ gezaehlt: 0, grundbetrag_cent: 0, summe_cent: 0, offen_cent: 0 });
    expect(Object.keys(a).sort()).toEqual(
      [
        "abrechnung_verein_id",
        "verein",
        "kennung",
        "gezaehlt",
        "gestrichen",
        "grundbetrag_cent",
        "korrekturen_cent",
        "summe_cent",
        "vermerkt_cent",
        "offen_cent",
        "letzter_vermerk",
        "korrekturen",
        "vermerke",
      ].sort(),
    );
    expect(JSON.stringify(l)).not.toMatch(/@|mail|iban|bic|konto|bank/i);
  });

  it("vor dem Einfrieren ohne Vereine; ohne Sitzung oder für eine unbekannte Aktion null", async () => {
    const s = await szenario(false);
    expect(await liste(s.b, s.aktion)).toMatchObject({ aktion_id: s.aktion, eingefroren_am: null, vereine: null });
    expect(await auszahlungslisteLesen(s.b.d, neuesToken(), s.aktion)).toBeNull();
    expect(await auszahlungslisteLesen(s.b.d, s.b.token, crypto.randomUUID())).toBeNull();
    expect(await auszahlungslisteLesen(s.b.d, s.b.token, "x")).toBeNull();
  });

  it("offen nach Nachzahlung wieder wartend", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    expect(await vermerk(s.b, rv, "9,00")).toEqual({ art: "erledigt" });
    expect(await zeile(s.b, s.aktion, s.a.name)).toMatchObject({
      offen_cent: 0,
      vermerkt_cent: 900,
      letzter_vermerk: { datum: heute(), betrag_cent: 900 },
    });
    expect(await korrektur(s.b, rv, "2,50", "nachzahlung")).toEqual({ art: "erledigt" });
    expect(await zeile(s.b, s.aktion, s.a.name)).toMatchObject({
      grundbetrag_cent: 900,
      korrekturen_cent: 250,
      summe_cent: 1150,
      offen_cent: 250,
    });
    // Die Obergrenze von 10 € gilt für Korrekturen nicht.
    expect(await vermerk(s.b, rv, "2,50")).toEqual({ art: "erledigt" });
    expect((await zeile(s.b, s.aktion, s.a.name)).offen_cent).toBe(0);
  });

  it("negativ nach Rückforderung und wieder 0 nach „zurückerhalten“", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    await vermerk(s.b, rv, "9");
    expect(await korrektur(s.b, rv, "-4,00", "rueckforderung")).toEqual({ art: "erledigt" });
    expect(await zeile(s.b, s.aktion, s.a.name)).toMatchObject({ summe_cent: 500, offen_cent: -400 });
    expect(await vermerk(s.b, rv, "-4")).toEqual({ art: "erledigt" });
    const z = await zeile(s.b, s.aktion, s.a.name);
    expect(z).toMatchObject({ summe_cent: 500, vermerkt_cent: 500, offen_cent: 0 });
    expect(z.vermerke.map((v) => v.betrag_cent)).toEqual([900, -400]);
    expect(z.korrekturen).toEqual([{ betrag_cent: -400, grund: "rueckforderung", zeitpunkt: expect.any(String) }]);
  });

  it("Summe fällt nie unter 0, auch nicht bei gleichzeitigen Korrekturen", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    expect(await korrektur(s.b, rv, "-9,01", "fehler_abrechnung")).toEqual({ art: "summe_negativ" });
    const r = await Promise.all([
      korrektur(s.b, rv, "-5", "fehler_abrechnung"),
      korrektur(s.b, rv, "-5", "fehler_abrechnung"),
      korrektur(s.b, rv, "-5", "fehler_abrechnung"),
    ]);
    expect(r.filter((x) => x.art === "erledigt")).toHaveLength(1);
    // Die anderen scheitern an der Summe oder, wenn sie den Stand vor der ersten gelesen haben, am Stand.
    for (const x of r.filter((y) => y.art !== "erledigt")) expect(["summe_negativ", "stand_geaendert"]).toContain(x.art);
    expect((await zeile(s.b, s.aktion, s.a.name)).summe_cent).toBe(400);
    // Genau auf 0 geht.
    expect(await korrektur(s.b, rv, "-4", "sonstiges")).toEqual({ art: "erledigt" });
    expect((await zeile(s.b, s.aktion, s.a.name)).summe_cent).toBe(0);
    // Verein mit 0 €: keine Rückforderung.
    const rb = (await zeile(s.b, s.aktion, s.vb.name)).abrechnung_verein_id;
    expect(await korrektur(s.b, rb, "-0,01", "rueckforderung")).toEqual({ art: "summe_negativ" });
  });

  it("rechnet Summen über den Bereich von integer hinaus in bigint", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    expect(await korrektur(s.b, rv, "20000000")).toEqual({ art: "erledigt" });
    expect(await korrektur(s.b, rv, "20000000")).toEqual({ art: "erledigt" });
    expect(await zeile(s.b, s.aktion, s.a.name)).toMatchObject({ korrekturen_cent: 4_000_000_000, summe_cent: 4_000_000_900 });
  });

  it("Beträge mit Vorzeichen, nie 0; Grund nur aus der Liste", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    for (const betrag of ["0", "0,00", "-0", "", "abc", "1,234", "1.5", "--1"]) {
      expect(await korrektur(s.b, rv, betrag), betrag).toEqual({ art: "eingabe_fehler" });
      expect(await vermerk(s.b, rv, betrag), betrag).toEqual({ art: "eingabe_fehler" });
    }
    expect(await korrektur(s.b, rv, "1", "freitext")).toEqual({ art: "eingabe_fehler" });
    expect(await korrektur(s.b, rv, "1", "")).toEqual({ art: "eingabe_fehler" });
    // Auch in der Datenbank selbst: nie 0, kein unbekannter Grund.
    await expect(
      db.sql`insert into abrechnung_korrektur (abrechnung_verein_id, betrag_cent, grund, betreiber_id)
             values (${rv}, 0, 'sonstiges', ${s.b.id})`,
    ).rejects.toThrow();
    await expect(
      db.sql`insert into abrechnung_korrektur (abrechnung_verein_id, betrag_cent, grund, betreiber_id)
             values (${rv}, 1, 'frei', ${s.b.id})`,
    ).rejects.toThrow();
    await expect(
      db.sql`insert into auszahlung_vermerk (abrechnung_verein_id, betrag_cent, datum, betreiber_id)
             values (${rv}, 0, current_date, ${s.b.id})`,
    ).rejects.toThrow();
  });

  it("Datum eines Vermerks frühestens am Tag des Einfrierens, höchstens heute", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    const morgen = BERLIN.format(new Date(Date.now() + TAG));
    const gestern = BERLIN.format(new Date(Date.now() - TAG));
    expect(await vermerk(s.b, rv, "1", morgen)).toEqual({ art: "datum_fehler" });
    expect(await vermerk(s.b, rv, "1", gestern)).toEqual({ art: "datum_fehler" });
    expect(await vermerk(s.b, rv, "1", "2026-02-30")).toEqual({ art: "eingabe_fehler" });
    expect(await vermerk(s.b, rv, "1", "09.12.2026")).toEqual({ art: "eingabe_fehler" });
    expect(await vermerk(s.b, rv, "1", heute())).toEqual({ art: "erledigt" });
  });

  it("Sitzung, Herkunft und unbekannte Zeile", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    const fremd = { abrechnungVereinId: rv, betrag: "1", grund: "sonstiges", datum: heute() };
    for (const art of ["kuerzen", "auszahlung"]) {
      const e = { ...fremd, art, grund: "sonstiges", stand: "0" };
      expect(await buchen(s.b.d, { ...e, token: neuesToken(), origin: ORIGIN }), art).toEqual({ art: "ungueltig" });
      expect(await buchen(s.b.d, { ...e, token: s.b.token, origin: "https://fremd.invalid" }), art).toEqual({
        art: "abgelehnt",
      });
    }
    expect(await korrektur(s.b, crypto.randomUUID(), "1")).toEqual({ art: "nicht_gefunden" });
    expect(await vermerk(s.b, crypto.randomUUID(), "1")).toEqual({ art: "nicht_gefunden" });
    expect(await korrektur(s.b, "x", "1")).toEqual({ art: "nicht_gefunden" });
    const [{ n }] = await db.sql`select count(*)::int as n from abrechnung_korrektur where abrechnung_verein_id = ${rv}`;
    expect(n).toBe(0);
  });

  it("schreibt je Eintrag das Protokoll mit Aktion, Verein der Aktion und Eintrag", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    await korrektur(s.b, rv, "1");
    await vermerk(s.b, rv, "1");
    const p = await db.sql`
      select handlung, objekte from betreiber_protokoll
      where betreiber_id = ${s.b.id} and handlung in ('korrektur_eingetragen', 'auszahlung_vermerkt') order by zeitpunkt`;
    const [k] = await db.sql`select id from abrechnung_korrektur where abrechnung_verein_id = ${rv}`;
    const [v] = await db.sql`select id from auszahlung_vermerk where abrechnung_verein_id = ${rv}`;
    expect(p.map((x) => x.handlung).sort()).toEqual(["auszahlung_vermerkt", "korrektur_eingetragen"]);
    expect(p.find((x) => x.handlung === "korrektur_eingetragen")!.objekte).toEqual([s.aktion, s.a.av, k.id]);
    expect(p.find((x) => x.handlung === "auszahlung_vermerkt")!.objekte).toEqual([s.aktion, s.a.av, v.id]);
  });
});

describe("Buchung ohne Vorzeichen (docs/plan-pilot.md, PR 6)", () => {

  it("leitet das Vorzeichen aus der Art ab: Auszahlung plus, Kürzen minus, Rückzahlung minus, Erhöhen plus", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    expect(await buche(s.b, rv, "auszahlung", "5", { datum: heute() })).toEqual({ art: "erledigt" });
    expect(await buche(s.b, rv, "kuerzen", "2,50", { grund: "rueckforderung" })).toEqual({ art: "erledigt" });
    expect(await buche(s.b, rv, "rueckzahlung", "1", { datum: heute() })).toEqual({ art: "erledigt" });
    expect(await buche(s.b, rv, "erhoehen", "0,50", { grund: "nachzahlung" })).toEqual({ art: "erledigt" });
    const z = await zeile(s.b, s.aktion, s.a.name);
    expect(z.vermerke.map((v) => v.betrag_cent)).toEqual([500, -100]);
    expect(z.korrekturen.map((k) => k.betrag_cent)).toEqual([-250, 50]);
    // 9 € − 2,50 € + 0,50 € = 7 €; ausgezahlt 5 € − 1 € = 4 €; offen 3 €.
    expect(z).toMatchObject({ summe_cent: 700, vermerkt_cent: 400, offen_cent: 300 });
  });

  it("nimmt nur positive Beträge, passende Gründe und bei Vermerken ein Datum", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    for (const betrag of ["0", "-3", "−3", "+3", "1.000", "3.50", "3,999", "", "abc"]) {
      expect(await buche(s.b, rv, "auszahlung", betrag, { datum: heute() }), betrag).toEqual({ art: "eingabe_fehler" });
    }
    expect(await buche(s.b, rv, "kuerzen", "1", { grund: "nachzahlung" })).toEqual({ art: "eingabe_fehler" });
    expect(await buche(s.b, rv, "erhoehen", "1", { grund: "rueckforderung" })).toEqual({ art: "eingabe_fehler" });
    expect(await buche(s.b, rv, "auszahlung", "1")).toEqual({ art: "eingabe_fehler" });
    expect(await buche(s.b, rv, "verschenken", "1", { datum: heute() })).toEqual({ art: "eingabe_fehler" });
    expect((await zeile(s.b, s.aktion, s.a.name)).vermerke).toEqual([]);
  });

  it("Kürzen unter 0 € lehnt die Datenbank ab", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    expect(await buche(s.b, rv, "kuerzen", "9,01", { grund: "fehler_abrechnung" })).toEqual({ art: "summe_negativ" });
  });

  it("die Vorschau rechnet wie die Datenbank danach", async () => {
    const s = await szenario();
    const vorher = await zeile(s.b, s.aktion, s.a.name);
    const n = vorschauNach(vorher, "kuerzen", 250);
    await buche(s.b, vorher.abrechnung_verein_id, "kuerzen", "2,50", { grund: "sonstiges" });
    const nachher = await zeile(s.b, s.aktion, s.a.name);
    expect({ a: n.anspruch_cent, z: n.ausgezahlt_cent, o: n.offen_cent }).toEqual({
      a: nachher.summe_cent,
      z: nachher.vermerkt_cent,
      o: nachher.offen_cent,
    });
    expect(vorschauNach(vorher, "kuerzen", 901).anspruchNegativ).toBe(true);
    expect(vorschauNach(vorher, "auszahlung", 901).mehrAlsOffen).toBe(true);
    expect(vorschauNach(vorher, "auszahlung", 900).mehrAlsOffen).toBe(false);
  });

  it("die Vorschau rechnet für jede Art wie die Datenbank danach", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    for (const [art, mehr] of [
      ["erhoehen", { grund: "nachzahlung" }],
      ["auszahlung", { datum: heute() }],
      ["rueckzahlung", { datum: heute() }],
    ] as const) {
      const vorher = await zeile(s.b, s.aktion, s.a.name);
      const n = vorschauNach(vorher, art, 125);
      expect((await buche(s.b, rv, art, "1,25", mehr)), art).toEqual({ art: "erledigt" });
      const nachher = await zeile(s.b, s.aktion, s.a.name);
      expect([n.anspruch_cent, n.ausgezahlt_cent, n.offen_cent], art).toEqual([
        nachher.summe_cent,
        nachher.vermerkt_cent,
        nachher.offen_cent,
      ]);
    }
    expect(vorschauNach(await zeile(s.b, s.aktion, s.a.name), "rueckzahlung", 1).mehrZurueckAlsAusgezahlt).toBe(true);
  });

  it("zweimal dieselbe Vorschau gespeichert ergibt nur einen Eintrag (Zurück, Doppelklick)", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    const st = await standJetzt(rv);
    expect((await buche(s.b, rv, "auszahlung", "5", { datum: heute(), stand: st }))).toEqual({ art: "erledigt" });
    expect(await buche(s.b, rv, "auszahlung", "5", { datum: heute(), stand: st })).toEqual({ art: "stand_geaendert" });
    expect((await zeile(s.b, s.aktion, s.a.name)).vermerke).toHaveLength(1);
  });

  it("gleichzeitig gespeichert: nur eine Buchung je Stand", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    const st = await standJetzt(rv);
    const r = await Promise.all([
      buche(s.b, rv, "auszahlung", "5", { datum: heute(), stand: st }),
      buche(s.b, rv, "kuerzen", "1", { grund: "sonstiges", stand: st }),
    ]);
    expect(r.map((x) => x.art).sort()).toEqual(["erledigt", "stand_geaendert"]);
    expect(await standJetzt(rv)).toBe("1");
  });

  it("liefert die Aktion der Zeile aus der Datenbank (für die Weiterleitung)", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    const r = await buchen(s.b.d, {
      ...s.b.g,
      abrechnungVereinId: rv,
      art: "auszahlung",
      betrag: "1",
      grund: null,
      datum: heute(),
      stand: await standJetzt(rv),
    });
    expect(r).toEqual({ art: "erledigt", aktionId: s.aktion });
  });

  it("wartet auf eine laufende Buchung und sieht danach deren Eintrag (Sperre)", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    const st = await standJetzt(rv);
    let zweite: Promise<{ art: string }> | undefined;
    let fertig = false;
    await db.sql.begin(async (tx) => {
      await tx`select id from abrechnung_verein where id = ${rv} for update`;
      zweite = buche(s.b, rv, "auszahlung", "5", { datum: heute(), stand: st }).finally(() => {
        fertig = true;
      });
      await new Promise((r) => setTimeout(r, 300));
      // Die Buchung steht in der Sperre und hat noch nicht gezählt.
      expect(fertig).toBe(false);
      await tx`insert into abrechnung_korrektur (abrechnung_verein_id, betrag_cent, grund, betreiber_id)
        values (${rv}, 100, 'nachzahlung', ${s.b.id})`;
    });
    expect(await zweite).toEqual({ art: "stand_geaendert" });
    expect(await standJetzt(rv)).toBe("1");
    const [{ n }] = await db.sql`
      select count(*)::int as n from betreiber_protokoll where handlung = 'auszahlung_vermerkt' and ${s.a.av}::uuid = any(objekte)`;
    expect(n).toBe(0);
  });

  it("ohne Stand, mit unbekannter Zeile oder Datum außerhalb wird nichts gespeichert", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    for (const stand of ["", "x", "-1"]) {
      expect(await buche(s.b, rv, "auszahlung", "1", { datum: heute(), stand }), stand).toEqual({ art: "eingabe_fehler" });
    }
    expect(await buche(s.b, crypto.randomUUID(), "auszahlung", "1", { datum: heute(), stand: "0" })).toEqual({
      art: "nicht_gefunden",
    });
    expect(await buche(s.b, "x", "auszahlung", "1", { datum: heute() })).toEqual({ art: "nicht_gefunden" });
    const morgen = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    expect(await buche(s.b, rv, "auszahlung", "1", { datum: morgen })).toEqual({ art: "datum_fehler" });
    expect(await buche(s.b, rv, "auszahlung", "1", { datum: "2020-01-01" })).toEqual({ art: "datum_fehler" });
    expect(await standJetzt(rv)).toBe("0");
  });
});

describe("Eingabe einer Buchung prüfen (Vorschau und Speichern gemeinsam)", () => {
  it("nimmt gültige Eingaben und lehnt den Rest ab", () => {
    expect(buchungPruefen({ art: "kuerzen", betrag: "2,50", grund: "rueckforderung", datum: undefined })).toEqual({
      art: "kuerzen",
      betrag: "2,50",
      cent: 250,
      grund: "rueckforderung",
      datum: null,
    });
    expect(buchungPruefen({ art: "auszahlung", betrag: "5", grund: undefined, datum: "2026-12-01" })).toMatchObject({
      cent: 500,
      datum: "2026-12-01",
    });
    expect(buchungPruefen({ art: "auszahlung", betrag: "5", grund: undefined, datum: "abc" })).toBeNull();
    expect(buchungPruefen({ art: "auszahlung", betrag: "5", grund: undefined, datum: undefined })).toBeNull();
    expect(buchungPruefen({ art: "kuerzen", betrag: "1", grund: "nachzahlung", datum: undefined })).toBeNull();
    expect(buchungPruefen({ art: "x", betrag: "1", grund: "sonstiges", datum: undefined })).toBeNull();
    expect(buchungPruefen({ art: "erhoehen", betrag: "1.000", grund: "nachzahlung", datum: undefined })).toBeNull();
  });
});

describe("Nur anfügen (Regel 12)", () => {
  it("Korrekturen und Vermerke lassen sich weder ändern noch löschen", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    await korrektur(s.b, rv, "1");
    await vermerk(s.b, rv, "1");
    for (const t of ["abrechnung_korrektur", "auszahlung_vermerk"]) {
      await expect(db.sql`update ${db.sql(t)} set betrag_cent = 2 where abrechnung_verein_id = ${rv}`).rejects.toThrow();
      await expect(db.sql`delete from ${db.sql(t)} where abrechnung_verein_id = ${rv}`).rejects.toThrow();
      await expect(db.sql`truncate ${db.sql(t)}`).rejects.toThrow();
    }
    expect((await zeile(s.b, s.aktion, s.a.name)).summe_cent).toBe(1000);
  });
});

describe("Sicht des Vereins (Abschnitt 6)", () => {
  async function aktionenVon(token: string, av: string) {
    const alle = (await vereinsAktionen(
      { sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung: "lokal", basisUrl: ORIGIN },
      token,
    ))!;
    return alle.find((x) => x.aktionJeVereinId === av)!;
  }

  it("Verein A sieht seine Korrekturen mit Grund, Summe, offen und letzten Vermerk", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    await korrektur(s.b, rv, "1,50", "nachzahlung");
    await vermerk(s.b, rv, "5");
    const a = await aktionenVon(s.a.token, s.a.av);
    expect(a.abrechnung).toEqual({
      gezaehlt: 3,
      gestrichen: 0,
      grundbetragCent: 900,
      gestrichenNachGrund: {},
      korrekturen: [{ betragCent: 150, grund: "nachzahlung", zeitpunkt: expect.any(Date) }],
      summeCent: 1050,
      offenCent: 550,
      letzterVermerk: { datum: heute(), betragCent: 500 },
    });
  });

  it("Verein B sieht keine Korrektur und keinen Vermerk von Verein A", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    await korrektur(s.b, rv, "1,50", "nachzahlung");
    await vermerk(s.b, rv, "5");
    const b = await aktionenVon(s.vb.token, s.vb.av);
    expect(b.abrechnung).toEqual({
      gezaehlt: 0,
      gestrichen: 0,
      grundbetragCent: 0,
      gestrichenNachGrund: {},
      korrekturen: [],
      summeCent: 0,
      offenCent: 0,
      letzterVermerk: null,
    });
    // Die Liste des Vereins B nennt keine Aktion je Verein von A.
    const alle = (await vereinsAktionen(
      { sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung: "lokal", basisUrl: ORIGIN },
      s.vb.token,
    ))!;
    expect(alle.map((x) => x.aktionJeVereinId)).toEqual([s.vb.av]);
  });

  it("der Fan sieht weiter nur den eingefrorenen Grundbetrag", async () => {
    const s = await szenario();
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    await korrektur(s.b, rv, "1,50", "nachzahlung");
    const x = await imVereinsvorgang(db.appSql, s.a.v, async (tx) => (await tx`select intern.abschluss_verein(${s.a.av}) as x`)[0].x);
    expect(x).toBe(900);
  });
});

describe("Startseite (Abschnitt 8)", () => {
  it("zählt je Aktion die Vereine mit offenem Betrag ungleich 0", async () => {
    const s = await szenario();
    const offen = async () => (await betriebsStartseite(s.b.d, s.b.token))!.offeneAuszahlungen.find((x) => x.id === s.aktion);
    expect(await offen()).toEqual({ id: s.aktion, titel: expect.any(String), vereine: 1 });
    const ra = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    const rb = (await zeile(s.b, s.aktion, s.vb.name)).abrechnung_verein_id;
    await korrektur(s.b, rb, "2");
    expect((await offen())!.vereine).toBe(2);
    await vermerk(s.b, ra, "9");
    await vermerk(s.b, rb, "2");
    expect(await offen()).toBeUndefined();
    // Zu viel vermerkt: offen negativ, also wieder in der Liste.
    await vermerk(s.b, rb, "1");
    expect((await offen())!.vereine).toBe(1);
  });
});

describe("CSV (Abschnitt 8)", () => {
  it("Beträge mit Komma, zwei Nachkommastellen und Vorzeichen, ohne Tausenderpunkt", () => {
    expect(csvBetrag(0)).toBe("0,00");
    expect(csvBetrag(5)).toBe("0,05");
    expect(csvBetrag(123456789)).toBe("1234567,89");
    expect(csvBetrag(-400)).toBe("-4,00");
    expect(csvBetrag(4_000_000_900)).toBe("40000009,00");
    expect(() => csvBetrag(1.5)).toThrow();
  });

  it("Formel-Schutz und Maskierung nach RFC 4180", () => {
    expect(csvText("SV Beispiel")).toBe("SV Beispiel");
    for (const z of ["=", "+", "-", "@", "\t"]) expect(csvText(`${z}SUMME(A1)`)).toBe(`'${z}SUMME(A1)`);
    expect(csvText("\rX")).toBe(`"'\rX"`);
    expect(csvText("A;B")).toBe(`"A;B"`);
    expect(csvText('Der "Club"')).toBe(`"Der ""Club"""`);
    expect(csvText("A\nB")).toBe(`"A\nB"`);
    expect(csvText('=1;"2"')).toBe(`"'=1;""2"""`);
    expect(csvText("SV 1=2")).toBe("SV 1=2");
  });

  it("BOM, Kopfzeile, Semikolon, CRLF, eine Zeile je Verein, Dateiname mit Stichtag", () => {
    const l: Auszahlungsliste = {
      aktion_id: "00000000-0000-4000-8000-000000000001",
      titel: "Beispiel",
      eingefroren_am: "2026-12-08T23:30:00Z",
      vereine: [
        {
          abrechnung_verein_id: "x",
          verein: '=HYPERLINK("http://beispiel.invalid")',
          kennung: "sv-beispiel",
          gezaehlt: 3,
          gestrichen: 1,
          grundbetrag_cent: 900,
          korrekturen_cent: -400,
          summe_cent: 500,
          vermerkt_cent: 900,
          offen_cent: -400,
          letzter_vermerk: { datum: "2026-12-10", betrag_cent: 900 },
          korrekturen: [],
          vermerke: [],
        },
        {
          abrechnung_verein_id: "y",
          verein: "SV Null; Verein",
          kennung: "sv-null",
          gezaehlt: 0,
          gestrichen: 0,
          grundbetrag_cent: 0,
          korrekturen_cent: 0,
          summe_cent: 0,
          vermerkt_cent: 0,
          offen_cent: 0,
          letzter_vermerk: null,
          korrekturen: [],
          vermerke: [],
        },
      ],
    };
    expect(auszahlungsCsv(l)).toBe(
      "﻿Verein;Kennung;Gezählt;Gestrichen;Grundbetrag;Korrekturen;Summe;Letzter Vermerk;Offen\r\n" +
        `"'=HYPERLINK(""http://beispiel.invalid"")";sv-beispiel;3;1;9,00;-4,00;5,00;10.12.2026;-4,00\r\n` +
        `"SV Null; Verein";sv-null;0;0;0,00;0,00;0,00;;0,00\r\n`,
    );
    // 23:30 UTC am 8. ist in Berlin schon der 9.
    expect(csvDateiname(l)).toBe("auszahlung-00000000-0000-4000-8000-000000000001-2026-12-09.csv");
    expect(auszahlungsCsv(l)).not.toMatch(/iban|bic|konto|bank/i);
  });
});

describe("Keine Bankdaten (Regel 13)", () => {
  it("keine Spalte der neuen Tabellen nennt eine Bankverbindung", async () => {
    const spalten = await db.sql`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name in ('abrechnung_korrektur', 'auszahlung_vermerk')`;
    expect(spalten.length).toBeGreaterThan(0);
    for (const { column_name } of spalten) expect(column_name).not.toMatch(/iban|bic|konto|bank/i);
  });
});

describe("Aktionsliste: offene Auszahlungen (BV5, PR 9)", () => {
  it("zählt Vereine mit offenem Betrag wie die Startseite und fällt nach dem Vermerk auf 0", async () => {
    const s = await szenario();
    const zeileDerAktion = async () => (await aktionenLesen(s.b.d, s.b.token))!.aktionen.find((x) => x.id === s.aktion)!;
    expect(await zeileDerAktion()).toMatchObject({ abgerechnet: true, offene_auszahlungen: 1 });
    const startseite = (await betriebsStartseite(s.b.d, s.b.token))!.offeneAuszahlungen.find((x) => x.id === s.aktion);
    expect(startseite?.vereine).toBe(1);
    const rv = (await zeile(s.b, s.aktion, s.a.name)).abrechnung_verein_id;
    expect(await vermerk(s.b, rv, "9,00")).toEqual({ art: "erledigt" });
    expect(await zeileDerAktion()).toMatchObject({ abgerechnet: true, offene_auszahlungen: 0 });
  });
});
