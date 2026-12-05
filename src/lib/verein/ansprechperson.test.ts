import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { legeAnsprechpersonAn, legeBetriebseinstellungAn, legeVereinAn } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { STANDARD_ADMIN_URL } from "@/lib/db/test-vorbereitung";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import { auskunftAnsprechperson, ersetzeAnsprechperson } from "./ansprechperson";
import {
  linkEinloesen,
  LOGIN_KENNUNG,
  loginAnfordern,
  loginLinkAnlegen,
  vereinsAuskunft,
  vereinsBereich,
  type VereinsAbhaengigkeiten,
} from "./zugang";

// Ersetzen, Löschen und Auskunft der Ansprechperson über die Bausteine der Skripte und den
// Vereinsbereich (Plan 3, Abschnitt 8). Nur erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BASIS = "http://localhost:3000";
const SKRIPTE = fileURLToPath(new URL("../../../scripts/", import.meta.url));

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

const abh = (): VereinsAbhaengigkeiten => ({
  sql: db.appSql,
  schluessel: S,
  sitzungSchluessel: SITZUNG,
  umgebung: "lokal",
  basisUrl: BASIS,
});

let nummer = 0;
async function person(email = `vorstand-${++nummer}@beispiel.invalid`) {
  const verein = await legeVereinAn(db.sql, `SV Wechsel ${++nummer}`);
  return { verein, id: await legeAnsprechpersonAn(db.sql, verein, email), email };
}

function tokenAus(text: string): string {
  const treffer = /\/verein\/login#([A-Za-z0-9_-]{43})/.exec(text);
  if (!treffer) throw new Error("Link fehlt");
  return treffer[1];
}

async function sitzungMitToken(token: string): Promise<string> {
  const e = await linkEinloesen(abh(), { token, origin: BASIS });
  if (e.art !== "angemeldet") throw new Error(`nicht angemeldet: ${e.art}`);
  return e.sitzungToken;
}

async function anmelden(email: string): Promise<string> {
  const n = ++nummer;
  const r = await loginAnfordern(abh(), {
    email,
    falle: "",
    marke: formularMarke(S, LOGIN_KENNUNG, new Date(Date.now() - 10_000)),
    ip: `192.0.2.${n % 250}`,
    origin: BASIS,
  });
  if (r.art !== "angenommen" || !r.adresse) throw new Error("nicht angenommen");
  const mail = await loginLinkAnlegen(abh(), r.adresse);
  if (!mail) throw new Error("keine Mail");
  return sitzungMitToken(tokenAus(mail.text));
}

const optionen = { sitzungSchluessel: SITZUNG, basisUrl: BASIS };

describe("ersetzeAnsprechperson", () => {
  it("lädt die neue Person ein, beendet die alte Sitzung, und die neue Person kommt hinein", async () => {
    const alt = await person();
    const alteSitzung = await anmelden(alt.email);
    const neueMail = `neu-${++nummer}@beispiel.invalid`;
    const e = await ersetzeAnsprechperson(db.sql, {
      ansprechpersonId: alt.id,
      neu: { vorname: "Max", nachname: "Beispiel", email: neueMail },
      datenEntfernen: false,
      ...optionen,
    });
    expect(e.zusammenfassung.bisherigeId).toBe(alt.id);
    expect(e.mail?.an).toBe(neueMail);
    expect(e.mail?.text).toContain("Datenschutzhinweis, Version 1");
    expect(JSON.stringify(e.zusammenfassung)).not.toContain(tokenAus(e.mail!.text));
    expect(await vereinsBereich(abh(), alteSitzung)).toBeNull();
    expect(await vereinsAuskunft(abh(), alteSitzung)).toBeNull();
    const neueSitzung = await sitzungMitToken(tokenAus(e.mail!.text));
    const b = await vereinsBereich(abh(), neueSitzung);
    expect(b?.ansprechperson).toEqual({ vorname: "Max", nachname: "Beispiel", email: neueMail });
  });

  it("legt bei einer schon vergebenen Adresse nichts an und lässt die bisherige Person aktiv", async () => {
    const belegt = await person();
    const alt = await person();
    await expect(
      ersetzeAnsprechperson(db.sql, {
        ansprechpersonId: alt.id,
        neu: { vorname: "Max", nachname: "Beispiel", email: belegt.email.toUpperCase() },
        datenEntfernen: true,
        ...optionen,
      }),
    ).rejects.toMatchObject({ code: "23505" });
    const [p] = await db.sql`select ersetzt_am, email from ansprechperson where id = ${alt.id}`;
    expect(p).toEqual({ ersetzt_am: null, email: alt.email });
  });

  it("löscht auf Wunsch ohne Nachfolge und entfernt die Daten sofort", async () => {
    const alt = await person();
    const sitzung = await anmelden(alt.email);
    const e = await ersetzeAnsprechperson(db.sql, { ansprechpersonId: alt.id, datenEntfernen: true, ...optionen });
    expect(e).toEqual({ zusammenfassung: { bisherigeId: alt.id, neueId: null }, mail: null });
    expect(await vereinsBereich(abh(), sitzung)).toBeNull();
    const a = await auskunftAnsprechperson(db.sql, alt.id);
    expect(a?.person).toMatchObject({ vorname: null, nachname: null, email: null });
    expect(a?.links).toEqual([]);
    expect(a?.sitzungen).toEqual([]);
  });

  it("weist eine unbekannte oder falsch geformte Kennung ab", async () => {
    await expect(
      ersetzeAnsprechperson(db.sql, {
        ansprechpersonId: "00000000-0000-4000-8000-000000000000",
        datenEntfernen: false,
        ...optionen,
      }),
    ).rejects.toThrow(/gibt es nicht/);
    await expect(
      ersetzeAnsprechperson(db.sql, { ansprechpersonId: "x' or 1=1", datenEntfernen: false, ...optionen }),
    ).rejects.toThrow(/keine UUID/);
    await expect(auskunftAnsprechperson(db.sql, "kein")).rejects.toThrow(/keine UUID/);
  });
});

describe("Auskunft im Vereinsbereich", () => {
  it("zeigt nur die eigenen Daten, ist in Produktion gesperrt und ohne Sitzung leer", async () => {
    const p = await person();
    const sitzung = await anmelden(p.email);
    const a = await vereinsAuskunft(abh(), sitzung);
    expect(a?.person.email).toBe(p.email);
    expect(a?.links).toHaveLength(1);
    expect(a?.sitzungen).toHaveLength(1);
    expect(await vereinsAuskunft({ ...abh(), umgebung: "produktion" }, sitzung)).toBeNull();
    expect(await vereinsAuskunft(abh(), undefined)).toBeNull();
    expect(await vereinsAuskunft(abh(), "A".repeat(43))).toBeNull();
  });
});

describe("Skripte verein:ersetzen und verein:auskunft", () => {
  const umgebung = {
    TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? STANDARD_ADMIN_URL,
    PRUEFWERT_SCHLUESSEL: S.pruefwert,
    TOKEN_SCHLUESSEL: S.token,
    RATEN_SCHLUESSEL: S.raten,
    SITZUNG_SCHLUESSEL: SITZUNG,
    APP_BASIS_URL: BASIS,
  };

  function starte(skript: string, env: Record<string, string>, argumente: string[] = [], cwd?: string) {
    return spawnSync(
      process.execPath,
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", join(SKRIPTE, skript), ...argumente],
      { env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...env }, encoding: "utf8", timeout: 20_000, cwd },
    );
  }

  for (const skript of ["verein-ersetzen.ts", "verein-auskunft.ts"]) {
    it(`${skript} bricht in Produktion und bei fremdem Host ab, bevor es verbindet`, () => {
      const produktion = starte(skript, { ...umgebung, APP_UMGEBUNG: "produktion" }, ["--ansprechperson", "x"]);
      expect(produktion.status).not.toBe(0);
      expect(produktion.stderr).toMatch(/produktion/);
      const fremd = starte(
        skript,
        { ...umgebung, TEST_DATABASE_URL: "postgres://postgres:geheim@db.beispiel.supabase.co:5432/postgres" },
        ["--ansprechperson", "x"],
      );
      expect(fremd.status).not.toBe(0);
      expect(fremd.stderr).toMatch(/nicht erlaubt/);
      expect(fremd.stderr).not.toContain("geheim");
    });
  }

  it("ersetzt per Skript, legt die Einladung nur als Datei ab und nennt keine Personendaten", async () => {
    const alt = await person();
    const neueMail = `skript-${++nummer}@beispiel.invalid`;
    const ordner = mkdtempSync(join(tmpdir(), "verein-ersetzen-"));
    try {
      const lauf = starte(
        "verein-ersetzen.ts",
        umgebung,
        ["--datenbank", db.name, "--ansprechperson", alt.id, "--neu-email", neueMail],
        ordner,
      );
      expect(lauf.stderr).toBe("");
      expect(lauf.status).toBe(0);
      const mails = readdirSync(join(ordner, ".mails"));
      expect(mails).toHaveLength(1);
      const mail = JSON.parse(readFileSync(join(ordner, ".mails", mails[0]), "utf8"));
      expect(mail.an).toBe(neueMail);
      for (const geheim of [tokenAus(mail.text), neueMail, alt.email]) expect(lauf.stdout).not.toContain(geheim);
      const [p] = await db.sql`select ersetzt_am from ansprechperson where id = ${alt.id}`;
      expect(p.ersetzt_am).not.toBeNull();
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });

  it("meldet eine vergebene Adresse ohne Personendaten", async () => {
    const belegt = await person();
    const alt = await person();
    const lauf = starte("verein-ersetzen.ts", umgebung, [
      "--datenbank",
      db.name,
      "--ansprechperson",
      alt.id,
      "--neu-email",
      belegt.email,
    ]);
    expect(lauf.status).not.toBe(0);
    expect(lauf.stderr).toMatch(/schon bei einer aktiven Ansprechperson/);
    expect(lauf.stderr).not.toContain(belegt.email);
  });

  it("schreibt die Auskunft nur in eine Datei unter .auskunft/, nie auf die Konsole", async () => {
    const p = await person();
    await ersetzeAnsprechperson(db.sql, { ansprechpersonId: p.id, datenEntfernen: false, ...optionen });
    const ordner = mkdtempSync(join(tmpdir(), "verein-auskunft-"));
    try {
      const lauf = starte("verein-auskunft.ts", umgebung, ["--datenbank", db.name, "--ansprechperson", p.id], ordner);
      expect(lauf.stderr).toBe("");
      expect(lauf.status).toBe(0);
      expect(lauf.stdout).not.toContain(p.email);
      const inhalt = JSON.parse(readFileSync(join(ordner, ".auskunft", `ansprechperson-${p.id}.json`), "utf8"));
      expect(inhalt.person.email).toBe(p.email);
      expect(inhalt.person.ersetzt_am).not.toBeNull();
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });
});
