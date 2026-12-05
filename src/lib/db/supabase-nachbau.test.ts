import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONSROLLE, wendeSupabaseNachbauAn } from "./supabase-nachbau";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";

// Der Nachbau bildet lokal und in der Prüfkette nach, was Supabase von sich aus
// mitbringt. Er gehört nicht zu den Migrationen. Die Tests halten fest, welche
// Voreinstellungen von Supabase die Regeln in den Migrationen später abfangen müssen.
describe("Supabase-Nachbau", () => {
  let db: Testdatenbank;

  beforeAll(async () => {
    // Ohne Migrationen: Sie schalten die Voreinstellungen von Supabase bewusst ab.
    db = await erzeugeTestdatenbank({ ohneMigrationen: true });
  });
  afterAll(async () => {
    await db.entfernen();
  });

  it("legt die Rollen anon, authenticated und service_role an", async () => {
    const rollen = await db.sql`
      select rolname, rolbypassrls, rolcanlogin from pg_roles
      where rolname in ('anon', 'authenticated', 'service_role')
      order by rolname`;
    expect(rollen.map((r) => [r.rolname, r.rolbypassrls, r.rolcanlogin])).toEqual([
      ["anon", false, false],
      ["authenticated", false, false],
      ["service_role", true, false],
    ]);
  });

  it("bildet die Rolle postgres von Supabase nach: kein Superuser, aber CREATEROLE, CREATEDB und BYPASSRLS", async () => {
    const [rolle] = await db.sql`
      select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles
      where rolname = ${MIGRATIONSROLLE}`;
    expect(rolle).toEqual({
      rolsuper: false,
      rolcreaterole: true,
      rolcreatedb: true,
      rolbypassrls: true,
    });
  });

  it("gibt wie Supabase neuen Tabellen in public Rechte für anon (das müssen die Migrationen abfangen)", async () => {
    await db.sql.begin(async (tx) => {
      await tx.unsafe(`set local role ${MIGRATIONSROLLE}`);
      await tx`create table voreinstellung_beispiel (wert int)`;
    });
    const [{ darf }] = await db.sql`
      select has_table_privilege('anon', 'public.voreinstellung_beispiel', 'select') as darf`;
    expect(darf).toBe(true);
    await db.sql`drop table voreinstellung_beispiel`;
  });

  it("lässt die nachgebaute Rolle postgres tun, was Supabase ihr erlaubt", async () => {
    await db.sql.begin(async (tx) => {
      await tx.unsafe(`set local role ${MIGRATIONSROLLE}`);
      await tx`create schema eigenes_schema`;
      await tx`create extension if not exists pgcrypto schema extensions`;
      await tx`create table mit_regel (eigentuemer uuid)`;
      await tx`alter table mit_regel enable row level security`;
      await tx`create policy eigene on mit_regel using (eigentuemer = auth.uid())`;
    });
    const [{ anzahl }] = await db.sql`
      select count(*)::int as anzahl from pg_policies where tablename = 'mit_regel'`;
    expect(anzahl).toBe(1);
  });

  it("macht die nachgebaute Rolle postgres wie auf Supabase zum Mitglied der API-Rollen und Eigentümer der Datenbank", async () => {
    const [zeile] = await db.sql`
      select
        pg_has_role(${MIGRATIONSROLLE}, 'anon', 'member') as anon,
        pg_has_role(${MIGRATIONSROLLE}, 'authenticated', 'member') as authenticated,
        pg_has_role(${MIGRATIONSROLLE}, 'service_role', 'member') as service_role,
        (select pg_get_userbyid(datdba) from pg_database where datname = current_database()) as eigentuemer`;
    expect(zeile).toEqual({
      anon: true,
      authenticated: true,
      service_role: true,
      eigentuemer: MIGRATIONSROLLE,
    });
  });

  it("stellt pgcrypto und uuid-ossp wie Supabase im Schema extensions bereit, im Suchpfad", async () => {
    const [zeile] = await db.migrationsSql`
      select
        encode(digest('beispiel', 'sha256'), 'hex') as pruefwert,
        uuid_generate_v4() is not null as uuid,
        current_user::text as rolle`;
    expect(zeile.pruefwert).toHaveLength(64);
    expect(zeile.uuid).toBe(true);
    expect(zeile.rolle).toBe(MIGRATIONSROLLE);
    const erweiterungen = await db.sql`
      select e.extname, n.nspname from pg_extension e
      join pg_namespace n on n.oid = e.extnamespace
      where e.extname in ('pgcrypto', 'uuid-ossp') order by e.extname`;
    expect(erweiterungen.map((e) => [e.extname, e.nspname])).toEqual([
      ["pgcrypto", "extensions"],
      ["uuid-ossp", "extensions"],
    ]);
  });

  it("hat auf allen Verbindungen der Testdatenbank extensions im Suchpfad", async () => {
    const pfade = await Promise.all(
      [1, 2, 3, 4, 5, 6].map(() =>
        db.sql.begin((tx) => tx`select pg_sleep(0.05), current_setting('search_path') as pfad`),
      ),
    );
    for (const [zeile] of pfade) expect(zeile.pfad).toContain("extensions");
  });

  it("liest auth.uid() und auth.jwt() aus request.jwt.claims", async () => {
    const ergebnis = await db.sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({
        sub: "00000000-0000-4000-8000-000000000001",
        role: "authenticated",
      })}, true)`;
      return tx`select auth.uid() as uid, auth.jwt() ->> 'role' as rolle`;
    });
    expect(ergebnis[0]).toEqual({
      uid: "00000000-0000-4000-8000-000000000001",
      rolle: "authenticated",
    });
  });

  it("liefert auth.uid() leer, wenn keine Angaben gesetzt sind", async () => {
    const [{ uid }] = await db.sql`select auth.uid() as uid`;
    expect(uid).toBeNull();
  });

  it("lässt sich mehrfach anwenden", async () => {
    await expect(wendeSupabaseNachbauAn(db.sql)).resolves.toBeUndefined();
    await expect(wendeSupabaseNachbauAn(db.sql)).resolves.toBeUndefined();
  });
});
