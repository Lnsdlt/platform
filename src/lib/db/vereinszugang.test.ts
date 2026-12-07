import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_ROLLE } from "./supabase-nachbau";
import {
  legeAnsprechpersonAn,
  legeAktionAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinMitDatenAn,
  legeVereinAn,
  testPruefwert,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imVereinszugang, VORGANGSROLLE, ZUGANGSROLLE } from "./vereinsvorgang";

// Bauschritt 3, Abschnitt A1: eigene Rolle für den Zugang der Vereine (Plan 3, Abschnitt 2).
// Die Rolle fan_vorgang darf im Vereinskontext Fan-Zeilen lesen. Der Zugang der Vereine
// bekommt deshalb eine eigene Rolle ohne jedes Recht an Tabellen (Regel 7, V6).

const NEUE_TABELLEN = [
  "ansprechperson",
  "verein_link",
  "verein_sitzung",
  "vereinsbild",
  "vereinsfarbe",
  "upload_versuch",
  "vorlage",
  "werbekennzeichnung",
  "textvorschlag",
  "textfreigabe",
  "ki_aufruf",
];
const FAN_TABELLEN = [
  "fan",
  "teilnahme",
  "link_token",
  "einwilligung_ereignis",
  "adress_pruefwert",
  "anfrage_zaehler",
];

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
});
afterAll(async () => {
  await db.entfernen();
});

describe("Rolle verein_zugang", () => {
  it("hat kein Login, keine Vererbung, kein BYPASSRLS und ist Mitglied von nichts", async () => {
    const [rolle] = await db.sql`
      select rolcanlogin, rolsuper, rolbypassrls, rolinherit, rolcreaterole, rolcreatedb
      from pg_roles where rolname = ${ZUGANGSROLLE}`;
    expect(rolle).toEqual({
      rolcanlogin: false,
      rolsuper: false,
      rolbypassrls: false,
      rolinherit: false,
      rolcreaterole: false,
      rolcreatedb: false,
    });
    const mitglied = await db.sql`
      select g.rolname from pg_auth_members m
      join pg_roles g on g.oid = m.roleid join pg_roles u on u.oid = m.member
      where u.rolname = ${ZUGANGSROLLE}`;
    expect(mitglied).toEqual([]);
  });

  it("lässt nur die Login-Rolle der Anwendung in sie wechseln, und niemand erbt ihre Rechte", async () => {
    const erben = await db.sql`
      select r.rolname from pg_roles r
      where not r.rolsuper and r.rolname <> ${ZUGANGSROLLE}
        and pg_has_role(r.oid, ${ZUGANGSROLLE}, 'USAGE')`;
    expect(erben).toEqual([]);
    const mitglieder = await db.sql`
      select distinct u.rolname, m.admin_option from pg_auth_members m
      join pg_roles g on g.oid = m.roleid join pg_roles u on u.oid = m.member
      where g.rolname = ${ZUGANGSROLLE} and not m.admin_option`;
    expect(mitglieder.map((m) => ({ ...m }))).toEqual([
      { rolname: APP_ROLLE, admin_option: false },
    ]);
    for (const rolle of ["anon", "authenticated", "service_role", VORGANGSROLLE]) {
      const [{ darf }] = await db.sql`select pg_has_role(${rolle}, ${ZUGANGSROLLE}, 'MEMBER') as darf`;
      expect(darf, rolle).toBe(false);
    }
  });

  it("ist Eigentümerin von nichts", async () => {
    const eigentum = await db.sql`
      select c.relname from pg_class c join pg_roles r on r.oid = c.relowner
      where r.rolname = ${ZUGANGSROLLE}
      union all
      select p.proname from pg_proc p join pg_roles r on r.oid = p.proowner
      where r.rolname = ${ZUGANGSROLLE}`;
    expect(eigentum).toEqual([]);
  });

  it("hat kein Recht an irgendeiner Tabelle oder Spalte, in keinem Schema", async () => {
    const rechte = await db.sql`
      select n.nspname, c.relname, p.recht
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) as p(recht)
      where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
        and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and (has_table_privilege(${ZUGANGSROLLE}, c.oid, p.recht)
             or (p.recht in ('select', 'insert', 'update', 'references')
                 and has_any_column_privilege(${ZUGANGSROLLE}, c.oid, p.recht)))`;
    expect(rechte).toEqual([]);
    const sequenzen = await db.sql`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'S' and n.nspname not in ('pg_catalog', 'information_schema')
        -- case statt and: Postgres wertet sonst die Funktion auch für andere Relationen aus.
        and case when c.relkind = 'S'
            then has_sequence_privilege(${ZUGANGSROLLE}, c.oid, 'usage,select,update') else false end`;
    expect(sequenzen).toEqual([]);
  });

  it("darf das Schema intern nutzen und genau die freigegebenen Funktionen ausführen", async () => {
    const [{ nutzen }] = await db.sql`
      select has_schema_privilege(${ZUGANGSROLLE}, 'intern', 'usage') as nutzen`;
    expect(nutzen).toBe(true);
    // Abschnitte A2 und A3: Login, Einlösen, Bereich, Auskunft, Abmelden, dazu Ratenbegrenzung
    // und Formularzeiten. B1: Aktionen des Vereins und Zusagen. C: Upload zählen, Wappen und Farbe. D: Material lesen und Texte freigeben.
    // E: KI-Aufruf reservieren und abschließen, KI-Text freigeben.
    // verein_sitzung_gueltig ist ein innerer Baustein und für niemanden freigegeben.
    const funktionen = await db.sql`
      select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname not in ('pg_catalog', 'information_schema', 'extensions', 'auth')
        and n.nspname not like 'pg\\_%'
        and has_function_privilege(${ZUGANGSROLLE}, p.oid, 'execute')
      order by 2`;
    expect(funktionen.map((f) => `${f.nspname}.${f.proname}`)).toEqual([
      "intern.formular_zeiten",
      "intern.rate_zaehlen",
      "intern.verein_abmelden",
      "intern.verein_aktionen",
      "intern.verein_auskunft",
      "intern.verein_bereich",
      "intern.verein_farbe_setzen",
      "intern.verein_ki_abschliessen",
      "intern.verein_ki_reservieren",
      "intern.verein_ki_text_freigeben",
      "intern.verein_link_einloesen",
      "intern.verein_login_anfordern",
      "intern.verein_material",
      "intern.verein_text_freigeben",
      "intern.verein_upload_zaehlen",
      "intern.verein_wappen_lesen",
      "intern.verein_wappen_speichern",
      "intern.zusagen",
    ]);
  });

  it("liest keine Fan-Daten, auch nicht über die Funktionen der Fan-Vorgänge", async () => {
    for (const tabelle of FAN_TABELLEN) {
      await expect(
        imVereinszugang(db.appSql, (tx) => tx.unsafe(`select * from public.${tabelle} limit 1`)),
        tabelle,
      ).rejects.toThrow(/permission denied/);
    }
    const sponsor = await legeSponsorAn(db.sql);
    const texte = await legeTexteAn(db.sql);
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const v = await legeVereinMitDatenAn(db.sql, aktion, texte, "SV Zahlen");
    await expect(
      imVereinszugang(db.appSql, (tx) => tx`select * from intern.geldzaehler(${v.aktionJeVereinId})`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      imVereinszugang(db.appSql, (tx) => tx`select intern.abschluss_verein(${v.aktionJeVereinId})`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      imVereinszugang(db.appSql, (tx) => tx`select intern.auskunft_anzahl('max@beispiel.invalid')`),
    ).rejects.toThrow(/permission denied/);
  });

  it("liest und schreibt die neuen Tabellen nicht direkt", async () => {
    for (const tabelle of NEUE_TABELLEN) {
      await expect(
        imVereinszugang(db.appSql, (tx) => tx.unsafe(`select * from public.${tabelle} limit 1`)),
        tabelle,
      ).rejects.toThrow(/permission denied/);
      await expect(
        imVereinszugang(db.appSql, (tx) => tx.unsafe(`delete from public.${tabelle}`)),
        tabelle,
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("gibt fan_vorgang kein Recht an den neuen Tabellen", async () => {
    for (const tabelle of NEUE_TABELLEN) {
      const [{ darf }] = await db.sql`
        select has_table_privilege(${VORGANGSROLLE}, ${"public." + tabelle}, 'select') as darf`;
      expect(darf, tabelle).toBe(false);
    }
  });

  it("bleibt ohne Rechte, auch wenn ein Vorgang die Rolle zurücksetzt", async () => {
    await expect(
      imVereinszugang(db.appSql, async (tx) => {
        await tx`reset role`;
        return tx`select * from ansprechperson`;
      }),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("imVereinszugang", () => {
  it("setzt die Rolle nur für die eigene Transaktion und keinen Verein", async () => {
    const drin = await imVereinszugang(db.appSql, (tx) =>
      tx`select current_user::text as rolle, coalesce(current_setting('app.verein_id', true), '') as verein`,
    );
    expect(drin[0]).toEqual({ rolle: ZUGANGSROLLE, verein: "" });
    const danach = await db.appSql`select current_user::text as rolle`;
    expect(danach[0]).toEqual({ rolle: APP_ROLLE });
  });
});

describe("Ansprechperson", () => {
  it("erlaubt je Verein genau eine aktive Ansprechperson", async () => {
    const verein = await legeVereinAn(db.sql, "SV Einzig");
    const erste = await legeAnsprechpersonAn(db.sql, verein);
    await expect(legeAnsprechpersonAn(db.sql, verein)).rejects.toThrow(/ansprechperson_aktiv_je_verein/);
    await db.sql`update ansprechperson set ersetzt_am = now() where id = ${erste}`;
    await expect(legeAnsprechpersonAn(db.sql, verein)).resolves.toBeTruthy();
  });

  it("erlaubt eine Mailadresse nur bei einer aktiven Ansprechperson, ohne Groß- und Kleinschreibung", async () => {
    const a = await legeVereinAn(db.sql, "SV Adresse A");
    const b = await legeVereinAn(db.sql, "SV Adresse B");
    const erste = await legeAnsprechpersonAn(db.sql, a, "Vorstand@Beispiel.invalid");
    await expect(legeAnsprechpersonAn(db.sql, b, "vorstand@beispiel.invalid")).rejects.toThrow(
      /ansprechperson_aktiv_je_mail/,
    );
    await db.sql`update ansprechperson set ersetzt_am = now() where id = ${erste}`;
    await expect(legeAnsprechpersonAn(db.sql, b, "vorstand@beispiel.invalid")).resolves.toBeTruthy();
  });

  it("verlangt Name und Mail, solange die Person aktiv ist, und erlaubt das Entfernen erst danach", async () => {
    const verein = await legeVereinAn(db.sql, "SV Pflicht");
    await expect(
      db.sql`insert into ansprechperson (verein_id, vorname, nachname) values (${verein}, 'Erika', 'Beispiel')`,
    ).rejects.toThrow(/check constraint/);
    const id = await legeAnsprechpersonAn(db.sql, verein);
    await expect(
      db.sql`update ansprechperson set vorname = null, nachname = null, email = null,
             daten_entfernt_am = now() where id = ${id}`,
    ).rejects.toThrow(/check constraint/);
    await db.sql`update ansprechperson set ersetzt_am = now(), vorname = null, nachname = null,
                 email = null, daten_entfernt_am = now() where id = ${id}`;
    // Halb entfernte Daten sind nicht erlaubt.
    const zweite = await legeAnsprechpersonAn(db.sql, verein);
    await expect(
      db.sql`update ansprechperson set ersetzt_am = now(), email = null where id = ${zweite}`,
    ).rejects.toThrow(/check constraint/);
  });
  it("lässt eine ersetzte Person nicht wieder aktiv werden und den Verein nicht wechseln", async () => {
    const verein = await legeVereinAn(db.sql, "SV Endgültig");
    const anderer = await legeVereinAn(db.sql, "SV Anderer");
    const id = await legeAnsprechpersonAn(db.sql, verein);
    await expect(
      db.sql`update ansprechperson set verein_id = ${anderer} where id = ${id}`,
    ).rejects.toThrow(/unveränderlich/);
    await expect(
      db.sql`update ansprechperson set erstellt_am = now() - interval '1 day' where id = ${id}`,
    ).rejects.toThrow(/unveränderlich/);
    await db.sql`update ansprechperson set ersetzt_am = now() where id = ${id}`;
    await expect(
      db.sql`update ansprechperson set ersetzt_am = null where id = ${id}`,
    ).rejects.toThrow(/unveränderlich/);
    await expect(
      db.sql`update ansprechperson set ersetzt_am = now() + interval '1 day' where id = ${id}`,
    ).rejects.toThrow(/unveränderlich/);
  });

  it("weist Mailadressen ohne @ oder mit Leerzeichen am Rand und leere Namen ab", async () => {
    const verein = await legeVereinAn(db.sql, "SV Form");
    for (const email of ["ohne-at.beispiel.invalid", " vorstand@beispiel.invalid", "vorstand@beispiel.invalid ", "@beispiel.invalid"]) {
      await expect(legeAnsprechpersonAn(db.sql, verein, email), email).rejects.toThrow(/check constraint/);
    }
    await expect(
      db.sql`insert into ansprechperson (verein_id, vorname, nachname, email)
             values (${verein}, '  ', 'Beispiel', 'leer@beispiel.invalid')`,
    ).rejects.toThrow(/check constraint/);
  });
});

describe("Links und Sitzungen des Vereins", () => {
  it("hält Verein und Ansprechperson bei Links und Sitzungen gleich", async () => {
    const a = await legeVereinAn(db.sql, "SV Links A");
    const b = await legeVereinAn(db.sql, "SV Links B");
    const person = await legeAnsprechpersonAn(db.sql, a);
    await expect(
      db.sql`insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
             values (${testPruefwert()}, 'login', ${person}, ${b}, now() + interval '30 minutes')`,
    ).rejects.toThrow(/foreign key/);
    await expect(
      db.sql`insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
             values (${testPruefwert()}, ${person}, ${b}, now() + interval '7 days')`,
    ).rejects.toThrow(/foreign key/);
    await db.sql`insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
                 values (${testPruefwert()}, 'einladung', ${person}, ${a}, now() + interval '7 days')`;
    await db.sql`insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
                 values (${testPruefwert()}, ${person}, ${a}, now() + interval '7 days')`;
  });

  it("lässt Ablauf und Verbrauch nicht vor dem Anlegen liegen", async () => {
    const verein = await legeVereinAn(db.sql, "SV Zeit");
    const person = await legeAnsprechpersonAn(db.sql, verein);
    await expect(
      db.sql`insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
             values (${testPruefwert()}, 'login', ${person}, ${verein}, now() - interval '1 minute')`,
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.sql`insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis, verbraucht_am)
             values (${testPruefwert()}, 'login', ${person}, ${verein}, now() + interval '1 minute', now() - interval '1 minute')`,
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.sql`insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
             values (${testPruefwert()}, ${person}, ${verein}, now() - interval '1 minute')`,
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.sql`insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab, beendet_am)
             values (${testPruefwert()}, ${person}, ${verein}, now() + interval '1 day', now() - interval '1 minute')`,
    ).rejects.toThrow(/check constraint/);
  });

  it("speichert nur Prüfwerte, keine Tokens, und kennt nur Einladung und Login", async () => {
    const verein = await legeVereinAn(db.sql, "SV Prüfwert");
    const person = await legeAnsprechpersonAn(db.sql, verein);
    for (const pruefwert of ["kurz", "G".repeat(64), testPruefwert().toUpperCase()]) {
      await expect(
        db.sql`insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
               values (${pruefwert}, 'login', ${person}, ${verein}, now() + interval '1 minute')`,
      ).rejects.toThrow(/check constraint/);
      await expect(
        db.sql`insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
               values (${pruefwert}, ${person}, ${verein}, now() + interval '1 minute')`,
      ).rejects.toThrow(/check constraint/);
    }
    await expect(
      db.sql`insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
             values (${testPruefwert()}, 'abmelden', ${person}, ${verein}, now() + interval '1 minute')`,
    ).rejects.toThrow(/check constraint/);
    const doppelt = testPruefwert();
    await db.sql`insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
                 values (${doppelt}, 'login', ${person}, ${verein}, now() + interval '1 minute')`;
    await expect(
      db.sql`insert into verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
             values (${doppelt}, 'login', ${person}, ${verein}, now() + interval '1 minute')`,
    ).rejects.toThrow(/unique/);
  });
});

describe("Betriebseinstellungen des Vereinszugangs", () => {
  it("haben keinen Standardwert, damit kein Wert im Code steht", async () => {
    const spalten = await db.sql`
      select column_name, column_default, is_nullable from information_schema.columns
      where table_schema = 'public' and table_name = 'betrieb_einstellung'
        and column_name in ('verein_einladung_gueltig_stunden', 'verein_login_gueltig_minuten',
          'verein_sitzung_tage', 'raten_verein_login_je_adresse', 'raten_verein_login_je_ip')
      order by column_name`;
    expect(spalten.map((s) => ({ ...s }))).toEqual(
      [
        "raten_verein_login_je_adresse",
        "raten_verein_login_je_ip",
        "verein_einladung_gueltig_stunden",
        "verein_login_gueltig_minuten",
        "verein_sitzung_tage",
      ].map((column_name) => ({ column_name, column_default: null, is_nullable: "NO" })),
    );
  });
});
