import { randomBytes } from "node:crypto";
import type { Sql } from "postgres";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "../freigabe/fassungen.ts";

// Erfundene Testdaten (Regel 2). Adressen nur unter beispiel.invalid.
// Alle Funktionen schreiben über eine Verbindung mit vollen Rechten, nicht über die Anwendung.

function zufall(laenge = 8): string {
  return randomBytes(laenge).toString("hex").slice(0, laenge);
}

/** Prüfwert-Form (64 Hex-Zeichen) für Tests, ohne Bezug zu echten Adressen. */
export function testPruefwert(): string {
  return randomBytes(32).toString("hex");
}

export async function legeSponsorAn(sql: Sql, name = "Beispiel Stadtwerke"): Promise<string> {
  const [{ id }] = await sql`insert into sponsor (name) values (${name}) returning id`;
  return id;
}

export async function legeVereinAn(sql: Sql, name = "TSV Beispielstadt"): Promise<string> {
  const [{ id }] = await sql`
    insert into verein (name, kurzname) values (${name}, ${name.slice(0, 20)}) returning id`;
  return id;
}

export interface Texte {
  datenschutz: string;
  werbung: string;
  verlosung: string;
}

export async function legeTexteAn(sql: Sql): Promise<Texte> {
  const texte: Partial<Texte> = {};
  for (const art of ["datenschutz", "werbung", "verlosung"] as const) {
    const [{ id }] = await sql`
      insert into einwilligungstext (art, version, text)
      values (
        ${art},
        (select coalesce(max(version), 0) + 1 from einwilligungstext where art = ${art}),
        ${`ENTWURF, nicht rechtsgeprüft: Beispieltext ${art} ${zufall()}`}
      )
      returning id`;
    texte[art] = id;
  }
  return texte as Texte;
}

export interface AktionsEinstellungen {
  sponsorId: string;
  texte: Texte;
  beginn?: Date;
  ende?: Date;
  verlosung?: boolean;
  verlosungGekoppelt?: boolean;
  /** Nur mit Verlosung; Testwert 1 (Plan 4b, Abschnitt 2). */
  verlosungGewinner?: number;
  werbeEinwilligung?: "pflicht" | "kuer";
  mindestalter?: number | null;
  betragCent?: number;
  obergrenzeCent?: number;
  freischalten?: boolean;
  nachfristStunden?: number;
  fristUnbestaetigtTage?: number;
  pruefFristTage?: number;
  loeschfristOhneWerbungTage?: number;
  hoechstzahlVereine?: number;
}

/**
 * Legt eine Aktion mit den Testwerten aus docs/plan-bauschritt-2.md, Abschnitt 3, an.
 * Die Werte stehen hier nur als Testdaten, die Anwendung kennt keine Standardwerte.
 */
export async function legeAktionAn(sql: Sql, e: AktionsEinstellungen): Promise<string> {
  const jetzt = Date.now();
  const verlosung = e.verlosung ?? false;
  const [{ id }] = await sql`
    insert into aktion (
      sponsor_id, titel, region, hoechstzahl_vereine, frist_freigabe_name_tage, kampagnentyp, beginn, ende, nachfrist_stunden,
      frist_unbestaetigt_tage, pruef_frist_tage, loeschfrist_ohne_werbung_tage,
      werbe_einwilligung, altersabfrage, mindestalter, verlosung, verlosung_an_werbung_gekoppelt,
      text_datenschutz_id, text_werbung_id, text_verlosung_id,
      verlosung_preis, verlosung_gewinner, verlosung_antwort_tage, frist_gewinner_tage
    ) values (
      ${e.sponsorId}, ${"Beispielaktion " + zufall()}, 'Beispielregion', ${e.hoechstzahlVereine ?? 30}, 1095, 'geld_je_teilnahme',
      ${e.beginn ?? new Date(jetzt - 24 * 3600 * 1000)},
      ${e.ende ?? new Date(jetzt + 27 * 24 * 3600 * 1000)},
      ${e.nachfristStunden ?? 48}, ${e.fristUnbestaetigtTage ?? 7}, ${e.pruefFristTage ?? 14},
      ${e.loeschfristOhneWerbungTage ?? 30},
      ${e.werbeEinwilligung ?? "kuer"}, ${e.mindestalter != null}, ${e.mindestalter ?? null}, ${verlosung}, ${e.verlosungGekoppelt ?? false},
      ${e.texte.datenschutz}, ${e.texte.werbung}, ${verlosung ? e.texte.verlosung : null},
      ${verlosung ? "Zwei Karten für ein Heimspiel" : null}, ${verlosung ? (e.verlosungGewinner ?? 1) : null},
      ${verlosung ? 14 : null}, ${verlosung ? 90 : null}
    )
    returning id`;
  await sql`
    insert into aktion_geld_je_teilnahme (aktion_id, betrag_cent, obergrenze_cent)
    values (${id}, ${e.betragCent ?? 300}, ${e.obergrenzeCent ?? 50_000})`;
  if (e.freischalten ?? true) await freischaltenFuerTests(sql, id);
  return id;
}

/**
 * Erfundene Freigabe des Sponsors für den aktuellen Stand (Plan 4a, Abschnitt 5), mit den
 * Vorlagen aus intern.aktion_stand. Die Anfrage dazu ist schon verbraucht, ohne Name und Mail.
 */
export async function legeFreigabeAn(sql: Sql, aktionId: string): Promise<string> {
  const [{ id }] = await sql`
    with stand as (
      select intern.aktion_stand(${aktionId}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) as s
    ), anfrage as (
      insert into sponsor_freigabe_anfrage (aktion_id, pruefwert, gueltig_bis, verbraucht_am, hinweis_version)
      values (${aktionId}, ${testPruefwert()}, now() + interval '1 day', clock_timestamp(), 1)
      returning id
    ), freigabe as (
      insert into sponsor_freigabe (
        aktion_id, anfrage_id, name, stand_pruefwert, fassung_seite, fassung_material, datenschutzhinweis_version
      )
      select ${aktionId}, anfrage.id, 'Erika Beispiel', stand.s ->> 'pruefwert',
             ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}, 1
      from anfrage, stand
      returning id
    ), vorlagen as (
      insert into freigabe_vorlage (freigabe_id, kanal, tonlage, vorlage_id)
      select freigabe.id, v.kanal, v.tonlage, v.vorlage_id
      from freigabe, stand, jsonb_to_recordset(stand.s -> 'vorlagen') as v(vorlage_id uuid, kanal text, tonlage text)
    )
    select id from freigabe`;
  return id;
}

/**
 * Vorbereitung des Freischaltens in Tests (Plan 4a, Abschnitt 5, „Testhelfer“): Zählt kein
 * Verein, legt sie einen erfundenen Hilfsverein ohne Zusage an, dann eine Freigabe des aktuellen
 * Stands. Gleichzeitigkeitstests rufen sie vor dem eigentlichen Freischalten auf. Ergebnis: die
 * Kennung der Freigabe.
 */
export async function bereiteFreischaltenVor(sql: Sql, aktionId: string): Promise<string> {
  const [{ ohne }] = await sql`select intern.vereine_gezaehlt(${aktionId}) = 0 as ohne`;
  if (ohne) {
    const verein = await legeVereinAn(sql, `Hilfsverein ${zufall()}`);
    await legeAktionJeVereinAn(sql, aktionId, verein, false);
  }
  return legeFreigabeAn(sql, aktionId);
}

/** intern.aktion_freischalten mit den aktuellen Fassungen, ohne Vorbereitung. */
export function rufeFreischaltenAuf(sql: Sql, aktionId: string) {
  return sql`
    select intern.aktion_freischalten(${aktionId}, ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) as e`;
}

/**
 * Freischalten für Tests: vorbereiten, dann vor dem Ende über intern.aktion_freischalten, die
 * auch gültige Zusagen übernimmt. Eine schon beendete Aktion lässt sich so nicht mehr
 * freischalten: Dann setzt der Helfer Status und Freigabe direkt über den Verwaltungszugang der
 * Tests (wie legeBeendeteAktionAn im Plan). Keine Rolle der Anwendung kann diesen Weg gehen.
 */
export async function freischaltenFuerTests(sql: Sql, aktionId: string): Promise<void> {
  const freigabe = await bereiteFreischaltenVor(sql, aktionId);
  const [{ beendet }] = await sql`select ende <= now() as beendet from aktion where id = ${aktionId}`;
  if (!beendet) {
    await rufeFreischaltenAuf(sql, aktionId);
    return;
  }
  await inTransaktion(sql, async (t) => {
    await t`select set_config('hometurf.freischaltung', 'an', true)`;
    await t`update aktion set status = 'freigeschaltet', sponsor_freigabe_id = ${freigabe} where id = ${aktionId}`;
    await t`select set_config('hometurf.freischaltung', 'aus', true)`;
  });
}

/** In einer Transaktion. Eine Transaktion von postgres.js hat kein begin, sie wird direkt genutzt. */
async function inTransaktion(sql: Sql, f: (t: Sql) => Promise<void>): Promise<void> {
  if (typeof (sql as Partial<Sql>).begin === "function") {
    await sql.begin((tx) => f(tx as unknown as Sql));
    return;
  }
  await f(sql);
}

export async function legeAktionJeVereinAn(
  sql: Sql,
  aktionId: string,
  vereinId: string,
  zugesagt = true,
): Promise<string> {
  const [{ id }] = await sql`
    insert into aktion_je_verein (aktion_id, verein_id, kennung)
    values (${aktionId}, ${vereinId}, ${"verein-" + zufall()})
    returning id`;
  if (zugesagt) await legeZusageAn(sql, id);
  return id;
}

/**
 * Zusage wie im Bereich /verein, aber direkt geschrieben (docs/plan-bauschritt-3.md, B1):
 * Zusage-Zeile mit Momentaufnahme aus der Datenbank, danach zugesagt_am. Nutzt die aktive
 * Ansprechperson des Vereins oder legt eine erfundene an. Gibt die Kennung der Zusage zurück.
 */
export async function legeZusageAn(sql: Sql, aktionJeVereinId: string): Promise<string> {
  // Zusage und zugesagt_am müssen in einer Transaktion entstehen (Trigger pruefe_zugesagt_am).
  // Eine Transaktion von postgres.js hat kein begin, sie wird direkt genutzt.
  if (typeof (sql as Partial<Sql>).begin === "function") {
    return (await sql.begin((tx) => zusageInTransaktion(tx as unknown as Sql, aktionJeVereinId))) as string;
  }
  return zusageInTransaktion(sql, aktionJeVereinId);
}

async function zusageInTransaktion(sql: Sql, aktionJeVereinId: string): Promise<string> {
  const [av] = await sql`select verein_id from aktion_je_verein where id = ${aktionJeVereinId}`;
  const [aktiv] = await sql`
    select id from ansprechperson where verein_id = ${av.verein_id} and ersetzt_am is null`;
  const personId = (aktiv?.id as string | undefined) ?? (await legeAnsprechpersonAn(sql, av.verein_id));
  const [{ id }] = await sql`
    insert into zusage (
      aktion_je_verein_id, aktion_id, verein_id, zusagetext_id, ansprechperson_id, art, pruefwert,
      sponsor_name, beginn, ende, nachfrist_stunden
    )
    select av.id, av.aktion_id, av.verein_id, t.id, ${personId}, 'erteilt',
      intern.zusage_pruefwert(t.version, t.pruefsumme, g.betrag_cent, g.obergrenze_cent,
                              a.beginn, a.ende, a.nachfrist_stunden, s.name),
      s.name, a.beginn, a.ende, a.nachfrist_stunden
    from aktion_je_verein av
    join aktion a on a.id = av.aktion_id
    join sponsor s on s.id = a.sponsor_id
    join aktion_geld_je_teilnahme g on g.aktion_id = a.id
    cross join lateral (
      select zt.id, zt.version, zt.pruefsumme from zusagetext zt
      where zt.kampagnentyp = a.kampagnentyp order by zt.version desc limit 1
    ) t
    where av.id = ${aktionJeVereinId}
    returning id`;
  await sql`
    insert into zusage_geld_je_teilnahme (zusage_id, betrag_cent, obergrenze_cent)
    select ${id}, g.betrag_cent, g.obergrenze_cent
    from zusage z join aktion_geld_je_teilnahme g on g.aktion_id = z.aktion_id
    where z.id = ${id}`;
  // In SQL, damit die Mikrosekunden des Zeitpunkts erhalten bleiben.
  await sql`
    update aktion_je_verein av set zugesagt_am = z.zeitpunkt
    from zusage z where z.id = ${id} and av.id = z.aktion_je_verein_id`;
  return id;
}

export async function legeFanAn(sql: Sql, vereinId: string): Promise<string> {
  const email = `fan-${zufall()}@beispiel.invalid`;
  const [{ id }] = await sql`
    insert into fan (verein_id, vorname, nachname, email, email_normalisiert)
    values (${vereinId}, 'Erika', 'Beispiel', ${email}, ${email})
    returning id`;
  return id;
}

export async function legeTeilnahmeAn(
  sql: Sql,
  aktionJeVereinId: string,
  fanId: string | null,
  bestaetigt = false,
): Promise<string> {
  const [{ id }] = await sql`
    insert into teilnahme (aktion_je_verein_id, aktion_id, verein_id, fan_id, bestaetigt_am)
    select av.id, av.aktion_id, av.verein_id, ${fanId}, ${bestaetigt ? new Date() : null}
    from aktion_je_verein av where av.id = ${aktionJeVereinId}
    returning id`;
  return id;
}

/** Ein Verein mit eigener Fassung einer Aktion, einem Fan, einer Teilnahme und Nachweisen. */
export interface VereinMitDaten {
  aktionId: string;
  vereinId: string;
  aktionJeVereinId: string;
  fanId: string;
  teilnahmeId: string;
}

export async function legeVereinMitDatenAn(
  sql: Sql,
  aktionId: string,
  texte: Texte,
  name: string,
): Promise<VereinMitDaten> {
  const vereinId = await legeVereinAn(sql, name);
  const aktionJeVereinId = await legeAktionJeVereinAn(sql, aktionId, vereinId);
  const fanId = await legeFanAn(sql, vereinId);
  const teilnahmeId = await legeTeilnahmeAn(sql, aktionJeVereinId, fanId, true);
  await sql`
    insert into adress_pruefwert (aktion_id, pruefwert, teilnahme_id)
    values (${aktionId}, ${testPruefwert()}, ${teilnahmeId})`;
  await sql`
    insert into einwilligung_ereignis (verein_id, fan_id, teilnahme_id, einwilligungstext_id, art)
    values (${vereinId}, ${fanId}, ${teilnahmeId}, ${texte.datenschutz}, 'erteilt')`;
  await sql`
    insert into link_token (pruefwert, zweck, verein_id, fan_id)
    values (${testPruefwert()}, 'abmelden', ${vereinId}, ${fanId})`;
  return { aktionId, vereinId, aktionJeVereinId, fanId, teilnahmeId };
}

/**
 * Testwerte für den ganzen Betrieb aus docs/plan-bauschritt-2.md [P10] und
 * docs/plan-bauschritt-3.md (Abschnitte 1, 2 und 6, H1, H4 und P4).
 */
export async function legeBetriebseinstellungAn(sql: Sql): Promise<void> {
  await sql`
    insert into betrieb_einstellung (
      raten_mails_je_adresse, raten_anmeldungen_je_ip, raten_fenster_minuten,
      raten_loeschfrist_stunden, mindestzeit_ausfuellen_sekunden, formular_hoechstalter_minuten,
      verein_einladung_gueltig_stunden, verein_login_gueltig_minuten, verein_sitzung_tage,
      raten_verein_login_je_adresse, raten_verein_login_je_ip, frist_ersetzte_ansprechperson_tage,
      uploads_je_verein_tag, frist_alte_wappen_tage, ki_aufrufe_je_verein_aktion, ki_hoechstdauer_sekunden,
      betreiber_login_gueltig_minuten, betreiber_sitzung_stunden, betreiber_vorsitzung_minuten,
      betreiber_totp_fehlversuche, raten_betreiber_login_je_adresse, raten_betreiber_login_je_ip,
      raten_sponsor_je_ip, sponsor_freigabe_gueltig_tage, frist_entfernter_betreiber_tage
    ) values (3, 20, 60, 24, 3, 60, 168, 30, 7, 3, 20, 90, 10, 30, 10, 60, 15, 8, 10, 10, 3, 20, 20, 14, 90)`;
}

/** Erfundene Ansprechperson eines Vereins (Regel 2), aktiv. */
export async function legeAnsprechpersonAn(
  sql: Sql,
  vereinId: string,
  email = `vorstand-${zufall()}@beispiel.invalid`,
): Promise<string> {
  const [{ id }] = await sql`
    insert into ansprechperson (verein_id, vorname, nachname, email)
    values (${vereinId}, 'Erika', 'Beispiel', ${email})
    returning id`;
  return id;
}
