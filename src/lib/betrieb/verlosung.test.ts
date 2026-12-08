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
import { imBetreiberzugang, imFristenzugang } from "@/lib/db/vereinsvorgang";
import { loeschen } from "@/lib/fan/links";
import type { Mail } from "@/lib/mail/versand";
import { neuesToken, tokenPruefwert } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { abrechnungEinfrieren } from "./abrechnung";
import {
  auslosen,
  auslosenWarnung,
  gewinnerBenachrichtigen,
  losVerfallen,
  preisUebergeben,
  verlosungLesen,
  type Verlosung,
} from "./verlosung";
import { betreiberSitzungPruefwert, betriebsStartseite, type BetriebsAbhaengigkeiten } from "./zugang";

// Verlosung (Plan 4b, Abschnitt 9, Zeile E) gegen eine echte Testdatenbank. Erfundene Daten (Regel 2).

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
  const mail = `betrieb-verlosung-${++nummer}@beispiel.invalid`;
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
  const v = await legeVereinAn(db.sql, `SV Verlosung ${++nummer}`);
  const av = await legeAktionJeVereinAn(db.sql, aktion, v, true);
  return { v, av };
}

interface TeilnahmeOptionen {
  /** Bestätigte Einwilligung zur Verlosung, sonst nur "erteilt" oder gar keine. */
  einwilligung?: "bestaetigt" | "erteilt" | "keine";
  bestaetigt?: Date;
}

/** Bestätigte Teilnahme eines neuen Fans, standardmäßig mit bestätigter Einwilligung zur Verlosung. */
async function teilnahme(av: string, v: string, o: TeilnahmeOptionen = {}) {
  const fan = await legeFanAn(db.sql, v);
  const id = await legeTeilnahmeAn(db.sql, av, fan, false);
  const bestaetigt = o.bestaetigt ?? new Date(Date.now() - 5 * TAG);
  await db.sql`
    update teilnahme set angemeldet_am = ${new Date(bestaetigt.getTime() - 600_000)}, bestaetigt_am = ${bestaetigt}
    where id = ${id}`;
  const einwilligung = o.einwilligung ?? "bestaetigt";
  for (const art of einwilligung === "keine" ? [] : einwilligung === "erteilt" ? ["erteilt"] : ["erteilt", "bestaetigt"]) {
    await db.sql`
      insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, adress_pruefwert)
      values (${v}, ${fan}, ${id}, ${texte.verlosung}, ${art}, ${testPruefwert()})`;
  }
  return { id: id as string, fan: fan as string };
}

interface Szenario {
  b: Betreiber;
  aktion: string;
  a: { v: string; av: string };
}

/** Beendete Aktion mit Verlosung, Verein A mit `lose` Teilnahmen mit Einwilligung. */
async function szenario(o: { lose?: number; gewinner?: number; einfrieren?: boolean; endeVorTagen?: number } = {}): Promise<
  Szenario & { teilnahmen: { id: string; fan: string }[] }
> {
  const b = await betreiber();
  const aktion = await legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Bäckerei ${++nummer}`),
    texte,
    beginn: new Date(Date.now() - ((o.endeVorTagen ?? 3) + 7) * TAG),
    ende: new Date(Date.now() - (o.endeVorTagen ?? 3) * TAG),
    nachfristStunden: 24,
    verlosung: true,
    verlosungGewinner: o.gewinner ?? 1,
  });
  const a = await verein(aktion);
  const teilnahmen = [];
  for (let i = 0; i < (o.lose ?? 6); i++) teilnahmen.push(await teilnahme(a.av, a.v));
  if (o.einfrieren ?? true) expect(await abrechnungEinfrieren(b.d, { ...b.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });
  return { b, aktion, a, teilnahmen };
}

async function lesen(s: Szenario): Promise<Verlosung> {
  return (await verlosungLesen(s.b.d, s.b.token, s.aktion))!;
}

const los = (s: Szenario, rang: number) => lesen(s).then((v) => v.ziehung!.gezogen.find((l) => l.rang === rang)!);
const zustaende = (v: Verlosung) => v.ziehung!.gezogen.map((l) => `${l.rang}:${l.zustand}`);
const verfallen = (s: Szenario, id: string) => losVerfallen(s.b.d, { ...s.b.g, losId: id });
const uebergeben = (s: Szenario, id: string) => preisUebergeben(s.b.d, { ...s.b.g, losId: id });

function versand() {
  const gesendet: Mail[] = [];
  return { gesendet, senden: async (m: Mail) => void gesendet.push(m) };
}

async function teilnahmeIds(aktion: string): Promise<string[]> {
  const zeilen = await db.sql`
    select vl.teilnahme_id from verlosung_los vl join verlosung_ziehung z on z.id = vl.ziehung_id
    where z.aktion_id = ${aktion}`;
  return zeilen.map((z) => z.teilnahme_id as string);
}

describe("Lostopf (Abschnitt 9)", () => {
  it("nur zählende, nicht gestrichene Teilnahmen mit bestätigter Einwilligung, deren Fan noch existiert", async () => {
    const s = await szenario({ lose: 0, einfrieren: false, gewinner: 10 });
    const rein = [await teilnahme(s.a.av, s.a.v), await teilnahme(s.a.av, s.a.v)];
    const aufgehoben = await teilnahme(s.a.av, s.a.v);
    const ohne = await teilnahme(s.a.av, s.a.v, { einwilligung: "keine" });
    const nurErteilt = await teilnahme(s.a.av, s.a.v, { einwilligung: "erteilt" });
    const gestrichen = await teilnahme(s.a.av, s.a.v);
    const geloescht = await teilnahme(s.a.av, s.a.v);
    const behalten = await teilnahme(s.a.av, s.a.v);
    // Nach Ende und Nachfrist bestätigt: zählt nicht.
    const zuSpaet = await teilnahme(s.a.av, s.a.v, { bestaetigt: new Date(Date.now() - 2 * TAG + 3600_000) });
    for (const [t, art, grund] of [
      [gestrichen, "gestrichen", "wegwerf"],
      [aufgehoben, "gestrichen", "muster"],
      [aufgehoben, "aufgehoben", null],
      [behalten, "behalten", null],
    ] as const) {
      await db.sql`
        insert into teilnahme_streichung (teilnahme_id, art, grund, betreiber_id)
        values (${t.id}, ${art}, ${grund}, ${s.b.id})`;
    }
    await db.sql`select intern.fan_entfernen(${geloescht.fan})`;
    // Zurückgezogen nach der Freischaltung: Teilnahmen bis zum Rückzug sind im Topf (H7).
    const zurueck = await verein(s.aktion);
    const vomRueckzug = await teilnahme(zurueck.av, zurueck.v);
    await db.sql`
      insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
      values (${zurueck.av}, true, 'wunsch_des_vereins', ${s.b.id})`;
    expect(await abrechnungEinfrieren(s.b.d, { ...s.b.g, aktionId: s.aktion })).toMatchObject({ art: "erledigt" });

    expect(await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion })).toEqual({ art: "erledigt", lose: 5, gezogen: 5 });
    expect((await teilnahmeIds(s.aktion)).sort()).toEqual([...rein, aufgehoben, behalten, vomRueckzug].map((t) => t.id).sort());
    for (const t of [ohne, nurErteilt, gestrichen, geloescht, zuSpaet]) {
      expect(await teilnahmeIds(s.aktion)).not.toContain(t.id);
    }
  }, 30_000);

  it("zieht Gewinner plus 3 Ersatzlose, Ränge lückenlos, Zahl der Lose im Topf", async () => {
    const s = await szenario({ lose: 7, gewinner: 2 });
    expect(await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion })).toEqual({ art: "erledigt", lose: 7, gezogen: 5 });
    const v = await lesen(s);
    expect(v.ziehung!.lose).toBe(7);
    expect(zustaende(v)).toEqual(["1:aktiv", "2:aktiv", "3:wartend", "4:wartend", "5:wartend"]);
    expect(v.ziehung!.gezogen.every((l) => /^[0-9a-f]{6}$/.test(l.kurznummer))).toBe(true);
    expect(new Set(await teilnahmeIds(s.aktion)).size).toBe(5);
  }, 30_000);

  it("kleiner und leerer Topf: so viele Lose, wie es gibt", async () => {
    const klein = await szenario({ lose: 2, gewinner: 1 });
    expect(await auslosen(klein.b.d, { ...klein.b.g, aktionId: klein.aktion })).toEqual({ art: "erledigt", lose: 2, gezogen: 2 });
    expect(zustaende(await lesen(klein))).toEqual(["1:aktiv", "2:wartend"]);
    const leer = await szenario({ lose: 0 });
    expect(await auslosen(leer.b.d, { ...leer.b.g, aktionId: leer.aktion })).toEqual({ art: "erledigt", lose: 0, gezogen: 0 });
    const v = await lesen(leer);
    expect(v.ziehung!.gezogen).toEqual([]);
    expect(v.ziehung!.ohne_gewinner).toBe(1);
  }, 30_000);
});

describe("Auslosen (Abschnitt 9)", () => {
  it("genau einmal je Aktion, auch gleichzeitig", async () => {
    const s = await szenario({ lose: 5 });
    const r = await Promise.all([1, 2, 3].map(() => auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion })));
    expect(r.filter((x) => x.art === "erledigt")).toHaveLength(1);
    expect(r.filter((x) => x.art === "schon_ausgelost")).toHaveLength(2);
    const [{ n }] = await db.sql`select count(*)::int as n from verlosung_ziehung where aktion_id = ${s.aktion}`;
    expect(n).toBe(1);
  }, 30_000);

  it("erst nach dem Einfrieren, nur mit Verlosung, nicht nach der Löschfrist", async () => {
    const offen = await szenario({ einfrieren: false });
    expect(await auslosen(offen.b.d, { ...offen.b.g, aktionId: offen.aktion })).toEqual({ art: "nicht_eingefroren" });

    // Löschfrist 30 Tage nach dem Ende ist vorbei.
    const spaet = await szenario({ endeVorTagen: 31 });
    expect(await auslosen(spaet.b.d, { ...spaet.b.g, aktionId: spaet.aktion })).toEqual({ art: "auslosen_vorbei" });

    const b = await betreiber();
    const ohne = await legeAktionAn(db.sql, {
      sponsorId: await legeSponsorAn(db.sql, `Beispiel Metzgerei ${++nummer}`),
      texte,
      beginn: new Date(Date.now() - 10 * TAG),
      ende: new Date(Date.now() - 3 * TAG),
      nachfristStunden: 24,
    });
    await verein(ohne);
    await abrechnungEinfrieren(b.d, { ...b.g, aktionId: ohne });
    expect(await auslosen(b.d, { ...b.g, aktionId: ohne })).toEqual({ art: "keine_verlosung" });
    expect(await auslosen(b.d, { ...b.g, aktionId: "00000000-0000-4000-8000-000000000000" })).toEqual({ art: "nicht_gefunden" });
    expect(await auslosen(b.d, { ...b.g, origin: "https://boese.invalid", aktionId: ohne })).toEqual({ art: "abgelehnt" });
  }, 30_000);

  it("schreibt Ausgelost ins Protokoll", async () => {
    const s = await szenario({ lose: 1 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const [p] = await db.sql`
      select objekte from betreiber_protokoll where betreiber_id = ${s.b.id} and handlung = 'ausgelost'`;
    expect(p.objekte[0]).toBe(s.aktion);
  }, 30_000);
});

describe("Gewinnermail (Abschnitte 9 und 12)", () => {
  it("geht an das aktive Los mit Preis, Antwortfrist, Bezug und neuen Links; die Adresse nur in der Mail", async () => {
    const s = await szenario({ lose: 3 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const erstes = await los(s, 1);
    const m = versand();
    expect(await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: erstes.id }, m.senden)).toEqual({ art: "erledigt" });
    expect(m.gesendet).toHaveLength(1);
    const mail = m.gesendet[0];
    const [fan] = await db.sql`
      select f.email, f.id from fan f join teilnahme t on t.fan_id = f.id
      join verlosung_los vl on vl.teilnahme_id = t.id where vl.id = ${erstes.id}`;
    expect(mail.an).toBe(fan.email);
    expect(mail.absenderName).toBe("Hometurf");
    expect(mail.text).toContain("Zwei Karten für ein Heimspiel");
    expect(mail.text).toContain("innerhalb von 14 Tagen");
    expect(mail.text).toContain(`als Bezug ${erstes.kurznummer} an`);
    // Links neu und nur als Prüfwert gespeichert.
    const abmelden = mail.text.match(/\/abmelden#([A-Za-z0-9_-]+)/)![1];
    const loeschLink = mail.text.match(/\/loeschen#([A-Za-z0-9_-]+)/)![1];
    const links = await db.sql`select pruefwert, zweck from link_token where fan_id = ${fan.id} and zweck in ('abmelden', 'loeschen')`;
    expect(links.map((l) => l.pruefwert).sort()).toEqual(
      [tokenPruefwert(S, abmelden), tokenPruefwert(S, loeschLink)].sort(),
    );
    expect(JSON.stringify(links)).not.toContain(abmelden);
    // Weder die Seite noch das Protokoll kennen die Adresse.
    const v = await lesen(s);
    expect(JSON.stringify(v)).not.toContain(fan.email);
    expect(JSON.stringify(v)).not.toContain("@");
    const protokoll = await db.sql`select * from betreiber_protokoll where betreiber_id = ${s.b.id}`;
    expect(JSON.stringify(protokoll)).not.toContain(fan.email);
    expect(protokoll.map((p) => p.handlung)).toContain("gewinner_benachrichtigt");
    expect((await los(s, 1)).benachrichtigt_am).not.toBeNull();
  }, 30_000);

  it("nur aktive Lose; eine gescheiterte Mail bleibt offen und geht beim nächsten Klick", async () => {
    const s = await szenario({ lose: 3 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const m = versand();
    expect(await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: (await los(s, 2)).id }, m.senden)).toEqual({
      art: "los_nicht_aktiv",
    });
    const erstes = (await los(s, 1)).id;
    const kaputt = async () => {
      throw new Error("Versand gestört");
    };
    expect(await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: erstes }, kaputt)).toEqual({ art: "mail_fehler" });
    expect((await los(s, 1)).benachrichtigt_am).toBeNull();
    expect(await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: erstes }, m.senden)).toEqual({ art: "erledigt" });
    expect(m.gesendet).toHaveLength(1);
  }, 30_000);

  it("Antwortfrist ab der ersten Mail; nach erfolgreichem Versand keine zweite Mail", async () => {
    const s = await szenario({ lose: 2 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const erstes = (await los(s, 1)).id;
    const m = versand();
    await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: erstes }, m.senden);
    expect(await verfallen(s, erstes)).toEqual({ art: "antwortfrist_laeuft" });
    // Eine zweite Mail nennte eine falsche Frist.
    expect(await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: erstes }, m.senden)).toEqual({
      art: "schon_benachrichtigt",
    });
    expect(m.gesendet).toHaveLength(1);
    // Ein späterer Eintrag (etwa aus einem Doppelklick) setzt die Frist nicht zurück: Gilt der
    // erste vor 15 Tagen, ist die Frist von 14 Tagen vorbei.
    await db.sql`
      insert into verlosung_ereignis (los_id, art, betreiber_id, zeitpunkt)
      values (${erstes}, 'benachrichtigt', ${s.b.id}, now() - interval '15 days')`;
    expect(await verfallen(s, erstes)).toEqual({ art: "erledigt" });
    expect(zustaende(await lesen(s))).toEqual(["1:verfallen", "2:aktiv"]);
  }, 30_000);

  it("die Hülle trägt 'benachrichtigt' nur für ein aktives Los ein", async () => {
    const s = await szenario({ lose: 2 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const zweites = (await los(s, 2)).id;
    await expect(
      imBetreiberzugang(
        db.appSql,
        (tx) => tx`select intern.betreiber_gewinner_benachrichtigt(
          ${betreiberSitzungPruefwert(BS, s.b.token)}, ${s.b.d.adressen}, ${zweites})`,
      ),
    ).rejects.toMatchObject({ code: "HTF37" });
    expect((await los(s, 2)).benachrichtigt_am).toBeNull();
  }, 30_000);

  it("der Bezug trägt den Rang, wenn zwei gezogene Lose dieselbe Kurznummer haben (Abschnitt 12)", async () => {
    const s = await szenario({ lose: 0, einfrieren: false });
    const ids = ["abcdef01-0000-4000-8000-000000000001", "abcdef02-0000-4000-8000-000000000002"];
    for (const id of ids) {
      const fan = await legeFanAn(db.sql, s.a.v);
      await db.sql`
        insert into teilnahme (id, aktion_je_verein_id, aktion_id, verein_id, fan_id, bestaetigt_am)
        values (${id}, ${s.a.av}, ${s.aktion}, ${s.a.v}, ${fan}, now() - interval '5 days')`;
    }
    const [z] = await db.sql`
      insert into verlosung_ziehung (aktion_id, lose, betreiber_id) values (${s.aktion}, 2, ${s.b.id}) returning id`;
    for (const [i, id] of ids.entries()) {
      await db.sql`insert into verlosung_los (ziehung_id, rang, teilnahme_id) values (${z.id}, ${i + 1}, ${id})`;
    }
    const m = versand();
    expect(await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: (await los(s, 1)).id }, m.senden)).toEqual({ art: "erledigt" });
    expect(m.gesendet[0].text).toContain("als Bezug abcdef-1 an");
  }, 30_000);
});

describe("Nachrücken, Verfallen und Übergeben (Abschnitt 9)", () => {
  it("mehrere Plätze, Ersatzlose rücken der Reihe nach, danach kein Gewinner mehr", async () => {
    const s = await szenario({ lose: 6, gewinner: 2 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const id = async (rang: number) => (await los(s, rang)).id;
    // Ohne erfolgreichen Versand sofort.
    expect(await verfallen(s, await id(1))).toEqual({ art: "erledigt" });
    expect(zustaende(await lesen(s))).toEqual(["1:verfallen", "2:aktiv", "3:aktiv", "4:wartend", "5:wartend"]);
    expect(await uebergeben(s, await id(2))).toEqual({ art: "erledigt" });
    for (const rang of [3, 4, 5]) expect(await verfallen(s, await id(rang))).toEqual({ art: "erledigt" });
    const v = await lesen(s);
    expect(zustaende(v)).toEqual(["1:verfallen", "2:uebergeben", "3:verfallen", "4:verfallen", "5:verfallen"]);
    expect(v.ziehung!.ohne_gewinner).toBe(1);
  }, 30_000);

  it("übergeben bleibt übergeben, ein erledigtes Los lässt sich nicht noch einmal beenden", async () => {
    const s = await szenario({ lose: 3 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const erstes = await los(s, 1);
    expect(await uebergeben(s, erstes.id)).toEqual({ art: "erledigt" });
    expect(await verfallen(s, erstes.id)).toEqual({ art: "los_nicht_aktiv" });
    expect(await uebergeben(s, erstes.id)).toEqual({ art: "los_nicht_aktiv" });
    expect(await uebergeben(s, (await los(s, 2)).id)).toEqual({ art: "los_nicht_aktiv" });
    // Auch wenn der Fan danach seine Daten löscht.
    await db.sql`select intern.fan_entfernen((select fan_id from teilnahme where id = (
      select teilnahme_id from verlosung_los where id = ${erstes.id})))`;
    const danach = await los(s, 1);
    expect(danach).toMatchObject({ zustand: "uebergeben", daten_geloescht: true });
  }, 30_000);

  it("gleichzeitiges Verfallen und Übergeben: genau eines gilt", async () => {
    const s = await szenario({ lose: 3 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const erstes = (await los(s, 1)).id;
    const r = await Promise.all([verfallen(s, erstes), uebergeben(s, erstes)]);
    expect(r.filter((x) => x.art === "erledigt")).toHaveLength(1);
    expect(r.filter((x) => x.art === "los_nicht_aktiv")).toHaveLength(1);
  }, 30_000);

  it("Löschen auf Wunsch geht auch als Gewinner, danach keine Mail, Verfallen sofort oder Übergeben", async () => {
    const s = await szenario({ lose: 3 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const erstes = (await los(s, 1)).id;
    const m = versand();
    await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: erstes }, m.senden);
    const link = m.gesendet[0].text.match(/\/loeschen#([A-Za-z0-9_-]+)/)![1];
    expect(await loeschen({ sql: db.appSql, schluessel: S, umgebung: "lokal" }, link)).toBe("geloescht");
    expect(await los(s, 1)).toMatchObject({ zustand: "aktiv", daten_geloescht: true });
    expect(await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: erstes }, m.senden)).toEqual({ art: "daten_geloescht" });
    // Antwortfrist liefe noch, aber ohne Daten geht Verfallen sofort.
    expect(await verfallen(s, erstes)).toEqual({ art: "erledigt" });

    const zweites = (await los(s, 2)).id;
    await db.sql`select intern.fan_entfernen((select fan_id from teilnahme where id = (
      select teilnahme_id from verlosung_los where id = ${zweites})))`;
    expect(await uebergeben(s, zweites)).toEqual({ art: "erledigt" });
  }, 30_000);

  it("nach der Frist für Gewinner kein Nachrücken und keine Mail, Übergeben geht noch", async () => {
    const s = await szenario({ lose: 3, einfrieren: false });
    // Ziehung vor 91 Tagen, direkt angelegt: Die Hülle setzt den Zeitpunkt selbst.
    const [z] = await db.sql`
      insert into verlosung_ziehung (aktion_id, zeitpunkt, lose, betreiber_id)
      values (${s.aktion}, now() - interval '91 days', 3, ${s.b.id}) returning id`;
    for (const [i, t] of s.teilnahmen.entries()) {
      await db.sql`insert into verlosung_los (ziehung_id, rang, teilnahme_id) values (${z.id}, ${i + 1}, ${t.id})`;
    }
    const erstes = (await los(s, 1)).id;
    expect(await gewinnerBenachrichtigen(s.b.d, { ...s.b.g, losId: erstes }, versand().senden)).toEqual({
      art: "frist_gewinner_vorbei",
    });
    expect(await verfallen(s, erstes)).toEqual({ art: "frist_gewinner_vorbei" });
    // Offene Plätze zeigen danach "Kein Gewinner mehr", Ersatzlose rücken nicht nach.
    const v = await lesen(s);
    expect(zustaende(v)).toEqual(["1:abgelaufen", "2:wartend", "3:wartend"]);
    expect(v.ziehung!.ohne_gewinner).toBe(1);
    expect(await uebergeben(s, (await los(s, 2)).id)).toEqual({ art: "los_nicht_aktiv" });
    expect(await uebergeben(s, erstes)).toEqual({ art: "erledigt" });
    expect((await lesen(s)).ziehung!.ohne_gewinner).toBe(0);
  }, 30_000);
});

describe("Ausnahme in den Löschfristen (Abschnitt 9, H6)", () => {
  /** Aktion lange vorbei, ihre normale Löschfrist abgelaufen; Ziehung direkt angelegt. */
  async function alteZiehung(gewinner: number, vorTagen = 10) {
    const s = await szenario({ lose: gewinner + 3, gewinner, einfrieren: false, endeVorTagen: 60 });
    const [z] = await db.sql`
      insert into verlosung_ziehung (aktion_id, zeitpunkt, lose, betreiber_id)
      values (${s.aktion}, now() - make_interval(days => ${vorTagen}), ${gewinner + 3}, ${s.b.id}) returning id`;
    for (const [i, t] of s.teilnahmen.entries()) {
      await db.sql`insert into verlosung_los (ziehung_id, rang, teilnahme_id) values (${z.id}, ${i + 1}, ${t.id})`;
    }
    const inFrist = async (rang: number) => {
      const [{ x }] = await db.sql`select intern.fan_in_frist(${s.teilnahmen[rang - 1].fan}) as x`;
      return x as boolean;
    };
    return { ...s, inFrist };
  }

  it("aktive und wartende Lose sind ausgenommen, verfallene und übergebene fallen sofort heraus", async () => {
    const s = await alteZiehung(2);
    for (const rang of [1, 2, 3, 4, 5]) expect(await s.inFrist(rang)).toBe(true);
    await verfallen(s, (await los(s, 1)).id);
    await uebergeben(s, (await los(s, 2)).id);
    expect(await s.inFrist(1)).toBe(false);
    expect(await s.inFrist(2)).toBe(false);
    expect(await s.inFrist(3)).toBe(true);
    expect(await s.inFrist(5)).toBe(true);
  }, 30_000);

  it("sind alle Plätze übergeben, endet die Ausnahme für alle Lose", async () => {
    const s = await alteZiehung(1);
    await uebergeben(s, (await los(s, 1)).id);
    for (const rang of [1, 2, 3, 4]) expect(await s.inFrist(rang)).toBe(false);
  }, 30_000);

  it("endet mit der Frist für Gewinner", async () => {
    const s = await alteZiehung(1, 91);
    for (const rang of [1, 2, 3, 4]) expect(await s.inFrist(rang)).toBe(false);
  }, 30_000);

  it("der Lauf der Fristen löscht den Fan eines wartenden Loses nicht, nach Übergabe aller Plätze schon", async () => {
    const s = await alteZiehung(1);
    const fan = s.teilnahmen[1].fan;
    const fans = () => imFristenzugang(db.appSql, (tx) => tx`select intern.fristen('fans')`);
    const gibt = async () => (await db.sql`select 1 from fan where id = ${fan}`).length === 1;
    await fans();
    expect(await gibt()).toBe(true);
    await uebergeben(s, (await los(s, 1)).id);
    await fans();
    expect(await gibt()).toBe(false);
  }, 30_000);

  it("Fans ohne Los bleiben bei ihrer normalen Frist", async () => {
    const s = await alteZiehung(1);
    const ohne = await teilnahme(s.a.av, s.a.v);
    const [{ x }] = await db.sql`select intern.fan_in_frist(${ohne.fan}) as x`;
    expect(x).toBe(false);
  }, 30_000);
});

describe("Auskunft und Startseite", () => {
  it("die Auskunft nennt das Los der eigenen Teilnahme mit Rang und Stand", async () => {
    const s = await szenario({ lose: 2 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    const erstes = await los(s, 1);
    const [fan] = await db.sql`
      select f.email from fan f join teilnahme t on t.fan_id = f.id
      join verlosung_los vl on vl.teilnahme_id = t.id where vl.id = ${erstes.id}`;
    const [{ x }] = await db.sql`select intern.auskunft(${fan.email}, '{}'::text[], null) as x`;
    expect(x.fans[0].teilnahmen[0].los).toEqual({ rang: 1, zustand: "aktiv" });
    const ohne = await teilnahme(s.a.av, s.a.v);
    const [o] = await db.sql`select email from fan where id = ${ohne.fan}`;
    const [{ x: y }] = await db.sql`select intern.auskunft(${o.email}, '{}'::text[], null) as x`;
    expect(y.fans[0].teilnahmen[0].los).toBeNull();
  }, 30_000);

  it("die Startseite zeigt offene Verlosungen bis alle Plätze übergeben sind", async () => {
    const s = await szenario({ lose: 3 });
    const offen = async () =>
      (await betriebsStartseite(s.b.d, s.b.token))!.verlosungen.find((v) => v.id === s.aktion) ?? null;
    expect(await offen()).toMatchObject({ ausgelost: false, frist_bis: null });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    expect(await offen()).toMatchObject({ ausgelost: true, offene_plaetze: 1 });
    await uebergeben(s, (await los(s, 1)).id);
    expect(await offen()).toBeNull();
  }, 30_000);

  it("die Startseite zeigt eine Ziehung ohne aktives Los nicht mehr, etwa bei leerem Topf", async () => {
    const s = await szenario({ lose: 0 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    expect((await betriebsStartseite(s.b.d, s.b.token))!.verlosungen.find((v) => v.id === s.aktion)).toBeUndefined();
  }, 30_000);
});

describe("Tabellen der Verlosung (Regeln 4 und 12)", () => {
  it("nur anfügen: kein Ändern, Löschen oder Leeren", async () => {
    const s = await szenario({ lose: 1 });
    await auslosen(s.b.d, { ...s.b.g, aktionId: s.aktion });
    await uebergeben(s, (await los(s, 1)).id);
    for (const tabelle of ["verlosung_ziehung", "verlosung_los", "verlosung_ereignis"]) {
      await expect(db.sql`update ${db.sql(tabelle)} set id = id`).rejects.toThrow(/nur angefügt/);
      await expect(db.sql`delete from ${db.sql(tabelle)}`).rejects.toThrow(/nur angefügt/);
      await expect(db.sql`truncate ${db.sql(tabelle)} cascade`).rejects.toThrow(/nur angefügt/);
    }
  }, 30_000);

  it("die Anwendungsrolle liest die Tabellen nicht direkt", async () => {
    for (const tabelle of ["verlosung_ziehung", "verlosung_los", "verlosung_ereignis"]) {
      await expect(db.appSql`select * from ${db.appSql(tabelle)}`).rejects.toThrow();
    }
  });

  it("ohne gültige Sitzung liefert die Seite nichts und keine Handlung gilt", async () => {
    const s = await szenario({ lose: 1 });
    const fremd = neuesToken();
    expect(await verlosungLesen(s.b.d, fremd, s.aktion)).toBeNull();
    expect(await auslosen(s.b.d, { token: fremd, origin: ORIGIN, aktionId: s.aktion })).toEqual({ art: "ungueltig" });
  }, 30_000);
});

describe("Warnung zum Auslosen (Abschnitt 1)", () => {
  const bis = "2027-05-30T22:00:00.000Z";
  it("genau ab 7 Tagen vorher, danach vorbei, nicht nach dem Auslosen", () => {
    expect(auslosenWarnung({ ausgelost: false, auslosen_bis: bis }, new Date("2027-05-23T21:59:59.999Z"))).toBeNull();
    expect(auslosenWarnung({ ausgelost: false, auslosen_bis: bis }, new Date("2027-05-23T22:00:00.000Z"))).toBe("bald");
    expect(auslosenWarnung({ ausgelost: false, auslosen_bis: bis }, new Date(bis))).toBe("vorbei");
    expect(auslosenWarnung({ ausgelost: true, auslosen_bis: bis }, new Date(bis))).toBeNull();
  });
});
