import type { TransactionSql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_ROLLE } from "./supabase-nachbau";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinMitDatenAn,
  testPruefwert,
  type Texte,
  type VereinMitDaten,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import {
  BETREIBERROLLE,
  FRISTENROLLE,
  imVereinsvorgang,
  SPONSORROLLE,
  VORGANGSROLLE,
  ZUGANGSROLLE,
} from "./vereinsvorgang";

// Regel 4: Jede Tabelle mit Personen- oder Mandantenbezug hat RLS, mit Test.
// Hier gilt das für jede Tabelle in public. Kommt eine Tabelle dazu, schlägt der erste
// Test fehl, bis sie hier eingetragen und ihre Trennung geprüft ist.
const ALLE_TABELLEN = [
  "abrechnung",
  "abrechnung_korrektur",
  "abrechnung_verein",
  "adress_pruefwert",
  "aktion",
  "aktion_geld_je_teilnahme",
  "aktion_je_verein",
  "anfrage_zaehler",
  "ansprechperson",
  "auszahlung_vermerk",
  "benachrichtigung",
  "betreiber",
  "betreiber_link",
  "betreiber_protokoll",
  "betreiber_sitzung",
  "betrieb_einstellung",
  "datenschutzhinweis_sponsor",
  "datenschutzhinweis_verein",
  "einwilligung_ereignis",
  "einwilligungstext",
  "fan",
  "freigabe_vorlage",
  "fristen_lauf",
  "ki_aufruf",
  "link_token",
  "mail_offen",
  "sponsor",
  "sponsor_freigabe",
  "sponsor_freigabe_anfrage",
  "sponsor_stand_link",
  "teilnahme",
  "teilnahme_streichung",
  "textfreigabe",
  "textvorschlag",
  "upload_versuch",
  "verein",
  "verein_link",
  "verein_sitzung",
  "vereinsbild",
  "vereinsfarbe",
  "verlosung_ereignis",
  "verlosung_los",
  "verlosung_ziehung",
  "vorlage",
  "werbekennzeichnung",
  "zusage",
  "zusage_geld_je_teilnahme",
  "zusage_rueckzug",
  "zusagetext",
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

  it("legt die Login-Rolle der Anwendung ohne eigene Rechte an: kein Superuser, kein BYPASSRLS, nur Mitglied der vorgesehenen Rollen", async () => {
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
    expect(mitglied.map((m) => ({ ...m })).sort((x, y) => x.rolname.localeCompare(y.rolname))).toEqual([
      { rolname: BETREIBERROLLE, admin_option: false },
      { rolname: VORGANGSROLLE, admin_option: false },
      { rolname: FRISTENROLLE, admin_option: false },
      { rolname: SPONSORROLLE, admin_option: false },
      { rolname: ZUGANGSROLLE, admin_option: false },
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
    // verein_zugang ist erlaubt und in vereinszugang.test.ts geprüft.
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

  it("verweigert den Zugriff auf Prüfwerte, Ratenbegrenzung, Betriebseinstellung und Vereinszugang ganz", async () => {
    for (const tabelle of ["adress_pruefwert", "anfrage_zaehler", "betrieb_einstellung",
      "ansprechperson", "verein_link", "verein_sitzung", "datenschutzhinweis_verein", "mail_offen"]) {
      await expect(alsVerein(a.vereinId, `select * from public.${tabelle}`)).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("lässt fan_vorgang nicht selbst schreiben, weder im eigenen noch im fremden Verein", async () => {
    // Geschrieben wird nur über die geprüften Funktionen (anmeldung.test.ts).
    for (const v of [a, b]) {
      const versuche: Array<(tx: TransactionSql) => Promise<unknown>> = [
        (tx) => tx`
          insert into fan (verein_id, vorname, nachname, email, email_normalisiert)
          values (${v.vereinId}, 'Max', 'Beispiel', 'max@beispiel.invalid', 'max@beispiel.invalid')`,
        (tx) => tx`
          insert into teilnahme (aktion_je_verein_id, aktion_id, verein_id, fan_id)
          values (${v.aktionJeVereinId}, ${v.aktionId}, ${v.vereinId}, ${v.fanId})`,
        (tx) => tx`
          insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art)
          values (${v.vereinId}, ${v.fanId}, ${v.teilnahmeId}, ${texte.datenschutz}, 'erteilt')`,
        (tx) => tx`
          insert into link_token (pruefwert, zweck, verein_id, fan_id)
          values (${testPruefwert()}, 'abmelden', ${v.vereinId}, ${v.fanId})`,
        (tx) => tx`
          insert into adress_pruefwert (aktion_id, pruefwert, teilnahme_id)
          values (${v.aktionId}, ${testPruefwert()}, ${v.teilnahmeId})`,
      ];
      for (const versuch of versuche) {
        await expect(imVereinsvorgang(db.appSql, a.vereinId, versuch)).rejects.toThrow(
          /permission denied/,
        );
      }
    }
  });

  it("gibt fan_vorgang genau die vorgesehenen Funktionen", async () => {
    const funktionen = await db.sql`
      select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
        and has_function_privilege(${VORGANGSROLLE}, p.oid, 'execute')
        -- Erweiterungen und auth.uid/role/jwt von Supabase sind für alle ausführbar und lesen
        -- keine Tabellen der Anwendung.
        and n.nspname not in ('extensions', 'auth')
      order by 1`;
    expect(funktionen.map((f) => f.proname)).toEqual([
      "abmelden",
      "abschluss_verein",
      "aktionsseite",
      "anmelden",
      "auskunft",
      "auskunft_anzahl",
      "bestaetigen",
      "bestaetigungslink_verein",
      "datenschutzhinweise",
      "fan_link_verein",
      "formular_zeiten",
      "geldzaehler",
      "loeschen",
      "mail_versendet",
      "rate_zaehlen",
      "verein_id",
    ]);
  });

  it("legt alle Funktionen in intern mit leerem search_path an, SECURITY DEFINER nur die vorgesehenen", async () => {
    const funktionen = await db.sql`
      select p.proname, p.prosecdef, p.proconfig from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'intern' order by 1`;
    for (const f of funktionen) {
      expect(f.proconfig, f.proname).toEqual(['search_path=""']);
    }
    expect(funktionen.filter((f) => f.prosecdef).map((f) => f.proname)).toEqual([
      "abhaengige_pruefen",
      "abmelden",
      "abschluss_verein",
      "aktionsseite",
      "anmelden",
      "auskunft",
      "auskunft_anzahl",
      "bestaetigen",
      "bestaetigungslink_verein",
      "betreiber_abgleichen",
      "betreiber_abmelden",
      "betreiber_abrechnung_einfrieren",
      "betreiber_aktion",
      "betreiber_aktion_anlegen",
      "betreiber_aktion_freischalten",
      "betreiber_aktion_speichern",
      "betreiber_aktionen",
      "betreiber_ansprechperson_auskunft",
      "betreiber_ansprechperson_einsetzen",
      "betreiber_ansprechperson_ersetzen",
      "betreiber_ansprechperson_loeschen",
      "betreiber_auslosen",
      "betreiber_auszahlung_vermerken",
      "betreiber_auszahlungsliste",
      "betreiber_behalten",
      "betreiber_benachrichtigung_versendet",
      "betreiber_benachrichtigungen",
      "betreiber_benachrichtigungen_offen",
      "betreiber_bericht",
      "betreiber_code_pruefen",
      "betreiber_einladen",
      "betreiber_einrichten",
      "betreiber_entwuerfe",
      "betreiber_formular_zeiten",
      "betreiber_freigabe_anfragen",
      "betreiber_freigabe_auskunft",
      "betreiber_freigabe_name_entfernen",
      "betreiber_freigabe_widerrufen",
      "betreiber_freigaben",
      "betreiber_gewinner_benachrichtigt",
      "betreiber_gewinner_versand",
      "betreiber_kennung_aendern",
      "betreiber_korrektur_eintragen",
      "betreiber_link_einloesen",
      "betreiber_login_anfordern",
      "betreiber_los_verfallen",
      "betreiber_mail_erneuern",
      "betreiber_mail_nachgeholt",
      "betreiber_mails_offen",
      "betreiber_preis_uebergeben",
      "betreiber_protokoll_lesen",
      "betreiber_pruefansicht",
      "betreiber_rate_zaehlen",
      "betreiber_rueckzug",
      "betreiber_sponsor_link_erzeugen",
      "betreiber_sponsor_link_widerrufen",
      "betreiber_sponsor_speichern",
      "betreiber_startseite",
      "betreiber_streichen",
      "betreiber_streichung_aufheben",
      "betreiber_verein",
      "betreiber_verein_aendern",
      "betreiber_verein_anlegen",
      "betreiber_verein_entfernen",
      "betreiber_verein_hinzufuegen",
      "betreiber_vereine",
      "betreiber_verlosung",
      "betreiber_vorsitzung_schluessel",
      "betreiber_zuruecksetzen",
      "datenschutzhinweise",
      "fan_link_verein",
      "formular_zeiten",
      "fristen",
      "fristen_bis_d1",
      "fristen_lauf_eintragen",
      "fristen_schritt2",
      "fristen_schritt3",
      "geldzaehler",
      "loeschen",
      "mail_versendet",
      "rate_zaehlen",
      "regeln_nicht_leeren",
      "sponsor_freigeben",
      "sponsor_rate_zaehlen",
      "sponsor_stand",
      "sponsor_vorschau",
      "verein_abmelden",
      "verein_aktionen",
      "verein_auskunft",
      "verein_bereich",
      "verein_farbe_setzen",
      "verein_ki_abschliessen",
      "verein_ki_reservieren",
      "verein_ki_text_freigeben",
      "verein_link_einloesen",
      "verein_login_anfordern",
      "verein_material",
      "verein_text_freigeben",
      "verein_upload_zaehlen",
      "verein_wappen_lesen",
      "verein_wappen_speichern",
      "zusagen",
    ]);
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
      "einwilligung_ereignis:select",
      "einwilligungstext:select",
      "fan:select",
      "link_token:select",
      "sponsor:select",
      "teilnahme:select",
      "verein:select",
    ]);
  });

  it("gibt fan_vorgang keine Spaltenrechte zum Anlegen, Ändern oder Verweisen", async () => {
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
    expect(spalten).toEqual([]);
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
