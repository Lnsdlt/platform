import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { legeAnsprechpersonAn, legeBetriebseinstellungAn, legeVereinAn } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { formularMarke, sitzungPruefwert, vereinLinkPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import {
  abmelden,
  herkunftErlaubt,
  linkEinloesen,
  LOGIN_KENNUNG,
  loginAnfordern,
  loginLinkAnlegen,
  sitzungsCookie,
  vereinsBereich,
  type LoginEingabe,
  type VereinsAbhaengigkeiten,
} from "./zugang";

// Zugang der Vereine (Plan 3, Abschnitt 1) gegen eine echte Testdatenbank. Erfundene Daten.

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BASIS = "http://localhost:3000";

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

function abh(umgebung: Umgebung = "lokal"): VereinsAbhaengigkeiten {
  return { sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung, basisUrl: BASIS };
}

let nummer = 0;
function eingabe(email: string, mehr: Partial<LoginEingabe> = {}): LoginEingabe {
  const n = ++nummer;
  return {
    email,
    falle: "",
    marke: formularMarke(S, LOGIN_KENNUNG, new Date(Date.now() - 10_000)),
    ip: `203.0.${n % 250}.${(n >> 8) % 250}`,
    origin: BASIS,
    ...mehr,
  };
}

async function person(email = `vorstand-${++nummer}@beispiel.invalid`) {
  const verein = await legeVereinAn(db.sql, `SV Zugang ${++nummer}`);
  const id = await legeAnsprechpersonAn(db.sql, verein, email);
  return { verein, id, email };
}

/** Token aus dem Link der Mail (Fragment nach #). */
function tokenAus(text: string): string {
  const treffer = /\/verein\/login#([A-Za-z0-9_-]{43})/.exec(text);
  if (!treffer) throw new Error("Link fehlt");
  return treffer[1];
}

async function anmelden(email: string) {
  const r = await loginAnfordern(abh(), eingabe(email));
  if (r.art !== "angenommen" || !r.adresse) throw new Error("nicht angenommen");
  const mail = await loginLinkAnlegen(abh(), r.adresse);
  if (!mail) throw new Error("keine Mail");
  const e = await linkEinloesen(abh(), { token: tokenAus(mail.text), origin: BASIS });
  if (e.art !== "angemeldet") throw new Error("nicht angemeldet");
  return e;
}

describe("Login anfordern", () => {
  it("antwortet gleich, ob die Adresse bekannt ist oder nicht", async () => {
    const p = await person();
    const bekannt = await loginAnfordern(abh(), eingabe(p.email));
    const unbekannt = await loginAnfordern(abh(), eingabe(`unbekannt-${++nummer}@beispiel.invalid`));
    expect(bekannt.art).toBe("angenommen");
    expect(unbekannt.art).toBe("angenommen");
    // Ob es eine Person gibt, prüft erst loginLinkAnlegen nach der Antwort.
    expect(Object.keys(bekannt)).toEqual(Object.keys(unbekannt));
  });

  it("schickt den Link nur an die gespeicherte Adresse, mit dem Token im Fragment", async () => {
    const p = await person();
    const r = await loginAnfordern(abh(), eingabe(p.email.toUpperCase()));
    if (r.art !== "angenommen" || !r.adresse) throw new Error("nicht angenommen");
    const mail = await loginLinkAnlegen(abh(), r.adresse);
    expect(mail?.an).toBe(p.email);
    expect(mail?.text.startsWith("ENTWURF, nicht rechtsgeprüft.")).toBe(true);
    expect(mail?.text).toContain(`${BASIS}/verein/login#`);
    expect(mail?.text).toContain("30 Minuten");
    const token = tokenAus(mail!.text);
    const [link] = await db.sql`select pruefwert from verein_link where ansprechperson_id = ${p.id}`;
    // Gespeichert ist nur der Prüfwert, nie das Token.
    expect(link.pruefwert).toBe(vereinLinkPruefwert(SITZUNG, token));
    expect(JSON.stringify(await db.sql`select * from verein_link`)).not.toContain(token);
  });

  it("legt für eine unbekannte Adresse oder Variante keinen Link an", async () => {
    const p = await person();
    const [name, domain] = p.email.split("@");
    expect(await loginLinkAnlegen(abh(), `${name}+x@${domain}`)).toBeNull();
    expect(await loginLinkAnlegen(abh(), `niemand-${++nummer}@beispiel.invalid`)).toBeNull();
    const [{ anzahl }] = await db.sql`select count(*)::int as anzahl from verein_link where ansprechperson_id = ${p.id}`;
    expect(anzahl).toBe(0);
  });

  it("weist eine Adresse in falscher Form ab", async () => {
    for (const falsch of ["", "ohne-at", "@beispiel.invalid", "a b@beispiel.invalid", "x".repeat(250) + "@b.invalid", 42]) {
      expect((await loginAnfordern(abh(), eingabe("", { email: falsch }))).art, String(falsch)).toBe("eingabe_fehler");
    }
  });

  it("gibt bei ausgefüllter Falle, fehlender, fremder oder zu frischer Marke keinen Link frei", async () => {
    const p = await person();
    const faelle: Partial<LoginEingabe>[] = [
      { falle: "https://spam.invalid" },
      { marke: "" },
      { marke: formularMarke(S, "/auskunft", new Date(Date.now() - 10_000)) },
      { marke: formularMarke(S, LOGIN_KENNUNG, new Date()) },
    ];
    for (const fall of faelle) {
      expect(await loginAnfordern(abh(), eingabe(p.email, fall))).toEqual({ art: "angenommen", adresse: null });
    }
  });

  it("begrenzt je Adresse, ohne Groß- und Kleinschreibung, mit neutraler Antwort", async () => {
    const p = await person();
    const ergebnisse = [];
    for (const variante of [p.email, p.email.toUpperCase(), p.email, p.email]) {
      const r = await loginAnfordern(abh(), eingabe(variante));
      ergebnisse.push(r.art === "angenommen" && r.adresse !== null);
    }
    expect(ergebnisse).toEqual([true, true, true, false]);
  });

  it("lehnt ohne oder mit fremdem Origin ab", async () => {
    const p = await person();
    for (const origin of [null, "https://boese.invalid", "http://localhost:3001", `${BASIS}/`]) {
      expect((await loginAnfordern(abh(), eingabe(p.email, { origin }))).art, String(origin)).toBe("abgelehnt");
    }
  });

  it("ist in Produktion gesperrt", async () => {
    const p = await person();
    expect((await loginAnfordern(abh("produktion"), eingabe(p.email))).art).toBe("gesperrt");
    expect(await loginLinkAnlegen(abh("produktion"), p.email)).toBeNull();
  });
});

describe("Link einlösen und Sitzung", () => {
  it("meldet an, zeigt den eigenen Bereich und speichert nur den Prüfwert der Sitzung", async () => {
    const p = await person();
    const e = await anmelden(p.email);
    expect(e.laeuftAb.getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    const [s] = await db.sql`select pruefwert from verein_sitzung where ansprechperson_id = ${p.id}`;
    expect(s.pruefwert).toBe(sitzungPruefwert(SITZUNG, e.sitzungToken));
    const b = await vereinsBereich(abh(), e.sitzungToken);
    expect(b?.ansprechperson.email).toBe(p.email);
    expect(b?.datenschutzhinweis?.text).toMatch(/^ENTWURF/);
  });

  it("löst einen Link genau einmal ein, auch gleichzeitig", async () => {
    const p = await person();
    const r = await loginAnfordern(abh(), eingabe(p.email));
    if (r.art !== "angenommen" || !r.adresse) throw new Error("nicht angenommen");
    const token = tokenAus((await loginLinkAnlegen(abh(), r.adresse))!.text);
    const ergebnisse = await Promise.all(
      Array.from({ length: 5 }, () => linkEinloesen(abh(), { token, origin: BASIS })),
    );
    expect(ergebnisse.filter((x) => x.art === "angemeldet")).toHaveLength(1);
    expect(ergebnisse.filter((x) => x.art === "ungueltig")).toHaveLength(4);
  });

  it("lehnt Einlösen ohne oder mit fremdem Origin ab, ohne den Link zu verbrauchen", async () => {
    const p = await person();
    const r = await loginAnfordern(abh(), eingabe(p.email));
    if (r.art !== "angenommen" || !r.adresse) throw new Error("nicht angenommen");
    const token = tokenAus((await loginLinkAnlegen(abh(), r.adresse))!.text);
    expect((await linkEinloesen(abh(), { token, origin: null })).art).toBe("abgelehnt");
    expect((await linkEinloesen(abh(), { token, origin: "https://boese.invalid" })).art).toBe("abgelehnt");
    expect((await linkEinloesen(abh(), { token, origin: BASIS })).art).toBe("angemeldet");
  });

  it("weist ein Token in falscher Form ab und ist in Produktion gesperrt", async () => {
    expect((await linkEinloesen(abh(), { token: "kurz", origin: BASIS })).art).toBe("ungueltig");
    expect((await linkEinloesen(abh(), { token: 42, origin: BASIS })).art).toBe("ungueltig");
    expect((await linkEinloesen(abh("produktion"), { token: "A".repeat(43), origin: BASIS })).art).toBe("gesperrt");
  });

  it("gibt ohne, mit fremder oder erfundener Sitzung nichts", async () => {
    expect(await vereinsBereich(abh(), undefined)).toBeNull();
    expect(await vereinsBereich(abh(), "kein-token")).toBeNull();
    expect(await vereinsBereich(abh(), "A".repeat(43))).toBeNull();
    // Ein Token mit anderem Schlüssel ist für diese Anwendung fremd.
    const p = await person();
    const e = await anmelden(p.email);
    expect(await vereinsBereich({ ...abh(), sitzungSchluessel: `${SITZUNG}-anders` }, e.sitzungToken)).toBeNull();
  });

  it("zeigt den Bereich in Produktion nicht", async () => {
    const p = await person();
    const e = await anmelden(p.email);
    expect(await vereinsBereich(abh("produktion"), e.sitzungToken)).toBeNull();
  });

  it("trennt die Sitzungen zweier Vereine", async () => {
    const a = await person();
    const b = await person();
    const ea = await anmelden(a.email);
    const eb = await anmelden(b.email);
    const [va] = await db.sql`select name from verein where id = ${a.verein}`;
    const [vb] = await db.sql`select name from verein where id = ${b.verein}`;
    expect((await vereinsBereich(abh(), ea.sitzungToken))?.verein).toBe(va.name);
    expect((await vereinsBereich(abh(), eb.sitzungToken))?.verein).toBe(vb.name);
  });
});

describe("Abmelden", () => {
  it("beendet die Sitzung sofort", async () => {
    const p = await person();
    const e = await anmelden(p.email);
    expect(await abmelden(abh(), { sitzungToken: e.sitzungToken, origin: BASIS })).toBe("abgemeldet");
    expect(await vereinsBereich(abh(), e.sitzungToken)).toBeNull();
    const [s] = await db.sql`select beendet_am from verein_sitzung where ansprechperson_id = ${p.id}`;
    expect(s.beendet_am).not.toBeNull();
  });

  it("lehnt ohne oder mit fremdem Origin ab und lässt die Sitzung bestehen", async () => {
    const p = await person();
    const e = await anmelden(p.email);
    expect(await abmelden(abh(), { sitzungToken: e.sitzungToken, origin: null })).toBe("abgelehnt");
    expect(await abmelden(abh(), { sitzungToken: e.sitzungToken, origin: "https://boese.invalid" })).toBe("abgelehnt");
    expect(await vereinsBereich(abh(), e.sitzungToken)).not.toBeNull();
  });

  it("antwortet ohne Sitzung gleich", async () => {
    expect(await abmelden(abh(), { sitzungToken: undefined, origin: BASIS })).toBe("abgemeldet");
  });
});

describe("Herkunft und Cookie", () => {
  it("erlaubt nur genau die Herkunft aus APP_BASIS_URL", () => {
    expect(herkunftErlaubt(BASIS, BASIS)).toBe(true);
    for (const origin of [null, undefined, "", "null", "http://localhost", "https://localhost:3000", `${BASIS}/verein`]) {
      expect(herkunftErlaubt(origin, BASIS), String(origin)).toBe(false);
    }
  });

  it("setzt HttpOnly, SameSite=Lax und Path=/, außer lokal auch Secure mit Präfix __Host-", () => {
    const ablauf = new Date(Date.now() + 1000);
    expect(sitzungsCookie("lokal", ablauf)).toEqual({
      name: "hometurf_verein",
      optionen: { httpOnly: true, sameSite: "lax", path: "/", secure: false, expires: ablauf },
    });
    for (const umgebung of ["test", "produktion"] as const) {
      expect(sitzungsCookie(umgebung)).toEqual({
        name: "__Host-hometurf_verein",
        optionen: { httpOnly: true, sameSite: "lax", path: "/", secure: true },
      });
    }
  });
});
