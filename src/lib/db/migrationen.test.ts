import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONEN_ORDNER, leseMigrationen, wendeMigrationenAn } from "./migrationen";
import { MIGRATIONSROLLE } from "./supabase-nachbau";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";

function ordnerMit(dateien: Record<string, string>): string {
  const ordner = mkdtempSync(join(tmpdir(), "migrationen-"));
  for (const [name, inhalt] of Object.entries(dateien)) {
    writeFileSync(join(ordner, name), inhalt);
  }
  return ordner;
}

describe("leseMigrationen", () => {
  const ordner: string[] = [];
  afterAll(() => ordner.forEach((o) => rmSync(o, { recursive: true, force: true })));

  it("liest SQL-Dateien sortiert nach Version und übergeht versteckte Dateien", () => {
    const o = ordnerMit({
      "20261206090000_zweite.sql": "select 2;",
      "20261205090000_erste.sql": "select 1;",
      ".gitkeep": "",
    });
    ordner.push(o);
    const migrationen = leseMigrationen(o);
    expect(migrationen.map((m) => m.version)).toEqual(["20261205090000", "20261206090000"]);
    expect(migrationen[0]).toMatchObject({ name: "erste", sql: "select 1;" });
  });

  it("weist Dateinamen ohne Zeitstempel ab", () => {
    const o = ordnerMit({ "erste.sql": "select 1;" });
    ordner.push(o);
    expect(() => leseMigrationen(o)).toThrow(/erste\.sql/);
  });

  it("weist doppelte Versionen ab", () => {
    const o = ordnerMit({
      "20261205090000_a.sql": "select 1;",
      "20261205090000_b.sql": "select 2;",
    });
    ordner.push(o);
    expect(() => leseMigrationen(o)).toThrow(/20261205090000/);
  });

  it("liest den Ordner des Repositorys ohne Fehler", () => {
    expect(() => leseMigrationen(MIGRATIONEN_ORDNER)).not.toThrow();
  });
});

describe("wendeMigrationenAn", () => {
  let db: Testdatenbank;
  const ordner: string[] = [];

  beforeEach(async () => {
    db = await erzeugeTestdatenbank({ ohneMigrationen: true });
  });
  afterEach(async () => {
    await db.entfernen();
  });
  afterAll(() => ordner.forEach((o) => rmSync(o, { recursive: true, force: true })));

  it("wendet ausstehende Migrationen in Reihenfolge an und vermerkt sie wie Supabase", async () => {
    const o = ordnerMit({
      "20261205090000_tabelle.sql": "create table beispiel (wert int);",
      "20261205100000_zeile.sql": "insert into beispiel values (1);",
    });
    ordner.push(o);

    const angewendet = await wendeMigrationenAn(db.sql, o);

    expect(angewendet).toEqual(["20261205090000", "20261205100000"]);
    const [{ anzahl }] = await db.sql`select count(*)::int as anzahl from beispiel`;
    expect(anzahl).toBe(1);
    const vermerkt = await db.sql`
      select version, name from supabase_migrations.schema_migrations order by version`;
    expect(vermerkt.map((z) => [z.version, z.name])).toEqual([
      ["20261205090000", "tabelle"],
      ["20261205100000", "zeile"],
    ]);
  });

  it("wendet Migrationen als nachgebaute Supabase-Rolle an, nicht als Superuser", async () => {
    const o = ordnerMit({
      "20261205090000_wer.sql":
        "create table wer as select current_user::text as rolle, " +
        "(select rolsuper from pg_roles where rolname = current_user) as superuser;",
    });
    ordner.push(o);
    await wendeMigrationenAn(db.sql, o, { rolle: MIGRATIONSROLLE });
    const [zeile] = await db.sql`select rolle, superuser from wer`;
    expect(zeile).toEqual({ rolle: MIGRATIONSROLLE, superuser: false });
  });

  it("bricht ab, wenn eine Migration aus der vorgegebenen Rolle aussteigt", async () => {
    const o = ordnerMit({
      "20261205090000_aussteigen.sql": "reset role; create table als_superuser (wert int);",
    });
    ordner.push(o);
    await expect(wendeMigrationenAn(db.sql, o, { rolle: MIGRATIONSROLLE })).rejects.toThrow(
      /Rolle/,
    );
    const [{ t }] = await db.sql`select to_regclass('public.als_superuser') as t`;
    expect(t).toBeNull();
  });

  it("wendet bei gleichzeitigen Läufen jede Migration genau einmal an", async () => {
    const o = ordnerMit({
      "20261205090000_a.sql": "create table a (wert int);",
      "20261205100000_b.sql": "create table b (wert int);",
      "20261205110000_c.sql": "create table c (wert int);",
    });
    ordner.push(o);
    const laeufe = await Promise.all([
      wendeMigrationenAn(db.sql, o),
      wendeMigrationenAn(db.sql, o),
      wendeMigrationenAn(db.sql, o),
    ]);
    expect(laeufe.flat().sort()).toEqual(["20261205090000", "20261205100000", "20261205110000"]);
  });

  it("wendet beim zweiten Lauf nichts erneut an", async () => {
    const o = ordnerMit({ "20261205090000_tabelle.sql": "create table beispiel (wert int);" });
    ordner.push(o);
    await wendeMigrationenAn(db.sql, o);
    expect(await wendeMigrationenAn(db.sql, o)).toEqual([]);
  });

  it("rollt eine fehlerhafte Migration vollständig zurück und hält an", async () => {
    const o = ordnerMit({
      "20261205090000_gut.sql": "create table gut (wert int);",
      "20261205100000_kaputt.sql": "create table halb (wert int); select * from gibt_es_nicht;",
      "20261205110000_danach.sql": "create table danach (wert int);",
    });
    ordner.push(o);

    await expect(wendeMigrationenAn(db.sql, o)).rejects.toThrow(/20261205100000/);

    const tabellen = await db.sql`
      select table_name from information_schema.tables
      where table_schema = 'public' order by table_name`;
    expect(tabellen.map((t) => t.table_name)).toEqual(["gut"]);
    const vermerkt = await db.sql`select version from supabase_migrations.schema_migrations`;
    expect(vermerkt.map((z) => z.version)).toEqual(["20261205090000"]);
  });

  it("wendet die Migrationen des Repositorys auf eine frische Datenbank an", async () => {
    await expect(wendeMigrationenAn(db.sql, MIGRATIONEN_ORDNER)).resolves.toBeDefined();
    expect(await wendeMigrationenAn(db.sql, MIGRATIONEN_ORDNER)).toEqual([]);
  });
});

describe("erzeugeTestdatenbank", () => {
  it("verweigert eine Verbindung zu einem fremden Host", async () => {
    await expect(
      erzeugeTestdatenbank({
        adminUrl: "postgres://postgres:geheim@db.beispiel.supabase.co:5432/postgres",
      }),
    ).rejects.toThrow(/nicht erlaubt/);
  });

  it("legt je Aufruf eine eigene, leere Datenbank an und entfernt sie wieder", async () => {
    const a = await erzeugeTestdatenbank();
    const b = await erzeugeTestdatenbank();
    try {
      expect(a.name).not.toBe(b.name);
      await a.sql`create table nur_in_a (wert int)`;
      const inB = await b.sql`select to_regclass('public.nur_in_a') as t`;
      expect(inB[0].t).toBeNull();
    } finally {
      await a.entfernen();
      await b.entfernen();
    }
  });
});

describe("Testdatenbank im Ablauf", () => {
  let db: Testdatenbank;
  beforeAll(async () => {
    db = await erzeugeTestdatenbank();
  });
  afterAll(async () => {
    await db.entfernen();
  });

  it("hat alle Migrationen des Repositorys schon angewendet", async () => {
    expect(await wendeMigrationenAn(db.sql, MIGRATIONEN_ORDNER)).toEqual([]);
  });
});
