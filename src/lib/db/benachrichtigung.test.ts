import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { betreiberSitzungPruefwert } from "@/lib/betrieb/zugang";
import { neuesToken } from "@/lib/sicherheit/pruefwerte";
import { leseBetreiberSchluessel } from "@/lib/sicherheit/schluessel";
import {
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  legeZusageAn,
  type AktionsEinstellungen,
  type Texte,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imBetreiberzugang } from "./vereinsvorgang";

// Tabelle benachrichtigung und ihre Auslöser (Plan 4a, Abschnitt 4, Zeile C2): Rücksetzen,
// Hinzufügen mit Übernahme, Rückzug, Entfernen, Schutz der Tabelle und Versand gleichzeitig mit
// Speichern. Der Versand selbst steht in src/lib/betrieb/benachrichtigungen.test.ts.
// Erfundene Daten (Regel 2).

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

/** Verein mit aktiver Ansprechperson in der Aktion, mit oder ohne Zusage. */
async function vereinIn(aktionId: string, zugesagt = true) {
  const verein = await legeVereinAn(db.sql, `SV Hinweis ${++nummer}`);
  await legeAnsprechpersonAn(db.sql, verein);
  const av = await legeAktionJeVereinAn(db.sql, aktionId, verein, zugesagt);
  return { verein, av };
}

/** Ändert den Betrag der Aktion direkt. Das setzt im Entwurf alle Zusagen zurück. */
function betragAendern(aktionId: string) {
  return db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktionId}`;
}

async function zeilen(av: string) {
  return (
    await db.sql`select art, zustand, erledigt_am from benachrichtigung where aktion_je_verein_id = ${av} order by faellig_seit`
  ).map((z) => ({ ...z }));
}

async function speichernMitNeuemBetrag(b: Betreiber, aktionId: string) {
  const [{ w }] = await db.sql`
    select to_jsonb(a) || jsonb_build_object('betrag_cent', g.betrag_cent + 1, 'obergrenze_cent', g.obergrenze_cent) as w
    from aktion a join aktion_geld_je_teilnahme g on g.aktion_id = a.id where a.id = ${aktionId}`;
  return imBetreiberzugang(db.appSql, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_aktion_speichern(${b.pw}, ${b.adressen}, ${aktionId}, ${tx.json(w as never)}) as x`;
    return x;
  });
}

describe("Tabelle benachrichtigung", () => {
  it("enthält nur Kennungen, Art, Zustand und Zeitpunkte, keine Personendaten", async () => {
    const spalten = await db.sql`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'benachrichtigung' order by ordinal_position`;
    expect(spalten.map((s) => s.column_name)).toEqual([
      "id",
      "aktion_je_verein_id",
      "art",
      "faellig_seit",
      "zustand",
      "erledigt_am",
    ]);
  });

  it("lässt nur das einmalige Erledigen zu, kein Ändern, Zurücksetzen oder Löschen", async () => {
    const { av } = await vereinIn(await entwurf());
    const [{ id }] = await db.sql`
      insert into benachrichtigung (aktion_je_verein_id, art) values (${av}, 'start') returning id`;
    await expect(db.sql`update benachrichtigung set art = 'uebernommen' where id = ${id}`).rejects.toMatchObject({
      code: "23001",
    });
    await expect(db.sql`delete from benachrichtigung where id = ${id}`).rejects.toMatchObject({ code: "23001" });
    await expect(db.sql`truncate benachrichtigung`).rejects.toMatchObject({ code: "23001" });
    // Erledigen ohne Zeitpunkt scheitert am Trigger.
    await expect(db.sql`update benachrichtigung set zustand = 'versendet' where id = ${id}`).rejects.toMatchObject({
      code: "23001",
    });
    await db.sql`update benachrichtigung set zustand = 'versendet', erledigt_am = clock_timestamp() where id = ${id}`;
    await expect(
      db.sql`update benachrichtigung set zustand = 'offen', erledigt_am = null where id = ${id}`,
    ).rejects.toMatchObject({ code: "23001" });
    await expect(
      db.sql`update benachrichtigung set zustand = 'ohne_mail', erledigt_am = clock_timestamp() where id = ${id}`,
    ).rejects.toMatchObject({ code: "23001" });
  });

  it("hat höchstens eine offene Zeile je AktionJeVerein und Art", async () => {
    const { av } = await vereinIn(await entwurf());
    await db.sql`insert into benachrichtigung (aktion_je_verein_id, art) values (${av}, 'start')`;
    await expect(
      db.sql`insert into benachrichtigung (aktion_je_verein_id, art) values (${av}, 'start')`,
    ).rejects.toMatchObject({ code: "23505" });
    await db.sql`insert into benachrichtigung (aktion_je_verein_id, art) values (${av}, 'neu_zusagen')`;
  });
});

describe("Anlegen durch die Rücksetz-Trigger", () => {
  it("legt bei mehrfachem Rücksetzen nur eine offene Benachrichtigung an", async () => {
    const aktionId = await entwurf();
    const { av } = await vereinIn(aktionId);
    const ohne = await vereinIn(aktionId, false);
    await betragAendern(aktionId);
    expect(await zeilen(av)).toMatchObject([{ art: "neu_zusagen", zustand: "offen" }]);
    // Neu zugesagt und wieder zurückgesetzt, vor dem Versand.
    await legeZusageAn(db.sql, av);
    await betragAendern(aktionId);
    await db.sql`update sponsor set name = name || ' neu' where id = (select sponsor_id from aktion where id = ${aktionId})`;
    expect(await zeilen(av)).toMatchObject([{ art: "neu_zusagen", zustand: "offen" }]);
    // Ein Verein ohne Zusage wird nicht zurückgesetzt und bekommt keine.
    expect(await zeilen(ohne.av)).toEqual([]);
  });

  it("legt bei einer neuen Version des Zusagetextes für jede zurückgesetzte Zusage eine an", async () => {
    const aktionId = await entwurf();
    const a = await vereinIn(aktionId);
    const c = await vereinIn(aktionId);
    await db.sql`
      insert into zusagetext (kampagnentyp, version, text)
      select kampagnentyp, version + 1, text || ' Ergänzt.'
      from zusagetext where kampagnentyp = 'geld_je_teilnahme' order by version desc limit 1`;
    expect(await zeilen(a.av)).toMatchObject([{ art: "neu_zusagen", zustand: "offen" }]);
    expect(await zeilen(c.av)).toMatchObject([{ art: "neu_zusagen", zustand: "offen" }]);
  });

  it("legt für zurückgezogene Vereine keine an", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    const { av } = await vereinIn(aktionId);
    await huelle(b, "betreiber_rueckzug", av, "sonstiges");
    await betragAendern(aktionId);
    expect(await zeilen(av)).toEqual([]);
  });
});

describe("Rückzug, Entfernen und Hinzufügen", () => {
  it("der Rückzug schließt offene Benachrichtigungen ohne Mail", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    const { av } = await vereinIn(aktionId);
    const anderer = await vereinIn(aktionId);
    await betragAendern(aktionId);
    await huelle(b, "betreiber_rueckzug", av, "wunsch_des_vereins");
    const [z] = await zeilen(av);
    expect(z).toMatchObject({ art: "neu_zusagen", zustand: "ohne_mail" });
    expect(z.erledigt_am).not.toBeNull();
    // Der andere Verein behält seine.
    expect(await zeilen(anderer.av)).toMatchObject([{ zustand: "offen" }]);
  });

  it("Entfernen mit einer Benachrichtigung wird abgelehnt", async () => {
    const b = await betreiber();
    const aktionId = await entwurf();
    const { av } = await vereinIn(aktionId, false);
    await db.sql`insert into benachrichtigung (aktion_je_verein_id, art) values (${av}, 'neu_zusagen')`;
    await expect(huelle(b, "betreiber_verein_entfernen", av)).rejects.toMatchObject({ code: "HTF18" });
    const [{ n }] = await db.sql`select count(*)::int as n from aktion_je_verein where id = ${av}`;
    expect(n).toBe(1);
  });

  it("Hinzufügen mit Übernahme ergibt genau eine Benachrichtigung uebernommen, ohne Übernahme keine", async () => {
    const b = await betreiber();
    const quelle = await entwurf();
    const mit = await vereinIn(quelle);
    await db.sql`select intern.aktion_freischalten(${quelle})`;
    const ziel = await entwurf();
    await vereinIn(ziel);
    await db.sql`select intern.aktion_freischalten(${ziel})`;
    const ohne = await legeVereinAn(db.sql, `SV Ohne Zusage ${++nummer}`);
    const r1 = (await huelle(b, "betreiber_verein_hinzufuegen", ziel, mit.verein, `hinzu-${++nummer}`)) as {
      aktion_je_verein_id: string;
      uebernommen: boolean;
    };
    const r2 = (await huelle(b, "betreiber_verein_hinzufuegen", ziel, ohne, `hinzu-${++nummer}`)) as {
      aktion_je_verein_id: string;
      uebernommen: boolean;
    };
    expect(r1.uebernommen).toBe(true);
    expect(await zeilen(r1.aktion_je_verein_id)).toMatchObject([{ art: "uebernommen", zustand: "offen" }]);
    expect(r2.uebernommen).toBe(false);
    expect(await zeilen(r2.aktion_je_verein_id)).toEqual([]);
  });

  it("Hinzufügen im Entwurf legt keine Benachrichtigung an", async () => {
    const b = await betreiber();
    const quelle = await entwurf();
    const mit = await vereinIn(quelle);
    await db.sql`select intern.aktion_freischalten(${quelle})`;
    const ziel = await entwurf();
    const r = (await huelle(b, "betreiber_verein_hinzufuegen", ziel, mit.verein, `hinzu-${++nummer}`)) as {
      aktion_je_verein_id: string;
    };
    expect(await zeilen(r.aktion_je_verein_id)).toEqual([]);
  });
});

describe("Versand gleichzeitig mit Speichern", () => {
  it("ohne Deadlock, und danach ist genau eine passende Benachrichtigung offen", async () => {
    for (let runde = 0; runde < RUNDEN; runde++) {
      const b = await betreiber();
      const aktionId = await entwurf();
      const { av } = await vereinIn(aktionId);
      // Offene "neu_zusagen", die nach neuer Zusage nicht mehr passt: Der Versand schließt sie.
      await betragAendern(aktionId);
      await legeZusageAn(db.sql, av);
      let freigeben!: () => void;
      const halt = new Promise<void>((r) => (freigeben = r));
      const versand = db.sql.begin(async (tx) => {
        await tx`select intern.benachrichtigungen_offen()`;
        await halt;
      });
      await warte(30);
      const speichern = speichernMitNeuemBetrag(b, aktionId);
      // Speichern wartet auf die vom Versand geschlossene Zeile.
      await warteAufSperren(1);
      freigeben();
      const ergebnisse = await Promise.allSettled([versand, speichern]);
      for (const e of ergebnisse) expect(e.status, String((e as PromiseRejectedResult).reason)).toBe("fulfilled");
      const z = await zeilen(av);
      expect(z.filter((x) => x.zustand === "offen")).toMatchObject([{ art: "neu_zusagen" }]);
      expect(z.filter((x) => x.zustand === "ohne_mail")).toHaveLength(1);
    }
  });

  it("Rücksetzen hält aktion_je_verein, der Versand läuft trotzdem durch", async () => {
    for (let runde = 0; runde < RUNDEN; runde++) {
      const aktionId = await entwurf();
      const { av } = await vereinIn(aktionId);
      let freigeben!: () => void;
      const halt = new Promise<void>((r) => (freigeben = r));
      const halter = db.sql.begin(async (tx) => {
        await tx`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${aktionId}`;
        await halt;
      });
      await warte(30);
      // Der Versand wartet nicht auf die gesperrte Zeile. Würde er warten, hinge der Test hier.
      await db.sql`select intern.benachrichtigungen_offen()`;
      freigeben();
      await halter;
      expect(await zeilen(av)).toMatchObject([{ art: "neu_zusagen", zustand: "offen" }]);
    }
  });
});
