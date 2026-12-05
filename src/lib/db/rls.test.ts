import type { TransactionSql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_ROLLE } from "./supabase-nachbau";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeFanAn,
  legeSponsorAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinMitDatenAn,
  testPruefwert,
  type Texte,
  type VereinMitDaten,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imVereinsvorgang, VORGANGSROLLE } from "./vereinsvorgang";

// Regel 4: Jede Tabelle mit Personen- oder Mandantenbezug hat RLS, mit Test.
// Hier gilt das für jede Tabelle in public. Kommt eine Tabelle dazu, schlägt der erste
// Test fehl, bis sie hier eingetragen und ihre Trennung geprüft ist.
const ALLE_TABELLEN = [
  "adress_pruefwert",
  "aktion",
  "aktion_geld_je_teilnahme",
  "aktion_je_verein",
  "anfrage_zaehler",
  "betrieb_einstellung",
  "einwilligung_ereignis",
  "einwilligungstext",
  "fan",
  "link_token",
  "sponsor",
  "teilnahme",
  "verein",
];

const API_ROLLEN = ["anon", "authenticated", "service_role"];
const RECHTE = ["select", "insert", "update", "delete", "truncate", "references", "trigger"];

describe("Rechte und Rollen", () => {
  let db: Testdatenbank;
  beforeAll(async () => {
    db = await erzeugeTestdatenbank();
  });
  afterAll(async () => {
    await db.entfernen();
  });

  it("hat für jede Tabelle in public RLS an und erzwungen", async () => {
    const tabellen = await db.sql`
      select c.relname, c.relrowsecurity, c.relforcerowsecurity
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p')
      order by c.relname`;
    expect(tabellen.map((t) => t.relname)).toEqual(ALLE_TABELLEN);
    for (const t of tabellen) {
      expect({ tabelle: t.relname, rls: t.relrowsecurity, erzwungen: t.relforcerowsecurity }).toEqual(
        { tabelle: t.relname, rls: true, erzwungen: true },
      );
    }
  });

  it("gibt anon, authenticated und service_role kein Recht an Tabellen, Sequenzen oder Funktionen", async () => {
    const funde = await db.sql`
      select r.rolname, c.relname, p.recht
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join pg_roles r
      cross join unnest(${RECHTE}::text[]) as p(recht)
      where n.nspname in ('public', 'intern') and c.relkind in ('r', 'p', 'v', 'm')
        and r.rolname = any(${API_ROLLEN}::text[])
        and has_table_privilege(r.oid, c.oid, p.recht)`;
    expect(funde).toEqual([]);

    // Auch Rechte an einzelnen Spalten (etwa grant select (email) on fan to anon).
    const spalten = await db.sql`
      select r.rolname, c.relname, p.recht
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join pg_roles r
      cross join unnest(array['select', 'insert', 'update', 'references']) as p(recht)
      where n.nspname in ('public', 'intern') and c.relkind in ('r', 'p', 'v', 'm')
        and r.rolname = any(${API_ROLLEN}::text[])
        and has_any_column_privilege(r.oid, c.oid, p.recht)`;
    expect(spalten).toEqual([]);

    const sequenzen = await db.sql`
      select r.rolname, c.relname from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join pg_roles r
      where n.nspname in ('public', 'intern') and c.relkind = 'S'
        and r.rolname = any(${API_ROLLEN}::text[])
        and has_sequence_privilege(r.oid, c.oid, 'usage,select,update')`;
    expect(sequenzen).toEqual([]);

    const funktionen = await db.sql`
      select r.rolname, p.proname from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      cross join pg_roles r
      where n.nspname in ('public', 'intern') and r.rolname = any(${API_ROLLEN}::text[])
        and has_function_privilege(r.oid, p.oid, 'execute')`;
    expect(funktionen).toEqual([]);

    const schema = await db.sql`
      select r.rolname from pg_roles r
      where r.rolname = any(${API_ROLLEN}::text[]) and has_schema_privilege(r.oid, 'intern', 'usage')`;
    expect(schema).toEqual([]);
  });

  it("gibt neuen Tabellen aus späteren Migrationen keine Rechte für die API-Rollen", async () => {
    await db.migrationsSql`create table spaetere_tabelle (wert int)`;
    const [{ anon }] = await db.sql`
      select has_table_privilege('anon', 'public.spaetere_tabelle', 'select') as anon`;
    expect(anon).toBe(false);
    await db.migrationsSql`drop table spaetere_tabelle`;
  });

  it("legt die Login-Rolle der Anwendung ohne eigene Rechte an: kein Superuser, kein BYPASSRLS, nur Mitglied von fan_vorgang", async () => {
    const [rolle] = await db.sql`
      select rolcanlogin, rolsuper, rolbypassrls, rolinherit, rolcreaterole, rolcreatedb
      from pg_roles where rolname = ${APP_ROLLE}`;
    expect(rolle).toEqual({
      rolcanlogin: true,
      rolsuper: false,
      rolbypassrls: false,
      rolinherit: false,
      rolcreaterole: false,
      rolcreatedb: false,
    });
    // Rollen gelten für den ganzen Cluster. Dieselbe Mitgliedschaft kann deshalb von
    // mehreren Gebern stammen (etwa frühere Läufe); entscheidend sind Rolle und Optionen.
    const mitglied = await db.sql`
      select distinct g.rolname, m.admin_option from pg_auth_members m
      join pg_roles g on g.oid = m.roleid join pg_roles u on u.oid = m.member
      where u.rolname = ${APP_ROLLE}`;
    expect(mitglied.map((m) => ({ ...m }))).toEqual([
      { rolname: VORGANGSROLLE, admin_option: false },
    ]);
  });

  it("lässt keine andere Rolle die Rechte von fan_vorgang oder der Login-Rolle erben oder annehmen", async () => {
    // Erben (USAGE): nur fan_vorgang selbst. Wechseln (MEMBER): nur die Login-Rolle und
    // die anlegende Rolle mit ADMIN, die Superuser ausgenommen.
    const erben = await db.sql`
      select r.rolname, g.ziel from pg_roles r
      cross join unnest(array[${VORGANGSROLLE}, ${APP_ROLLE}]) as g(ziel)
      where not r.rolsuper and r.rolname <> g.ziel
        and pg_has_role(r.oid, g.ziel, 'USAGE')`;
    expect(erben).toEqual([]);
    const fremde = await db.sql`
      select distinct u.rolname, g.rolname as ziel from pg_auth_members m
      join pg_roles g on g.oid = m.roleid join pg_roles u on u.oid = m.member
      where g.rolname in (${VORGANGSROLLE}, ${APP_ROLLE})
        and not (u.rolname = ${APP_ROLLE} and g.rolname = ${VORGANGSROLLE})
        and not m.admin_option`;
    expect(fremde).toEqual([]);
    for (const rolle of ["anon", "authenticated", "service_role"]) {
      const [{ darf }] = await db.sql`
        select pg_has_role(${rolle}, ${VORGANGSROLLE}, 'MEMBER') as darf`;
      expect(darf).toBe(false);
    }
  });

  it("macht fan_vorgang und die Login-Rolle zu Eigentümern von nichts und gibt der Login-Rolle kein Recht an Tabellen", async () => {
    const eigentum = await db.sql`
      select c.relname from pg_class c join pg_roles r on r.oid = c.relowner
      where r.rolname in (${APP_ROLLE}, ${VORGANGSROLLE})`;
    expect(eigentum).toEqual([]);
    const [vorgang] = await db.sql`
      select rolcanlogin, rolbypassrls, rolsuper from pg_roles where rolname = ${VORGANGSROLLE}`;
    expect(vorgang).toEqual({ rolcanlogin: false, rolbypassrls: false, rolsuper: false });

    const rechte = await db.sql`
      select c.relname, p.recht from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(${RECHTE}::text[]) as p(recht)
      where n.nspname = 'public' and c.relkind = 'r'
        and has_table_privilege(${APP_ROLLE}, c.oid, p.recht)`;
    expect(rechte).toEqual([]);
  });

  it("lässt jede Abfrage der Anwendung ohne Wechsel in fan_vorgang scheitern", async () => {
    for (const tabelle of ALLE_TABELLEN) {
      await expect(db.appSql.unsafe(`select * from public.${tabelle} limit 1`)).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("lässt die Anwendung in keine andere Rolle wechseln", async () => {
    for (const rolle of ["postgres", "nachbau_postgres", "service_role", "authenticated", "anon"]) {
      await expect(
        db.appSql.begin((tx) => tx.unsafe(`set local role ${rolle}`)),
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("verbietet fan_vorgang, Trigger abzuschalten oder Tabellen zu ändern", async () => {
    const [{ id }] = await db.sql`insert into verein (name, kurzname) values ('SV Probe', 'SV Probe') returning id`;
    await expect(
      imVereinsvorgang(db.appSql, id, (tx) =>
        tx`alter table einwilligungstext disable trigger einwilligungstext_unveraenderlich`,
      ),
    ).rejects.toThrow(/must be owner/);
    await expect(
      imVereinsvorgang(db.appSql, id, (tx) => tx`alter table fan disable row level security`),
    ).rejects.toThrow(/must be owner/);
  });
});

describe("Mandantentrennung", () => {
  let db: Testdatenbank;
  let texte: Texte;
  let a: VereinMitDaten;
  let b: VereinMitDaten;
  let aktionNurB: string;
  let sponsorNurB: string;

  beforeAll(async () => {
    db = await erzeugeTestdatenbank();
    const sponsor = await legeSponsorAn(db.sql, "Beispiel Bank");
    texte = await legeTexteAn(db.sql);
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    a = await legeVereinMitDatenAn(db.sql, aktion, texte, "TSV Beispielstadt");
    b = await legeVereinMitDatenAn(db.sql, aktion, texte, "FC Musterdorf");
    sponsorNurB = await legeSponsorAn(db.sql, "Beispiel Autohaus");
    aktionNurB = await legeAktionAn(db.sql, { sponsorId: sponsorNurB, texte });
    await legeAktionJeVereinAn(db.sql, aktionNurB, b.vereinId);
  });
  afterAll(async () => {
    await db.entfernen();
  });

  async function alsVerein(vereinId: string, abfrage: string) {
    return imVereinsvorgang(db.appSql, vereinId, (tx) => tx.unsafe(abfrage));
  }

  it("zeigt ohne gesetzten Verein nichts", async () => {
    const ergebnis = await db.appSql.begin(async (tx) => {
      await tx.unsafe(`set local role ${VORGANGSROLLE}`);
      const zaehlungen: Record<string, number> = {};
      for (const t of ["verein", "aktion_je_verein", "aktion", "aktion_geld_je_teilnahme", "sponsor",
        "einwilligungstext", "fan", "teilnahme", "link_token", "einwilligung_ereignis"]) {
        const [{ anzahl }] = await tx.unsafe(`select count(*)::int as anzahl from public.${t}`);
        zaehlungen[t] = anzahl;
      }
      return zaehlungen;
    });
    expect(Object.values(ergebnis).every((anzahl) => anzahl === 0)).toBe(true);
  });

  it.each([
    ["verein", "id", (v: VereinMitDaten) => v.vereinId],
    ["aktion_je_verein", "verein_id", (v: VereinMitDaten) => v.vereinId],
    ["fan", "verein_id", (v: VereinMitDaten) => v.vereinId],
    ["teilnahme", "verein_id", (v: VereinMitDaten) => v.vereinId],
    ["link_token", "verein_id", (v: VereinMitDaten) => v.vereinId],
    ["einwilligung_ereignis", "verein_id", (v: VereinMitDaten) => v.vereinId],
  ] as const)("zeigt in %s nur Zeilen des eigenen Vereins", async (tabelle, spalte, wert) => {
    const zeilenA = await alsVerein(a.vereinId, `select ${spalte}::text as w from public.${tabelle}`);
    expect(new Set(zeilenA.map((z) => z.w))).toEqual(new Set([wert(a)]));
    const zeilenB = await alsVerein(b.vereinId, `select ${spalte}::text as w from public.${tabelle}`);
    expect(new Set(zeilenB.map((z) => z.w))).toEqual(new Set([wert(b)]));
  });

  it("zeigt nur Aktionen, Einstellungen und Sponsoren, an denen der eigene Verein teilnimmt", async () => {
    // Unabhängig von der Reihenfolge: Andere Tests legen für A weitere Aktionen an.
    // Entscheidend ist, dass jede sichtbare Aktion eine Fassung des eigenen Vereins hat.
    const sichtbar = (vereinId: string, abfrage: string) =>
      alsVerein(vereinId, abfrage).then((z) => new Set(z.map((r) => r.id as string)));
    const aktionenA = await sichtbar(a.vereinId, "select id::text as id from public.aktion");
    const aktionenB = await sichtbar(b.vereinId, "select id::text as id from public.aktion");
    expect(aktionenA).toContain(a.aktionId);
    expect(aktionenB).toContain(aktionNurB);
    expect(aktionenA).not.toContain(aktionNurB);
    const [{ ohne }] = await db.sql`
      select count(*)::int as ohne from unnest(${[...aktionenA]}::uuid[]) as x(id)
      where not exists (
        select 1 from aktion_je_verein av where av.aktion_id = x.id and av.verein_id = ${a.vereinId})`;
    expect(ohne).toBe(0);

    const geldA = await sichtbar(
      a.vereinId,
      "select aktion_id::text as id from public.aktion_geld_je_teilnahme",
    );
    expect(geldA).toEqual(aktionenA);

    const sponsorenA = await alsVerein(a.vereinId, "select id::text from public.sponsor");
    expect(sponsorenA.map((z) => z.id)).not.toContain(sponsorNurB);
    const sponsorenB = await alsVerein(b.vereinId, "select id::text from public.sponsor");
    expect(sponsorenB.map((z) => z.id)).toContain(sponsorNurB);
  });

  it("verweigert den Zugriff auf Prüfwerte, Ratenbegrenzung und Betriebseinstellung ganz", async () => {
    for (const tabelle of ["adress_pruefwert", "anfrage_zaehler", "betrieb_einstellung"]) {
      await expect(alsVerein(a.vereinId, `select * from public.${tabelle}`)).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("lässt nicht für einen fremden Verein schreiben", async () => {
    const versuche: Array<(tx: TransactionSql) => Promise<unknown>> = [
      (tx) => tx`
        insert into fan (verein_id, vorname, nachname, email, email_normalisiert)
        values (${b.vereinId}, 'Max', 'Beispiel', 'max@beispiel.invalid', 'max@beispiel.invalid')`,
      (tx) => tx`
        insert into teilnahme (aktion_je_verein_id, aktion_id, verein_id, fan_id)
        values (${b.aktionJeVereinId}, ${b.aktionId}, ${b.vereinId}, ${b.fanId})`,
      (tx) => tx`
        insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art)
        values (${b.vereinId}, ${b.fanId}, ${b.teilnahmeId}, ${texte.datenschutz}, 'erteilt')`,
      (tx) => tx`
        insert into link_token (pruefwert, zweck, verein_id, fan_id)
        values (${testPruefwert()}, 'abmelden', ${b.vereinId}, ${b.fanId})`,
    ];
    for (const versuch of versuche) {
      await expect(imVereinsvorgang(db.appSql, a.vereinId, versuch)).rejects.toThrow(
        /row-level security/,
      );
    }
  });

  it("lässt für den eigenen Verein eine Anmeldung anlegen", async () => {
    const email = "neu@beispiel.invalid";
    const ergebnis = await imVereinsvorgang(db.appSql, a.vereinId, async (tx) => {
      const [fan] = await tx`
        insert into fan (verein_id, vorname, nachname, email, email_normalisiert)
        values (${a.vereinId}, 'Max', 'Beispiel', ${email}, ${email}) returning id`;
      const [teilnahme] = await tx`
        insert into teilnahme (aktion_je_verein_id, aktion_id, verein_id, fan_id)
        select id, aktion_id, verein_id, ${fan.id} from aktion_je_verein where id = ${a.aktionJeVereinId}
        returning id`;
      return teilnahme.id;
    });
    expect(ergebnis).toMatch(/^[0-9a-f-]{36}$/);
  });

  describe("Schutz gegen erfundene Teilnahmen und Nachweise im eigenen Verein", () => {
    let entwurf: string;
    let avEntwurf: string;
    let avOhneZusage: string;
    let avAbgelaufen: string;
    let avSpaeter: string;
    let offenerFan: string;
    let offeneTeilnahme: string;

    beforeAll(async () => {
      const sponsor = await legeSponsorAn(db.sql, "Beispiel Brauerei");
      entwurf = await legeAktionAn(db.sql, { sponsorId: sponsor, texte, freischalten: false });
      avEntwurf = await legeAktionJeVereinAn(db.sql, entwurf, a.vereinId);
      const offen = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
      avOhneZusage = await legeAktionJeVereinAn(db.sql, offen, a.vereinId, false);
      const vorbei = await legeAktionAn(db.sql, {
        sponsorId: sponsor,
        texte,
        beginn: new Date(Date.now() - 20 * 24 * 3600 * 1000),
        ende: new Date(Date.now() - 10 * 24 * 3600 * 1000),
      });
      avAbgelaufen = await legeAktionJeVereinAn(db.sql, vorbei, a.vereinId);
      const spaeter = await legeAktionAn(db.sql, {
        sponsorId: sponsor,
        texte,
        beginn: new Date(Date.now() + 10 * 24 * 3600 * 1000),
        ende: new Date(Date.now() + 20 * 24 * 3600 * 1000),
      });
      avSpaeter = await legeAktionJeVereinAn(db.sql, spaeter, a.vereinId);
      // Unbestätigte Anmeldung: Nur an ihr hängen Einwilligung und Bestätigungslink.
      offenerFan = await legeFanAn(db.sql, a.vereinId);
      offeneTeilnahme = await legeTeilnahmeAn(db.sql, a.aktionJeVereinId, offenerFan);
    });

    async function neuerFan(tx: TransactionSql): Promise<string> {
      const email = `fan-${testPruefwert().slice(0, 8)}@beispiel.invalid`;
      const [fan] = await tx`
        insert into fan (verein_id, vorname, nachname, email, email_normalisiert)
        values (${a.vereinId}, 'Max', 'Beispiel', ${email}, ${email}) returning id`;
      return fan.id;
    }

    async function teilnahmeAnlegen(avId: string, zusatz = "") {
      return imVereinsvorgang(db.appSql, a.vereinId, async (tx) => {
        const fanId = await neuerFan(tx);
        return tx.unsafe(
          `insert into teilnahme (aktion_je_verein_id, aktion_id, verein_id, fan_id${zusatz ? ", " + zusatz.split("=")[0] : ""})
           select id, aktion_id, verein_id, $1${zusatz ? ", " + zusatz.split("=")[1] : ""}
           from aktion_je_verein where id = $2 returning id`,
          [fanId, avId],
        );
      });
    }

    it("lässt eine Teilnahme nicht schon bestätigt oder rückdatiert anlegen", async () => {
      await expect(teilnahmeAnlegen(a.aktionJeVereinId, "bestaetigt_am=now()")).rejects.toThrow(
        /permission denied/,
      );
      await expect(
        teilnahmeAnlegen(a.aktionJeVereinId, "angemeldet_am='2020-01-01'::timestamptz"),
      ).rejects.toThrow(/permission denied/);
    });

    it("lässt keine Teilnahme ohne Fan anlegen", async () => {
      await expect(
        imVereinsvorgang(db.appSql, a.vereinId, (tx) => tx`
          insert into teilnahme (aktion_je_verein_id, aktion_id, verein_id)
          values (${a.aktionJeVereinId}, ${a.aktionId}, ${a.vereinId})`),
      ).rejects.toThrow(/row-level security/);
    });

    it("lässt Teilnahmen nur an einer freigeschalteten, zugesagten, laufenden Aktion zu", async () => {
      for (const av of [avEntwurf, avOhneZusage, avAbgelaufen, avSpaeter]) {
        await expect(teilnahmeAnlegen(av)).rejects.toThrow(/row-level security/);
      }
      const [t] = await teilnahmeAnlegen(a.aktionJeVereinId);
      expect(t.id).toMatch(/^[0-9a-f-]{36}$/);
    });

    it("lässt Einwilligungen nur als erteilt, mit Fan und Teilnahme und ohne eigenen Zeitpunkt anfügen", async () => {
      // Werte kommen über p, damit jede Variante alle Parameter mit Typ kennt.
      const anfuegen = (spalten: string, werte: string) =>
        imVereinsvorgang(db.appSql, a.vereinId, (tx) =>
          tx.unsafe(
            `with p as (select $1::uuid as verein, $2::uuid as text, $3::uuid as fan, $4::uuid as tn)
             insert into einwilligung_ereignis (verein_id, einwilligungstext_id, art${spalten})
             select p.verein, p.text, ${werte} from p`,
            [a.vereinId, texte.datenschutz, offenerFan, offeneTeilnahme],
          ),
        );
      const mitFan = ", fan_id, teilnahme_id";
      await expect(anfuegen(mitFan, "'bestaetigt', p.fan, p.tn")).rejects.toThrow(/row-level security/);
      await expect(anfuegen(mitFan, "'widerrufen', p.fan, p.tn")).rejects.toThrow(/row-level security/);
      await expect(
        anfuegen(mitFan + ", zeitpunkt", "'erteilt', p.fan, p.tn, '2020-01-01'::timestamptz"),
      ).rejects.toThrow(/permission denied/);
      // Ohne Fan sähe ein Nachweis aus wie der eines gelöschten Fans [P6].
      await expect(
        anfuegen(", adress_pruefwert", `'erteilt', '${testPruefwert()}'`),
      ).rejects.toThrow(/permission denied/);
      await expect(anfuegen(", teilnahme_id", "'erteilt', p.tn")).rejects.toThrow(/row-level security/);
      await expect(anfuegen(", fan_id", "'erteilt', p.fan")).rejects.toThrow(/row-level security/);
      await expect(anfuegen(mitFan, "'erteilt', p.fan, p.tn")).resolves.toBeDefined();
    });

    it("hängt an eine schon bestätigte Teilnahme weder Einwilligung noch Bestätigungslink", async () => {
      // Sonst sähe ein später angehängtes "erteilt" wie eine erneute Einwilligung aus,
      // ohne Anmeldung und ohne Bestätigung.
      await expect(
        imVereinsvorgang(db.appSql, a.vereinId, (tx) => tx`
          insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art)
          values (${a.vereinId}, ${a.fanId}, ${a.teilnahmeId}, ${texte.werbung}, 'erteilt')`),
      ).rejects.toThrow(/row-level security/);
      await expect(
        imVereinsvorgang(db.appSql, a.vereinId, (tx) => tx`
          insert into link_token (pruefwert, zweck, verein_id, teilnahme_id, fan_id, ablauf)
          values (${testPruefwert()}, 'bestaetigen', ${a.vereinId}, ${a.teilnahmeId}, ${a.fanId},
                  ${new Date(Date.now() + 3600 * 1000)})`),
      ).rejects.toThrow(/row-level security/);
    });

    it("nimmt nur einen Einwilligungstext der Aktion und einen Fan, der zur Teilnahme gehört", async () => {
      const fremderText = (await legeTexteAn(db.sql)).werbung;
      await expect(
        imVereinsvorgang(db.appSql, a.vereinId, (tx) => tx`
          insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art)
          values (${a.vereinId}, ${offenerFan}, ${offeneTeilnahme}, ${fremderText}, 'erteilt')`),
      ).rejects.toThrow(/Einwilligungstext gehört nicht zur Aktion/);
      const andererFan = await legeFanAn(db.sql, a.vereinId);
      await expect(
        imVereinsvorgang(db.appSql, a.vereinId, (tx) => tx`
          insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art)
          values (${a.vereinId}, ${andererFan}, ${offeneTeilnahme}, ${texte.datenschutz}, 'erteilt')`),
      ).rejects.toThrow(/Fan gehört nicht zur Teilnahme/);
    });

    it("lässt Bestätigungslinks nur zur eigenen Teilnahme und höchstens bis zur Frist der Aktion zu", async () => {
      const link = (ablauf: Date, teilnahme: string | null = offeneTeilnahme, fan = offenerFan) =>
        imVereinsvorgang(db.appSql, a.vereinId, (tx) => tx`
          insert into link_token (pruefwert, zweck, verein_id, teilnahme_id, fan_id, ablauf)
          values (${testPruefwert()}, 'bestaetigen', ${a.vereinId}, ${teilnahme}, ${fan}, ${ablauf})`);
      const inStunden = (h: number) => new Date(Date.now() + h * 3600 * 1000);
      await expect(link(new Date(Date.UTC(9999, 11, 31)))).rejects.toThrow(/Ablauf/);
      // Testaktion: Frist für unbestätigte Anmeldungen 7 Tage, Ende in 27 Tagen.
      await expect(link(inStunden(8 * 24))).rejects.toThrow(/Ablauf/);
      // Ohne Teilnahme: Die Regel findet keine unbestätigte Teilnahme (der Check der
      // Tabelle verlangt sie zusätzlich, siehe datenmodell.test.ts).
      await expect(link(inStunden(1), null)).rejects.toThrow(/row-level security/);
      const andererFan = await legeFanAn(db.sql, a.vereinId);
      await expect(link(inStunden(1), offeneTeilnahme, andererFan)).rejects.toThrow(
        /Fan gehört nicht zur Teilnahme/,
      );
      await expect(link(inStunden(1))).resolves.toBeDefined();
    });

    it("begrenzt Bestätigungslinks auch auf Ende plus Nachfrist, wenn das früher ist", async () => {
      // Ende in 24 Stunden, Nachfrist 48 Stunden: Grenze nach 72 Stunden, vor den 7 Tagen.
      const sponsor = await legeSponsorAn(db.sql, "Beispiel Bäckerei");
      const kurz = await legeAktionAn(db.sql, {
        sponsorId: sponsor,
        texte,
        ende: new Date(Date.now() + 24 * 3600 * 1000),
      });
      const av = await legeAktionJeVereinAn(db.sql, kurz, a.vereinId);
      const fan = await legeFanAn(db.sql, a.vereinId);
      const teilnahme = await legeTeilnahmeAn(db.sql, av, fan);
      const link = (stunden: number) =>
        imVereinsvorgang(db.appSql, a.vereinId, (tx) => tx`
          insert into link_token (pruefwert, zweck, verein_id, teilnahme_id, fan_id, ablauf)
          values (${testPruefwert()}, 'bestaetigen', ${a.vereinId}, ${teilnahme}, ${fan},
                  ${new Date(Date.now() + stunden * 3600 * 1000)})`);
      await expect(link(96)).rejects.toThrow(/Ablauf/);
      await expect(link(70)).resolves.toBeDefined();
    });

    it("lässt Links nur unverbraucht anlegen", async () => {
      await expect(
        imVereinsvorgang(db.appSql, a.vereinId, (tx) => tx`
          insert into link_token (pruefwert, zweck, verein_id, fan_id, verbraucht_am)
          values (${testPruefwert()}, 'abmelden', ${a.vereinId}, ${a.fanId}, now())`),
      ).rejects.toThrow(/permission denied/);
    });
  });

  it("gibt fan_vorgang genau die vorgesehenen Rechte, nicht mehr", async () => {
    const rechte = await db.sql`
      select c.relname as tabelle, p.recht
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) as p(recht)
      -- Alle Schemas außer denen des Systems, damit auch ein neues Schema auffällt.
      where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%' and c.relkind in ('r', 'p', 'v', 'm')
        and (has_table_privilege(${VORGANGSROLLE}, c.oid, p.recht)
             or (p.recht in ('select', 'insert', 'update', 'references')
                 and has_any_column_privilege(${VORGANGSROLLE}, c.oid, p.recht)))
      order by 1, 2`;
    expect(rechte.map((r) => `${r.tabelle}:${r.recht}`)).toEqual([
      "aktion:select",
      "aktion_geld_je_teilnahme:select",
      "aktion_je_verein:select",
      "einwilligung_ereignis:insert",
      "einwilligung_ereignis:select",
      "einwilligungstext:select",
      "fan:insert",
      "fan:select",
      "link_token:insert",
      "link_token:select",
      "sponsor:select",
      "teilnahme:insert",
      "teilnahme:select",
      "verein:select",
    ]);
  });

  it("gibt fan_vorgang Spaltenrechte zum Anlegen nur für die Spalten einer neuen Anmeldung", async () => {
    const spalten = await db.sql`
      select c.relname as tabelle, a.attname as spalte, p.recht
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      cross join unnest(array['insert', 'update', 'references']) as p(recht)
      -- Alle Schemas außer denen des Systems, damit auch ein neues Schema auffällt.
      where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%' and c.relkind in ('r', 'p')
        and has_column_privilege(${VORGANGSROLLE}, c.oid, a.attnum, p.recht)
      order by 1, 3, 2`;
    expect(spalten.map((s) => `${s.tabelle}.${s.spalte}:${s.recht}`)).toEqual(
      [
        ...["alter_bestaetigt", "art", "einwilligungstext_id", "fan_id", "teilnahme_id", "verein_id"]
          .map((s) => `einwilligung_ereignis.${s}:insert`),
        ...["email", "email_normalisiert", "nachname", "verein_id", "vorname"]
          .map((s) => `fan.${s}:insert`),
        ...["ablauf", "fan_id", "pruefwert", "teilnahme_id", "verein_id", "zweck"]
          .map((s) => `link_token.${s}:insert`),
        ...["aktion_id", "aktion_je_verein_id", "fan_id", "nachname_vorlaeufig", "pruef_domain",
          "pruef_ip_wert", "pruef_wegwerf", "verein_id", "vorname_vorlaeufig"]
          .map((s) => `teilnahme.${s}:insert`),
      ],
    );
  });

  it("erlaubt fan_vorgang weder Ändern noch Löschen", async () => {
    const versuche = [
      `update public.fan set vorname = 'Geaendert'`,
      `delete from public.fan`,
      `update public.teilnahme set bestaetigt_am = now()`,
      `delete from public.teilnahme`,
      `update public.einwilligung_ereignis set art = 'widerrufen'`,
      `delete from public.einwilligung_ereignis`,
      `update public.link_token set verbraucht_am = now()`,
      `delete from public.link_token`,
      `insert into public.einwilligungstext (art, version, text) values ('werbung', 99, 'x')`,
      `update public.einwilligungstext set text = 'x'`,
      `update public.aktion_geld_je_teilnahme set betrag_cent = 1`,
      `insert into public.aktion_je_verein (aktion_id, verein_id, kennung) select aktion_id, verein_id, 'neu-kennung' from public.aktion_je_verein`,
      `update public.aktion set titel = 'x'`,
      `insert into public.verein (name, kurzname) values ('x', 'x')`,
    ];
    for (const abfrage of versuche) {
      await expect(alsVerein(a.vereinId, abfrage)).rejects.toThrow(/permission denied/);
    }
  });

  it("bleibt getrennt, auch wenn ein Vorgang die Rolle zurücksetzt", async () => {
    await expect(
      imVereinsvorgang(db.appSql, a.vereinId, async (tx) => {
        await tx`reset role`;
        return tx`select * from fan`;
      }),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("imVereinsvorgang", () => {
  let db: Testdatenbank;
  beforeAll(async () => {
    db = await erzeugeTestdatenbank();
  });
  afterAll(async () => {
    await db.entfernen();
  });

  it("weist eine Vereins-Kennung ab, die keine UUID ist", async () => {
    for (const falsch of ["", "1", "' or true --", "00000000-0000-0000-0000-00000000000g"]) {
      await expect(imVereinsvorgang(db.appSql, falsch, (tx) => tx`select 1`)).rejects.toThrow(
        /Verein/,
      );
    }
  });

  it("setzt Rolle und Verein nur für die eigene Transaktion", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    const drin = await imVereinsvorgang(db.appSql, id, (tx) =>
      tx`select current_user::text as rolle, current_setting('app.verein_id', true) as verein`,
    );
    expect(drin[0]).toEqual({ rolle: VORGANGSROLLE, verein: id });

    const danach = await db.appSql`
      select current_user::text as rolle, coalesce(current_setting('app.verein_id', true), '') as verein`;
    expect(danach[0]).toEqual({ rolle: APP_ROLLE, verein: "" });
  });
});
