import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { benachrichtigungenVersendenLokal, freischalteAktion } from "@/lib/aktion/freischalten";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "@/lib/freigabe/fassungen";
import type { Mail } from "@/lib/mail/versand";
import { STANDARD_ADMIN_URL } from "./test-vorbereitung";
import {
  bereiteFreischaltenVor,
  freischaltenFuerTests,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeFanAn,
  legeSponsorAn,
  legeTeilnahmeAn,
  legeTexteAn,
  legeVereinAn,
  rufeFreischaltenAuf,
  testPruefwert,
  type Texte,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imVereinsvorgang, imVereinszugang } from "./vereinsvorgang";

// Bauschritt 3, B2: Freischaltung mit Übernahme der Zusage und Stand in Zahlen
// (docs/plan-bauschritt-3.md, Abschnitte 3, 7 und 10). Nur erfundene Daten (Regel 2).

let db: Testdatenbank;
let texte: Texte;

beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;
const TAG = 24 * 3600 * 1000;
const BASIS = "http://localhost:3000";

function warte(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Wartet, bis mindestens `anzahl` Verbindungen dieser Testdatenbank auf eine Sperre warten. */
async function warteAufSperren(anzahl: number, oderFertig: () => boolean = () => false): Promise<void> {
  for (let i = 0; i < 150; i++) {
    const [{ n }] = await db.sql`
      select count(*)::int as n from pg_stat_activity
      where datname = ${db.name} and wait_event_type = 'Lock'`;
    if (n >= anzahl || oderFertig()) return;
    await warte(20);
  }
  throw new Error(`Weniger als ${anzahl} Verbindungen warten auf eine Sperre.`);
}

async function neuerSponsor(): Promise<string> {
  return legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`);
}

/** Aktion im Entwurf mit Betrag und Obergrenze, Zeitraum in der Zukunft. */
async function entwurf(sponsor?: string, betragCent = 250): Promise<string> {
  return legeAktionAn(db.sql, {
    sponsorId: sponsor ?? (await neuerSponsor()),
    texte,
    beginn: new Date(Date.now() + 7 * TAG),
    ende: new Date(Date.now() + 35 * TAG),
    betragCent,
    obergrenzeCent: 150_000,
    freischalten: false,
  });
}

/**
 * Freischalten wie bisher. Seit Plan 4a, D2 legt die Vorbereitung vorher eine Freigabe des
 * Sponsors an (und ohne Verein einen Hilfsverein). Gleichzeitigkeitstests bereiten vorher vor
 * und rufen mit vorbereiten = false auf, damit sie dieselbe Sperrfolge prüfen.
 */
async function freischalten(aktion: string, vorbereiten = true) {
  if (vorbereiten) await bereiteFreischaltenVor(db.sql, aktion);
  const [{ e }] = await rufeFreischaltenAuf(db.sql, aktion);
  return e as {
    uebernommen: { aktion_je_verein_id: string; zusage_id: string; ansprechperson_id: string }[];
    start: string[];
  };
}

async function neueVersion(): Promise<void> {
  await db.sql`
    insert into zusagetext (kampagnentyp, version, text)
    select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Neu " + ++nummer}
    from zusagetext where kampagnentyp = 'geld_je_teilnahme'`;
}

interface Verein {
  verein: string;
  person: string;
  sitzung: string;
}

async function verein(): Promise<Verein> {
  const v = await legeVereinAn(db.sql, `SV Freischaltung ${++nummer}`);
  const person = await legeAnsprechpersonAn(db.sql, v);
  return { verein: v, person, sitzung: await sitzungFuer(v, person) };
}

async function sitzungFuer(v: string, person: string): Promise<string> {
  const sitzung = testPruefwert();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzung}, ${person}, ${v}, now() + interval '7 days')`;
  return sitzung;
}

/** Verein mit gültiger Zusage zu einer freigeschalteten Aktion: die Quelle einer Übernahme. */
async function vereinMitQuelle(): Promise<Verein & { quelleAktion: string; quelleAv: string }> {
  const v = await verein();
  const quelleAktion = await entwurf();
  const quelleAv = await legeAktionJeVereinAn(db.sql, quelleAktion, v.verein, true);
  await freischalten(quelleAktion);
  return { ...v, quelleAktion, quelleAv };
}

/** Schließt offene Benachrichtigungen anderer Tests, damit ein Versand nur die eigenen sieht. */
async function schliesseOffeneBenachrichtigungen(): Promise<void> {
  await db.sql`update benachrichtigung set zustand = 'ohne_mail', erledigt_am = clock_timestamp() where zustand = 'offen'`;
}

async function zugesagtAm(av: string): Promise<Date | null> {
  const [z] = await db.sql`select zugesagt_am from aktion_je_verein where id = ${av}`;
  return z.zugesagt_am as Date | null;
}

async function status(aktion: string): Promise<string> {
  const [a] = await db.sql`select status from aktion where id = ${aktion}`;
  return a.status as string;
}

type Roh = Record<string, unknown> & {
  aktion_je_verein_id: string;
  vorgemerkt: boolean;
  teilnahmen: number;
  pruefwert: string | null;
  zusagetext: unknown;
};

async function aktionen(sitzung: string): Promise<Roh[]> {
  const [{ a }] = await imVereinszugang(db.appSql, (tx) => tx`select intern.verein_aktionen(${sitzung}) as a`);
  return a as Roh[];
}

async function zusagen(sitzung: string, av: string, pruefwert: string): Promise<string> {
  const [{ e }] = await imVereinszugang(
    db.appSql,
    (tx) => tx`select intern.zusagen(${sitzung}, ${av}, ${pruefwert}) as e`,
  );
  return e as string;
}

/** Prüfwert, wie ihn eine Seite mit den aktuellen Werten zeigen würde, aus der Datenbank. */
async function aktuellerPruefwert(av: string): Promise<string> {
  const [{ p }] = await db.sql`
    select intern.zusage_pruefwert(t.version, t.pruefsumme, g.betrag_cent, g.obergrenze_cent,
                                   a.beginn, a.ende, a.nachfrist_stunden, s.name) as p
    from aktion_je_verein av
    join aktion a on a.id = av.aktion_id
    join sponsor s on s.id = a.sponsor_id
    join aktion_geld_je_teilnahme g on g.aktion_id = a.id
    cross join lateral (
      select zt.version, zt.pruefsumme from zusagetext zt
      where zt.kampagnentyp = a.kampagnentyp order by zt.version desc limit 1
    ) t
    where av.id = ${av}`;
  return p as string;
}

describe("Freischalten nur über intern.aktion_freischalten", () => {
  it("lehnt das direkte Anlegen und Ändern auf freigeschaltet ab", async () => {
    const sponsor = await neuerSponsor();
    await expect(
      db.sql`
        insert into aktion (sponsor_id, titel, kampagnentyp, beginn, ende, nachfrist_stunden,
          frist_unbestaetigt_tage, pruef_frist_tage, loeschfrist_ohne_werbung_tage, werbe_einwilligung,
          altersabfrage, verlosung, verlosung_an_werbung_gekoppelt, text_datenschutz_id, status)
        values (${sponsor}, 'Direkt', 'geld_je_teilnahme', now(), now() + interval '1 day', 48, 7, 14, 30,
          'kuer', false, false, false, ${texte.datenschutz}, 'freigeschaltet')`,
    ).rejects.toThrow(/nur über intern.aktion_freischalten/);
    const aktion = await entwurf(sponsor);
    await expect(db.sql`update aktion set status = 'freigeschaltet' where id = ${aktion}`).rejects.toThrow(
      /nur über intern.aktion_freischalten/,
    );
    expect(await status(aktion)).toBe("entwurf");
    await freischalten(aktion);
    expect(await status(aktion)).toBe("freigeschaltet");
  });

  it("lässt die Erlaubnis nach dem Aufruf nicht in der Transaktion stehen, auch nicht nach einem Fehler", async () => {
    const a = await entwurf();
    const b = await entwurf();
    await bereiteFreischaltenVor(db.sql, a);
    await expect(
      db.sql.begin(async (tx) => {
        await rufeFreischaltenAuf(tx as never, a);
        await tx`update aktion set status = 'freigeschaltet' where id = ${b}`;
      }),
    ).rejects.toThrow(/nur über intern.aktion_freischalten/);
    expect(await status(a)).toBe("entwurf");

    const ohneGeld = await entwurf();
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${ohneGeld}`;
    await expect(
      db.sql.begin(async (tx) => {
        await tx.savepoint((sp) => rufeFreischaltenAuf(sp as never, ohneGeld)).catch(() => undefined);
        expect((await tx`select current_setting('hometurf.freischaltung', true) as s`)[0].s ?? "").not.toBe("an");
        await tx`update aktion set status = 'freigeschaltet' where id = ${b}`;
      }),
    ).rejects.toThrow(/nur über intern.aktion_freischalten/);
    expect(await status(b)).toBe("entwurf");
  });

  it("meldet unbekannte, schon freigeschaltete und unvollständige Aktionen mit eigenem Code", async () => {
    await expect(freischalten("00000000-0000-4000-8000-000000000000", false)).rejects.toMatchObject({ code: "HTF01" });
    const a = await entwurf();
    await freischalten(a);
    await expect(freischalten(a)).rejects.toMatchObject({ code: "HTF02" });
    const ohneGeld = await entwurf();
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${ohneGeld}`;
    await expect(freischalten(ohneGeld, false)).rejects.toMatchObject({ code: "HTF03" });
    expect(await status(ohneGeld)).toBe("entwurf");
  });

  it("ist für keine Rolle der Anwendung aufrufbar", async () => {
    for (const rolle of ["hometurf_server", "fan_vorgang", "verein_zugang", "anon", "authenticated", "service_role"]) {
      for (const f of [
        "intern.aktion_freischalten(uuid, integer, integer)",
        "intern.uebernahme_quelle(uuid)",
        "intern.zaehlende_teilnahmen(uuid)",
      ]) {
        const [{ darf }] = await db.sql`select has_function_privilege(${rolle}, ${f}, 'execute') as darf`;
        expect(darf, `${rolle} ${f}`).toBe(false);
      }
    }
  });
});

describe("Übernahme der Zusage", () => {
  it("übernimmt eine gültige Zusage mit den Werten der neuen Aktion und zeigt sie vorher als vorgemerkt", async () => {
    const v = await vereinMitQuelle();
    const ziel = await entwurf(undefined, 400);
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    const vorher = (await aktionen(v.sitzung)).find((a) => a.aktion_je_verein_id === av)!;
    expect(vorher.vorgemerkt).toBe(true);
    expect(vorher.pruefwert).toBeNull();
    expect(vorher.zusagetext).toBeNull();

    const e = await freischalten(ziel);
    expect(e.uebernommen).toHaveLength(1);
    expect(e.uebernommen[0]).toMatchObject({ aktion_je_verein_id: av, ansprechperson_id: v.person });
    const [z] = await db.sql`
      select z.*, g.betrag_cent, q.aktion_je_verein_id as quelle_av, av.zugesagt_am
      from zusage z
      join zusage_geld_je_teilnahme g on g.zusage_id = z.id
      join zusage q on q.id = z.quelle_zusage_id
      join aktion_je_verein av on av.id = z.aktion_je_verein_id
      where z.id = ${e.uebernommen[0].zusage_id}`;
    expect(z.art).toBe("uebernommen");
    expect(z.quelle_av).toBe(v.quelleAv);
    expect(z.betrag_cent).toBe(400);
    expect(z.zugesagt_am).toEqual(z.zeitpunkt);
    expect(z.pruefwert).toBe(await aktuellerPruefwert(av));
    const nachher = (await aktionen(v.sitzung)).find((a) => a.aktion_je_verein_id === av)!;
    expect(nachher.vorgemerkt).toBe(false);
    expect(nachher.zugesagt_am).not.toBeNull();
  });

  it("lässt eine eigene Zusage stehen und legt keine zweite an", async () => {
    const v = await vereinMitQuelle();
    const ziel = await entwurf();
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, true);
    const vorher = await zugesagtAm(av);
    expect((await aktionen(v.sitzung)).find((a) => a.aktion_je_verein_id === av)!.vorgemerkt).toBe(false);
    expect((await freischalten(ziel)).uebernommen).toEqual([]);
    const zusagenZeilen = await db.sql`select art from zusage where aktion_je_verein_id = ${av}`;
    expect(zusagenZeilen.map((z) => z.art)).toEqual(["erteilt"]);
    expect(await zugesagtAm(av)).toEqual(vorher);
  });

  it("übernimmt keine Zusage zu einer Aktion im Entwurf und keine zurückgesetzte", async () => {
    // Zusage zu einer Aktion im Entwurf.
    const v = await verein();
    const andere = await entwurf();
    await legeAktionJeVereinAn(db.sql, andere, v.verein, true);
    const ziel = await entwurf();
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    expect((await aktionen(v.sitzung)).find((a) => a.aktion_je_verein_id === av)!.vorgemerkt).toBe(false);
    expect((await freischalten(ziel)).uebernommen).toEqual([]);
    expect(await zugesagtAm(av)).toBeNull();

    // Zurückgesetzte Zusage: Die Aktion wird danach freigeschaltet, die Zusage gilt nicht mehr.
    const w = await verein();
    const quelle = await entwurf();
    const quelleAv = await legeAktionJeVereinAn(db.sql, quelle, w.verein, true);
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = 260 where aktion_id = ${quelle}`;
    expect(await zugesagtAm(quelleAv)).toBeNull();
    expect((await freischalten(quelle)).uebernommen).toEqual([]);
    const ziel2 = await entwurf();
    const av2 = await legeAktionJeVereinAn(db.sql, ziel2, w.verein, false);
    expect((await freischalten(ziel2)).uebernommen).toEqual([]);
    expect(await zugesagtAm(av2)).toBeNull();
  });

  it("übernimmt nur bei derselben Version des Zusagetextes", async () => {
    const v = await vereinMitQuelle();
    await neueVersion();
    const ziel = await entwurf();
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    const vorher = (await aktionen(v.sitzung)).find((a) => a.aktion_je_verein_id === av)!;
    expect(vorher.vorgemerkt).toBe(false);
    expect(vorher.pruefwert).toMatch(/^[0-9a-f]{64}$/);
    expect((await freischalten(ziel)).uebernommen).toEqual([]);
    expect(await zugesagtAm(av)).toBeNull();
    // Der Verein sagt selbst zu, mit dem neuen Text.
    expect(await zusagen(v.sitzung, av, await aktuellerPruefwert(av))).toBe("zugesagt");
  });

  it("übernimmt keine Zusage eines anderen Vereins", async () => {
    const fremd = await vereinMitQuelle();
    const v = await verein();
    const ziel = await entwurf();
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    await legeAktionJeVereinAn(db.sql, ziel, fremd.verein, false);
    const e = await freischalten(ziel);
    expect(e.uebernommen.map((u) => u.aktion_je_verein_id)).not.toContain(av);
    expect(e.uebernommen).toHaveLength(1);
    expect(await zugesagtAm(av)).toBeNull();
  });

  it("übernimmt ohne aktive Ansprechperson nicht; nach einer neuen Person sagt der Verein selbst zu", async () => {
    const v = await vereinMitQuelle();
    await db.sql`select intern.ansprechperson_beenden(${v.person}, false)`;
    const ziel = await entwurf();
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    expect((await freischalten(ziel)).uebernommen).toEqual([]);
    expect(await zugesagtAm(av)).toBeNull();
    const neu = await legeAnsprechpersonAn(db.sql, v.verein);
    const sitzung = await sitzungFuer(v.verein, neu);
    const eigene = (await aktionen(sitzung)).find((a) => a.aktion_je_verein_id === av)!;
    expect(eigene.pruefwert).toMatch(/^[0-9a-f]{64}$/);
    expect(await zusagen(sitzung, av, eigene.pruefwert!)).toBe("zugesagt");
  });

  it("legt je Übernahme eine Benachrichtigung uebernommen an, die Mail nennt die endgültigen Werte", async () => {
    const v = await vereinMitQuelle();
    const ziel = await entwurf(undefined, 375);
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    const [p] = await db.sql`select email from ansprechperson where id = ${v.person}`;
    await schliesseOffeneBenachrichtigungen();
    await bereiteFreischaltenVor(db.sql, ziel);
    const f = await freischalteAktion(db.sql, ziel);
    expect(f).toEqual({ aktionId: ziel, uebernommen: [av], start: [] });
    const arten = await db.sql`select art from benachrichtigung where aktion_je_verein_id = ${av} and zustand = 'offen'`;
    expect(arten.map((x) => x.art)).toEqual(["uebernommen"]);
    const mails: Mail[] = [];
    expect(await benachrichtigungenVersendenLokal(db.sql, BASIS, async (m) => void mails.push(m))).toEqual({
      versendet: 1,
      gescheitert: 0,
    });
    expect(mails).toHaveLength(1);
    const [mail] = mails;
    expect(mail.an).toBe(p.email);
    expect(mail.text.startsWith("ENTWURF, nicht rechtsgeprüft.")).toBe(true);
    expect(mail.text).toContain("3,75 €");
    expect(mail.text).toContain("1.500,00 €");
    expect(mail.text).toMatch(/Mail an Hometurf/);
    expect(mail.text).toContain(`${BASIS}/verein/anmelden`);
    expect(JSON.stringify(f)).not.toContain(p.email);
    await expect(freischalteAktion(db.sql, "keine-uuid")).rejects.toThrow(/UUID/);
  });
});

describe("Freischaltung gleichzeitig mit anderen Abläufen", () => {
  /** Hält die Zeile der Aktion, startet zuerst die Freischaltung, dann den zweiten Ablauf. */
  async function mittenInDerFreischaltung(aktion: string, zweiter: () => Promise<unknown>) {
    await bereiteFreischaltenVor(db.sql, aktion);
    let f: Promise<unknown> | undefined;
    let z: Promise<unknown> | undefined;
    await db.sql.begin(async (tx) => {
      await tx`select 1 from aktion where id = ${aktion} for update`;
      f = Promise.resolve(freischalten(aktion, false));
      await warteAufSperren(1);
      let fertig = false;
      z = Promise.resolve(zweiter()).finally(() => {
        fertig = true;
      });
      await warteAufSperren(2, () => fertig);
    });
    return Promise.allSettled([f!, z!]);
  }

  it("verklemmt nicht mit einer Zusage zur selben Aktion; je Fassung entsteht genau eine Zusage", async () => {
    const v = await vereinMitQuelle();
    const ziel = await entwurf();
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    const pruefwert = await aktuellerPruefwert(av);
    const [f, z] = await mittenInDerFreischaltung(ziel, () => zusagen(v.sitzung, av, pruefwert));
    expect(f).toMatchObject({ status: "fulfilled" });
    expect(z).toMatchObject({ status: "fulfilled" });
    expect(["zugesagt", "schon_zugesagt"]).toContain((z as PromiseFulfilledResult<string>).value);
    const [{ n }] = await db.sql`select count(*)::int as n from zusage where aktion_je_verein_id = ${av}`;
    expect(n).toBe(1);
    expect(await zugesagtAm(av)).not.toBeNull();
  });

  it("verklemmt nicht mit einer Änderung von Betrag oder Sponsorname; die Änderung wird danach abgelehnt", async () => {
    const aenderungen: Record<string, (aktion: string, sponsor: string) => Promise<unknown>> = {
      Betrag: (aktion) =>
        db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktion}`,
      Sponsorname: (_, sponsor) => db.sql`update sponsor set name = name || ' neu' where id = ${sponsor}`,
    };
    for (const [name, aendern] of Object.entries(aenderungen)) {
      const sponsor = await neuerSponsor();
      const ziel = await entwurf(sponsor);
      const [f, z] = await mittenInDerFreischaltung(ziel, () => aendern(ziel, sponsor));
      expect(f, name).toMatchObject({ status: "fulfilled" });
      expect(z, name).toMatchObject({ status: "rejected" });
      expect(String((z as PromiseRejectedResult).reason), name).toMatch(/freigeschaltet/);
      expect(await status(ziel)).toBe("freigeschaltet");
    }
  });

  it("wartet auf eine neue Version des Zusagetextes und übernimmt danach nicht", async () => {
    const v = await vereinMitQuelle();
    const ziel = await entwurf();
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    await bereiteFreischaltenVor(db.sql, ziel);
    let f: Promise<unknown> | undefined;
    await db.sql.begin(async (tx) => {
      await tx`
        insert into zusagetext (kampagnentyp, version, text)
        select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Mitte " + ++nummer}
        from zusagetext where kampagnentyp = 'geld_je_teilnahme'`;
      f = Promise.resolve(freischalten(ziel, false));
      await warteAufSperren(1);
    });
    await expect(f!).resolves.toMatchObject({ uebernommen: [] });
    expect(await zugesagtAm(av)).toBeNull();
  });

  it("übernimmt nicht zur alten Version, wenn eine neue Version gerade eingespielt wird", async () => {
    // Die neue Version ist eingefügt, aber noch nicht gespeichert. Erst danach entsteht die
    // Aktion; der Trigger der Version hat sie also nicht gesehen. Die Freischaltung muss warten.
    const v = await vereinMitQuelle();
    let f: Promise<Awaited<ReturnType<typeof freischalten>>> | undefined;
    let av = "";
    await db.sql.begin(async (tx) => {
      await tx`
        insert into zusagetext (kampagnentyp, version, text)
        select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Offen " + ++nummer}
        from zusagetext where kampagnentyp = 'geld_je_teilnahme'`;
      const ziel = await entwurf();
      av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
      await bereiteFreischaltenVor(db.sql, ziel);
      f = Promise.resolve(freischalten(ziel, false));
      await warteAufSperren(1);
    });
    await expect(f!).resolves.toMatchObject({ uebernommen: [] });
    expect(await zugesagtAm(av)).toBeNull();
  });

  it("nimmt bei gleichzeitigem Ersetzen die neue Ansprechperson", async () => {
    const v = await vereinMitQuelle();
    const ziel = await entwurf();
    await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    await bereiteFreischaltenVor(db.sql, ziel);
    let f: Promise<Awaited<ReturnType<typeof freischalten>>> | undefined;
    let neu = "";
    await db.sql.begin(async (tx) => {
      const [{ id }] = await tx`
        select intern.ansprechperson_ersetzen(${v.person}, 'Max', 'Beispiel', ${`neu-${++nummer}@beispiel.invalid`}, false) as id`;
      neu = id;
      f = Promise.resolve(freischalten(ziel, false));
      await warteAufSperren(1);
    });
    const e = await f!;
    expect(e.uebernommen).toHaveLength(1);
    expect(e.uebernommen[0].ansprechperson_id).toBe(neu);
  });
});

describe("Freischalten nur mit gültiger Freigabe (Plan 4a, Abschnitte 5 und 6)", () => {
  async function code(p: Promise<unknown>): Promise<string> {
    try {
      await p;
    } catch (fehler) {
      return String((fehler as { code?: unknown }).code);
    }
    return "kein Fehler";
  }

  async function mitVerein(aktion: string, zugesagt = false): Promise<string> {
    return legeAktionJeVereinAn(db.sql, aktion, await legeVereinAn(db.sql, `SV Bedingung ${++nummer}`), zugesagt);
  }

  async function beendet(): Promise<string> {
    return legeAktionAn(db.sql, {
      sponsorId: await neuerSponsor(),
      texte,
      beginn: new Date(Date.now() - 35 * TAG),
      ende: new Date(Date.now() - 7 * TAG),
      freischalten: false,
    });
  }

  async function betreiberId(): Promise<string> {
    const [{ id }] = await db.sql`
      insert into betreiber (mail, totp_schluessel, eingerichtet_am)
      values (${`betrieb-${++nummer}@beispiel.invalid`}, 'v1.erfunden', now()) returning id`;
    return id;
  }

  it("lehnt nach dem Ende ab, auch mit Verein und Freigabe", async () => {
    const a = await beendet();
    await mitVerein(a);
    await bereiteFreischaltenVor(db.sql, a);
    expect(await code(freischalten(a, false))).toBe("HTF16");
    expect(await status(a)).toBe("entwurf");
  });

  it("lehnt ohne Verein ab, auch wenn der einzige Verein im Entwurf zurückgezogen ist", async () => {
    const a = await entwurf();
    expect(await code(freischalten(a, false))).toBe("HTF24");
    const av = await mitVerein(a);
    await db.sql`
      insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
      values (${av}, false, 'sonstiges', ${await betreiberId()})`;
    expect(await code(freischalten(a, false))).toBe("HTF24");
  });

  it("lehnt mit mehr Vereinen als der Höchstzahl ab", async () => {
    const a = await entwurf();
    await db.sql`update aktion set hoechstzahl_vereine = 1 where id = ${a}`;
    await mitVerein(a);
    await mitVerein(a);
    await bereiteFreischaltenVor(db.sql, a);
    expect(await code(freischalten(a, false))).toBe("HTF17");
  });

  it("lehnt ohne, mit veralteter und mit Freigabe einer anderen Fassung ab", async () => {
    const a = await entwurf();
    await mitVerein(a);
    expect(await code(freischalten(a, false))).toBe("HTF25");
    // Veraltet: Der Titel ändert sich nach der Freigabe.
    await bereiteFreischaltenVor(db.sql, a);
    await db.sql`update aktion set titel = titel || ' neu' where id = ${a}`;
    expect(await code(freischalten(a, false))).toBe("HTF25");
    // Veraltet: eine neue Vorlage nach der Freigabe.
    await bereiteFreischaltenVor(db.sql, a);
    await db.sql`
      insert into vorlage (kampagnentyp, kanal, tonlage, version, rahmentext)
      select kampagnentyp, kanal, tonlage, version + 1, rahmentext from vorlage
      where kanal = 'aushang' and tonlage = 'locker' order by version desc limit 1`;
    expect(await code(freischalten(a, false))).toBe("HTF25");
    // Andere Fassung: Die Freigabe passt nur zu den Fassungen, mit denen sie gegeben wurde.
    await bereiteFreischaltenVor(db.sql, a);
    expect(
      await code(db.sql`select intern.aktion_freischalten(${a}, ${AKTIONSSEITE_FASSUNG + 1}, ${MATERIAL_FASSUNG})`),
    ).toBe("HTF25");
    expect(await status(a)).toBe("entwurf");
    await freischalten(a, false);
    expect(await status(a)).toBe("freigeschaltet");
  });

  it("prüft in der festen Reihenfolge: die erste nicht erfüllte Voraussetzung bestimmt den Code", async () => {
    // Beendet und ohne Geld: Ende kommt vor Geld.
    const a = await beendet();
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${a}`;
    expect(await code(freischalten(a, false))).toBe("HTF16");
    // Ohne Geld und ohne Verein: Geld kommt vor Verein.
    const b = await entwurf();
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${b}`;
    expect(await code(freischalten(b, false))).toBe("HTF03");
    // Ohne Verein und ohne Freigabe: Verein kommt vor Freigabe.
    expect(await code(freischalten(await entwurf(), false))).toBe("HTF24");
    // Über der Höchstzahl und ohne Freigabe: Höchstzahl kommt vor Freigabe.
    const c = await entwurf();
    await db.sql`update aktion set hoechstzahl_vereine = 1 where id = ${c}`;
    await mitVerein(c);
    await mitVerein(c);
    expect(await code(freischalten(c, false))).toBe("HTF17");
    // Schon freigeschaltet und beendet: Entwurf kommt vor Ende.
    const d = await beendet();
    await freischaltenFuerTests(db.sql, d);
    expect(await code(freischalten(d, false))).toBe("HTF02");
  });

  it("speichert die jüngste passende Freigabe und widerruft offene Anfragen", async () => {
    const a = await entwurf();
    await mitVerein(a);
    const aeltere = await bereiteFreischaltenVor(db.sql, a);
    const juengere = await bereiteFreischaltenVor(db.sql, a);
    await db.sql`
      insert into sponsor_freigabe_anfrage (aktion_id, name, mail, pruefwert, gueltig_bis, hinweis_version)
      values (${a}, 'Erika Beispiel', 'erika@sponsor.invalid', ${testPruefwert()}, now() + interval '1 day', 1)`;
    const e = await freischalten(a, false);
    expect(e).not.toHaveProperty("mails");
    const [x] = await db.sql`select sponsor_freigabe_id from aktion where id = ${a}`;
    expect(x.sponsor_freigabe_id).toBe(juengere);
    expect(x.sponsor_freigabe_id).not.toBe(aeltere);
    const offen = await db.sql`
      select name, mail, widerrufen_am from sponsor_freigabe_anfrage
      where aktion_id = ${a} and verbraucht_am is null`;
    expect(offen).toHaveLength(1);
    expect(offen[0]).toMatchObject({ name: null, mail: null });
    expect(offen[0].widerrufen_am).not.toBeNull();
  });

  it("legt Benachrichtigungen an: start je Verein mit Zusage, uebernommen je Übernahme, keine sonst", async () => {
    const q = await vereinMitQuelle();
    const a = await entwurf();
    const mitZusage = await mitVerein(a, true);
    const ohneZusage = await mitVerein(a);
    const zurueck = await mitVerein(a, true);
    await db.sql`
      insert into zusage_rueckzug (aktion_je_verein_id, nach_freischaltung, grund, betreiber_id)
      values (${zurueck}, false, 'sonstiges', ${await betreiberId()})`;
    const uebernommen = await legeAktionJeVereinAn(db.sql, a, q.verein, false);
    const e = await freischalten(a);
    // Nur Kennungen, keine Mail-Daten.
    expect(Object.keys(e).sort()).toEqual(["sponsor_freigabe_id", "start", "uebernommen"]);
    expect(e.start).toEqual([mitZusage]);
    expect(e.uebernommen.map((u) => u.aktion_je_verein_id)).toEqual([uebernommen]);
    const zeilen = await db.sql`
      select aktion_je_verein_id as av, art from benachrichtigung
      where aktion_je_verein_id in (${mitZusage}, ${ohneZusage}, ${zurueck}, ${uebernommen})
      order by art`;
    expect(zeilen.map((z) => [z.av, z.art])).toEqual([
      [mitZusage, "start"],
      [uebernommen, "uebernommen"],
    ]);
  });

  it("gleichzeitig mit einer neuen Vorlage: ohne Deadlock, die noch nicht gespeicherte zählt nicht", async () => {
    const a = await entwurf();
    await mitVerein(a);
    await bereiteFreischaltenVor(db.sql, a);
    await db.sql.begin(async (tx) => {
      await tx`
        insert into vorlage (kampagnentyp, kanal, tonlage, version, rahmentext)
        select kampagnentyp, kanal, tonlage, version + 1, rahmentext || ' neu' from vorlage
        where kanal = 'whatsapp' and tonlage = 'sachlich' order by version desc limit 1`;
      await freischalten(a, false);
    });
    expect(await status(a)).toBe("freigeschaltet");
  });

  it("der Weg des Testhelfers für beendete Aktionen ist für keine Rolle der Anwendung gangbar", async () => {
    const a = await beendet();
    await mitVerein(a);
    const freigabe = await bereiteFreischaltenVor(db.sql, a);
    for (const rolle of ["hometurf_server", "fan_vorgang", "verein_zugang", "betreiber_zugang", "sponsor_zugang", "fristen_zugang"]) {
      const c = await code(
        db.sql.begin(async (tx) => {
          await tx.unsafe(`set local role ${rolle}`);
          await tx`select set_config('hometurf.freischaltung', 'an', true)`;
          await tx`update aktion set status = 'freigeschaltet', sponsor_freigabe_id = ${freigabe} where id = ${a}`;
        }),
      );
      expect(c, rolle).toBe("42501");
    }
    expect(await status(a)).toBe("entwurf");
  });
});

describe("Stand in Zahlen im Bereich des Vereins", () => {
  it("zählt wie der Geldzähler und zeigt nur erlaubte Felder ohne Fan-Daten", async () => {
    const v = await verein();
    const aktion = await legeAktionAn(db.sql, { sponsorId: await neuerSponsor(), texte, freischalten: false });
    const av = await legeAktionJeVereinAn(db.sql, aktion, v.verein, true);
    await freischalten(aktion);
    const fans: string[] = [];
    for (let i = 0; i < 3; i++) {
      const fan = await legeFanAn(db.sql, v.verein);
      fans.push(fan);
      await legeTeilnahmeAn(db.sql, av, fan, i < 2);
    }
    const [eigene] = (await aktionen(v.sitzung)).filter((a) => a.aktion_je_verein_id === av);
    const [{ n }] = await imVereinsvorgang(db.appSql, v.verein, (tx) => tx`select intern.geldzaehler(${av}) as n`);
    expect(eigene.teilnahmen).toBe(2);
    expect(eigene.teilnahmen).toBe(n);
    expect(Object.keys(eigene).sort()).toEqual(
      [
        "aktion_je_verein_id",
        "kennung",
        "titel",
        "sponsor",
        "status",
        "beginn",
        "ende",
        "nachfrist_stunden",
        "betrag_cent",
        "obergrenze_cent",
        "jetzt",
        "zugesagt_am",
        "fruehere_zusage",
        "vorgemerkt",
        "zurueckgezogen",
        "teilnahmen",
        // Seit Plan 4b (C2): nach dem Stichtag die Abrechnung, sonst null.
        "abrechnung",
        "zusagetext",
        "pruefwert",
      ].sort(),
    );
    const roh = JSON.stringify(eigene);
    const fanZeilen = await db.sql`select id, email from fan where id = any(${fans})`;
    for (const f of fanZeilen) {
      expect(roh).not.toContain(f.id);
      expect(roh).not.toContain(f.email);
    }
    expect(roh).not.toContain("@");
  });
});

describe("Skript aktion:freischalten", () => {
  const SKRIPT = fileURLToPath(new URL("../../../scripts/aktion-freischalten.ts", import.meta.url));
  const umgebung = { TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? STANDARD_ADMIN_URL, APP_BASIS_URL: BASIS };

  function starte(env: Record<string, string>, argumente: string[], cwd?: string) {
    return spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", SKRIPT, ...argumente], {
      env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...env },
      encoding: "utf8",
      timeout: 20_000,
      cwd,
    });
  }

  it("bricht in Produktion und bei fremdem Host ab, bevor es verbindet", () => {
    const produktion = starte({ ...umgebung, APP_UMGEBUNG: "produktion" }, ["--aktion", "x"]);
    expect(produktion.status).not.toBe(0);
    expect(produktion.stderr).toMatch(/produktion/);
    const fremd = starte(
      { ...umgebung, TEST_DATABASE_URL: "postgres://postgres:geheim@db.beispiel.supabase.co:5432/postgres" },
      ["--aktion", "x"],
    );
    expect(fremd.status).not.toBe(0);
    expect(fremd.stderr).toMatch(/nicht erlaubt/);
    expect(fremd.stderr).not.toContain("geheim");
  });

  it("schaltet frei, legt die Mail nur als Datei ab und nennt keine Personendaten", async () => {
    const v = await vereinMitQuelle();
    const ziel = await entwurf();
    const av = await legeAktionJeVereinAn(db.sql, ziel, v.verein, false);
    const [p] = await db.sql`select email from ansprechperson where id = ${v.person}`;
    // Ein weiterer Verein mit eigener Zusage bekommt eine Start-Mail.
    const w = await verein();
    const avStart = await legeAktionJeVereinAn(db.sql, ziel, w.verein, true);
    const [q] = await db.sql`select email from ansprechperson where id = ${w.person}`;
    await schliesseOffeneBenachrichtigungen();
    await bereiteFreischaltenVor(db.sql, ziel);
    const ordner = mkdtempSync(join(tmpdir(), "aktion-freischalten-"));
    try {
      const lauf = starte(umgebung, ["--datenbank", db.name, "--aktion", ziel], ordner);
      expect(lauf.stderr).toBe("");
      expect(lauf.status).toBe(0);
      expect(lauf.stdout).toContain(ziel);
      expect(lauf.stdout).toContain(av);
      expect(lauf.stdout).not.toContain(p.email);
      expect(lauf.stdout).not.toContain(q.email);
      // Je Übernahme genau eine Mail "uebernommen", je weiterer Zusage eine Mail "start".
      const mails = readdirSync(join(ordner, ".mails")).map((d) => JSON.parse(readFileSync(join(ordner, ".mails", d), "utf8")));
      expect(mails.map((m) => m.an).sort()).toEqual([p.email, q.email].sort());
      expect(mails.find((m) => m.an === p.email).text).toMatch(/Mail an Hometurf/);
      expect(mails.find((m) => m.an === q.email).text).not.toMatch(/Mail an Hometurf/);
      const offen = await db.sql`
        select count(*)::int as n from benachrichtigung where aktion_je_verein_id in (${av}, ${avStart}) and zustand = 'offen'`;
      expect(offen[0].n).toBe(0);
      expect(await status(ziel)).toBe("freigeschaltet");

      const nochmal = starte(umgebung, ["--datenbank", db.name, "--aktion", ziel], ordner);
      expect(nochmal.status).not.toBe(0);
      expect(nochmal.stderr).toMatch(/schon freigeschaltet/);
    } finally {
      rmSync(ordner, { recursive: true, force: true });
    }
  });
});
