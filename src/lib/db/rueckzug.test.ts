import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { betreiberSitzungPruefwert } from "@/lib/betrieb/zugang";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel } from "@/lib/sicherheit/schluessel";
import {
  type AktionsEinstellungen,
  bereiteFreischaltenVor,
  freischaltenFuerTests,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  rufeFreischaltenAuf,
  testPruefwert,
  type Texte,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imBetreiberzugang, imVereinsvorgang, imVereinszugang, imVorgang } from "./vereinsvorgang";

// Rückzug einer Zusage (Plan 4a, Abschnitt 7 und Zeile E). Erfundene Daten (Regel 2).

const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const TAG = 24 * 3600 * 1000;

let db: Testdatenbank;
let texte: Texte;
let sponsor: string;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  texte = await legeTexteAn(db.sql);
  sponsor = await legeSponsorAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;

function warte(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Wartet, bis mindestens `anzahl` Verbindungen dieser Testdatenbank auf eine Sperre warten. */
async function warteAufSperren(anzahl: number): Promise<void> {
  for (let i = 0; i < 150; i++) {
    const [{ n }] = await db.sql`
      select count(*)::int as n from pg_stat_activity
      where datname = ${db.name} and wait_event_type = 'Lock'`;
    if (n >= anzahl) return;
    await warte(20);
  }
  throw new Error(`Weniger als ${anzahl} Verbindungen warten auf eine Sperre.`);
}

// ---- Beteiligte ----

async function betreiber() {
  const mail = `betrieb-${++nummer}@beispiel.invalid`;
  const [{ id }] = await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())
    returning id`;
  const token = neuesToken();
  await db.sql`
    insert into betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (${betreiberSitzungPruefwert(BS, token)}, ${id}, 'sitzung', now() + interval '1 hour')`;
  return { id: id as string, pw: betreiberSitzungPruefwert(BS, token), adressen: [mail] };
}
type Betreiber = Awaited<ReturnType<typeof betreiber>>;

async function zurueckziehen(b: Betreiber, av: string, grund = "wunsch_des_vereins") {
  const [{ x }] = await imBetreiberzugang(
    db.appSql,
    (tx) => tx`select intern.betreiber_rueckzug(${b.pw}, ${b.adressen}, ${av}, ${grund}) as x`,
  );
  return x as { aktion_je_verein_id: string; verein_id: string } | null;
}

interface Verein {
  verein: string;
  person: string;
  sitzung: string;
}

async function verein(): Promise<Verein> {
  const v = await legeVereinAn(db.sql, `SV Rückzug ${++nummer}`);
  const person = await legeAnsprechpersonAn(db.sql, v);
  const sitzung = testPruefwert();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzung}, ${person}, ${v}, now() + interval '7 days')`;
  return { verein: v, person, sitzung };
}

/** Laufende, freigeschaltete Aktion. */
async function aktion(e: Partial<AktionsEinstellungen> = {}): Promise<string> {
  return legeAktionAn(db.sql, { sponsorId: sponsor, texte, ...e });
}

/** Aktion im Entwurf mit Zeitraum in der Zukunft. */
async function entwurf(): Promise<string> {
  return aktion({ beginn: new Date(Date.now() + 7 * TAG), ende: new Date(Date.now() + 35 * TAG), freischalten: false });
}

async function teilnahmeAn(aktionId: string, zugesagt = true) {
  const v = await verein();
  const av = await legeAktionJeVereinAn(db.sql, aktionId, v.verein, zugesagt);
  return { ...v, av };
}

// ---- Fan ----

async function anmelden(av: string, vereinId: string, email = `fan-${++nummer}@beispiel.invalid`) {
  const link = testPruefwert();
  const [{ e }] = await imVereinsvorgang(db.appSql, vereinId, (tx) => tx`
    select intern.anmelden(
      ${av}, 'Erika', 'Beispiel', ${email}, ${email}, false, null,
      'beispiel.invalid', false, ${testPruefwert()},
      ${link}, ${testPruefwert()}, ${testPruefwert()}, ${testPruefwert()}
    ) as e`);
  return { ergebnis: e as string, link, email };
}

async function bestaetigen(link: string, adresse: string, vereinId: string): Promise<string> {
  const [{ e }] = await imVereinsvorgang(db.appSql, vereinId, (tx) => tx`
    select intern.bestaetigen(${link}, ${adresse}) as e`);
  return e as string;
}

async function zaehler(av: string): Promise<number> {
  const [{ n }] = await db.sql`select intern.zaehlende_teilnahmen(${av}) as n`;
  return n as number;
}

async function aktionsseite(av: string) {
  const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${av}`;
  const [z] = await imVorgang(db.appSql, (tx) => tx`select * from intern.aktionsseite(${kennung})`);
  return z;
}

// ---- Verein ----

async function vereinRuft<T>(sql: (tx: Parameters<Parameters<typeof imVereinszugang>[1]>[0]) => Promise<T>) {
  return imVereinszugang(db.appSql, sql);
}

async function zusagen(v: Verein & { av: string }): Promise<string> {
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
    where av.id = ${v.av}`;
  const [{ e }] = await vereinRuft((tx) => tx`select intern.zusagen(${v.sitzung}, ${v.av}, ${p}) as e`);
  return e as string;
}

async function textFreigeben(v: Verein & { av: string }): Promise<string> {
  const [vo] = await db.sql`
    select vo.id, (select max(k.version) from werbekennzeichnung k where k.kanal = vo.kanal) as k
    from vorlage vo
    where vo.version = (select max(x.version) from vorlage x
                        where x.kampagnentyp = vo.kampagnentyp and x.kanal = vo.kanal and x.tonlage = vo.tonlage)
    order by vo.kanal, vo.tonlage limit 1`;
  const [{ e }] = await vereinRuft(
    (tx) => tx`select intern.verein_text_freigeben(${v.sitzung}, ${v.av}, ${vo.id}, ${vo.k}) as e`,
  );
  return e as string;
}

async function kiReservieren(v: Verein & { av: string }) {
  const [{ e }] = await vereinRuft(
    (tx) => tx`select intern.verein_ki_reservieren(${v.sitzung}, ${v.av}, 'whatsapp', 'locker') as e`,
  );
  return e as { ergebnis: string; aufruf?: string };
}

async function kiAbschliessen(v: Verein, aufruf: string): Promise<string> {
  const [{ e }] = await vereinRuft(
    (tx) => tx`select intern.verein_ki_abschliessen(${v.sitzung}, ${aufruf}, 'ok', 'Macht mit!', 'erfunden') as e`,
  );
  return e as string;
}

async function material(v: Verein & { av: string }) {
  const [{ m }] = await vereinRuft((tx) => tx`select intern.verein_material(${v.sitzung}, ${v.av}) as m`);
  return m as Record<string, unknown>;
}

async function aktionenDesVereins(v: Verein) {
  const [{ a }] = await vereinRuft((tx) => tx`select intern.verein_aktionen(${v.sitzung}) as a`);
  return a as Record<string, unknown>[];
}

// ---- Tests ----

describe("Rückzug eintragen", () => {
  it("trägt den Rückzug mit Grund aus der festen Liste und Protokolleintrag ein", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    expect(await zurueckziehen(b, v.av, "verein_nicht_erreichbar")).toEqual({ aktion_je_verein_id: v.av, verein_id: v.verein });
    const [r] = await db.sql`select grund, nach_freischaltung, betreiber_id from zusage_rueckzug where aktion_je_verein_id = ${v.av}`;
    expect(r).toEqual({ grund: "verein_nicht_erreichbar", nach_freischaltung: true, betreiber_id: b.id });
    const p = await db.sql`
      select objekte from betreiber_protokoll where betreiber_id = ${b.id} and handlung = 'zusage_zurueckgezogen'`;
    expect(p.map((x) => x.objekte)).toEqual([[v.verein, v.av]]);
    // Die Zusage bleibt als Nachweis stehen.
    const [{ zugesagt_am }] = await db.sql`select zugesagt_am from aktion_je_verein where id = ${v.av}`;
    expect(zugesagt_am).not.toBeNull();
  });

  it("geht auch im Entwurf, dann mit nach_freischaltung = false", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await entwurf());
    await zurueckziehen(b, v.av, "sonstiges");
    const [r] = await db.sql`select nach_freischaltung from zusage_rueckzug where aktion_je_verein_id = ${v.av}`;
    expect(r.nach_freischaltung).toBe(false);
  });

  it("lehnt Grund außerhalb der Liste, zweiten Rückzug, Rückzug nach Ende plus Nachfrist und Unbekanntes ab", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    await expect(zurueckziehen(b, v.av, "weil halt")).rejects.toMatchObject({ code: "23514" });
    await zurueckziehen(b, v.av);
    await expect(zurueckziehen(b, v.av)).rejects.toMatchObject({ code: "HTF12" });
    const spaet = await teilnahmeAn(
      await aktion({ beginn: new Date(Date.now() - 10 * TAG), ende: new Date(Date.now() - 3 * TAG), nachfristStunden: 24 }),
    );
    await expect(zurueckziehen(b, spaet.av)).rejects.toMatchObject({ code: "HTF13" });
    await expect(zurueckziehen(b, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "HTF11" });
    const [{ n }] = await db.sql`select count(*)::int as n from zusage_rueckzug where aktion_je_verein_id = ${spaet.av}`;
    expect(n).toBe(0);
  });

  it("geht während der Nachfrist noch", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(
      await aktion({ beginn: new Date(Date.now() - 10 * TAG), ende: new Date(Date.now() - 3600_000), nachfristStunden: 24 }),
    );
    expect(await zurueckziehen(b, v.av)).not.toBeNull();
  });

  it("gibt ohne gültige Sitzung null zurück und schreibt nichts", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    expect(await zurueckziehen({ ...b, pw: testPruefwert() }, v.av)).toBeNull();
    expect(await zurueckziehen({ ...b, adressen: ["andere@beispiel.invalid"] }, v.av)).toBeNull();
    const [{ n }] = await db.sql`select count(*)::int as n from zusage_rueckzug where aktion_je_verein_id = ${v.av}`;
    expect(n).toBe(0);
  });

  it("ohne Protokolleintrag kein Rückzug", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    await db.sql.unsafe(`
      create function public.protokoll_verweigern() returns trigger language plpgsql as
        $$ begin raise exception 'kein Eintrag' using errcode = 'HTF99'; end $$;
      create trigger protokoll_verweigern before insert on public.betreiber_protokoll
        for each row execute function public.protokoll_verweigern();`);
    try {
      await expect(zurueckziehen(b, v.av)).rejects.toMatchObject({ code: "HTF99" });
    } finally {
      await db.sql.unsafe(`
        drop trigger protokoll_verweigern on public.betreiber_protokoll;
        drop function public.protokoll_verweigern();`);
    }
    const [{ n }] = await db.sql`select count(*)::int as n from zusage_rueckzug where aktion_je_verein_id = ${v.av}`;
    expect(n).toBe(0);
  });

  it("ist nur anzufügen: kein Ändern, Löschen oder Leeren", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    await zurueckziehen(b, v.av);
    await expect(db.sql`update zusage_rueckzug set grund = 'sonstiges' where aktion_je_verein_id = ${v.av}`).rejects.toMatchObject({
      code: "23001",
    });
    await expect(db.sql`delete from zusage_rueckzug where aktion_je_verein_id = ${v.av}`).rejects.toMatchObject({ code: "23001" });
    await expect(db.sql`truncate zusage_rueckzug`).rejects.toMatchObject({ code: "23001" });
  });
});

describe("Wirkung für Fans", () => {
  it("lehnt eine Anmeldung nach dem Rückzug ab, die Aktionsseite zeigt „zurückgezogen“", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    expect((await aktionsseite(v.av)).zurueckgezogen).toBe(false);
    await zurueckziehen(b, v.av);
    expect((await anmelden(v.av, v.verein)).ergebnis).toBe("nicht_offen");
    expect((await aktionsseite(v.av)).zurueckgezogen).toBe(true);
    const [{ n }] = await db.sql`select count(*)::int as n from teilnahme where aktion_je_verein_id = ${v.av}`;
    expect(n).toBe(0);
  });

  it("Bestätigung nach dem Rückzug zählt nicht und speichert nichts; die Adresse zählt dann bei einem anderen Verein", async () => {
    const b = await betreiber();
    const aktionId = await aktion();
    const a = await teilnahmeAn(aktionId);
    const anderer = await teilnahmeAn(aktionId);
    const adresse = testPruefwert();
    const anm = await anmelden(a.av, a.verein);
    expect(anm.ergebnis).toBe("mail");
    const [{ ereignisse: vorher }] = await db.sql`select count(*)::int as ereignisse from einwilligung_ereignis`;
    await zurueckziehen(b, a.av);
    expect(await bestaetigen(anm.link, adresse, a.verein)).toBe("zurueckgezogen");
    expect(await bestaetigen(anm.link, adresse, a.verein)).toBe("zurueckgezogen");
    const [t] = await db.sql`select bestaetigt_am from teilnahme where aktion_je_verein_id = ${a.av}`;
    expect(t.bestaetigt_am).toBeNull();
    const [{ n }] = await db.sql`select count(*)::int as n from adress_pruefwert where pruefwert = ${adresse}`;
    expect(n).toBe(0);
    const [{ ereignisse: nachher }] = await db.sql`select count(*)::int as ereignisse from einwilligung_ereignis`;
    expect(nachher).toBe(vorher);
    expect(await zaehler(a.av)).toBe(0);
    // Dieselbe Adresse zählt danach beim anderen Verein derselben Aktion (Regel 15).
    const anm2 = await anmelden(anderer.av, anderer.verein, anm.email);
    expect(await bestaetigen(anm2.link, adresse, anderer.verein)).toBe("bestaetigt");
    expect(await zaehler(anderer.av)).toBe(1);
  });

  it("wer vorher bestätigt hat, bekommt weiter „bestaetigt“; der Geldzähler bleibt gleich", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    const adresse = testPruefwert();
    const anm = await anmelden(v.av, v.verein);
    expect(await bestaetigen(anm.link, adresse, v.verein)).toBe("bestaetigt");
    expect(await zaehler(v.av)).toBe(1);
    await zurueckziehen(b, v.av);
    expect(await zaehler(v.av)).toBe(1);
    expect(await bestaetigen(anm.link, adresse, v.verein)).toBe("bestaetigt");
    expect(await zaehler(v.av)).toBe(1);
  });

  it("Bestätigung während eines laufenden Rückzugs wartet und zählt dann nicht", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    const anm = await anmelden(v.av, v.verein);
    let bestaetigung: Promise<string> | undefined;
    await db.appSql.begin(async (tx) => {
      await tx.unsafe("set local role betreiber_zugang");
      await tx`select intern.betreiber_rueckzug(${b.pw}, ${b.adressen}, ${v.av}, 'sonstiges')`;
      bestaetigung = bestaetigen(anm.link, testPruefwert(), v.verein);
      await warteAufSperren(1);
    });
    expect(await bestaetigung).toBe("zurueckgezogen");
    expect(await zaehler(v.av)).toBe(0);
  });

  it("Rückzug während einer laufenden Bestätigung wartet; die Bestätigung zählt vollständig", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    const anm = await anmelden(v.av, v.verein);
    const adresse = testPruefwert();
    let rueckzug: Promise<unknown> | undefined;
    await db.appSql.begin(async (tx) => {
      await tx.unsafe("set local role fan_vorgang");
      await tx`select set_config('app.verein_id', ${v.verein}, true)`;
      expect((await tx`select intern.bestaetigen(${anm.link}, ${adresse}) as e`)[0].e).toBe("bestaetigt");
      rueckzug = zurueckziehen(b, v.av);
      await warteAufSperren(1);
    });
    await rueckzug;
    expect(await zaehler(v.av)).toBe(1);
    const [{ n }] = await db.sql`select count(*)::int as n from adress_pruefwert where pruefwert = ${adresse}`;
    expect(n).toBe(1);
  });
});

describe("Wirkung für den Verein", () => {
  it("lehnt Zusage, Textfreigabe, KI-Vorschlag und KI-Freigabe nach dem Rückzug ab", async () => {
    const b = await betreiber();
    const aktionId = await aktion();
    const offen = await teilnahmeAn(aktionId, false);
    const zugesagt = await teilnahmeAn(aktionId);
    await zurueckziehen(b, offen.av);
    await zurueckziehen(b, zugesagt.av);
    expect(await zusagen(offen)).toBe("zurueckgezogen");
    expect(await textFreigeben(zugesagt)).toBe("zurueckgezogen");
    expect((await kiReservieren(zugesagt)).ergebnis).toBe("zurueckgezogen");
    // Einen KI-Vorschlag gibt es nach dem Rückzug nicht. Auch ein fremder Vorschlag lässt sich
    // nicht freigeben: Die Prüfung auf den Rückzug kommt vor der Suche nach dem Vorschlag.
    const [{ e }] = await vereinRuft(
      (tx) => tx`select intern.verein_ki_text_freigeben(${zugesagt.sitzung}, ${zugesagt.av}, ${"00000000-0000-4000-8000-000000000000"}, 1) as e`,
    );
    expect(e).toBe("zurueckgezogen");
  });

  it("KI-Freigabe eines Vorschlags von vor dem Rückzug wird danach abgelehnt", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    const r = await kiReservieren(v);
    expect(r.ergebnis).toBe("reserviert");
    expect(await kiAbschliessen(v, r.aufruf!)).toBe("gespeichert");
    const [t] = await db.sql`select id from textvorschlag where aktion_je_verein_id = ${v.av} and quelle = 'ki'`;
    const [{ k }] = await db.sql`select max(version) as k from werbekennzeichnung where kanal = 'whatsapp'`;
    await zurueckziehen(b, v.av);
    const [{ e }] = await vereinRuft(
      (tx) => tx`select intern.verein_ki_text_freigeben(${v.sitzung}, ${v.av}, ${t.id}, ${k}) as e`,
    );
    expect(e).toBe("zurueckgezogen");
    const [{ n }] = await db.sql`select count(*)::int as n from textfreigabe where textvorschlag_id = ${t.id}`;
    expect(n).toBe(0);
  });

  it("ein KI-Aufruf, der vor dem Rückzug reserviert wurde, speichert danach keinen Vorschlag", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    const r = await kiReservieren(v);
    expect(r.ergebnis).toBe("reserviert");
    await zurueckziehen(b, v.av);
    expect(await kiAbschliessen(v, r.aufruf!)).toBe("zurueckgezogen");
    const [k] = await db.sql`select ergebnis from ki_aufruf where id = ${r.aufruf!}`;
    expect(k.ergebnis).toBe("fehler");
    const [{ n }] = await db.sql`select count(*)::int as n from textvorschlag where aktion_je_verein_id = ${v.av}`;
    expect(n).toBe(0);
  });

  it("keine neue Zusage nach Rückzug und Rücksetzung im Entwurf; das Rücksetzen überspringt den Verein", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    const zurueck = await teilnahmeAn(aktionId);
    const andere = await teilnahmeAn(aktionId);
    await zurueckziehen(b, zurueck.av);
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktionId}`;
    const z = await db.sql`select id, zugesagt_am from aktion_je_verein where id in (${zurueck.av}, ${andere.av})`;
    const nach = Object.fromEntries(z.map((x) => [x.id, x.zugesagt_am]));
    expect(nach[zurueck.av]).not.toBeNull();
    expect(nach[andere.av]).toBeNull();
    expect(await zusagen(zurueck)).toBe("zurueckgezogen");
    expect(await zusagen(andere)).toBe("zugesagt");
  });

  it("Änderung der Geldwerte gleichzeitig mit dem Rückzug: kein Deadlock, Rücksetzen überspringt den Verein", async () => {
    // Beide Reihenfolgen: Rückzug hält seine Sperren und die Änderung wartet, oder umgekehrt.
    for (const zuerst of ["rueckzug", "aenderung"] as const) {
      const b = await betreiber();
      const aktionId = await entwurf();
      const zurueck = await teilnahmeAn(aktionId);
      const andere = await teilnahmeAn(aktionId);
      const aendern = () => db.sql`
        update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktionId}`;
      let zweites: Promise<unknown> | undefined;
      if (zuerst === "rueckzug") {
        await db.appSql.begin(async (tx) => {
          await tx.unsafe("set local role betreiber_zugang");
          await tx`select intern.betreiber_rueckzug(${b.pw}, ${b.adressen}, ${zurueck.av}, 'sonstiges')`;
          // postgres.js führt eine Abfrage erst aus, wenn sie erwartet wird.
          zweites = (async () => aendern())();
          await warteAufSperren(1);
        });
      } else {
        await db.sql.begin(async (tx) => {
          await tx`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktionId}`;
          zweites = (async () => zurueckziehen(b, zurueck.av))();
          await warteAufSperren(1);
        });
      }
      await zweites;
      const z = await db.sql`select id, zugesagt_am from aktion_je_verein where id in (${zurueck.av}, ${andere.av})`;
      const nach = Object.fromEntries(z.map((x) => [x.id, x.zugesagt_am]));
      // Erst die Änderung: Sie setzt beide zurück, der Rückzug trifft danach eine Zeile ohne Zusage.
      if (zuerst === "rueckzug") expect(nach[zurueck.av], zuerst).not.toBeNull();
      else expect(nach[zurueck.av], zuerst).toBeNull();
      expect(nach[andere.av], zuerst).toBeNull();
      const [{ n }] = await db.sql`select count(*)::int as n from zusage_rueckzug where aktion_je_verein_id = ${zurueck.av}`;
      expect(n, zuerst).toBe(1);
      expect(await zusagen(zurueck), zuerst).toBe("zurueckgezogen");
    }
  });

  it("Material nach dem Rückzug ist gekennzeichnet; Aktionen zeigen „zurückgezogen“ mit Zahlen", async () => {
    const b = await betreiber();
    const v = await teilnahmeAn(await aktion());
    const anm = await anmelden(v.av, v.verein);
    await bestaetigen(anm.link, testPruefwert(), v.verein);
    expect((await material(v)).zurueckgezogen).toBe(false);
    await zurueckziehen(b, v.av);
    expect((await material(v)).zurueckgezogen).toBe(true);
    const eigene = (await aktionenDesVereins(v)).find((a) => a.aktion_je_verein_id === v.av)!;
    expect(eigene).toMatchObject({ zurueckgezogen: true, teilnahmen: 1, pruefwert: null, zusagetext: null });
  });
});

describe("Übernahme", () => {
  /** Verein mit gültiger Zusage zu einer freigeschalteten Aktion und einer Aktion im Entwurf. */
  async function quelleUndZiel() {
    const v = await verein();
    const quelleAktion = await entwurf();
    const quelle = await legeAktionJeVereinAn(db.sql, quelleAktion, v.verein, true);
    await freischaltenFuerTests(db.sql, quelleAktion);
    const zielAktion = await entwurf();
    const ziel = await legeAktionJeVereinAn(db.sql, zielAktion, v.verein, false);
    return { ...v, quelle, zielAktion, ziel };
  }

  async function vorgemerkt(v: Verein, av: string) {
    return (await aktionenDesVereins(v)).find((a) => a.aktion_je_verein_id === av)!.vorgemerkt;
  }

  it("eine zurückgezogene Zusage ist nie Quelle", async () => {
    const b = await betreiber();
    const q = await quelleUndZiel();
    expect(await vorgemerkt(q, q.ziel)).toBe(true);
    await zurueckziehen(b, q.quelle);
    expect(await vorgemerkt(q, q.ziel)).toBe(false);
    await bereiteFreischaltenVor(db.sql, q.zielAktion);
    const [{ e }] = await rufeFreischaltenAuf(db.sql, q.zielAktion);
    expect(e.uebernommen).toEqual([]);
  });

  it("in einen zurückgezogenen Verein wird nicht übernommen", async () => {
    const b = await betreiber();
    const q = await quelleUndZiel();
    await zurueckziehen(b, q.ziel);
    expect(await vorgemerkt(q, q.ziel)).toBe(false);
    await bereiteFreischaltenVor(db.sql, q.zielAktion);
    const [{ e }] = await rufeFreischaltenAuf(db.sql, q.zielAktion);
    expect(e.uebernommen).toEqual([]);
  });

  it("Rückzug bei der Quelle gleichzeitig mit Freischalten: Freischalten wartet und übernimmt nicht", async () => {
    const b = await betreiber();
    const q = await quelleUndZiel();
    await bereiteFreischaltenVor(db.sql, q.zielAktion);
    let freischalten: Promise<unknown> | undefined;
    await db.appSql.begin(async (tx) => {
      await tx.unsafe("set local role betreiber_zugang");
      await tx`select intern.betreiber_rueckzug(${b.pw}, ${b.adressen}, ${q.quelle}, 'sonstiges')`;
      // postgres.js führt eine Abfrage erst aus, wenn sie erwartet wird.
      freischalten = (async () => rufeFreischaltenAuf(db.sql, q.zielAktion))();
      await warteAufSperren(1);
    });
    const [{ e }] = (await freischalten) as { e: { uebernommen: unknown[] } }[];
    expect(e.uebernommen).toEqual([]);
  });
});

describe("Gleichzeitig mit dem Rückzug ohne Deadlock", () => {
  async function gleichzeitig(arbeit: () => Promise<unknown>, b: Betreiber, av: string) {
    const ergebnisse = await Promise.allSettled([arbeit(), zurueckziehen(b, av)]);
    for (const e of ergebnisse) {
      if (e.status === "rejected") expect((e.reason as { code?: string }).code).not.toBe("40P01");
    }
    expect(ergebnisse[1].status).toBe("fulfilled");
  }

  it("Anmeldung, Bestätigung, Zusage, Textfreigabe und Freischalten", async () => {
    for (let runde = 0; runde < 3; runde++) {
      const b = await betreiber();
      const aktionId = await aktion();
      const a = await teilnahmeAn(aktionId);
      await gleichzeitig(() => anmelden(a.av, a.verein), b, a.av);

      const c = await teilnahmeAn(aktionId);
      const anm = await anmelden(c.av, c.verein);
      await gleichzeitig(() => bestaetigen(anm.link, testPruefwert(), c.verein), b, c.av);
      // Vollständig oder gar nicht: bestätigt mit Prüfwert, oder unbestätigt ohne.
      const [t] = await db.sql`select bestaetigt_am from teilnahme where aktion_je_verein_id = ${c.av}`;
      const [{ n }] = await db.sql`
        select count(*)::int as n from adress_pruefwert p join teilnahme t on t.id = p.teilnahme_id
        where t.aktion_je_verein_id = ${c.av}`;
      expect(n).toBe(t.bestaetigt_am === null ? 0 : 1);

      const d = await teilnahmeAn(aktionId, false);
      await gleichzeitig(() => zusagen(d), b, d.av);

      const e = await teilnahmeAn(aktionId);
      await gleichzeitig(() => textFreigeben(e), b, e.av);

      const entwurfId = await entwurf();
      const f = await teilnahmeAn(entwurfId);
      await bereiteFreischaltenVor(db.sql, entwurfId);
      await gleichzeitig(() => rufeFreischaltenAuf(db.sql, entwurfId), b, f.av);
    }
  });
});

describe("Mandantentrennung", () => {
  it("der Rückzug bei Verein A ändert nichts an Seite, Zählung und Material von Verein B", async () => {
    const b = await betreiber();
    const aktionId = await aktion();
    const a = await teilnahmeAn(aktionId);
    const vB = await teilnahmeAn(aktionId);
    const anm = await anmelden(vB.av, vB.verein);
    await bestaetigen(anm.link, testPruefwert(), vB.verein);
    const vorher = { seite: await aktionsseite(vB.av), zaehler: await zaehler(vB.av), material: await material(vB) };
    await zurueckziehen(b, a.av);
    const nachher = { seite: await aktionsseite(vB.av), zaehler: await zaehler(vB.av), material: await material(vB) };
    expect({ ...nachher, material: { ...nachher.material, jetzt: null } }).toEqual({
      ...vorher,
      material: { ...vorher.material, jetzt: null },
    });
    expect(nachher.seite.zurueckgezogen).toBe(false);
    expect((await anmelden(vB.av, vB.verein)).ergebnis).toBe("mail");
    expect(await textFreigeben(vB)).toBe("freigegeben");
  });
});
