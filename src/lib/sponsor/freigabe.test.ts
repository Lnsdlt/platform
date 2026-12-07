import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { betreiberSitzungPruefwert, sponsorLinkPruefwert } from "@/lib/betrieb/zugang";
import { legeAktionAn, legeBetriebseinstellungAn, legeSponsorAn, legeTexteAn, type Texte } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import { MUSTER_KENNUNG, MUSTER_VEREIN, standFreigeben, vorschauLaden, type SponsorAbhaengigkeiten } from "./freigabe";

// Freigabeseite für den Sponsor (Plan 4a, Abschnitt 5, Zeile D1b) gegen eine echte
// Testdatenbank: Sperre, Herkunft, Ratenbegrenzung je IP, Vorschau mit Musterdaten und Bildern
// als Daten-URL, Freigeben genau einmal und nur für den gezeigten Stand. Erfundene Daten (Regel 2).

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
let B: { pw: string; adressen: string[] };
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
  const mail = "betrieb-sponsorseite@beispiel.invalid";
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  const pw = betreiberSitzungPruefwert(BS, token);
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${pw}, ${id}, 'sitzung', now() + interval '1 hour')`;
  B = { pw, adressen: [mail] };
}, 30_000);
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;

function abh(umgebung: "lokal" | "produktion" = "lokal"): SponsorAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, betreiberSchluessel: BS, umgebung, basisUrl: BASIS };
}

/** Jeder Test nutzt eine eigene IP, damit sich die Ratenbegrenzung nicht überschneidet. */
function ip(): string {
  return `203.0.113.${++nummer}`;
}

async function aktionMitLink(name = "Erika Beispiel", mail = "erika@sponsor.invalid") {
  const aktion = await legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Sponsor ${++nummer}`),
    texte,
    beginn: new Date(Date.now() + 7 * TAG),
    ende: new Date(Date.now() + 35 * TAG),
    freischalten: false,
  });
  const token = neuesToken();
  await imBetreiberzugang(db.appSql, async (tx) => {
    await tx`
      select intern.betreiber_freigabe_anfragen(
        ${B.pw}, ${B.adressen}, ${aktion}, ${name}, ${mail}, ${sponsorLinkPruefwert(BS, token)})`;
  });
  return { aktion, token };
}

async function laden(token: unknown, e: { origin?: string | null; ip?: string } = {}) {
  return vorschauLaden(abh(), { token, origin: e.origin === undefined ? BASIS : e.origin, ip: e.ip ?? ip() });
}

describe("Vorschau laden", () => {
  it("zeigt Eckdaten, Musterseite, Seite danach, Mail, Texte und Bilder als Daten-URL", async () => {
    const { token } = await aktionMitLink();
    const r = await laden(token);
    if (r.art !== "vorschau") throw new Error(r.art);
    const v = r.vorschau;
    expect(v.stand).toMatch(/^[0-9a-f]{64}$/);
    expect(v.eckdaten.map((e) => e.name)).toEqual(
      expect.arrayContaining(["Titel", "Sponsor", "Beginn", "Ende", "Werbe-Einwilligung", "Altersabfrage"]),
    );
    expect(v.eckdaten.find((e) => e.name === "Sponsor")!.wert).toBe(v.sponsor);
    // Höchstsumme wie im Stand der Datenbank: 30 Vereine je 500,00 €.
    expect(v.eckdaten.find((e) => e.name === "Höchstsumme über alle Vereine")!.wert).toBe("15.000,00 €");
    expect(v.seite.kopf.verein).toBe(MUSTER_VEREIN);
    expect(v.seite.formular.marke).toBe("");
    expect(v.danach.kennung).toBe(MUSTER_KENNUNG);
    expect(v.mail.text).toContain(MUSTER_VEREIN);
    expect(v.kanaele.map((k) => k.kanal).sort()).toEqual(["aushang", "instagram", "whatsapp"]);
    for (const k of v.kanaele) {
      expect(k.texte.length).toBe(2);
      for (const t of k.texte) expect(t.text).toContain(MUSTER_VEREIN);
    }
    expect(v.bilder.aushang.length).toBe(2);
    for (const b of [...v.bilder.aushang.map((a) => a.datenUrl), v.bilder.bild]) {
      expect(b).toMatch(/^data:image\/png;base64,/);
    }
    expect(v.hinweis.version).toBe(1);
    // Das Token steht nirgends in der Antwort, auch nicht in einem Link.
    expect(JSON.stringify(v)).not.toContain(token);
    expect(JSON.stringify(v)).not.toContain("Erika Beispiel");
    expect(JSON.stringify(v)).not.toContain("erika@sponsor.invalid");
  }, 30_000);

  it("zeigt mit Verlosung Preis, Gewinnerzahl und Antwortfrist und füllt die Teilnahmebedingungen (Plan 4b, H2)", async () => {
    const [mit] = await db.sql`
      select id from einwilligungstext where art = 'verlosung' and text like '%{preis}%' order by version desc limit 1`;
    const { aktion, token } = await aktionMitLink();
    await db.sql`
      update aktion set verlosung = true, text_verlosung_id = ${mit.id}, verlosung_preis = 'Ein signierter Ball',
        verlosung_gewinner = 2, verlosung_antwort_tage = 10, frist_gewinner_tage = 90
      where id = ${aktion}`;
    const r = await laden(token);
    if (r.art !== "vorschau") throw new Error(r.art);
    const wert = (n: string) => r.vorschau.eckdaten.find((e) => e.name === n)?.wert;
    expect(wert("Preis der Verlosung")).toBe("Ein signierter Ball");
    expect(wert("Zahl der Gewinner")).toBe("2");
    expect(wert("Antwortfrist der Gewinner")).toBe("10 Tage nach der Benachrichtigung");
    // Die Frist für Gewinner ist eine Löschfrist und gehört nicht zum Stand.
    expect(r.vorschau.eckdaten.map((e) => e.name).filter((n) => /Lösch/.test(n) && /Los|Gewinner/.test(n))).toEqual([]);
    const text = r.vorschau.seite.formular.texte.verlosung!;
    expect(text).toContain("Zu gewinnen: Ein signierter Ball.");
    expect(text).not.toMatch(/\{[a-z_]+\}/);
  }, 30_000);

  it("Ansehen verbraucht den Link nicht", async () => {
    const { token } = await aktionMitLink();
    expect((await laden(token)).art).toBe("vorschau");
    expect((await laden(token)).art).toBe("vorschau");
  }, 30_000);

  it("lehnt ab: gesperrt in Produktion, fremde Herkunft, falsche Token-Form, unbekannter Link", async () => {
    const { token } = await aktionMitLink();
    expect(await vorschauLaden(abh("produktion"), { token, origin: BASIS, ip: ip() })).toEqual({ art: "gesperrt" });
    expect(await laden(token, { origin: "https://fremd.invalid" })).toEqual({ art: "abgelehnt" });
    expect(await laden(token, { origin: null })).toEqual({ art: "abgelehnt" });
    expect(await laden("kein token")).toEqual({ art: "ungueltig" });
    expect(await laden(undefined)).toEqual({ art: "ungueltig" });
    expect(await laden(neuesToken())).toEqual({ art: "ungueltig" });
  });

  it("begrenzt die Aufrufe je IP, auch mit falschem Token, über Vorschau und Freigeben zusammen", async () => {
    const [{ grenze }] = await db.sql`select raten_sponsor_je_ip as grenze from betrieb_einstellung`;
    const meine = ip();
    for (let i = 0; i < (grenze as number) - 1; i++) {
      expect((await laden("falsch", { ip: meine })).art).toBe("ungueltig");
    }
    expect(
      await standFreigeben(abh(), { token: "falsch", origin: BASIS, ip: meine, name: "Erika", stand: "0".repeat(64) }),
    ).toBe("ungueltig");
    expect((await laden(neuesToken(), { ip: meine })).art).toBe("zu_viele");
    // Eine andere IP ist nicht betroffen.
    expect((await laden("falsch")).art).toBe("ungueltig");
  });
});

describe("Freigeben", () => {
  async function freigeben(token: string, stand: unknown, ...name: unknown[]) {
    return standFreigeben(abh(), { token, origin: BASIS, ip: ip(), name: name.length ? name[0] : "Erika Beispiel", stand });
  }

  it("gibt den gezeigten Stand frei, genau einmal", async () => {
    const { aktion, token } = await aktionMitLink();
    const r = await laden(token);
    if (r.art !== "vorschau") throw new Error(r.art);
    expect(await freigeben(token, r.vorschau.stand)).toBe("freigegeben");
    const [{ n }] = await db.sql`select count(*)::int as n from sponsor_freigabe where aktion_id = ${aktion}`;
    expect(n).toBe(1);
    expect(await freigeben(token, r.vorschau.stand)).toBe("ungueltig");
    expect((await laden(token)).art).toBe("ungueltig");
  }, 30_000);

  it("meldet einen geänderten Stand, der Link bleibt gültig", async () => {
    const { aktion, token } = await aktionMitLink();
    const r = await laden(token);
    if (r.art !== "vorschau") throw new Error(r.art);
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktion}`;
    expect(await freigeben(token, r.vorschau.stand)).toBe("stand_geaendert");
    const neu = await laden(token);
    if (neu.art !== "vorschau") throw new Error(neu.art);
    expect(neu.vorschau.stand).not.toBe(r.vorschau.stand);
    expect(await freigeben(token, neu.vorschau.stand)).toBe("freigegeben");
  }, 30_000);

  it("prüft Name und Stand vor der Datenbank", async () => {
    const { token } = await aktionMitLink();
    const r = await laden(token);
    if (r.art !== "vorschau") throw new Error(r.art);
    for (const name of ["", "   ", "x".repeat(201), "Erika\u0000", 5, undefined]) {
      expect(await freigeben(token, r.vorschau.stand, name), String(name)).toBe("eingabe_fehler");
    }
    for (const stand of ["", "abc", "G".repeat(64), undefined, 7]) {
      expect(await freigeben(token, stand), String(stand)).toBe("eingabe_fehler");
    }
    expect(await freigeben(token, r.vorschau.stand)).toBe("freigegeben");
  }, 30_000);

  it("schreibt weder Namen noch Token in ein Log", async () => {
    const aufrufe: unknown[][] = [];
    const spione = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void aufrufe.push(a)),
    );
    try {
      const { token } = await aktionMitLink("Hedwig Geheim", "hedwig@sponsor.invalid");
      const r = await laden(token);
      if (r.art !== "vorschau") throw new Error(r.art);
      await freigeben(token, "0".repeat(64), "Hedwig Geheim");
      await freigeben(token, r.vorschau.stand, "Hedwig Geheim");
    } finally {
      for (const s of spione) s.mockRestore();
    }
    const text = JSON.stringify(aufrufe);
    expect(text).not.toContain("Hedwig");
    expect(text).not.toContain("hedwig@sponsor.invalid");
  }, 30_000);
});
