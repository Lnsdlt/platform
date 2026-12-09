import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { betreiberSitzungPruefwert } from "@/lib/betrieb/zugang";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel } from "@/lib/sicherheit/schluessel";
import {
  type AktionsEinstellungen,
  bereiteFreischaltenVor,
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
import { fehlendeRegeln, REGELN as REGELN_TS, type Regel } from "@/lib/betrieb/aktionen";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imBetreiberzugang, imVereinszugang } from "./vereinsvorgang";

// Aktion und Vereine im Betreiberbereich unter Gleichzeitigkeit (Plan 4a, Abschnitt 4, Zeile C1):
// Sperrreihenfolge ohne Deadlock, Höchstzahl, Übernahme und Geld-Zeile. Erfundene Daten (Regel 2).

const BS = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005" }, "test", []);
const TAG = 24 * 3600 * 1000;
const RUNDEN = 4;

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
  return { pw: betreiberSitzungPruefwert(BS, token), adressen: [mail] };
}
type Betreiber = Awaited<ReturnType<typeof betreiber>>;

async function huelle(b: Betreiber, name: string, ...rest: unknown[]) {
  return imBetreiberzugang(db.appSql, async (tx) => {
    const werte = [b.pw, b.adressen, ...rest] as never[];
    const platz = werte.map((_, i) => `$${i + 1}`).join(", ");
    const [{ x }] = await tx.unsafe(`select intern.${name}(${platz}) as x`, werte);
    return x;
  });
}

interface Verein {
  verein: string;
  sitzung: string;
}

async function verein(): Promise<Verein> {
  const v = await legeVereinAn(db.sql, `SV Gleichzeitig ${++nummer}`);
  const person = await legeAnsprechpersonAn(db.sql, v);
  const sitzung = testPruefwert();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzung}, ${person}, ${v}, now() + interval '7 days')`;
  return { verein: v, sitzung };
}

/** Aktion im Entwurf mit eigenem Sponsor und Zeitraum in der Zukunft. */
async function entwurf(e: Partial<AktionsEinstellungen> = {}): Promise<string> {
  return legeAktionAn(db.sql, {
    sponsorId: await legeSponsorAn(db.sql, `Beispiel Sponsor ${++nummer}`),
    texte,
    beginn: new Date(Date.now() + 7 * TAG),
    ende: new Date(Date.now() + 35 * TAG),
    freischalten: false,
    ...e,
  });
}

async function teilnahmeAn(aktionId: string, zugesagt = true) {
  const v = await verein();
  const av = await legeAktionJeVereinAn(db.sql, aktionId, v.verein, zugesagt);
  return { ...v, av };
}

/** Gespeicherte Werte der Aktion als Eingabe für das Speichern, mit Änderungen. */
async function werte(aktionId: string, mehr: Record<string, unknown> = {}) {
  const [{ w }] = await db.sql`
    select to_jsonb(a) || jsonb_build_object('betrag_cent', g.betrag_cent, 'obergrenze_cent', g.obergrenze_cent) as w
    from aktion a join aktion_geld_je_teilnahme g on g.aktion_id = a.id where a.id = ${aktionId}`;
  return { ...(w as Record<string, unknown>), ...mehr };
}

async function speichern(b: Betreiber, aktionId: string, mehr: Record<string, unknown>) {
  const w = await werte(aktionId, mehr);
  return imBetreiberzugang(db.appSql, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_aktion_speichern(${b.pw}, ${b.adressen}, ${aktionId}, ${tx.json(w as never)}) as x`;
    return x;
  });
}

function hinzufuegen(b: Betreiber, aktionId: string, vereinId: string) {
  return huelle(b, "betreiber_verein_hinzufuegen", aktionId, vereinId, `hinzu-${++nummer}`);
}

async function freischalten(aktionId: string) {
  await bereiteFreischaltenVor(db.sql, aktionId);
  return rufeFreischaltenAuf(db.sql, aktionId);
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
  const [{ e }] = await imVereinszugang(db.appSql, (tx) => tx`select intern.zusagen(${v.sitzung}, ${v.av}, ${p}) as e`);
  return e as string;
}

/** Läuft alles gleichzeitig. Kein Deadlock (40P01); erwartete Ablehnungen sind erlaubt. */
async function gleichzeitig(...arbeiten: (() => Promise<unknown>)[]) {
  const ergebnisse = await Promise.allSettled(arbeiten.map((a) => a()));
  for (const e of ergebnisse) {
    if (e.status === "rejected") {
      const code = (e.reason as { code?: string }).code;
      expect(code, String(e.reason)).not.toBe("40P01");
      // Nur die eigenen Ablehnungen der Hüllen, keine anderen Fehler.
      expect(code, String(e.reason)).toMatch(/^HTF\d\d$|^23001$/);
    }
  }
  return ergebnisse;
}

describe("Neue Spalten", () => {
  it("region, hoechstzahl_vereine und frist_freigabe_name_tage sind ohne Standardwert, im Entwurf leer erlaubt", async () => {
    const spalten = await db.sql`
      select column_name, column_default, is_nullable from information_schema.columns
      where table_schema = 'public' and table_name = 'aktion'
        and column_name in ('region', 'hoechstzahl_vereine', 'frist_freigabe_name_tage')
      order by column_name`;
    expect(spalten.map((z) => ({ ...z }))).toEqual([
      { column_name: "frist_freigabe_name_tage", column_default: null, is_nullable: "YES" },
      { column_name: "hoechstzahl_vereine", column_default: null, is_nullable: "YES" },
      { column_name: "region", column_default: null, is_nullable: "YES" },
    ]);
  });
});

// Kurzer Entwurf (docs/plan-pilot.md, Entscheidung 1): Regeln dürfen im Entwurf leer sein, aber
// nichts darf von einer unvollständigen Aktion abhängen.
const REGELN = {
  region: null,
  hoechstzahl_vereine: null,
  frist_freigabe_name_tage: null,
  nachfrist_stunden: null,
  frist_unbestaetigt_tage: null,
  pruef_frist_tage: null,
  loeschfrist_ohne_werbung_tage: null,
  werbe_einwilligung: null,
  altersabfrage: null,
  mindestalter: null,
  verlosung: null,
  verlosung_an_werbung_gekoppelt: null,
  text_datenschutz_id: null,
  text_werbung_id: null,
  text_verlosung_id: null,
};

describe("Kurzer Entwurf", () => {
  it("Anlegen nur mit Sponsor, Titel, Typ, Geld und Zeitraum; leere Regeln bleiben null", async () => {
    const b = await betreiber();
    const vorlage = await werte(await entwurf());
    const x = (await huelle(b, "betreiber_aktion_anlegen", { ...vorlage, ...REGELN })) as { aktion_id: string };
    const [a] = await db.sql`select region, nachfrist_stunden, werbe_einwilligung, verlosung from aktion where id = ${x.aktion_id}`;
    expect({ ...a }).toEqual({ region: null, nachfrist_stunden: null, werbe_einwilligung: null, verlosung: null });
  });

  it("Speichern darf Regeln im Entwurf leeren, solange nichts an der Aktion hängt", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    await speichern(b, aktionId, REGELN);
    const [{ region }] = await db.sql`select region from aktion where id = ${aktionId}`;
    expect(region).toBeNull();
  });

  it("Verein hinzufügen verlangt alle Regeln (HTF45)", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    await speichern(b, aktionId, REGELN);
    const v = await verein();
    await expect(hinzufuegen(b, aktionId, v.verein)).rejects.toMatchObject({ code: "HTF45" });
    await expect(legeAktionJeVereinAn(db.sql, aktionId, v.verein, false)).rejects.toMatchObject({ code: "HTF45" });
  });

  it("Freigabe-Anfrage verlangt alle Regeln (HTF45)", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    await speichern(b, aktionId, { nachfrist_stunden: null });
    await expect(
      huelle(b, "betreiber_freigabe_anfragen", aktionId, "Erika Beispiel", "erika@sponsor.invalid", testPruefwert()),
    ).rejects.toMatchObject({ code: "HTF45" });
  });

  it("Hängt ein Verein an der Aktion, lässt sich keine Regel mehr leeren (HTF46)", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    await teilnahmeAn(aktionId, false);
    await expect(speichern(b, aktionId, { nachfrist_stunden: null })).rejects.toMatchObject({ code: "HTF46" });
    // Ändern mit vollständigen Regeln geht weiter.
    await speichern(b, aktionId, { titel: "Neuer Titel" });
  });

  it("jede der 13 Regeln einzeln: leer verhindert Verein und Freischalten, fehlendeRegeln meldet genau sie", async () => {
    const b = await betreiber();
    for (const spalte of Object.keys(REGELN_TS) as Regel[]) {
      const aktionId = await entwurf();
      // Abhängige Werte mitleeren, sonst greifen die bestehenden CHECK-Bedingungen zuerst.
      const mehr: Record<string, unknown> = { [spalte]: null };
      if (spalte === "altersabfrage") mehr.mindestalter = null;
      await speichern(b, aktionId, mehr);
      const [zeile] = await db.sql`select * from aktion where id = ${aktionId}`;
      expect(fehlendeRegeln(zeile as never), spalte).toEqual([spalte]);
      const v = await verein();
      await expect(hinzufuegen(b, aktionId, v.verein), spalte).rejects.toMatchObject({ code: "HTF45" });
      await expect(
        db.sql.begin(async (tx) => {
          await tx`select set_config('hometurf.freischaltung', 'an', true)`;
          await tx`update aktion set status = 'freigeschaltet' where id = ${aktionId}`;
        }),
        spalte,
      ).rejects.toThrow(/aktion_frei_nur_vollstaendig/);
    }
  });

  it("hängt nur eine Freigabe-Anfrage an der Aktion, lässt sich keine Regel leeren (HTF46)", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    await huelle(b, "betreiber_freigabe_anfragen", aktionId, "Erika Beispiel", "erika@sponsor.invalid", testPruefwert());
    await expect(speichern(b, aktionId, { region: null })).rejects.toMatchObject({ code: "HTF46" });
  });

  it("gleichzeitig Regel leeren und Verein hinzufügen: genau eins gelingt, kein Deadlock", async () => {
    const b = await betreiber();
    for (let i = 0; i < RUNDEN; i++) {
      const aktionId = await entwurf();
      const v = await verein();
      const [leeren, hinzu] = await gleichzeitig(
        () => speichern(b, aktionId, { nachfrist_stunden: null }),
        () => hinzufuegen(b, aktionId, v.verein),
      );
      expect([leeren.status, hinzu.status].filter((s) => s === "fulfilled")).toHaveLength(1);
      const [{ n }] = await db.sql`select count(*)::int as n from aktion_je_verein where aktion_id = ${aktionId}`;
      const [{ nachfrist_stunden }] = await db.sql`select nachfrist_stunden from aktion where id = ${aktionId}`;
      expect(n === 1 ? nachfrist_stunden !== null : nachfrist_stunden === null).toBe(true);
    }
  });

  it("gleichzeitig Regel leeren und Freigabe anfragen: genau eins gelingt, kein Deadlock", async () => {
    const b = await betreiber();
    for (let i = 0; i < RUNDEN; i++) {
      const aktionId = await entwurf();
      const [leeren, anfrage] = await gleichzeitig(
        () => speichern(b, aktionId, { werbe_einwilligung: null }),
        () => huelle(b, "betreiber_freigabe_anfragen", aktionId, "Erika Beispiel", "erika@sponsor.invalid", testPruefwert()),
      );
      expect([leeren.status, anfrage.status].filter((s) => s === "fulfilled")).toHaveLength(1);
    }
  });

  it("Freischalten verlangt alle Regeln", async () => {
    const aktionId = await entwurf();
    await db.sql`update aktion set werbe_einwilligung = null where id = ${aktionId}`;
    // Die Sperre gegen direktes Freischalten (Plan 2) wird hier geöffnet, damit die CHECK-Bedingung
    // selbst greift und nicht schon der Trigger.
    await expect(
      db.sql.begin(async (tx) => {
        await tx`select set_config('hometurf.freischaltung', 'an', true)`;
        await tx`update aktion set status = 'freigeschaltet' where id = ${aktionId}`;
      }),
    ).rejects.toThrow(/aktion_frei_nur_vollstaendig/);
  });
});

describe("Geld-Zeile", () => {
  it("Speichern ohne Geld-Zeile wird abgelehnt, das Speichern legt keine an", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    const w = await werte(aktionId);
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${aktionId}`;
    await expect(
      imBetreiberzugang(db.appSql, (tx) =>
        tx`select intern.betreiber_aktion_speichern(${b.pw}, ${b.adressen}, ${aktionId}, ${tx.json(w as never)})`,
      ),
    ).rejects.toMatchObject({ code: "HTF03" });
    const [{ n }] = await db.sql`select count(*)::int as n from aktion_geld_je_teilnahme where aktion_id = ${aktionId}`;
    expect(n).toBe(0);
  });

  it("der Kampagnentyp bleibt beim Speichern", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    await speichern(b, aktionId, { kampagnentyp: "etwas_anderes", titel: "Neuer Titel" });
    const [a] = await db.sql`select kampagnentyp, titel from aktion where id = ${aktionId}`;
    expect(a).toEqual({ kampagnentyp: "geld_je_teilnahme", titel: "Neuer Titel" });
  });
});

describe("Höchstzahl", () => {
  it("zwei gleichzeitige Hinzufügungen bei Höchstzahl minus 1 ergeben genau einen neuen Verein", async () => {
    for (const freigeschaltet of [false, true]) {
      const b = await betreiber();
      const aktionId = await entwurf({ hoechstzahlVereine: 2 });
      await teilnahmeAn(aktionId);
      if (freigeschaltet) await freischalten(aktionId);
      const [v1, v2] = [await verein(), await verein()];
      const r = await gleichzeitig(
        () => hinzufuegen(b, aktionId, v1.verein),
        () => hinzufuegen(b, aktionId, v2.verein),
      );
      expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
      const abgelehnt = r.find((x) => x.status === "rejected") as PromiseRejectedResult;
      expect(abgelehnt.reason.code).toBe("HTF17");
      const [{ n }] = await db.sql`select count(*)::int as n from aktion_je_verein where aktion_id = ${aktionId}`;
      expect(n).toBe(2);
    }
  });
});

describe("Übernahme beim Hinzufügen", () => {
  it("Rückzug bei der Quelle gleichzeitig mit Hinzufügen: Hinzufügen wartet und übernimmt nicht", async () => {
    const b = await betreiber();
    const v = await verein();
    const quelleAktion = await entwurf();
    const quelle = await legeAktionJeVereinAn(db.sql, quelleAktion, v.verein, true);
    await freischalten(quelleAktion);
    const ziel = await entwurf();
    await teilnahmeAn(ziel);
    await freischalten(ziel);
    let hinzu: Promise<unknown> | undefined;
    await db.appSql.begin(async (tx) => {
      await tx.unsafe("set local role betreiber_zugang");
      await tx`select intern.betreiber_rueckzug(${b.pw}, ${b.adressen}, ${quelle}, 'sonstiges')`;
      // postgres.js führt eine Abfrage erst aus, wenn sie erwartet wird.
      hinzu = (async () => hinzufuegen(b, ziel, v.verein))();
      await warteAufSperren(1);
    });
    expect(await hinzu).toMatchObject({ uebernommen: false });
    const [{ n }] = await db.sql`
      select count(*)::int as n from zusage z join aktion_je_verein av on av.id = z.aktion_je_verein_id
      where av.aktion_id = ${ziel} and av.verein_id = ${v.verein}`;
    expect(n).toBe(0);
  });

  it("eine gültige Zusage wird beim Hinzufügen nach der Freischaltung übernommen", async () => {
    const b = await betreiber();
    const v = await verein();
    const quelleAktion = await entwurf();
    await legeAktionJeVereinAn(db.sql, quelleAktion, v.verein, true);
    await freischalten(quelleAktion);
    const ziel = await entwurf();
    await teilnahmeAn(ziel);
    await freischalten(ziel);
    expect(await hinzufuegen(b, ziel, v.verein)).toMatchObject({ uebernommen: true });
    const [z] = await db.sql`
      select av.zugesagt_am, z.art from aktion_je_verein av join zusage z on z.aktion_je_verein_id = av.id
      where av.aktion_id = ${ziel} and av.verein_id = ${v.verein}`;
    expect(z.art).toBe("uebernommen");
    expect(z.zugesagt_am).not.toBeNull();
  });
});

describe("Sperrreihenfolge ohne Deadlock", () => {
  it("Speichern gleichzeitig mit Zusage, Freischalten, Rückzug und einem zweiten Speichern", async () => {
    for (let runde = 0; runde < RUNDEN; runde++) {
      const b = await betreiber();

      const a = await entwurf();
      const offen = await teilnahmeAn(a, false);
      await gleichzeitig(() => zusagen(offen), () => speichern(b, a, { titel: `Zusage ${runde}` }));

      const f = await entwurf();
      await teilnahmeAn(f);
      await bereiteFreischaltenVor(db.sql, f);
      await gleichzeitig(
        () => rufeFreischaltenAuf(db.sql, f),
        () => speichern(b, f, { region: `Freischalten ${runde}` }),
      );

      const r = await entwurf();
      const zurueck = await teilnahmeAn(r);
      await gleichzeitig(
        () => huelle(b, "betreiber_rueckzug", zurueck.av, "sonstiges"),
        () => speichern(b, r, { betrag_cent: 301 }),
      );

      const s = await entwurf();
      await teilnahmeAn(s);
      await gleichzeitig(
        () => speichern(b, s, { betrag_cent: 302 }),
        () => speichern(b, s, { obergrenze_cent: 60_000 }),
      );
      // Beide Speichervorgänge laufen nacheinander; der zweite überschreibt alle Felder.
      const [g] = await db.sql`select betrag_cent, obergrenze_cent from aktion_geld_je_teilnahme where aktion_id = ${s}`;
      expect([g.betrag_cent === 302, g.obergrenze_cent === 60_000].filter(Boolean)).toHaveLength(1);
    }
  });

  it("Speichern mit Sponsorwechsel gleichzeitig mit dem Umbenennen beider Sponsoren", async () => {
    for (let runde = 0; runde < RUNDEN; runde++) {
      const b = await betreiber();
      const a = await entwurf();
      await teilnahmeAn(a);
      const [{ sponsor_id: alt }] = await db.sql`select sponsor_id from aktion where id = ${a}`;
      const neu = await legeSponsorAn(db.sql, `Beispiel Neu ${++nummer}`);
      await gleichzeitig(
        () => speichern(b, a, { sponsor_id: neu }),
        () => huelle(b, "betreiber_sponsor_speichern", alt, `Beispiel Alt ${++nummer}`),
        () => huelle(b, "betreiber_sponsor_speichern", neu, `Beispiel Neu ${++nummer}`),
      );
    }
  });

  it("Hinzufügen gleichzeitig mit Freischalten, Sponsorname, neuem Zusagetext und Geld-Zeile", async () => {
    for (let runde = 0; runde < RUNDEN; runde++) {
      const b = await betreiber();
      // Ein Verein mit gültiger Zusage, damit beim Hinzufügen nach der Freischaltung übernommen wird.
      const mitZusage = await verein();
      const quelle = await entwurf();
      await legeAktionJeVereinAn(db.sql, quelle, mitZusage.verein, true);
      await freischalten(quelle);

      const f = await entwurf();
      await teilnahmeAn(f);
      await bereiteFreischaltenVor(db.sql, f);
      await gleichzeitig(() => rufeFreischaltenAuf(db.sql, f), () => hinzufuegen(b, f, mitZusage.verein));

      const s = await entwurf();
      await teilnahmeAn(s);
      const [{ sponsor_id }] = await db.sql`select sponsor_id from aktion where id = ${s}`;
      const u = await verein();
      await gleichzeitig(
        () => huelle(b, "betreiber_sponsor_speichern", sponsor_id, `Beispiel Umbenannt ${++nummer}`),
        () => hinzufuegen(b, s, u.verein),
      );

      const t = await entwurf();
      await teilnahmeAn(t);
      const v = await verein();
      await gleichzeitig(
        () => db.sql`
          insert into zusagetext (kampagnentyp, version, text)
          select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Gleichzeitig " + ++nummer}
          from zusagetext where kampagnentyp = 'geld_je_teilnahme'`,
        () => hinzufuegen(b, t, v.verein),
      );

      const g = await entwurf();
      await teilnahmeAn(g);
      const w = await verein();
      await gleichzeitig(
        () => db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${g}`,
        () => hinzufuegen(b, g, w.verein),
      );
    }
  });

  it("Kennung ändern und Verein entfernen gleichzeitig mit dem Freischalten", async () => {
    for (let runde = 0; runde < RUNDEN; runde++) {
      const b = await betreiber();
      const k = await entwurf();
      await teilnahmeAn(k);
      const umbenannt = await teilnahmeAn(k, false);
      const neu = `neu-${runde}-${++nummer}`;
      const [kr] = await gleichzeitig(
        () => huelle(b, "betreiber_kennung_aendern", umbenannt.av, neu),
        () => freischalten(k),
      );
      const [{ kennung }] = await db.sql`select kennung from aktion_je_verein where id = ${umbenannt.av}`;
      // Entweder vor der Freischaltung geändert, oder abgelehnt und unverändert.
      expect(kennung === neu).toBe(kr.status === "fulfilled");

      const e = await entwurf();
      await teilnahmeAn(e);
      const weg = await teilnahmeAn(e, false);
      const [er] = await gleichzeitig(() => huelle(b, "betreiber_verein_entfernen", weg.av), () => freischalten(e));
      const [{ n }] = await db.sql`select count(*)::int as n from aktion_je_verein where id = ${weg.av}`;
      expect(n).toBe(er.status === "fulfilled" ? 0 : 1);
    }
  });
});
