import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { raeumeAlteTestdatenbankenAuf, testdatenbankName } from "./test-vorbereitung";
import { leseLokalesZiel } from "./ziel";

const ziel = leseLokalesZiel(
  process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:54322/postgres",
  "lokal",
);

async function gibt(name: string): Promise<boolean> {
  const admin = postgres({ ...ziel, max: 1, onnotice: () => {} });
  try {
    return (await admin`select 1 from pg_database where datname = ${name}`).length > 0;
  } finally {
    await admin.end();
  }
}

async function lege(name: string): Promise<void> {
  const admin = postgres({ ...ziel, max: 1, onnotice: () => {} });
  try {
    await admin.unsafe(`create database ${name}`);
  } finally {
    await admin.end();
  }
}

describe("raeumeAlteTestdatenbankenAuf", () => {
  const angelegt: string[] = [];
  afterAll(async () => {
    const admin = postgres({ ...ziel, max: 1, onnotice: () => {} });
    try {
      for (const name of angelegt) await admin.unsafe(`drop database if exists ${name} with (force)`);
    } finally {
      await admin.end();
    }
  });

  it("baut Namen aus Zeitpunkt und Zufall", () => {
    const a = testdatenbankName(new Date("2026-12-05T10:00:00Z"));
    expect(a).toMatch(/^hometurf_test_1796464800_[0-9a-f]{12}$/);
    expect(testdatenbankName()).not.toBe(testdatenbankName());
  });

  it("entfernt alte, verwaiste Testdatenbanken und lässt junge stehen", async () => {
    const alt = testdatenbankName(new Date(Date.now() - 2 * 60 * 60 * 1000));
    const jung = testdatenbankName();
    angelegt.push(alt, jung);
    await lege(alt);
    await lege(jung);

    await raeumeAlteTestdatenbankenAuf(ziel);

    expect(await gibt(alt)).toBe(false);
    expect(await gibt(jung)).toBe(true);
  });

  it("lässt eine alte Testdatenbank mit offener Verbindung stehen", async () => {
    const alt = testdatenbankName(new Date(Date.now() - 2 * 60 * 60 * 1000));
    angelegt.push(alt);
    await lege(alt);
    const offen = postgres({ ...ziel, database: alt, max: 1, onnotice: () => {} });
    try {
      await offen`select 1`;
      await raeumeAlteTestdatenbankenAuf(ziel);
      expect(await gibt(alt)).toBe(true);
    } finally {
      await offen.end();
    }
  });

  it("fasst keine Datenbanken an, die nicht nach Testdatenbank benannt sind", async () => {
    const fremd = "hometurf_nicht_loeschen_beispiel";
    angelegt.push(fremd);
    await lege(fremd);
    await raeumeAlteTestdatenbankenAuf(ziel);
    expect(await gibt(fremd)).toBe(true);
  });
});
