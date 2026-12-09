import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrechnungEinfrieren } from "@/lib/betrieb/abrechnung";
import { buchen } from "@/lib/betrieb/auszahlung";
import { berichtLesen, sponsorLinkErzeugen, sponsorLinkWiderrufen } from "@/lib/betrieb/bericht";
import { auslosen, preisUebergeben, verlosungLesen } from "@/lib/betrieb/verlosung";
import {
  betreiberSitzungPruefwert,
  sponsorLinkPruefwert,
  sponsorStandPruefwert,
  type BetriebsAbhaengigkeiten,
} from "@/lib/betrieb/zugang";
import { streichen } from "@/lib/betrieb/streichen";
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
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import type { SponsorAbhaengigkeiten } from "./freigabe";
import { vorschauLaden } from "./freigabe";
import { anteilProzent } from "./bericht";
import { standLaden } from "./stand";

// Sponsor-Link mit Zwischenstand und Abschlussbericht (Plan 4b, Abschnitt 10, Zeile F) gegen eine
// echte Testdatenbank. Erfundene Daten (Regel 2).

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
let B: { id: string; d: BetriebsAbhaengigkeiten; token: string; g: { token: string; origin: string } };
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
  const mail = "betrieb-sponsorstand@beispiel.invalid";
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
    basisUrl: BASIS,
  } as unknown as BetriebsAbhaengigkeiten;
  B = { id, d, token, g: { token, origin: BASIS } };
}, 30_000);
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;

function abh(umgebung: "lokal" | "produktion" = "lokal"): SponsorAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, betreiberSchluessel: BS, umgebung, basisUrl: BASIS };
}

/** Jeder Aufruf nutzt eine eigene IP, damit sich die Ratenbegrenzung nicht überschneidet. */
function ip(): string {
  const n = ++nummer;
  return `198.51.${Math.floor(n / 250)}.${n % 250}`;
}

function laden(token: unknown, e: { origin?: string | null; ip?: string; umgebung?: "lokal" | "produktion" } = {}) {
  return standLaden(abh(e.umgebung), {
    token,
    origin: e.origin === undefined ? BASIS : e.origin,
    ip: e.ip ?? ip(),
  });
}

async function bericht(token: string) {
  const r = await laden(token);
  if (r.art !== "bericht") throw new Error(`kein Bericht: ${r.art}`);
  return r;
}

/** Token aus dem einmal angezeigten Link. */
function tokenAus(link: string): string {
  return link.split("#")[1];
}

async function erzeugen(aktion: string): Promise<string> {
  const r = await sponsorLinkErzeugen(B.d, { ...B.g, aktionId: aktion });
  if (r.art !== "erledigt") throw new Error(`nicht erzeugt: ${r.art}`);
  expect(r.link.startsWith(`${BASIS}/sponsor/stand#`)).toBe(true);
  return tokenAus(r.link);
}

async function bestaetigte(av: string, v: string, n: number, vorTagen = 5, verlosung = false) {
  const fans: string[] = [];
  for (let i = 0; i < n; i++) {
    const fan = await legeFanAn(db.sql, v);
    const id = await legeTeilnahmeAn(db.sql, av, fan, false);
    const t = new Date(Date.now() - vorTagen * TAG);
    await db.sql`
      update teilnahme set angemeldet_am = ${new Date(t.getTime() - 600_000)}, bestaetigt_am = ${t} where id = ${id}`;
    // Unverwechselbarer Name, damit der Test ihn im Bericht sicher fände.
    await db.sql`update fan set vorname = 'Quirin', nachname = 'Zwiebelmann' where id = ${fan}`;
    if (verlosung) {
      for (const art of ["erteilt", "bestaetigt"]) {
        await db.sql`
          insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, adress_pruefwert)
          values (${v}, ${fan}, ${id}, ${texte.verlosung}, ${art}, ${testPruefwert()})`;
      }
    }
    fans.push(fan);
  }
  return fans;
}

async function verein(aktion: string, name: string, zusage = true) {
  const v = await legeVereinAn(db.sql, `${name} ${++nummer}`);
  const av = await legeAktionJeVereinAn(db.sql, aktion, v, zusage);
  return { v, av };
}

async function rueckzug(av: string, nachFreischaltung: boolean) {
  await db.sql`
    insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
    values (${av}, ${nachFreischaltung}, 'sonstiges', ${B.id})`;
}

/** Laufende Aktion (Betrag 3 €, Obergrenze 10 €) mit Verein A (2 bestätigt) und B (5 bestätigt, Obergrenze). */
async function laufend(o: { beendet?: boolean; verlosung?: boolean; freischalten?: boolean } = {}) {
  const ende = o.beendet ? Date.now() - 3 * TAG : Date.now() + 10 * TAG;
  const aktion = await legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Autohaus ${++nummer}`),
    texte,
    beginn: new Date(ende - 20 * TAG),
    ende: new Date(ende),
    nachfristStunden: 24,
    betragCent: 300,
    obergrenzeCent: 1000,
    verlosung: o.verlosung ?? false,
    freischalten: o.freischalten,
  });
  const a = await verein(aktion, "SV Alpha");
  const b = await verein(aktion, "SV Beta");
  const fansA = await bestaetigte(a.av, a.v, 2, o.beendet ? 5 : 1, o.verlosung);
  await bestaetigte(b.av, b.v, 5, o.beendet ? 5 : 1, o.verlosung);
  return { aktion, a, b, fansA };
}

describe("Link erzeugen und widerrufen", () => {
  it("speichert nur den Prüfwert mit eigenem Zweck, nie das Token", async () => {
    const { aktion } = await laufend();
    const token = await erzeugen(aktion);
    const [zeile] = await db.sql`select * from sponsor_stand_link where aktion_id = ${aktion}`;
    expect(zeile.pruefwert).toBe(sponsorStandPruefwert(BS, token));
    expect(JSON.stringify(zeile)).not.toContain(token);
    expect(zeile.betreiber_id).toBe(B.id);
    const [p] = await db.sql`
      select * from betreiber_protokoll where handlung = 'sponsor_link_erzeugt' and ${aktion} = any(objekte)`;
    expect(p.objekte).toEqual([aktion, zeile.id]);
    expect(JSON.stringify(p)).not.toContain(token);
  });

  it("geht erst nach der Freischaltung", async () => {
    const { aktion } = await laufend({ freischalten: false });
    expect(await sponsorLinkErzeugen(B.d, { ...B.g, aktionId: aktion })).toEqual({ art: "nicht_freigeschaltet" });
    expect(await sponsorLinkErzeugen(B.d, { ...B.g, aktionId: crypto.randomUUID() })).toEqual({ art: "nicht_gefunden" });
  });

  it("braucht Sitzung und Herkunft", async () => {
    const { aktion } = await laufend();
    expect(await sponsorLinkErzeugen(B.d, { token: neuesToken(), origin: BASIS, aktionId: aktion })).toEqual({
      art: "ungueltig",
    });
    expect(await sponsorLinkErzeugen(B.d, { ...B.g, origin: "https://fremd.invalid", aktionId: aktion })).toEqual({
      art: "abgelehnt",
    });
    const [{ n }] = await db.sql`select count(*)::integer as n from sponsor_stand_link where aktion_id = ${aktion}`;
    expect(n).toBe(0);
  });

  it("ein neuer Link widerruft den alten", async () => {
    const { aktion } = await laufend();
    const alt = await erzeugen(aktion);
    const neu = await erzeugen(aktion);
    expect((await laden(alt)).art).toBe("ungueltig");
    expect((await laden(neu)).art).toBe("bericht");
    const zeilen = await db.sql`select widerrufen_am from sponsor_stand_link where aktion_id = ${aktion} order by erstellt_am`;
    expect(zeilen.map((z) => z.widerrufen_am !== null)).toEqual([true, false]);
  });

  it("Widerrufen macht den Link ungültig, ein zweites Mal gibt es nichts zu widerrufen", async () => {
    const { aktion } = await laufend();
    const token = await erzeugen(aktion);
    expect(await sponsorLinkWiderrufen(B.d, { ...B.g, aktionId: aktion })).toEqual({ art: "erledigt" });
    expect((await laden(token)).art).toBe("ungueltig");
    expect(await sponsorLinkWiderrufen(B.d, { ...B.g, aktionId: aktion })).toEqual({ art: "nicht_gefunden" });
    const [{ n }] = await db.sql`
      select count(*)::integer as n from betreiber_protokoll
      where handlung = 'sponsor_link_widerrufen' and ${aktion} = any(objekte)`;
    expect(n).toBe(1);
  });

  it("höchstens ein gültiger Link auch bei gleichzeitigem Erzeugen", async () => {
    const { aktion } = await laufend();
    const r = await Promise.all(Array.from({ length: 5 }, () => sponsorLinkErzeugen(B.d, { ...B.g, aktionId: aktion })));
    expect(r.every((x) => x.art === "erledigt")).toBe(true);
    const [{ n, gueltig }] = await db.sql`
      select count(*)::integer as n, count(*) filter (where widerrufen_am is null)::integer as gueltig
      from sponsor_stand_link where aktion_id = ${aktion}`;
    expect([n, gueltig]).toEqual([5, 1]);
    const gueltige = [];
    for (const x of r) if (x.art === "erledigt" && (await laden(tokenAus(x.link))).art === "bericht") gueltige.push(x);
    expect(gueltige).toHaveLength(1);
  });

  it("nur anfügen: widerrufen_am genau einmal, sonst keine Änderung, kein Löschen, kein Leeren", async () => {
    const { aktion } = await laufend();
    await erzeugen(aktion);
    const [{ id }] = await db.sql`select id from sponsor_stand_link where aktion_id = ${aktion}`;
    await expect(db.sql`update sponsor_stand_link set pruefwert = ${"0".repeat(64)} where id = ${id}`).rejects.toThrow(
      /nur angefügt/,
    );
    await expect(db.sql`update sponsor_stand_link set erstellt_am = now() - interval '1 day' where id = ${id}`).rejects.toThrow(
      /nur angefügt/,
    );
    await db.sql`update sponsor_stand_link set widerrufen_am = now() where id = ${id}`;
    await expect(db.sql`update sponsor_stand_link set widerrufen_am = now() + interval '1 hour' where id = ${id}`).rejects.toThrow(
      /nur angefügt/,
    );
    await expect(db.sql`update sponsor_stand_link set widerrufen_am = null where id = ${id}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`delete from sponsor_stand_link where id = ${id}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate sponsor_stand_link cascade`).rejects.toThrow(/nur angefügt/);
  });

  it("der Teilindex lässt keinen zweiten gültigen Link zu", async () => {
    const { aktion } = await laufend();
    await erzeugen(aktion);
    await expect(
      db.sql`insert into sponsor_stand_link (aktion_id, pruefwert, betreiber_id) values (${aktion}, ${"a".repeat(64)}, ${B.id})`,
    ).rejects.toThrow(/sponsor_stand_link_gueltig/);
  });
});

describe("Seite für den Sponsor", () => {
  it("prüft Sperre, Herkunft und Form des Tokens", async () => {
    const { aktion } = await laufend();
    const token = await erzeugen(aktion);
    expect((await laden(token, { umgebung: "produktion" })).art).toBe("gesperrt");
    expect((await laden(token, { origin: null })).art).toBe("abgelehnt");
    expect((await laden(token, { origin: "https://fremd.invalid" })).art).toBe("abgelehnt");
    expect((await laden("kurz")).art).toBe("ungueltig");
    expect((await laden(neuesToken())).art).toBe("ungueltig");
  });

  it("begrenzt die Aufrufe je IP, auch mit gültigem Token", async () => {
    const { aktion } = await laufend();
    const token = await erzeugen(aktion);
    const [{ grenze }] = await db.sql`select raten_sponsor_je_ip as grenze from betrieb_einstellung`;
    const meine = "192.0.2.77";
    for (let i = 0; i < grenze; i++) expect((await laden(neuesToken(), { ip: meine })).art).toBe("ungueltig");
    expect((await laden(token, { ip: meine })).art).toBe("zu_viele");
  });

  it("Freigabe-Link und Stand-Link gelten nur für ihren Zweck", async () => {
    const { aktion } = await laufend();
    const standToken = await erzeugen(aktion);
    // Ein Freigabe-Token einer Aktion im Entwurf gilt hier nicht, ein Stand-Token nicht bei der Freigabe.
    const entwurf = await laufend({ freischalten: false });
    const freigabeToken = neuesToken();
    const [{ pw: sitzung }] = await db.sql`select pruefwert as pw from betreiber_sitzung where betreiber_id = ${B.id} limit 1`;
    await imBetreiberzugang(db.appSql, async (tx) => {
      await tx`
        select intern.betreiber_freigabe_anfragen(${sitzung}, ${B.d.adressen}, ${entwurf.aktion}, 'Erika Beispiel',
          'erika@sponsor.invalid', ${sponsorLinkPruefwert(BS, freigabeToken)})`;
    });
    expect((await vorschauLaden(abh(), { token: freigabeToken, origin: BASIS, ip: ip() })).art).toBe("vorschau");
    expect((await laden(freigabeToken)).art).toBe("ungueltig");
    expect((await vorschauLaden(abh(), { token: standToken, origin: BASIS, ip: ip() })).art).toBe("ungueltig");
  });

  it("zeigt nur die eigene Aktion", async () => {
    const eins = await laufend();
    const zwei = await laufend();
    const t1 = await erzeugen(eins.aktion);
    const t2 = await erzeugen(zwei.aktion);
    const b1 = (await bericht(t1)).bericht;
    const b2 = (await bericht(t2)).bericht;
    expect(b1.kopf.sponsor).not.toBe(b2.kopf.sponsor);
    const namen1 = b1.vereine.map((v) => v.name);
    const namen2 = b2.vereine.map((v) => v.name);
    expect(namen1.some((n) => namen2.includes(n))).toBe(false);
  });

  it("Zwischenstand: bestätigt und Betrag bis jetzt je Verein mit Obergrenze, Summen, ohne Ablauf", async () => {
    const { aktion } = await laufend();
    const r = await bericht(await erzeugen(aktion));
    expect(r.gueltigBis).toBeNull();
    const b = r.bericht;
    if (b.art !== "zwischenstand") throw new Error(b.art);
    expect(b.vereine.map((v) => [v.name.split(" ").slice(0, 2).join(" "), v.bestaetigt, v.betrag_cent, v.zurueckgezogen])).toEqual([
      ["SV Alpha", 2, 600, false],
      ["SV Beta", 5, 1000, false],
    ]);
    expect(b.summe).toEqual({ bestaetigt: 7, betrag_cent: 1600 });
  });

  it("Zwischenstand: nach der Freischaltung zurückgezogene Vereine mit Vermerk, ohne Zusage oder im Entwurf zurückgezogene nicht", async () => {
    const { aktion, a } = await laufend();
    await rueckzug(a.av, true);
    await verein(aktion, "SV Ohne", false);
    const imEntwurf = await verein(aktion, "SV Entwurf");
    await rueckzug(imEntwurf.av, false);
    const b = (await bericht(await erzeugen(aktion))).bericht;
    if (b.art !== "zwischenstand") throw new Error(b.art);
    const namen = b.vereine.map((v) => v.name);
    expect(namen.some((n) => n.startsWith("SV Entwurf") || n.startsWith("SV Ohne"))).toBe(false);
    expect(b.vereine.find((v) => v.name.startsWith("SV Alpha"))!.zurueckgezogen).toBe(true);
  });

  it("nie Personendaten: nur die erlaubten Felder, keine Adresse und kein Name eines Fans", async () => {
    const { aktion, fansA } = await laufend({ beendet: true, verlosung: true });
    const token = await erzeugen(aktion);
    const vorher = await bericht(token);
    expect(await abrechnungEinfrieren(B.d, { ...B.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });
    expect(await auslosen(B.d, { ...B.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });
    const nachher = await bericht(token);
    const fans = await db.sql`select email, vorname, nachname from fan where id = any(${fansA})`;
    const lose = await db.sql`select l.id, l.teilnahme_id from verlosung_los l join verlosung_ziehung z on z.id = l.ziehung_id where z.aktion_id = ${aktion}`;
    for (const r of [vorher, nachher]) {
      const text = JSON.stringify(r);
      for (const f of fans) {
        expect(text).not.toContain(f.email);
        expect(text).not.toContain(f.vorname);
        expect(text).not.toContain(f.nachname);
      }
      for (const l of lose) {
        expect(text).not.toContain(l.id.slice(0, 6));
        expect(text).not.toContain(l.teilnahme_id);
      }
      expect(text).not.toContain("@");
    }
    const b = nachher.bericht;
    if (b.art !== "abschluss") throw new Error(b.art);
    expect(Object.keys(b.vereine[0]).sort()).toEqual(
      ["gestrichen", "gezaehlt", "grundbetrag_cent", "korrekturen_cent", "name", "zurueckgezogen"].sort(),
    );
    expect(Object.keys(b.kopf).sort()).toEqual(["beginn", "ende", "sponsor", "titel", "zaehlt_bis"]);
    expect(Object.keys(b.werbung).sort()).toEqual(["einwilligungen", "pflicht", "teilnahmen"]);
  });
});

describe("Werbe-Einwilligungen im Bericht (docs/plan-pilot.md, Entscheidung 4)", () => {
  /** Werbe-Einwilligung zu einer Teilnahme, nur erteilt oder auch bestätigt. */
  async function werbung(teilnahme: string, bestaetigt = true) {
    const [t] = await db.sql`select verein_id, fan_id from teilnahme where id = ${teilnahme}`;
    for (const art of bestaetigt ? ["erteilt", "bestaetigt"] : ["erteilt"]) {
      await db.sql`
        insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, adress_pruefwert)
        values (${t.verein_id}, ${t.fan_id}, ${teilnahme}, ${texte.werbung}, ${art}, ${testPruefwert()})`;
    }
  }
  const teilnahmen = async (av: string) =>
    (await db.sql`select id from teilnahme where aktion_je_verein_id = ${av} order by id`).map((x) => x.id as string);

  it("zählt nur bestätigte Einwilligungen gezählter Teilnahmen, über alle Vereine, mit dem Stichtag fest", async () => {
    const { aktion, a, b } = await laufend({ beendet: true });
    const [a1] = await teilnahmen(a.av);
    const [b1, b2, b3] = await teilnahmen(b.av);
    await werbung(a1);
    await werbung(b1);
    await werbung(b2);
    await werbung(b3, false); // nur erteilt, nie bestätigt
    // Im Entwurf zurückgezogener Verein und unbestätigte Teilnahme zählen nicht.
    const entwurf = await verein(aktion, "SV Entwurf");
    await rueckzug(entwurf.av, false);
    await bestaetigte(entwurf.av, entwurf.v, 1, 5);
    await werbung((await teilnahmen(entwurf.av))[0]);
    const offen = await legeTeilnahmeAn(db.sql, a.av, await legeFanAn(db.sql, a.v), false);
    await werbung(offen);

    const token = await erzeugen(aktion);
    const vorher = (await bericht(token)).bericht;
    if (vorher.art !== "zwischenstand") throw new Error(vorher.art);
    expect(vorher.werbung).toEqual({ pflicht: false, teilnahmen: 7, einwilligungen: 3 });
    expect(vorher.werbung.teilnahmen).toBe(vorher.summe.bestaetigt);

    // Eine Teilnahme mit Einwilligung wird gestrichen, eine Einwilligung später widerrufen.
    expect(
      await streichen(B.d, { ...B.g, aktionJeVereinId: b.av, teilnahmen: [b1], grund: "wegwerf" }),
    ).toMatchObject({ art: "erledigt" });
    const [t2] = await db.sql`select verein_id, fan_id from teilnahme where id = ${b2}`;
    expect(await abrechnungEinfrieren(B.d, { ...B.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });
    await db.sql`
      insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, adress_pruefwert)
      values (${t2.verein_id}, ${t2.fan_id}, ${b2}, ${texte.werbung}, 'widerrufen', ${testPruefwert()})`;
    const nachher = (await bericht(token)).bericht;
    if (nachher.art !== "abschluss") throw new Error(nachher.art);
    expect(nachher.werbung).toEqual({ pflicht: false, teilnahmen: 6, einwilligungen: 2 });
    expect(nachher.werbung.teilnahmen).toBe(nachher.summe.gezaehlt);

    // Fest nach dem Stichtag: Auch wenn der Lauf zur Prüffrist die Ereignisse gelöschter Fans
    // entfernt (hier nachgestellt), bleibt die Zahl.
    await db.sql`
      delete from einwilligung_ereignis where teilnahme_id in (select id from teilnahme where aktion_id = ${aktion})`;
    expect((await bericht(token)).bericht.werbung).toEqual({ pflicht: false, teilnahmen: 6, einwilligungen: 2 });
  });

  it("zählt Datenschutz und Verlosung nicht und keine Einwilligung, die vor der Bestätigung abgemeldet wurde", async () => {
    const { aktion, a } = await laufend({ verlosung: true });
    const [a1, a2] = await teilnahmen(a.av);
    // a1: erteilt, über den Abmeldelink widerrufen, danach bestätigt (alles am selben Link).
    const [t] = await db.sql`select verein_id, fan_id from teilnahme where id = ${a1}`;
    const [l] = await db.sql`
      insert into link_token (pruefwert, zweck, verein_id, teilnahme_id, fan_id, ablauf)
      values (${testPruefwert()}, 'bestaetigen', ${t.verein_id}, ${a1}, ${t.fan_id}, now() + interval '1 day')
      returning id`;
    for (const art of ["erteilt", "widerrufen", "bestaetigt"]) {
      await db.sql`
        insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, adress_pruefwert, link_token_id)
        values (${t.verein_id}, ${t.fan_id}, ${a1}, ${texte.werbung}, ${art}, ${testPruefwert()}, ${l.id})`;
    }
    await werbung(a2);
    // Auch wenn der Fan danach gelöscht wird und der Link mit ihm wegfällt.
    await db.sql`select intern.fan_entfernen(${t.fan_id})`;
    const b = (await bericht(await erzeugen(aktion))).bericht;
    // 7 Teilnahmen mit bestätigter Verlosungs-Einwilligung; zählt nur a2.
    expect(b.werbung).toEqual({ pflicht: false, teilnahmen: 7, einwilligungen: 1 });
  });

  it("sagt, wenn die Einwilligung Pflicht war", async () => {
    const { aktion } = await laufend();
    await db.sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update aktion set werbe_einwilligung = 'pflicht' where id = ${aktion}`;
    });
    expect((await bericht(await erzeugen(aktion))).bericht.werbung.pflicht).toBe(true);
  });

  it("nennt keine Zahl je Verein", async () => {
    const { aktion } = await laufend();
    const b = (await bericht(await erzeugen(aktion))).bericht;
    for (const v of b.vereine) expect(Object.keys(v).join(",")).not.toMatch(/werb|einwillig/i);
  });

  it("rechnet den Anteil in ganzen Prozent, kaufmännisch gerundet, ohne Teilnahmen keinen", () => {
    const w = (einwilligungen: number, teilnahmen: number) => anteilProzent({ pflicht: false, einwilligungen, teilnahmen });
    expect(w(0, 0)).toBeNull();
    expect(w(0, 7)).toBe(0);
    expect(w(3, 7)).toBe(43);
    expect(w(1, 8)).toBe(13); // 12,5 → 13
    expect(w(1, 3)).toBe(33);
    expect(w(2, 3)).toBe(67);
    expect(w(5, 5)).toBe(100);
    expect(w(199, 200)).toBe(99);
    expect(w(1, 300)).toBe(1);
  });
});

describe("Abschlussbericht", () => {
  it("nach dem Stichtag eingefroren: unverändert außer Korrekturzeile und Verlosung", async () => {
    const { aktion, a, fansA } = await laufend({ beendet: true, verlosung: true });
    const token = await erzeugen(aktion);
    const zwischen = (await bericht(token)).bericht;
    expect(zwischen.art).toBe("zwischenstand");
    expect(await abrechnungEinfrieren(B.d, { ...B.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });

    const r1 = await bericht(token);
    expect(r1.gueltigBis).not.toBeNull();
    const b1 = r1.bericht;
    if (b1.art !== "abschluss") throw new Error(b1.art);
    expect(b1.vereine.map((v) => [v.gezaehlt, v.gestrichen, v.grundbetrag_cent, v.korrekturen_cent])).toEqual([
      [2, 0, 600, 0],
      [5, 0, 1000, 0],
    ]);
    expect(b1.summe).toEqual({ gezaehlt: 7, gestrichen: 0, grundbetrag_cent: 1600, korrekturen_cent: 0 });
    expect(b1.verlosung).toEqual({ ausgelost_am: null, uebergeben_am: [] });
    const [{ stichtag }] = await db.sql`select zeitpunkt as stichtag from abrechnung where aktion_id = ${aktion}`;
    expect(new Date(b1.stichtag).getTime()).toBe(stichtag.getTime());
    expect(new Date(r1.gueltigBis!).getTime()).toBe(stichtag.getTime() + 90 * TAG);

    // Fan löscht seine Daten, eine Korrektur kommt dazu, die Verlosung läuft.
    await db.sql`select intern.fan_entfernen(${fansA[0]})`;
    const [rv] = await db.sql`select id from abrechnung_verein where aktion_je_verein_id = ${a.av}`;
    expect(
      await buchen(B.d, {
        ...B.g,
        abrechnungVereinId: rv.id,
        art: "kuerzen",
        betrag: "1,50",
        grund: "rueckforderung",
        datum: null,
        stand: "0",
      }),
    ).toMatchObject({ art: "erledigt" });
    expect(await auslosen(B.d, { ...B.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });
    const v = (await verlosungLesen(B.d, B.token, aktion))!;
    const aktiv = v.ziehung!.gezogen.find((l) => l.zustand === "aktiv")!;
    expect(await preisUebergeben(B.d, { ...B.g, losId: aktiv.id })).toEqual({ art: "erledigt" });

    const b2 = (await bericht(token)).bericht;
    if (b2.art !== "abschluss") throw new Error(b2.art);
    expect(b2.vereine.map((x) => [x.gezaehlt, x.gestrichen, x.grundbetrag_cent, x.korrekturen_cent])).toEqual([
      [2, 0, 600, -150],
      [5, 0, 1000, 0],
    ]);
    expect(b2.summe.korrekturen_cent).toBe(-150);
    expect({ ...b2, vereine: null, summe: null, verlosung: null }).toEqual({ ...b1, vereine: null, summe: null, verlosung: null });
    expect(b2.verlosung!.ausgelost_am).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(b2.verlosung!.uebergeben_am).toHaveLength(1);
  });

  it("dieselben Vereine vor und nach dem Stichtag: bestätigt = gezählt + gestrichen, auch mit Rückzug und Streichung", async () => {
    const { aktion, a, b } = await laufend({ beendet: true });
    await rueckzug(a.av, true);
    await verein(aktion, "SV Ohne", false);
    const imEntwurf = await verein(aktion, "SV Entwurf");
    await rueckzug(imEntwurf.av, false);
    const [t] = await db.sql`select id from teilnahme where aktion_je_verein_id = ${b.av} limit 1`;
    expect(
      await streichen(B.d, { ...B.g, aktionJeVereinId: b.av, teilnahmen: [t.id], grund: "wegwerf" }),
    ).toMatchObject({ art: "erledigt" });
    const token = await erzeugen(aktion);
    const vorher = (await bericht(token)).bericht;
    if (vorher.art !== "zwischenstand") throw new Error(vorher.art);
    expect(await abrechnungEinfrieren(B.d, { ...B.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });
    const nachher = (await bericht(token)).bericht;
    if (nachher.art !== "abschluss") throw new Error(nachher.art);
    expect(nachher.vereine.map((v) => [v.name, v.zurueckgezogen, v.gezaehlt + v.gestrichen])).toEqual(
      vorher.vereine.map((v) => [v.name, v.zurueckgezogen, v.bestaetigt]),
    );
    expect(nachher.vereine.map((v) => v.gestrichen)).toEqual([0, 1]);
    expect(nachher.vereine[0].zurueckgezogen).toBe(true);
    expect(nachher.summe.gezaehlt + nachher.summe.gestrichen).toBe(vorher.summe.bestaetigt);
  });

  it("ohne Verlosung keine Angabe zur Verlosung", async () => {
    const { aktion } = await laufend({ beendet: true });
    const token = await erzeugen(aktion);
    expect(await abrechnungEinfrieren(B.d, { ...B.g, aktionId: aktion })).toMatchObject({ art: "erledigt" });
    const b = (await bericht(token)).bericht;
    if (b.art !== "abschluss") throw new Error(b.art);
    expect(b.verlosung).toBeNull();
  });

  it("gilt bis 90 Tage nach dem Stichtag, danach kein Abruf und kein neuer Link", async () => {
    const { aktion } = await laufend({ beendet: true });
    const token = await erzeugen(aktion);
    // Abrechnung, deren Stichtag fast 90 Tage zurückliegt (direkt als Eigentümer angelegt).
    const [r] = await db.sql`
      insert into abrechnung (aktion_id, art, betreiber_id, zeitpunkt)
      values (${aktion}, 'hand', ${B.id}, now() - interval '90 days' + interval '1 minute') returning id`;
    expect((await laden(token)).art).toBe("bericht");
    await db.sql`set session_replication_role = replica`;
    try {
      await db.sql`update abrechnung set zeitpunkt = now() - interval '90 days' where id = ${r.id}`;
    } finally {
      await db.sql`set session_replication_role = origin`;
    }
    expect((await laden(token)).art).toBe("ungueltig");
    expect(await sponsorLinkErzeugen(B.d, { ...B.g, aktionId: aktion })).toEqual({ art: "bericht_vorbei" });
    // Der Bericht im Betreiberbereich bleibt.
    const s = await berichtLesen(B.d, B.token, aktion);
    expect(s?.freigeschaltet && [s.bericht.art, s.abrufbar]).toEqual(["abschluss", false]);
  });
});

describe("Bericht im Betreiberbereich", () => {
  it("derselbe Bericht wie für den Sponsor, mit dem Stand des Links und ohne Token", async () => {
    const { aktion } = await laufend();
    const leer = (await berichtLesen(B.d, B.token, aktion))!;
    if (!leer.freigeschaltet) throw new Error("nicht freigeschaltet");
    expect([leer.link, leer.abrufbar]).toEqual([null, true]);
    const token = await erzeugen(aktion);
    const s = await berichtLesen(B.d, B.token, aktion);
    if (!s?.freigeschaltet) throw new Error("nicht freigeschaltet");
    expect(s.bericht).toEqual((await bericht(token)).bericht);
    expect(s.link).not.toBeNull();
    expect(JSON.stringify(s)).not.toContain(token);
  });

  it("geht auch ohne Freischaltung, null ohne Sitzung oder für eine unbekannte Aktion", async () => {
    const { aktion } = await laufend({ freischalten: false });
    expect(await berichtLesen(B.d, B.token, aktion)).toEqual({ aktion_id: aktion, freigeschaltet: false });
    expect(await berichtLesen(B.d, neuesToken(), aktion)).toBeNull();
    expect(await berichtLesen(B.d, B.token, crypto.randomUUID())).toBeNull();
    expect(await berichtLesen({ ...B.d, umgebung: "produktion" } as BetriebsAbhaengigkeiten, B.token, aktion)).toBeNull();
  });
});
