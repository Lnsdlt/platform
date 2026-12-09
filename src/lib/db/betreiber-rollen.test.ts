import type { TransactionSql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_ROLLE } from "./supabase-nachbau";
import {
  legeAktionAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinMitDatenAn,
  testPruefwert,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import {
  BETREIBERROLLE,
  FRISTENROLLE,
  imBetreiberzugang,
  imFristenzugang,
  imVereinsvorgang,
  imVereinszugang,
  imVorgang,
  imZugang,
  SPONSORROLLE,
  VORGANGSROLLE,
  ZUGANGSROLLE,
  type Zugangsrolle,
} from "./vereinsvorgang";

// Bauschritt 4a, Abschnitt A1: Rollen für Betreiber, Sponsor und Fristenlauf und die Tabellen
// des Betreibers (docs/plan-bauschritt-4a.md, Abschnitte 1, 2 und 9). Alle Daten erfunden
// (Regel 2).

const NEUE_ROLLEN: Zugangsrolle[] = [BETREIBERROLLE, SPONSORROLLE, FRISTENROLLE];
const NEUE_TABELLEN = ["betreiber", "betreiber_link", "betreiber_sitzung", "betreiber_protokoll"];
// Fan-Daten und die Zähler der Ratenbegrenzung (darin stehen Prüfwerte von Adressen und IPs).
const FAN_TABELLEN = ["fan", "teilnahme", "link_token", "einwilligung_ereignis", "adress_pruefwert", "anfrage_zaehler"];

// Genau die Funktionen, die jede neue Rolle nach A1 ausführen darf. Jeder weitere Abschnitt
// ergänzt seine (Plan, Abschnitte 2 und 9).
const FUNKTIONEN: Record<string, string[]> = {
  [BETREIBERROLLE]: [
    "intern.betreiber_abgleichen",
    "intern.betreiber_abmelden",
    "intern.betreiber_abrechnung_einfrieren",
    "intern.betreiber_aktion",
    "intern.betreiber_aktion_anlegen",
    "intern.betreiber_aktion_freischalten",
    "intern.betreiber_aktion_speichern",
    "intern.betreiber_aktionen",
    "intern.betreiber_ansprechperson_auskunft",
    "intern.betreiber_ansprechperson_einsetzen",
    "intern.betreiber_ansprechperson_ersetzen",
    "intern.betreiber_ansprechperson_loeschen",
    "intern.betreiber_auslosen",
    "intern.betreiber_auszahlung_vermerken",
    "intern.betreiber_auszahlungsliste",
    "intern.betreiber_behalten",
    "intern.betreiber_benachrichtigung_versendet",
    "intern.betreiber_benachrichtigungen",
    "intern.betreiber_benachrichtigungen_offen",
    "intern.betreiber_bericht",
    "intern.betreiber_buchen",
    "intern.betreiber_code_pruefen",
    "intern.betreiber_einladen",
    "intern.betreiber_einrichten",
    "intern.betreiber_entwuerfe",
    "intern.betreiber_formular_zeiten",
    "intern.betreiber_freigabe_anfragen",
    "intern.betreiber_freigabe_auskunft",
    "intern.betreiber_freigabe_name_entfernen",
    "intern.betreiber_freigabe_widerrufen",
    "intern.betreiber_freigaben",
    "intern.betreiber_gewinner_benachrichtigt",
    "intern.betreiber_gewinner_versand",
    "intern.betreiber_kennung_aendern",
    "intern.betreiber_korrektur_eintragen",
    "intern.betreiber_link_einloesen",
    "intern.betreiber_login_anfordern",
    "intern.betreiber_los_verfallen",
    "intern.betreiber_mail_erneuern",
    "intern.betreiber_mail_nachgeholt",
    "intern.betreiber_mails_offen",
    "intern.betreiber_preis_uebergeben",
    "intern.betreiber_protokoll_lesen",
    "intern.betreiber_pruefansicht",
    "intern.betreiber_rate_zaehlen",
    "intern.betreiber_rueckzug",
    "intern.betreiber_sponsor_link_erzeugen",
    "intern.betreiber_sponsor_link_widerrufen",
    "intern.betreiber_sponsor_speichern",
    "intern.betreiber_startseite",
    "intern.betreiber_streichen",
    "intern.betreiber_streichung_aufheben",
    "intern.betreiber_verein",
    "intern.betreiber_verein_aendern",
    "intern.betreiber_verein_anlegen",
    "intern.betreiber_verein_entfernen",
    "intern.betreiber_verein_hinzufuegen",
    "intern.betreiber_vereine",
    "intern.betreiber_verlosung",
    "intern.betreiber_vorsitzung_schluessel",
  ],
  [SPONSORROLLE]: ["intern.sponsor_freigeben", "intern.sponsor_rate_zaehlen", "intern.sponsor_stand", "intern.sponsor_vorschau"],
  [FRISTENROLLE]: ["intern.betreiber_abgleichen", "intern.fristen", "intern.fristen_lauf_eintragen"],
};

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

/** Arbeit in einer der neuen Rollen, über die Login-Rolle der Anwendung. */
function inRolle<T>(rolle: Zugangsrolle, arbeit: (tx: TransactionSql) => Promise<T>): Promise<T> {
  return imZugang(db.appSql, rolle, arbeit);
}

async function legeBetreiberAn(mail = `betrieb-${testPruefwert().slice(0, 12)}@beispiel.invalid`) {
  const [{ id }] = await db.sql`insert into betreiber (mail) values (${mail}) returning id`;
  return id as string;
}

describe.each(NEUE_ROLLEN)("Rolle %s", (rolle) => {
  it("hat kein Login, keine Vererbung, kein BYPASSRLS und ist Mitglied von nichts", async () => {
    const [merkmale] = await db.sql`
      select rolcanlogin, rolsuper, rolbypassrls, rolinherit, rolcreaterole, rolcreatedb
      from pg_roles where rolname = ${rolle}`;
    expect(merkmale).toEqual({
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
      where u.rolname = ${rolle}`;
    expect(mitglied).toEqual([]);
  });

  it("lässt nur die Login-Rolle der Anwendung in sie wechseln, und niemand erbt ihre Rechte", async () => {
    const erben = await db.sql`
      select r.rolname from pg_roles r
      where not r.rolsuper and r.rolname <> ${rolle} and pg_has_role(r.oid, ${rolle}, 'USAGE')`;
    expect(erben).toEqual([]);
    const mitglieder = await db.sql`
      select distinct u.rolname, m.admin_option from pg_auth_members m
      join pg_roles g on g.oid = m.roleid join pg_roles u on u.oid = m.member
      where g.rolname = ${rolle} and not m.admin_option`;
    expect(mitglieder.map((m) => ({ ...m }))).toEqual([{ rolname: APP_ROLLE, admin_option: false }]);
    for (const andere of ["anon", "authenticated", "service_role", VORGANGSROLLE, ZUGANGSROLLE, ...NEUE_ROLLEN]) {
      if (andere === rolle) continue;
      const [{ darf }] = await db.sql`select pg_has_role(${andere}, ${rolle}, 'MEMBER') as darf`;
      expect(darf, andere).toBe(false);
    }
  });

  it("ist Eigentümerin von nichts", async () => {
    const eigentum = await db.sql`
      select c.relname from pg_class c join pg_roles r on r.oid = c.relowner where r.rolname = ${rolle}
      union all
      select p.proname from pg_proc p join pg_roles r on r.oid = p.proowner where r.rolname = ${rolle}`;
    expect(eigentum).toEqual([]);
  });

  it("hat kein Recht an irgendeiner Tabelle, Spalte oder Sequenz, in keinem Schema", async () => {
    const rechte = await db.sql`
      select n.nspname, c.relname, p.recht
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) as p(recht)
      where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
        and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and (has_table_privilege(${rolle}, c.oid, p.recht)
             or (p.recht in ('select', 'insert', 'update', 'references')
                 and has_any_column_privilege(${rolle}, c.oid, p.recht)))`;
    expect(rechte).toEqual([]);
    const sequenzen = await db.sql`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'S' and n.nspname not in ('pg_catalog', 'information_schema')
        -- case statt and: Postgres wertet sonst die Funktion auch für andere Relationen aus.
        and case when c.relkind = 'S'
            then has_sequence_privilege(${rolle}, c.oid, 'usage,select,update') else false end`;
    expect(sequenzen).toEqual([]);
  });

  it("darf das Schema intern nutzen und genau die freigegebenen Funktionen ausführen", async () => {
    const [{ nutzen }] = await db.sql`select has_schema_privilege(${rolle}, 'intern', 'usage') as nutzen`;
    expect(nutzen).toBe(true);
    const funktionen = await db.sql`
      select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname not in ('pg_catalog', 'information_schema', 'extensions', 'auth')
        and n.nspname not like 'pg\\_%'
        and has_function_privilege(${rolle}, p.oid, 'execute')
      order by 2`;
    expect(funktionen.map((f) => `${f.nspname}.${f.proname}`)).toEqual(FUNKTIONEN[rolle]);
  });

  it("liest keine Fan-Daten, weder direkt noch über die Funktionen der Fan-Vorgänge", async () => {
    for (const tabelle of FAN_TABELLEN) {
      await expect(
        inRolle(rolle, (tx) => tx.unsafe(`select * from public.${tabelle} limit 1`)),
        tabelle,
      ).rejects.toThrow(/permission denied/);
    }
    const sponsor = await legeSponsorAn(db.sql);
    const texte = await legeTexteAn(db.sql);
    const aktion = await legeAktionAn(db.sql, { sponsorId: sponsor, texte });
    const v = await legeVereinMitDatenAn(db.sql, aktion, texte, `SV Rolle ${rolle}`);
    for (const aufruf of [
      `select * from intern.geldzaehler('${v.aktionJeVereinId}')`,
      `select intern.abschluss_verein('${v.aktionJeVereinId}')`,
      `select intern.auskunft_anzahl('max@beispiel.invalid')`,
      `select intern.verein_bereich('${testPruefwert()}')`,
    ]) {
      await expect(inRolle(rolle, (tx) => tx.unsafe(aufruf)), aufruf).rejects.toThrow(/permission denied/);
    }
  });

  it("liest und schreibt die Tabellen des Betreibers nicht direkt", async () => {
    for (const tabelle of NEUE_TABELLEN) {
      await expect(
        inRolle(rolle, (tx) => tx.unsafe(`select * from public.${tabelle} limit 1`)),
        tabelle,
      ).rejects.toThrow(/permission denied/);
      await expect(inRolle(rolle, (tx) => tx.unsafe(`delete from public.${tabelle}`)), tabelle).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("bleibt ohne Rechte, auch wenn ein Vorgang die Rolle zurücksetzt", async () => {
    await expect(
      inRolle(rolle, async (tx) => {
        await tx`reset role`;
        return tx`select * from betreiber`;
      }),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("Tabellen des Betreibers", () => {
  it("geben der Login-Rolle, fan_vorgang und verein_zugang kein Recht", async () => {
    // Die neuen Rollen prüft der Test je Rolle, die API-Rollen rls.test.ts.
    const rollen = [APP_ROLLE, VORGANGSROLLE, ZUGANGSROLLE];
    const rechte = await db.sql`
      select r.rolname, c.relname, p.recht
      from pg_class c
      cross join pg_roles r
      cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) as p(recht)
      where c.oid = any(${NEUE_TABELLEN.map((t) => `public.${t}`)}::regclass[])
        and r.rolname = any(${rollen}::text[])
        and (has_table_privilege(r.oid, c.oid, p.recht)
             or (p.recht in ('select', 'insert', 'update', 'references')
                 and has_any_column_privilege(r.oid, c.oid, p.recht)))`;
    expect(rechte).toEqual([]);
    for (const tabelle of NEUE_TABELLEN) {
      await expect(
        imVereinsvorgang(db.appSql, "00000000-0000-4000-8000-000000000000", (tx) =>
          tx.unsafe(`select * from public.${tabelle}`),
        ),
        tabelle,
      ).rejects.toThrow(/permission denied/);
      await expect(imVereinszugang(db.appSql, (tx) => tx.unsafe(`select * from public.${tabelle}`)), tabelle).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("speichern die Mail eines Betreibers nur einmal, ohne Groß- und Kleinschreibung", async () => {
    await legeBetreiberAn("Doppelt@Beispiel.invalid");
    await expect(legeBetreiberAn("doppelt@beispiel.invalid")).rejects.toThrow(/betreiber_je_mail/);
    await expect(legeBetreiberAn(" leer@beispiel.invalid")).rejects.toThrow(/check constraint/);
  });

  it("leeren die Mail nur bei einer entfernten Adresse, und eine entfernte Adresse hat keinen Schlüssel", async () => {
    const id = await legeBetreiberAn();
    await expect(db.sql`update betreiber set mail = null where id = ${id}`).rejects.toThrow(/check constraint/);
    await db.sql`update betreiber set totp_schluessel = 'chiffrat', eingerichtet_am = now() where id = ${id}`;
    await expect(db.sql`update betreiber set entfernt_am = now() where id = ${id}`).rejects.toThrow(
      /check constraint/,
    );
    await expect(db.sql`update betreiber set totp_schluessel = null where id = ${id}`).rejects.toThrow(
      /check constraint/,
    );
    await db.sql`
      update betreiber set totp_schluessel = null, eingerichtet_am = null, entfernt_am = now() where id = ${id}`;
    await db.sql`update betreiber set mail = null where id = ${id}`;
  });

  it("lassen den Zeitschritt eines Betreibers nur steigen", async () => {
    const id = await legeBetreiberAn();
    await db.sql`update betreiber set letzter_zeitschritt = 100 where id = ${id}`;
    await db.sql`update betreiber set letzter_zeitschritt = 100 where id = ${id}`;
    await db.sql`update betreiber set letzter_zeitschritt = 101 where id = ${id}`;
    await expect(db.sql`update betreiber set letzter_zeitschritt = 99 where id = ${id}`).rejects.toThrow(/steigt nur/);
    await expect(db.sql`update betreiber set letzter_zeitschritt = null where id = ${id}`).rejects.toThrow(
      /steigt nur/,
    );
    // Auch das Zurücksetzen (A2) lässt den Zeitschritt stehen.
    await db.sql`update betreiber set fehlversuche = 0, gesperrt_am = null where id = ${id}`;
    const [{ letzter_zeitschritt }] = await db.sql`select letzter_zeitschritt from betreiber where id = ${id}`;
    expect(Number(letzter_zeitschritt)).toBe(101);
  });

  it("löschen nie einen Betreiber", async () => {
    const id = await legeBetreiberAn();
    await expect(db.sql`delete from betreiber where id = ${id}`).rejects.toThrow(/nie gelöscht/);
    await expect(db.sql`truncate betreiber cascade`).rejects.toThrow(/nie gelöscht/);
    expect(await db.sql`select 1 from betreiber where id = ${id}`).toHaveLength(1);
  });

  it("lassen einen Link nur einmal verbrauchen", async () => {
    const betreiber = await legeBetreiberAn();
    const [{ id }] = await db.sql`
      insert into betreiber_link (pruefwert, betreiber_id, gueltig_bis)
      values (${testPruefwert()}, ${betreiber}, now() + interval '15 minutes') returning id`;
    await db.sql`update betreiber_link set verbraucht_am = now() where id = ${id}`;
    await expect(db.sql`update betreiber_link set verbraucht_am = null where id = ${id}`).rejects.toThrow(/nur einmal/);
    await expect(
      db.sql`update betreiber_link set gueltig_bis = gueltig_bis + interval '1 day' where id = ${id}`,
    ).rejects.toThrow(/nur einmal/);
  });

  it("machen eine Vorsitzung nie zur Sitzung und beleben keine beendete Sitzung", async () => {
    const betreiber = await legeBetreiberAn();
    const [{ id }] = await db.sql`
      insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
      values (${testPruefwert()}, ${betreiber}, 'vorsitzung', now() + interval '10 minutes') returning id`;
    await expect(db.sql`update betreiber_sitzung set art = 'sitzung' where id = ${id}`).rejects.toThrow(
      /nur Ende, Fehlversuche/,
    );
    await db.sql`update betreiber_sitzung set fehlversuche = 2 where id = ${id}`;
    await expect(db.sql`update betreiber_sitzung set fehlversuche = 1 where id = ${id}`).rejects.toThrow(
      /nur Ende, Fehlversuche/,
    );
    await db.sql`update betreiber_sitzung set vorlaeufiger_schluessel = 'chiffrat-a' where id = ${id}`;
    await expect(
      db.sql`update betreiber_sitzung set vorlaeufiger_schluessel = 'chiffrat-b' where id = ${id}`,
    ).rejects.toThrow(/nur Ende, Fehlversuche/);
    // Mit dem Ende ist der vorläufige Schlüssel leer.
    await expect(db.sql`update betreiber_sitzung set beendet_am = now() where id = ${id}`).rejects.toThrow(
      /check constraint/,
    );
    await db.sql`update betreiber_sitzung set beendet_am = now(), vorlaeufiger_schluessel = null where id = ${id}`;
    await expect(db.sql`update betreiber_sitzung set beendet_am = null where id = ${id}`).rejects.toThrow(
      /nur Ende, Fehlversuche/,
    );
  });

  it("geben einer Sitzung weder vorläufigen Schlüssel noch Fehlversuche", async () => {
    const betreiber = await legeBetreiberAn();
    await expect(db.sql`
      insert into betreiber_sitzung (pruefwert, betreiber_id, art, vorlaeufiger_schluessel, laeuft_ab)
      values (${testPruefwert()}, ${betreiber}, 'sitzung', 'chiffrat', now() + interval '8 hours')`).rejects.toThrow(
      /check constraint/,
    );
    await expect(db.sql`
      insert into betreiber_sitzung (pruefwert, betreiber_id, art, fehlversuche, laeuft_ab)
      values (${testPruefwert()}, ${betreiber}, 'sitzung', 1, now() + interval '8 hours')`).rejects.toThrow(
      /check constraint/,
    );
  });

  it("fügen das Protokoll nur an, auch nicht als Eigentümerin der Tabellen", async () => {
    const betreiber = await legeBetreiberAn();
    const [{ id }] = await db.sql`
      insert into betreiber_protokoll (betreiber_id, handlung, objekte)
      values (${betreiber}, 'angemeldet', array[${betreiber}]::uuid[]) returning id`;
    await expect(db.sql`update betreiber_protokoll set handlung = 'abgemeldet' where id = ${id}`).rejects.toThrow(
      /nur angefügt/,
    );
    await expect(db.sql`delete from betreiber_protokoll where id = ${id}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate betreiber_protokoll`).rejects.toThrow(/nur angefügt/);
    expect(await db.sql`select 1 from betreiber_protokoll where id = ${id}`).toHaveLength(1);
  });

  it("nehmen ins Protokoll nur Handlungen aus der festen Liste und nur Kennungen", async () => {
    await expect(
      db.sql`insert into betreiber_protokoll (handlung) values ('irgendwas')`,
    ).rejects.toThrow(/betreiber_protokoll_handlung_check/);
    await expect(
      db.sql`insert into betreiber_protokoll (handlung, objekte) values ('entfernt', array[null]::uuid[])`,
    ).rejects.toThrow(/check constraint/);
    const [{ typ }] = await db.sql`
      select format_type(atttypid, atttypmod) as typ from pg_attribute
      where attrelid = 'public.betreiber_protokoll'::regclass and attname = 'objekte'`;
    expect(typ).toBe("uuid[]");
  });
});

describe("Betriebseinstellungen für Betreiber und Sponsor", () => {
  it("haben keinen Standardwert und sind Pflicht", async () => {
    const spalten = await db.sql`
      select column_name, is_nullable, column_default from information_schema.columns
      where table_schema = 'public' and table_name = 'betrieb_einstellung'
        and column_name = any(${[
          "betreiber_login_gueltig_minuten",
          "betreiber_sitzung_stunden",
          "betreiber_vorsitzung_minuten",
          "betreiber_totp_fehlversuche",
          "raten_betreiber_login_je_adresse",
          "raten_betreiber_login_je_ip",
          "raten_sponsor_je_ip",
          "sponsor_freigabe_gueltig_tage",
          "frist_entfernter_betreiber_tage",
        ]}::text[])`;
    expect(spalten).toHaveLength(9);
    for (const s of spalten) {
      expect({ spalte: s.column_name, nullable: s.is_nullable, standard: s.column_default }).toEqual({
        spalte: s.column_name,
        nullable: "NO",
        standard: null,
      });
    }
  });
});

describe("Ratenbegrenzung je Rolle", () => {
  async function zaehler(art: string, schluessel: string) {
    const [z] = await db.sql`select coalesce(sum(anzahl), 0)::int as anzahl from anfrage_zaehler
      where art = ${art} and schluessel = ${schluessel}`;
    return z.anzahl as number;
  }

  it("zählt über betreiber_rate_zaehlen nur die Arten des Betreiber-Logins", async () => {
    const schluessel = testPruefwert();
    for (const art of ["betreiber_login_adresse", "betreiber_login_ip"]) {
      const [{ ok }] = await imBetreiberzugang(
        db.appSql,
        (tx) => tx`select intern.betreiber_rate_zaehlen(${art}, ${schluessel}) as ok`,
      );
      expect(ok).toBe(true);
      expect(await zaehler(art, schluessel)).toBe(1);
    }
    for (const art of ["adresse", "ip", "verein_login_adresse", "verein_login_ip", "sponsor_ip", "gibtsnicht"]) {
      await expect(
        imBetreiberzugang(db.appSql, (tx) => tx`select intern.betreiber_rate_zaehlen(${art}, ${schluessel})`),
        art,
      ).rejects.toThrow(/Unzulässige Art/);
      expect(await zaehler(art, schluessel), art).toBe(0);
    }
    await expect(
      imBetreiberzugang(db.appSql, (tx) => tx`select intern.betreiber_rate_zaehlen(null, ${schluessel})`),
    ).rejects.toThrow(/Unzulässige Art/);
  });

  it("zählt über sponsor_rate_zaehlen nur die Art sponsor_ip und hält ihre Grenze", async () => {
    const schluessel = testPruefwert();
    const [{ grenze }] = await db.sql`select raten_sponsor_je_ip as grenze from betrieb_einstellung`;
    const ergebnisse: boolean[] = [];
    for (let i = 0; i <= grenze; i++) {
      const [{ ok }] = await inRolle(SPONSORROLLE, (tx) => tx`select intern.sponsor_rate_zaehlen(${schluessel}) as ok`);
      ergebnisse.push(ok);
    }
    expect(ergebnisse.filter((ok) => ok)).toHaveLength(grenze);
    expect(ergebnisse.at(-1)).toBe(false);
    expect(await zaehler("sponsor_ip", schluessel)).toBe(grenze + 1);
    const [{ andere }] = await db.sql`
      select count(*)::int as andere from anfrage_zaehler where schluessel = ${schluessel} and art <> 'sponsor_ip'`;
    expect(andere).toBe(0);
  });

  it("lässt fan_vorgang und verein_zugang über rate_zaehlen nur noch die bisherigen Arten zählen", async () => {
    const schluessel = testPruefwert();
    const wege: Array<[string, (arbeit: (tx: TransactionSql) => Promise<unknown>) => Promise<unknown>]> = [
      [VORGANGSROLLE, (arbeit) => imVorgang(db.appSql, arbeit)],
      [ZUGANGSROLLE, (arbeit) => imVereinszugang(db.appSql, arbeit)],
    ];
    for (const [name, weg] of wege) {
      for (const art of ["betreiber_login_adresse", "betreiber_login_ip", "sponsor_ip"]) {
        await expect(weg((tx) => tx`select intern.rate_zaehlen(${art}, ${schluessel})`), `${name} ${art}`).rejects.toThrow(
          /Unzulässige Art der Ratenbegrenzung für diese Rolle/,
        );
        expect(await zaehler(art, schluessel)).toBe(0);
      }
      await expect(weg((tx) => tx`select intern.rate_zaehlen(null, ${schluessel})`), name).rejects.toThrow(
        /Unzulässige Art/,
      );
      for (const art of ["ip", "verein_login_ip"]) {
        await weg((tx) => tx`select intern.rate_zaehlen(${art}, ${schluessel})`);
      }
    }
    expect(await zaehler("ip", schluessel)).toBe(2);
    expect(await zaehler("verein_login_ip", schluessel)).toBe(2);
  });

  it("gibt den inneren Baustein rate_zaehlen_art keiner Rolle frei", async () => {
    for (const rolle of [VORGANGSROLLE, ZUGANGSROLLE, ...NEUE_ROLLEN, APP_ROLLE]) {
      await expect(
        db.appSql.begin(async (tx) => {
          await tx.unsafe(`set local role ${rolle}`);
          return tx`select intern.rate_zaehlen_art('sponsor_ip', ${testPruefwert()})`;
        }),
        rolle,
      ).rejects.toThrow(/permission denied/);
    }
  });
});

describe("Fristen über die eigene Rolle", () => {
  it("lässt fan_vorgang und verein_zugang die Fristen nicht mehr ausführen", async () => {
    await expect(imVorgang(db.appSql, (tx) => tx`select intern.fristen('zaehler')`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(imVereinszugang(db.appSql, (tx) => tx`select intern.fristen('zaehler')`)).rejects.toThrow(
      /permission denied/,
    );
    for (const rolle of [BETREIBERROLLE, SPONSORROLLE] as const) {
      await expect(inRolle(rolle, (tx) => tx`select intern.fristen('zaehler')`), rolle).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it("führt die Fristen als fristen_zugang aus", async () => {
    const [{ anzahl }] = await imFristenzugang(db.appSql, (tx) => tx`select intern.fristen('zaehler') as anzahl`);
    expect(Number(anzahl)).toBeGreaterThanOrEqual(0);
  });
});
