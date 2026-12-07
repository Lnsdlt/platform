import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { legeAnsprechpersonAn, legeBetriebseinstellungAn, legeVereinAn } from "@/lib/db/testdaten";
import { STANDARD_ADMIN_URL } from "@/lib/db/test-vorbereitung";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { imBetreiberzugang, imFristenzugang, imVereinszugang, imVorgang } from "@/lib/db/vereinsvorgang";
import { fristenAbarbeiten } from "@/lib/fan/fristen";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel, type Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import { entschluesseln } from "./chiffre";
import { FEHLVERSUCHE_JE_VORSITZUNG, hotp, zeitschritt } from "./totp";
import {
  abgleichen,
  abmelden,
  betreiberLinkPruefwert,
  betreiberSitzungPruefwert,
  betriebsCookie,
  betriebsStartseite,
  codePruefen,
  codeSeite,
  herkunftErlaubt,
  linkEinloesen,
  LOGIN_KENNUNG,
  loginAnfordern,
  loginLinkAnlegen,
  protokollLesen,
  type BetriebsAbhaengigkeiten,
  type LoginEingabe,
} from "./zugang";

// Zugang des Betreibers (Plan 4a, Abschnitt 1) gegen eine echte Testdatenbank. Erfundene Daten
// (Regel 2), erfundene Schlüssel.

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const BASIS = "http://localhost:3000";

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;
const neueMail = () => `betrieb-${++nummer}@beispiel.invalid`;

function abh(adressen: string[], umgebung: Umgebung = "lokal", betreiberSchluessel = BS): BetriebsAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, betreiberSchluessel, adressen, umgebung, basisUrl: BASIS };
}

function eingabe(email: string, mehr: Partial<LoginEingabe> = {}): LoginEingabe {
  const n = ++nummer;
  return {
    email,
    falle: "",
    marke: formularMarke(S, LOGIN_KENNUNG, new Date(Date.now() - 10_000)),
    ip: `198.51.${n % 250}.${(n >> 8) % 250}`,
    origin: BASIS,
    ...mehr,
  };
}

function tokenAus(text: string): string {
  const treffer = /\/betrieb\/login#([A-Za-z0-9_-]{43})/.exec(text);
  if (!treffer) throw new Error("Kein Link in der Mail.");
  return treffer[1];
}

/** Link anfordern und einlösen. Ergebnis: Token der Vorsitzung. */
async function vorsitzung(mail: string, adressen = [mail]): Promise<string> {
  const d = abh(adressen);
  const post = await loginLinkAnlegen(d, mail);
  if (!post) throw new Error("Kein Link angelegt.");
  const e = await linkEinloesen(d, { token: tokenAus(post.text), origin: BASIS });
  if (e.art !== "vorsitzung") throw new Error(`Einlösen: ${e.art}`);
  return e.vorsitzungToken;
}

async function betreiberZeile(mail: string) {
  const [z] = await db.sql`select * from betreiber where lower(mail) = lower(${mail})`;
  return z;
}

/** Geheimnis aus dem Chiffrat, wie es nur die Anwendung kennt. */
async function geheimnis(mail: string, vorsitzungToken?: string): Promise<Buffer> {
  const b = await betreiberZeile(mail);
  let chiffrat = b.totp_schluessel as string | null;
  if (!chiffrat && vorsitzungToken) {
    const [s] = await db.sql`
      select vorlaeufiger_schluessel from betreiber_sitzung
      where pruefwert = ${betreiberSitzungPruefwert(BS, vorsitzungToken)}`;
    chiffrat = s.vorlaeufiger_schluessel;
  }
  const g = chiffrat && entschluesseln(BS.totp, b.id, chiffrat);
  if (!g) throw new Error("Kein Geheimnis.");
  return g;
}

// Jeder Login nimmt einen eigenen, späteren Zeitpunkt, damit kein Zeitschritt zweimal gilt.
let minuten = 0;
const spaeter = () => new Date(Date.now() + ++minuten * 120_000);

/** Einrichten und anmelden. Ergebnis: Token der Sitzung. */
async function angemeldet(mail = neueMail(), adressen = [mail]) {
  const vor = await vorsitzung(mail, adressen);
  const seite = await codeSeite(abh(adressen), vor, mail);
  expect(seite?.art).toBe("einrichtung");
  const jetzt = spaeter();
  const r = await codePruefen(
    abh(adressen),
    { vorsitzungToken: vor, code: hotp(await geheimnis(mail, vor), zeitschritt(jetzt)), origin: BASIS },
    jetzt,
  );
  if (r.art !== "angemeldet") throw new Error(`Anmelden: ${r.art}`);
  return { mail, adressen, sitzung: r.sitzungToken, laeuftAb: r.laeuftAb };
}

/** Erneut anmelden mit eingerichtetem Schlüssel. */
async function wiederAnmelden(mail: string, adressen = [mail]) {
  const vor = await vorsitzung(mail, adressen);
  const jetzt = spaeter();
  return codePruefen(
    abh(adressen),
    { vorsitzungToken: vor, code: hotp(await geheimnis(mail), zeitschritt(jetzt)), origin: BASIS },
    jetzt,
  );
}

async function protokoll(betreiberId: string) {
  const zeilen = await db.sql`
    select handlung from betreiber_protokoll
    where betreiber_id = ${betreiberId} or ${betreiberId} = any(objekte) order by zeitpunkt, handlung`;
  return zeilen.map((z) => z.handlung as string);
}

describe("Login anfordern", () => {
  it("antwortet immer gleich und legt einen Link nur für Adressen aus der Liste an", async () => {
    const mail = neueMail();
    const d = abh([mail]);
    const fremd = neueMail();
    expect(await loginAnfordern(d, eingabe(mail))).toEqual({ art: "angenommen", adresse: mail });
    expect(await loginAnfordern(d, eingabe(fremd))).toEqual({ art: "angenommen", adresse: fremd });
    expect(await loginLinkAnlegen(d, fremd)).toBeNull();
    expect(await betreiberZeile(fremd)).toBeUndefined();
    const post = await loginLinkAnlegen(d, mail.toUpperCase());
    expect(post?.an).toBe(mail);
    expect(post?.text).toMatch(/\/betrieb\/login#[A-Za-z0-9_-]{43}/);
    expect(post?.text).toMatch(/15 Minuten/);
  });

  it("gibt Bots, alten Marken und zu schnellen Formularen dieselbe Antwort ohne Link", async () => {
    const mail = neueMail();
    const d = abh([mail]);
    const neutral = { art: "angenommen", adresse: null };
    expect(await loginAnfordern(d, eingabe(mail, { falle: "x" }))).toEqual(neutral);
    expect(await loginAnfordern(d, eingabe(mail, { marke: "kaputt" }))).toEqual(neutral);
    expect(await loginAnfordern(d, eingabe(mail, { marke: formularMarke(S, LOGIN_KENNUNG, new Date()) }))).toEqual(
      neutral,
    );
    expect(
      await loginAnfordern(d, eingabe(mail, { marke: formularMarke(S, "/verein/anmelden", new Date(Date.now() - 10_000)) })),
    ).toEqual(neutral);
  });

  it("prüft Herkunft, Form der Adresse und die Sperre in Produktion", async () => {
    const mail = neueMail();
    expect(await loginAnfordern(abh([mail]), eingabe(mail, { origin: null }))).toEqual({ art: "abgelehnt" });
    expect(await loginAnfordern(abh([mail]), eingabe(mail, { origin: "https://fremd.invalid" }))).toEqual({
      art: "abgelehnt",
    });
    expect(await loginAnfordern(abh([mail]), eingabe("keine adresse"))).toEqual({ art: "eingabe_fehler" });
    expect(await loginAnfordern(abh([mail], "produktion"), eingabe(mail))).toEqual({ art: "gesperrt" });
    expect(await loginLinkAnlegen(abh([mail], "produktion"), mail)).toBeNull();
  });

  it("hat eine eigene Ratenbegrenzung, getrennt von Fans und Vereinen", async () => {
    const mail = neueMail();
    const d = abh([mail]);
    const ergebnisse = [];
    for (let i = 0; i < 4; i++) ergebnisse.push((await loginAnfordern(d, eingabe(mail))).art === "angenommen");
    const [{ grenze }] = await db.sql`select raten_betreiber_login_je_adresse as grenze from betrieb_einstellung`;
    const zaehler = await db.sql`select art, anzahl from anfrage_zaehler where art like 'betreiber_login_%'`;
    expect(zaehler.length).toBeGreaterThan(0);
    const letzte = await loginAnfordern(d, eingabe(mail));
    expect(letzte).toEqual({ art: "angenommen", adresse: null });
    expect(grenze).toBe(3);
    const verein = await db.sql`select 1 from anfrage_zaehler where art like 'verein_login_%'`;
    expect(verein).toHaveLength(0);
  });

  it("legt bei zwei gleichzeitigen ersten Anfragen genau einen Betreiber an", async () => {
    const mail = neueMail();
    const [a, b] = await Promise.all([loginLinkAnlegen(abh([mail]), mail), loginLinkAnlegen(abh([mail]), mail)]);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    const [{ anzahl }] = await db.sql`select count(*)::int as anzahl from betreiber where lower(mail) = ${mail}`;
    expect(anzahl).toBe(1);
  });

  it("gibt einer aktiven Ansprechperson nie einen Betreiber-Link", async () => {
    const mail = neueMail();
    await legeAnsprechpersonAn(db.sql, await legeVereinAn(db.sql, `SV Betrieb ${nummer}`), mail);
    expect(await loginLinkAnlegen(abh([mail]), mail)).toBeNull();
    expect(await betreiberZeile(mail)).toBeUndefined();
  });

  it("legt ohne Betriebseinstellung keinen Link an", async () => {
    const leer = await erzeugeTestdatenbank();
    try {
      const mail = neueMail();
      const d = { ...abh([mail]), sql: leer.appSql };
      expect(await loginLinkAnlegen(d, mail)).toBeNull();
    } finally {
      await leer.entfernen();
    }
  });
});

describe("Link einlösen", () => {
  it("gilt genau einmal, auch gleichzeitig, und ergibt eine Vorsitzung", async () => {
    const mail = neueMail();
    const post = await loginLinkAnlegen(abh([mail]), mail);
    const token = tokenAus(post!.text);
    const ergebnisse = await Promise.all(
      Array.from({ length: 4 }, () => linkEinloesen(abh([mail]), { token, origin: BASIS })),
    );
    expect(ergebnisse.filter((e) => e.art === "vorsitzung")).toHaveLength(1);
    expect(await linkEinloesen(abh([mail]), { token, origin: BASIS })).toEqual({ art: "ungueltig" });
    const [s] = await db.sql`
      select s.art, s.laeuft_ab - s.erstellt_am as dauer from betreiber_sitzung s
      join betreiber b on b.id = s.betreiber_id where b.mail = ${mail}`;
    expect(s.art).toBe("vorsitzung");
    expect(s.dauer.minutes ?? s.dauer).toBeTruthy();
  });

  it("prüft Herkunft, Form und Sperre und speichert nur Prüfwerte", async () => {
    const mail = neueMail();
    const token = tokenAus((await loginLinkAnlegen(abh([mail]), mail))!.text);
    expect(await linkEinloesen(abh([mail]), { token, origin: null })).toEqual({ art: "abgelehnt" });
    expect(await linkEinloesen(abh([mail], "produktion"), { token, origin: BASIS })).toEqual({ art: "gesperrt" });
    expect(await linkEinloesen(abh([mail]), { token: "kurz", origin: BASIS })).toEqual({ art: "ungueltig" });
    const [l] = await db.sql`select pruefwert from betreiber_link where pruefwert = ${betreiberLinkPruefwert(BS, token)}`;
    expect(l.pruefwert).not.toContain(token);
  });

  it("lehnt einen Link ab, der vor dem Entfernen ausgestellt und danach eingelöst wird", async () => {
    const mail = neueMail();
    const andere = neueMail();
    const token = tokenAus((await loginLinkAnlegen(abh([mail]), mail))!.text);
    expect(await abgleichen(db.appSql, [andere])).toBe(1);
    expect(await linkEinloesen(abh([mail, andere]), { token, origin: BASIS })).toEqual({ art: "ungueltig" });
    expect(await linkEinloesen(abh([andere]), { token, origin: BASIS })).toEqual({ art: "ungueltig" });
  });

  it("lehnt einen abgelaufenen Link ab", async () => {
    const mail = neueMail();
    await loginLinkAnlegen(abh([mail]), mail);
    const b = await betreiberZeile(mail);
    const token = "A".repeat(42) + "B";
    await db.sql`
      insert into betreiber_link (pruefwert, betreiber_id, erstellt_am, gueltig_bis)
      values (${betreiberLinkPruefwert(BS, token)}, ${b.id}, now() - interval '1 hour', now() - interval '1 minute')`;
    expect(await linkEinloesen(abh([mail]), { token, origin: BASIS })).toEqual({ art: "ungueltig" });
  });
});

describe("Zweiter Faktor", () => {
  it("richtet beim ersten Mal ein: Schlüssel erst nach richtigem Code, dann Sitzung", async () => {
    const mail = neueMail();
    const vor = await vorsitzung(mail);
    const seite = await codeSeite(abh([mail]), vor, mail);
    expect(seite?.art).toBe("einrichtung");
    if (seite?.art !== "einrichtung") return;
    expect(seite.otpauth).toContain(`secret=${seite.geheimnis}`);
    // Ein zweiter Aufruf zeigt denselben vorläufigen Schlüssel.
    expect(await codeSeite(abh([mail]), vor, mail)).toEqual(seite);
    expect((await betreiberZeile(mail)).totp_schluessel).toBeNull();

    const jetzt = spaeter();
    const g = await geheimnis(mail, vor);
    expect(
      await codePruefen(abh([mail]), { vorsitzungToken: vor, code: hotp(g, zeitschritt(jetzt) + 5), origin: BASIS }, jetzt),
    ).toEqual({ art: "falsch" });
    expect((await betreiberZeile(mail)).totp_schluessel).toBeNull();
    const r = await codePruefen(abh([mail]), { vorsitzungToken: vor, code: hotp(g, zeitschritt(jetzt)), origin: BASIS }, jetzt);
    expect(r.art).toBe("angemeldet");
    const b = await betreiberZeile(mail);
    expect(b.totp_schluessel).not.toBeNull();
    expect(b.eingerichtet_am).not.toBeNull();
    expect(b.fehlversuche).toBe(0);
    expect(Number(b.letzter_zeitschritt)).toBe(zeitschritt(jetzt));
    // Der vorläufige Schlüssel ist mit dem Ende der Vorsitzung leer.
    const [s] = await db.sql`
      select beendet_am, vorlaeufiger_schluessel from betreiber_sitzung
      where pruefwert = ${betreiberSitzungPruefwert(BS, vor)}`;
    expect(s.beendet_am).not.toBeNull();
    expect(s.vorlaeufiger_schluessel).toBeNull();
    expect(await protokoll(b.id)).toEqual(
      expect.arrayContaining(["link_eingeloest", "totp_eingerichtet", "angemeldet"]),
    );
    if (r.art === "angemeldet") {
      const [sitzung] = await db.sql`
        select art, round(extract(epoch from laeuft_ab - erstellt_am))::int as sekunden from betreiber_sitzung
        where pruefwert = ${betreiberSitzungPruefwert(BS, r.sitzungToken)}`;
      expect(sitzung).toEqual({ art: "sitzung", sekunden: 8 * 3600 });
    }
  });

  it("lässt den Code der Einrichtung kein zweites Mal gelten", async () => {
    const mail = neueMail();
    const vor = await vorsitzung(mail);
    await codeSeite(abh([mail]), vor, mail);
    const jetzt = spaeter();
    const code = hotp(await geheimnis(mail, vor), zeitschritt(jetzt));
    expect((await codePruefen(abh([mail]), { vorsitzungToken: vor, code, origin: BASIS }, jetzt)).art).toBe("angemeldet");
    const neu = await vorsitzung(mail);
    expect(await codeSeite(abh([mail]), neu, mail)).toEqual({ art: "code" });
    expect(await codePruefen(abh([mail]), { vorsitzungToken: neu, code, origin: BASIS }, jetzt)).toEqual({ art: "falsch" });
  });

  it("lässt denselben Code auch gleichzeitig nur einmal gelten", async () => {
    const a = await angemeldet();
    const vors = await Promise.all([vorsitzung(a.mail), vorsitzung(a.mail), vorsitzung(a.mail)]);
    const jetzt = spaeter();
    const code = hotp(await geheimnis(a.mail), zeitschritt(jetzt));
    const ergebnisse = await Promise.all(
      vors.map((v) => codePruefen(abh([a.mail]), { vorsitzungToken: v, code, origin: BASIS }, jetzt)),
    );
    expect(ergebnisse.filter((e) => e.art === "angemeldet")).toHaveLength(1);
    expect(ergebnisse.filter((e) => e.art === "falsch")).toHaveLength(2);
  });

  it("lässt bei zwei gleichzeitigen Einrichtungen nur die erste gewinnen", async () => {
    const mail = neueMail();
    const [v1, v2] = await Promise.all([vorsitzung(mail), vorsitzung(mail)]);
    await codeSeite(abh([mail]), v1, mail);
    await codeSeite(abh([mail]), v2, mail);
    const jetzt = spaeter();
    const c1 = hotp(await geheimnis(mail, v1), zeitschritt(jetzt));
    const c2 = hotp(await geheimnis(mail, v2), zeitschritt(jetzt));
    const ergebnisse = await Promise.all([
      codePruefen(abh([mail]), { vorsitzungToken: v1, code: c1, origin: BASIS }, jetzt),
      codePruefen(abh([mail]), { vorsitzungToken: v2, code: c2, origin: BASIS }, jetzt),
    ]);
    expect(ergebnisse.map((e) => e.art).sort()).toEqual(["angemeldet", "veraltet"]);
  });

  it("beendet die Vorsitzung nach fünf falschen Codes, auch gleichzeitig", async () => {
    const a = await angemeldet();
    const vor = await vorsitzung(a.mail);
    const jetzt = spaeter();
    const falsch = hotp(await geheimnis(a.mail), zeitschritt(jetzt) + 7);
    const ergebnisse = await Promise.all(
      Array.from({ length: 6 }, () =>
        codePruefen(abh([a.mail]), { vorsitzungToken: vor, code: falsch, origin: BASIS }, jetzt),
      ),
    );
    expect(ergebnisse.map((e) => e.art).sort()).toEqual([
      ...Array(FEHLVERSUCHE_JE_VORSITZUNG - 1).fill("falsch"),
      "ungueltig",
      "vorsitzung_beendet",
    ].sort());
    const [{ fehler }] = await db.sql`select intern.betreiber_fehlversuche_je_vorsitzung() as fehler`;
    expect(fehler).toBe(FEHLVERSUCHE_JE_VORSITZUNG);
    // Auch ein richtiger Code hilft dann nicht mehr: Es braucht einen neuen Link.
    const richtig = hotp(await geheimnis(a.mail), zeitschritt(jetzt));
    expect(await codePruefen(abh([a.mail]), { vorsitzungToken: vor, code: richtig, origin: BASIS }, jetzt)).toEqual({
      art: "ungueltig",
    });
    const b = await betreiberZeile(a.mail);
    expect(b.fehlversuche).toBe(FEHLVERSUCHE_JE_VORSITZUNG);
    expect(await protokoll(b.id)).toContain("vorsitzung_beendet_fehlversuche");
  });

  it("sperrt nach zu vielen Fehlversuchen über alle Vorsitzungen, ein richtiger Code setzt den Zähler zurück", async () => {
    const a = await angemeldet();
    const falscherVersuch = async (anzahl: number) => {
      const vor = await vorsitzung(a.mail);
      const jetzt = spaeter();
      const code = hotp(await geheimnis(a.mail), zeitschritt(jetzt) + 9);
      let letzte;
      for (let i = 0; i < anzahl; i++) {
        letzte = await codePruefen(abh([a.mail]), { vorsitzungToken: vor, code, origin: BASIS }, jetzt);
      }
      return letzte;
    };
    await falscherVersuch(4);
    expect((await betreiberZeile(a.mail)).fehlversuche).toBe(4);
    expect((await wiederAnmelden(a.mail)).art).toBe("angemeldet");
    expect((await betreiberZeile(a.mail)).fehlversuche).toBe(0);

    expect(await falscherVersuch(5)).toEqual({ art: "vorsitzung_beendet" });
    expect(await falscherVersuch(5)).toEqual({ art: "gesperrt_fehlversuche" });
    const b = await betreiberZeile(a.mail);
    expect(b.gesperrt_am).not.toBeNull();
    expect(await protokoll(b.id)).toContain("gesperrt_fehlversuche");
    // Gesperrt: kein neuer Link, keine Sitzung mehr.
    expect(await loginLinkAnlegen(abh([a.mail]), a.mail)).toBeNull();
    expect(await betriebsStartseite(abh([a.mail]), a.sitzung)).toBeNull();

    // Nach dem Zurücksetzen ist die Sperre aufgehoben, der zweite Faktor wird neu eingerichtet.
    await db.sql`select intern.betreiber_zuruecksetzen(${a.mail})`;
    const neu = await angemeldet(a.mail);
    expect(await betriebsStartseite(abh([a.mail]), neu.sitzung)).not.toBeNull();
  });

  it("lehnt ab, wenn der Schlüssel nicht entschlüsselbar ist, und richtet nicht neu ein", async () => {
    const a = await angemeldet();
    const anderer = leseBetreiberSchluessel(
      { BETREIBER_SCHLUESSEL: "test-anderer-betreiber-schluessel-nur-fuer-tests" },
      "test",
      [],
    );
    // Gleicher Prüfwert der Sitzungen, damit nur der TOTP-Teilschlüssel anders ist.
    const d = abh([a.mail], "lokal", { ...BS, totp: anderer.totp });
    const vor = await vorsitzung(a.mail);
    expect(await codeSeite(d, vor, a.mail)).toEqual({ art: "code" });
    const jetzt = spaeter();
    const code = hotp(await geheimnis(a.mail), zeitschritt(jetzt));
    expect(await codePruefen(d, { vorsitzungToken: vor, code, origin: BASIS }, jetzt)).toEqual({
      art: "nicht_entschluesselbar",
    });
    const b = await betreiberZeile(a.mail);
    expect(b.totp_schluessel).not.toBeNull();
    expect(b.fehlversuche).toBe(0);
    expect(await protokoll(b.id)).toContain("entschluesseln_gescheitert");
  });

  it("weist Codes in falscher Form ohne Fehlversuch ab und prüft Herkunft und Sperre", async () => {
    const a = await angemeldet();
    const vor = await vorsitzung(a.mail);
    for (const code of ["12345", "1234567", "abcdef", 123456, null]) {
      expect(await codePruefen(abh([a.mail]), { vorsitzungToken: vor, code, origin: BASIS })).toEqual({
        art: "eingabe_fehler",
      });
    }
    expect((await betreiberZeile(a.mail)).fehlversuche).toBe(0);
    expect(await codePruefen(abh([a.mail]), { vorsitzungToken: vor, code: "123456", origin: null })).toEqual({
      art: "abgelehnt",
    });
    expect(await codePruefen(abh([a.mail], "produktion"), { vorsitzungToken: vor, code: "123456", origin: BASIS })).toEqual(
      { art: "gesperrt" },
    );
    // Leerzeichen aus der App-Anzeige ("123 456") sind erlaubt.
    const jetzt = spaeter();
    const code = hotp(await geheimnis(a.mail), zeitschritt(jetzt));
    const r = await codePruefen(
      abh([a.mail]),
      { vorsitzungToken: vor, code: `${code.slice(0, 3)} ${code.slice(3)}`, origin: BASIS },
      jetzt,
    );
    expect(r.art).toBe("angemeldet");
  });

  it("lehnt eine abgelaufene Vorsitzung ab", async () => {
    const a = await angemeldet();
    const b = await betreiberZeile(a.mail);
    const token = "C".repeat(43);
    await db.sql`
      insert into betreiber_sitzung (pruefwert, betreiber_id, art, erstellt_am, laeuft_ab)
      values (${betreiberSitzungPruefwert(BS, token)}, ${b.id}, 'vorsitzung', now() - interval '1 hour', now() - interval '1 minute')`;
    expect(await codeSeite(abh([a.mail]), token, a.mail)).toBeNull();
    const jetzt = spaeter();
    const code = hotp(await geheimnis(a.mail), zeitschritt(jetzt));
    expect(await codePruefen(abh([a.mail]), { vorsitzungToken: token, code, origin: BASIS }, jetzt)).toEqual({
      art: "ungueltig",
    });
  });
});

describe("Sitzung", () => {
  it("öffnet die Startseite nur mit zweitem Faktor, nie mit einer Vorsitzung", async () => {
    const a = await angemeldet();
    const seite = await betriebsStartseite(abh([a.mail]), a.sitzung);
    expect(seite?.mail).toBe(a.mail);
    expect(seite?.einstellungen.betreiber_sitzung_stunden).toBe(8);
    expect(seite?.ereignisse.map((e) => e.handlung)).toContain("angemeldet");
    const vor = await vorsitzung(a.mail);
    expect(await betriebsStartseite(abh([a.mail]), vor)).toBeNull();
    expect(await protokollLesen(abh([a.mail]), vor)).toBeNull();
    expect(await betriebsStartseite(abh([a.mail]), undefined)).toBeNull();
    expect(await betriebsStartseite(abh([a.mail], "produktion"), a.sitzung)).toBeNull();
  });

  // Plan 4a, Abschnitt 8: letzter Lauf der Fristen auf der Startseite.
  it("zeigt den Zeitpunkt des letzten Laufs der Fristen", async () => {
    const a = await angemeldet();
    const vorher = await betriebsStartseite(abh([a.mail]), a.sitzung);
    expect(vorher?.letzterFristenlauf).toBeNull();
    await imFristenzugang(db.appSql, (tx) => tx`select intern.fristen_lauf_eintragen('{"fans": 0}'::jsonb, null)`);
    const [{ z }] = await db.sql`select max(zeitpunkt) as z from fristen_lauf`;
    expect((await betriebsStartseite(abh([a.mail]), a.sitzung))?.letzterFristenlauf).toEqual(z);
  });

  it("lehnt eine abgelaufene Sitzung ab", async () => {
    const a = await angemeldet();
    const b = await betreiberZeile(a.mail);
    const token = "D".repeat(43);
    await db.sql`
      insert into betreiber_sitzung (pruefwert, betreiber_id, art, erstellt_am, laeuft_ab)
      values (${betreiberSitzungPruefwert(BS, token)}, ${b.id}, 'sitzung', now() - interval '9 hours', now() - interval '1 hour')`;
    expect(await betriebsStartseite(abh([a.mail]), token)).toBeNull();
  });

  it("lässt eine aus der Liste entfernte Adresse sofort nicht mehr herein, ohne zu schreiben", async () => {
    const a = await angemeldet();
    const vorher = await db.sql`select * from betreiber where lower(mail) = ${a.mail}`;
    expect(await betriebsStartseite(abh([neueMail()]), a.sitzung)).toBeNull();
    expect(await db.sql`select * from betreiber where lower(mail) = ${a.mail}`).toEqual(vorher);
    expect(await betriebsStartseite(abh([a.mail]), a.sitzung)).not.toBeNull();
  });

  it("beendet Sitzung und Vorsitzung beim Abmelden sofort, mit Protokolleintrag", async () => {
    const a = await angemeldet();
    const vor = await vorsitzung(a.mail);
    expect(await abmelden(abh([a.mail]), { tokens: [a.sitzung, vor], origin: null })).toBe("abgelehnt");
    expect(await betriebsStartseite(abh([a.mail]), a.sitzung)).not.toBeNull();
    expect(await abmelden(abh([a.mail]), { tokens: [a.sitzung, vor, undefined], origin: BASIS })).toBe("abgemeldet");
    expect(await betriebsStartseite(abh([a.mail]), a.sitzung)).toBeNull();
    expect(await codeSeite(abh([a.mail]), vor, a.mail)).toBeNull();
    const b = await betreiberZeile(a.mail);
    expect((await protokoll(b.id)).filter((h) => h === "abgemeldet")).toHaveLength(2);
  });

  it("setzt die Cookies mit eigenem Namen, HttpOnly, SameSite=Strict und außer lokal __Host- und Secure", () => {
    const ablauf = new Date("2026-12-07T12:00:00Z");
    expect(betriebsCookie("lokal", "sitzung", ablauf)).toEqual({
      name: "hometurf_betrieb",
      optionen: { httpOnly: true, sameSite: "strict", path: "/", secure: false, expires: ablauf },
    });
    expect(betriebsCookie("test", "vorsitzung")).toEqual({
      name: "__Host-hometurf_betrieb_vor",
      optionen: { httpOnly: true, sameSite: "strict", path: "/", secure: true },
    });
  });

  it("prüft die Herkunft genau", () => {
    expect(herkunftErlaubt(BASIS, BASIS)).toBe(true);
    for (const o of [null, undefined, "", "http://localhost:3001", `${BASIS}/`]) expect(herkunftErlaubt(o, BASIS)).toBe(false);
  });

  it("zeigt das Protokoll nur mit Kennungen, ohne Adressen", async () => {
    const a = await angemeldet();
    const liste = await protokollLesen(abh([a.mail]), a.sitzung);
    expect(liste?.length).toBeGreaterThan(0);
    expect(JSON.stringify(liste)).not.toContain("@");
  });
});

describe("Abgleich mit der Liste", () => {
  it("entfernt Adressen, die nicht mehr in der Liste stehen, und trägt sie wieder ein", async () => {
    const a = await angemeldet();
    const bleibt = await angemeldet();
    const liste = [bleibt.mail];
    // Andere Betreiber aus früheren Tests werden dabei ebenfalls entfernt; das stört hier nicht.
    await abgleichen(db.appSql, liste);
    const b = await betreiberZeile(a.mail);
    expect(b.entfernt_am).not.toBeNull();
    expect(b.totp_schluessel).toBeNull();
    expect(b.mail).toBe(a.mail);
    expect(await betriebsStartseite(abh([a.mail, bleibt.mail]), a.sitzung)).toBeNull();
    expect(await betriebsStartseite(abh(liste), bleibt.sitzung)).not.toBeNull();
    const [{ offen }] = await db.sql`
      select count(*)::int as offen from betreiber_sitzung where betreiber_id = ${b.id} and beendet_am is null`;
    expect(offen).toBe(0);
    expect(await protokoll(b.id)).toContain("entfernt");
    const [eintrag] = await db.sql`
      select betreiber_id from betreiber_protokoll where handlung = 'entfernt' and ${b.id} = any(objekte)`;
    expect(eintrag.betreiber_id).toBeNull();

    // Wieder eingetragen: entfernt_am leer, der zweite Faktor wird neu eingerichtet.
    await abgleichen(db.appSql, [a.mail, bleibt.mail]);
    expect((await betreiberZeile(a.mail)).entfernt_am).toBeNull();
    const neu = await angemeldet(a.mail, [a.mail, bleibt.mail]);
    expect(await betriebsStartseite(abh([a.mail, bleibt.mail]), neu.sitzung)).not.toBeNull();
  });

  it("löscht bei leerer Liste nichts, auch nicht beim direkten Aufruf der Datenbankfunktion", async () => {
    const a = await angemeldet();
    await expect(abgleichen(db.appSql, [])).rejects.toThrow(/nicht leere Liste/);
    for (const liste of [null, [], [""], [null]]) {
      await expect(
        imBetreiberzugang(db.appSql, (tx) => tx`select intern.betreiber_abgleichen(${liste as string[]})`),
      ).rejects.toThrow(/nicht leere Liste/);
    }
    expect((await betreiberZeile(a.mail)).totp_schluessel).not.toBeNull();
  });

  it("beendet auch Sitzungen und Links, die nach dem Beginn seiner Transaktion entstanden sind", async () => {
    // Nachgestellter Wettlauf ohne Zufall: Die Transaktion des Abgleichs beginnt (now() steht
    // fest), danach entstehen Vorsitzung und Link, erst dann gleicht sie ab. Vorher scheiterte das
    // an den Prüfregeln beendet_am >= erstellt_am und verbraucht_am >= erstellt_am.
    for (const art of ["abgleich", "zuruecksetzen"] as const) {
      const a = await angemeldet();
      await imBetreiberzugang(db.appSql, async (tx) => {
        await tx`select now()`;
        await new Promise((r) => setTimeout(r, 20));
        const token = tokenAus((await loginLinkAnlegen(abh([a.mail]), a.mail))!.text);
        expect(await linkEinloesen(abh([a.mail]), { token, origin: BASIS })).toMatchObject({ art: "vorsitzung" });
        await loginLinkAnlegen(abh([a.mail]), a.mail);
        if (art === "abgleich") await tx`select intern.betreiber_abgleichen(${[neueMail()]})`;
      });
      if (art === "zuruecksetzen") {
        await db.sql.begin(async (tx) => {
          await tx`select now()`;
          await new Promise((r) => setTimeout(r, 20));
          const token = tokenAus((await loginLinkAnlegen(abh([a.mail]), a.mail))!.text);
          expect(await linkEinloesen(abh([a.mail]), { token, origin: BASIS })).toMatchObject({ art: "vorsitzung" });
          await loginLinkAnlegen(abh([a.mail]), a.mail);
          await tx`select intern.betreiber_zuruecksetzen(${a.mail})`;
        });
      }
      const b = await betreiberZeile(a.mail);
      const [{ offen }] = await db.sql`
        select (select count(*)::int from betreiber_sitzung where betreiber_id = ${b.id} and beendet_am is null)
             + (select count(*)::int from betreiber_link where betreiber_id = ${b.id} and verbraucht_am is null) as offen`;
      expect(offen, art).toBe(0);
    }
  });

  it("läuft gleichzeitig zweimal ohne Deadlock und ohne Fehler", async () => {
    const a = await angemeldet();
    const b = await angemeldet();
    await abgleichen(db.appSql, [a.mail, b.mail]);
    const ergebnisse = await Promise.all([abgleichen(db.appSql, [a.mail]), abgleichen(db.appSql, [a.mail])]);
    expect(ergebnisse.reduce((x, y) => x + y, 0)).toBe(1);
    expect((await betreiberZeile(b.mail)).entfernt_am).not.toBeNull();
  });

  it("läuft gleichzeitig mit Code-Eingabe, Einlösen und Abmelden ohne Deadlock", async () => {
    for (let runde = 0; runde < 3; runde++) {
      const a = await angemeldet();
      const vor = await vorsitzung(a.mail);
      const token = tokenAus((await loginLinkAnlegen(abh([a.mail]), a.mail))!.text);
      const jetzt = spaeter();
      const code = hotp(await geheimnis(a.mail), zeitschritt(jetzt));
      const ergebnisse = await Promise.allSettled([
        abgleichen(db.appSql, [neueMail()]),
        codePruefen(abh([a.mail]), { vorsitzungToken: vor, code, origin: BASIS }, jetzt),
        linkEinloesen(abh([a.mail]), { token, origin: BASIS }),
        abmelden(abh([a.mail]), { tokens: [a.sitzung], origin: BASIS }),
      ]);
      expect(ergebnisse.filter((e) => e.status === "rejected")).toEqual([]);
      // Danach ist die Adresse entfernt, und keine Sitzung mit zweitem Faktor ist mehr offen.
      // Eine gleichzeitig eingelöste Vorsitzung (Einlösen nimmt nach Plan nur FOR KEY SHARE)
      // kann offen bleiben, aber nichts: Die Code-Prüfung lehnt die entfernte Adresse ab.
      const b = await betreiberZeile(a.mail);
      expect(b.entfernt_am).not.toBeNull();
      const [{ offen }] = await db.sql`
        select count(*)::int as offen from betreiber_sitzung
        where betreiber_id = ${b.id} and beendet_am is null and art = 'sitzung'`;
      expect(offen).toBe(0);
      const einloesen = ergebnisse[2];
      if (einloesen.status === "fulfilled" && einloesen.value.art === "vorsitzung") {
        const tok = einloesen.value.vorsitzungToken;
        expect(await codeSeite(abh([a.mail]), tok, a.mail)).toBeNull();
        const spaet = spaeter();
        expect(
          await codePruefen(abh([a.mail]), { vorsitzungToken: tok, code: hotp(Buffer.alloc(20), zeitschritt(spaet)), origin: BASIS }, spaet),
        ).toEqual({ art: "ungueltig" });
      }
    }
  });

  it("ist für fristen_zugang freigegeben, nicht für fan_vorgang und verein_zugang", async () => {
    const a = await angemeldet();
    await expect(
      imVorgang(db.appSql, (tx) => tx`select intern.betreiber_abgleichen(${[a.mail]})`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      imVereinszugang(db.appSql, (tx) => tx`select intern.betreiber_abgleichen(${[a.mail]})`),
    ).rejects.toThrow(/permission denied/);
    expect(await abgleichen(db.appSql, [a.mail], imFristenzugang)).toBeGreaterThanOrEqual(0);
  });
});

describe("Zurücksetzen", () => {
  it("setzt auch die einzige Adresse zurück, mit Protokolleintrag, und beendet Sitzungen und Links", async () => {
    const a = await angemeldet();
    const token = tokenAus((await loginLinkAnlegen(abh([a.mail]), a.mail))!.text);
    const [{ meldung }] = await db.sql`select intern.betreiber_zuruecksetzen(${a.mail.toUpperCase()}) as meldung`;
    expect(meldung).toMatch(/Zurückgesetzt/);
    const b = await betreiberZeile(a.mail);
    expect(b).toMatchObject({ totp_schluessel: null, eingerichtet_am: null, fehlversuche: 0, gesperrt_am: null });
    expect(await betriebsStartseite(abh([a.mail]), a.sitzung)).toBeNull();
    expect(await linkEinloesen(abh([a.mail]), { token, origin: BASIS })).toEqual({ art: "ungueltig" });
    const [eintrag] = await db.sql`
      select betreiber_id from betreiber_protokoll where handlung = 'zurueckgesetzt' and ${b.id} = any(objekte)`;
    expect(eintrag.betreiber_id).toBeNull();
    // Danach wird der zweite Faktor beim nächsten Login neu eingerichtet.
    await angemeldet(a.mail);
  });

  it("meldet eine unbekannte Adresse klar und ändert nichts", async () => {
    const [{ vorher }] = await db.sql`select count(*)::int as vorher from betreiber_protokoll`;
    await expect(db.sql`select intern.betreiber_zuruecksetzen(${neueMail()})`).rejects.toMatchObject({
      code: "HTF05",
      message: expect.stringMatching(/keinen Betreiber/),
    });
    const [{ nachher }] = await db.sql`select count(*)::int as nachher from betreiber_protokoll`;
    expect(nachher).toBe(vorher);
  });

  it("ist für keine Rolle der Anwendung freigegeben", async () => {
    const a = await angemeldet();
    for (const [name, weg] of [
      ["betreiber_zugang", imBetreiberzugang],
      ["fristen_zugang", imFristenzugang],
      ["verein_zugang", imVereinszugang],
      ["fan_vorgang", imVorgang],
    ] as const) {
      await expect(
        weg(db.appSql, (tx) => tx`select intern.betreiber_zuruecksetzen(${a.mail})`),
        name,
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("läuft gleichzeitig mit Einlösen ohne Deadlock", async () => {
    for (let runde = 0; runde < 3; runde++) {
      const a = await angemeldet();
      const token = tokenAus((await loginLinkAnlegen(abh([a.mail]), a.mail))!.text);
      const ergebnisse = await Promise.allSettled([
        db.sql`select intern.betreiber_zuruecksetzen(${a.mail})`,
        linkEinloesen(abh([a.mail]), { token, origin: BASIS }),
      ]);
      expect(ergebnisse.filter((e) => e.status === "rejected")).toEqual([]);
    }
  });
});

describe("Skript betreiber:zuruecksetzen", () => {
  const SKRIPT = fileURLToPath(new URL("../../../scripts/betreiber-zuruecksetzen.ts", import.meta.url));
  const umgebung = { TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? STANDARD_ADMIN_URL };

  function starte(env: Record<string, string>, argumente: string[]) {
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", SKRIPT, ...argumente], {
      env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...env },
      encoding: "utf8",
      timeout: 20_000,
    });
  }

  it("bricht in Produktion und bei fremdem Host ab, bevor es verbindet", () => {
    const produktion = starte({ ...umgebung, APP_UMGEBUNG: "produktion" }, ["--mail", "x@beispiel.invalid"]);
    expect(produktion.status).not.toBe(0);
    expect(produktion.stderr).toMatch(/produktion/);
    const fremd = starte(
      { TEST_DATABASE_URL: "postgres://postgres:geheim@db.beispiel.supabase.co:5432/postgres" },
      ["--mail", "x@beispiel.invalid"],
    );
    expect(fremd.status).not.toBe(0);
    expect(fremd.stderr).toMatch(/nicht erlaubt/);
    expect(fremd.stderr).not.toContain("geheim");
  });

  it("setzt zurück, nennt keine Adresse und meldet eine unbekannte Adresse klar", async () => {
    const a = await angemeldet();
    const lauf = starte(umgebung, ["--datenbank", db.name, "--mail", a.mail]);
    expect(lauf.stderr).toBe("");
    expect(lauf.status).toBe(0);
    expect(lauf.stdout).toMatch(/Zurückgesetzt/);
    expect(lauf.stdout).not.toContain(a.mail);
    expect(await betreiberZeile(a.mail)).toMatchObject({ totp_schluessel: null, gesperrt_am: null });
    expect(await betriebsStartseite(abh([a.mail]), a.sitzung)).toBeNull();

    const unbekannt = neueMail();
    const fehlt = starte(umgebung, ["--datenbank", db.name, "--mail", unbekannt]);
    expect(fehlt.status).not.toBe(0);
    expect(fehlt.stderr).toMatch(/keinen Betreiber/);
    expect(fehlt.stderr).not.toContain(unbekannt);
  });
});

describe("Fristen, Teil betreiber", () => {
  it("leert die Mail entfernter Betreiber nach der Frist, behält die Zeile und löscht alte Links und Sitzungen", async () => {
    const a = await angemeldet();
    const b = await betreiberZeile(a.mail);
    await abgleichen(db.appSql, [neueMail()]);
    await db.sql`update betrieb_einstellung set frist_entfernter_betreiber_tage = 1`;
    try {
      // Vor der Frist bleibt die Mail.
      await fristenAbarbeiten({ sql: db.appSql });
      expect((await db.sql`select mail from betreiber where id = ${b.id}`)[0].mail).toBe(a.mail);
      // entfernt_am liegt nach der Frist (als Verwaltung, die Trigger erlauben das).
      await db.sql`update betreiber set entfernt_am = now() - interval '2 days' where id = ${b.id}`;
      const bericht = await fristenAbarbeiten({ sql: db.appSql });
      expect(bericht.betreiber).toBeGreaterThan(0);
      const [z] = await db.sql`select mail, entfernt_am from betreiber where id = ${b.id}`;
      expect(z.mail).toBeNull();
      expect(z.entfernt_am).not.toBeNull();
      const [{ sitzungen }] = await db.sql`
        select count(*)::int as sitzungen from betreiber_sitzung where betreiber_id = ${b.id}`;
      const [{ links }] = await db.sql`select count(*)::int as links from betreiber_link where betreiber_id = ${b.id}`;
      expect({ sitzungen, links }).toEqual({ sitzungen: 0, links: 0 });
      expect(await protokoll(b.id)).toContain("angemeldet");
    } finally {
      await db.sql`update betrieb_einstellung set frist_entfernter_betreiber_tage = 90`;
    }
  });

  it("lässt offene Sitzungen und Links stehen", async () => {
    const a = await angemeldet();
    const token = tokenAus((await loginLinkAnlegen(abh([a.mail]), a.mail))!.text);
    await imFristenzugang(db.appSql, (tx) => tx`select intern.fristen('betreiber')`);
    expect(await betriebsStartseite(abh([a.mail]), a.sitzung)).not.toBeNull();
    expect((await linkEinloesen(abh([a.mail]), { token, origin: BASIS })).art).toBe("vorsitzung");
  });
});

describe("Keine Geheimnisse in Logs", () => {
  it("schreibt beim ganzen Ablauf weder Code noch Schlüssel noch Token ins Log", async () => {
    const ausgaben: string[] = [];
    const spione = (["log", "info", "warn", "error", "debug"] as const).map((art) =>
      vi.spyOn(console, art).mockImplementation((...werte: unknown[]) => {
        ausgaben.push(werte.map(String).join(" "));
      }),
    );
    try {
      const mail = neueMail();
      const post = await loginLinkAnlegen(abh([mail]), mail);
      const token = tokenAus(post!.text);
      const e = await linkEinloesen(abh([mail]), { token, origin: BASIS });
      if (e.art !== "vorsitzung") throw new Error(e.art);
      const seite = await codeSeite(abh([mail]), e.vorsitzungToken, mail);
      const jetzt = spaeter();
      const code = hotp(await geheimnis(mail, e.vorsitzungToken), zeitschritt(jetzt));
      await codePruefen(abh([mail]), { vorsitzungToken: e.vorsitzungToken, code: "000000", origin: BASIS }, jetzt);
      const r = await codePruefen(abh([mail]), { vorsitzungToken: e.vorsitzungToken, code, origin: BASIS }, jetzt);
      const geheim = [token, e.vorsitzungToken, code, seite?.art === "einrichtung" ? seite.geheimnis : "x"];
      if (r.art === "angemeldet") geheim.push(r.sitzungToken);
      for (const g of geheim) expect(ausgaben.join("\n")).not.toContain(g);
    } finally {
      for (const s of spione) s.mockRestore();
    }
  });
});
