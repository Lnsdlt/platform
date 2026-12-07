import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { legeAktionAn, legeSponsorAn, legeTexteAn, rufeFreischaltenAuf } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { STANDARD_ADMIN_URL } from "@/lib/db/test-vorbereitung";
import { vereinLinkPruefwert } from "@/lib/sicherheit/pruefwerte";
import { SchriftzeichenFehler } from "@/lib/material/zeichen";
import { ladeEin } from "./einladen";

// Einladung per Skript bis Schritt 4 (Plan 3, Abschnitt 1). Nur lokal, nur erfundene Daten.

const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BASIS = "http://localhost:3000";
const SKRIPT = fileURLToPath(new URL("../../../scripts/verein-einladen.ts", import.meta.url));

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
});
afterAll(async () => {
  await db.entfernen();
});

function tokenAus(text: string): string {
  const treffer = /\/verein\/login#([A-Za-z0-9_-]{43})/.exec(text);
  if (!treffer) throw new Error("Link fehlt");
  return treffer[1];
}

describe("ladeEin", () => {
  it("legt ohne Aktion alles mit erfundenen Daten an, die Aktion als Entwurf", async () => {
    const e = await ladeEin(db.sql, { sitzungSchluessel: SITZUNG, basisUrl: BASIS });
    expect(e.zusammenfassung.betriebseinstellungAngelegt).toBe(true);
    const [aktion] = await db.sql`select status from aktion where id = ${e.zusammenfassung.aktionId}`;
    expect(aktion.status).toBe("entwurf");
    const [av] = await db.sql`
      select verein_id, zugesagt_am from aktion_je_verein where id = ${e.zusammenfassung.aktionJeVereinId}`;
    expect(av).toEqual({ verein_id: e.zusammenfassung.vereinId, zugesagt_am: null });
    const [p] = await db.sql`select email, ersetzt_am from ansprechperson where id = ${e.zusammenfassung.ansprechpersonId}`;
    expect(p.email).toMatch(/@beispiel\.invalid$/);
    expect(e.mail.an).toBe(p.email);
  });

  it("legt zu einer neuen Aktion eine erfundene Freigabe an, mit der sie sich freischalten lässt (Plan 4a, D2)", async () => {
    const e = await ladeEin(db.sql, { sitzungSchluessel: SITZUNG, basisUrl: BASIS });
    const aktion = e.zusammenfassung.aktionId;
    const [{ n }] = await db.sql`select count(*)::int as n from sponsor_freigabe where aktion_id = ${aktion}`;
    expect(n).toBe(1);
    await rufeFreischaltenAuf(db.sql, aktion);
    const [a] = await db.sql`select status from aktion where id = ${aktion}`;
    expect(a.status).toBe("freigeschaltet");
  });

  it("legt einen Einladungslink an, dessen Token nur in der Mail steht", async () => {
    const e = await ladeEin(db.sql, { sitzungSchluessel: SITZUNG, basisUrl: BASIS, vereinName: "SV Einladung" });
    expect(e.zusammenfassung.betriebseinstellungAngelegt).toBe(false);
    const token = tokenAus(e.mail.text);
    const [link] = await db.sql`
      select zweck, pruefwert, gueltig_bis - erstellt_am as dauer from verein_link
      where ansprechperson_id = ${e.zusammenfassung.ansprechpersonId}`;
    expect(link.zweck).toBe("einladung");
    expect(link.pruefwert).toBe(vereinLinkPruefwert(SITZUNG, token));
    expect(link.dauer).toBe("7 days");
    expect(JSON.stringify(e.zusammenfassung)).not.toContain(token);
    expect(e.mail.text).toContain("SV Einladung");
    expect(e.mail.text).toContain("168 Stunden");
    expect(e.mail.text).toContain("Datenschutzhinweis, Version 1");
    expect(e.mail.text).toMatch(/^ENTWURF, nicht rechtsgeprüft\./);
  });

  it("nutzt eine bestehende Aktion und lehnt eine unbekannte oder falsch geformte ab", async () => {
    const aktionId = await legeAktionAn(db.sql, { sponsorId: await legeSponsorAn(db.sql), texte: await legeTexteAn(db.sql) });
    const e = await ladeEin(db.sql, { aktionId, sitzungSchluessel: SITZUNG, basisUrl: BASIS });
    expect(e.zusammenfassung.aktionId).toBe(aktionId);
    await expect(
      ladeEin(db.sql, { aktionId: "00000000-0000-4000-8000-000000000000", sitzungSchluessel: SITZUNG, basisUrl: BASIS }),
    ).rejects.toThrow(/gibt es nicht/);
    await expect(ladeEin(db.sql, { aktionId: "x'; drop", sitzungSchluessel: SITZUNG, basisUrl: BASIS })).rejects.toThrow(
      /keine UUID/,
    );
  });

  it("lehnt eine Adresse ab, die schon bei einer aktiven Person steht, und legt dann nichts an", async () => {
    const email = "doppelt@beispiel.invalid";
    await ladeEin(db.sql, { email, sitzungSchluessel: SITZUNG, basisUrl: BASIS });
    const [{ vorher }] = await db.sql`select count(*)::int as vorher from verein`;
    await expect(
      ladeEin(db.sql, { email: "DOPPELT@beispiel.invalid", sitzungSchluessel: SITZUNG, basisUrl: BASIS }),
    ).rejects.toMatchObject({ code: "23505" });
    const [{ nachher }] = await db.sql`select count(*)::int as nachher from verein`;
    expect(nachher).toBe(vorher);
  });
});

describe("Namen mit Zeichen außerhalb der Schrift (Plan 3, Abschnitt 5)", () => {
  it("weist einen solchen Vereinsnamen beim Anlegen ab und legt nichts an", async () => {
    const [{ vorher }] = await db.sql`select count(*)::int as vorher from verein`;
    await expect(
      ladeEin(db.sql, { vereinName: "SV Sonne ☀", sitzungSchluessel: SITZUNG, basisUrl: BASIS }),
    ).rejects.toThrow(SchriftzeichenFehler);
    const [{ nachher }] = await db.sql`select count(*)::int as nachher from verein`;
    expect(nachher).toBe(vorher);
    const e = await ladeEin(db.sql, { vereinName: "SV Łódź-Müßig", sitzungSchluessel: SITZUNG, basisUrl: BASIS });
    const [v] = await db.sql`select name from verein where id = ${e.zusammenfassung.vereinId}`;
    expect(v.name).toBe("SV Łódź-Müßig");
  });

  it("weist eine bestehende Aktion ab, deren Sponsorname nicht darstellbar ist", async () => {
    const aktionId = await legeAktionAn(db.sql, {
      sponsorId: await legeSponsorAn(db.sql, "Stadtwerke 中"),
      texte: await legeTexteAn(db.sql),
      freischalten: false,
    });
    await expect(ladeEin(db.sql, { aktionId, sitzungSchluessel: SITZUNG, basisUrl: BASIS })).rejects.toThrow(
      /Sponsorname/,
    );
  });
});

describe("scripts/verein-einladen.ts", () => {
  function starte(env: Record<string, string>, argumente: string[] = [], cwd?: string) {
    return spawnSync(
      process.execPath,
      ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", SKRIPT, ...argumente],
      { env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...env }, encoding: "utf8", timeout: 20_000, cwd },
    );
  }

  it("bricht bei APP_UMGEBUNG=produktion ab, bevor es verbindet", () => {
    const lauf = starte({
      APP_UMGEBUNG: "produktion",
      TEST_DATABASE_URL: "postgres://postgres:postgres@localhost:54322/postgres",
    });
    expect(lauf.status).not.toBe(0);
    expect(lauf.stderr).toMatch(/produktion/);
  });

  it("bricht bei einem fremden Host ab, ohne das Passwort zu nennen", () => {
    const lauf = starte({ TEST_DATABASE_URL: "postgres://postgres:geheim@db.beispiel.supabase.co:5432/postgres" });
    expect(lauf.status).not.toBe(0);
    expect(lauf.stderr).toMatch(/nicht erlaubt/);
    expect(lauf.stderr).not.toContain("geheim");
  });

  it("schreibt das Token nur in die Mail-Datei, nie auf die Konsole", () => {
    const ordner = mkdtempSync(join(tmpdir(), "verein-einladen-"));
    try {
      const lauf = starte(
        {
          TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? STANDARD_ADMIN_URL,
          PRUEFWERT_SCHLUESSEL: "test-pruefwert-schluessel-nur-fuer-tests-0001",
          TOKEN_SCHLUESSEL: "test-token-schluessel-nur-fuer-tests-000000002",
          RATEN_SCHLUESSEL: "test-raten-schluessel-nur-fuer-tests-000000003",
          SITZUNG_SCHLUESSEL: SITZUNG,
          APP_BASIS_URL: BASIS,
        },
        ["--datenbank", db.name, "--verein", "SV Skript"],
        ordner,
      );
      expect(lauf.stderr).toBe("");
      expect(lauf.status).toBe(0);
      const dateien = readdirSync(join(ordner, ".mails"));
      expect(dateien).toHaveLength(1);
      const mail = JSON.parse(readFileSync(join(ordner, ".mails", dateien[0]), "utf8"));
      const token = tokenAus(mail.text);
      expect(lauf.stdout).not.toContain(token);
      expect(lauf.stdout).toContain("Ansprechperson:");
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });

  it("weist einen Beispielschlüssel außerhalb von lokal ab, ohne ihn zu nennen", () => {
    const beispiel = "nur-lokal-beispiel-sitzung-schluessel-00";
    const lauf = starte(
      {
        APP_UMGEBUNG: "test",
        TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? STANDARD_ADMIN_URL,
        PRUEFWERT_SCHLUESSEL: "test-pruefwert-schluessel-nur-fuer-tests-0001",
        TOKEN_SCHLUESSEL: "test-token-schluessel-nur-fuer-tests-000000002",
        RATEN_SCHLUESSEL: "test-raten-schluessel-nur-fuer-tests-000000003",
        SITZUNG_SCHLUESSEL: beispiel,
        APP_BASIS_URL: BASIS,
      },
      ["--datenbank", db.name],
    );
    expect(lauf.status).not.toBe(0);
    expect(lauf.stderr).toMatch(/SITZUNG_SCHLUESSEL/);
    expect(lauf.stderr).not.toContain(beispiel);
  });
});
