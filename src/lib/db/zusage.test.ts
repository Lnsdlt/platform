import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fristenAbarbeiten } from "@/lib/fan/fristen";
import {
  freischaltenFuerTests,
  legeAktionAn,
  legeAktionJeVereinAn,
  legeAnsprechpersonAn,
  legeBetriebseinstellungAn,
  legeSponsorAn,
  legeTexteAn,
  legeVereinAn,
  legeZusageAn,
  testPruefwert,
  type Texte,
} from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imVereinsvorgang, imVereinszugang } from "./vereinsvorgang";

// Bauschritt 3, B1: Zusage des Vereins gegen eine echte Testdatenbank
// (docs/plan-bauschritt-3.md, Abschnitte 2, 3 und 10). Nur erfundene Daten (Regel 2).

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

function warte(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Wartet, bis eine andere Verbindung dieser Testdatenbank auf eine Sperre wartet. So belegt ein
 * Nebenläufigkeitstest, dass sich die beiden Abläufe wirklich überschneiden.
 */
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

async function warteAufSperre(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    const [{ n }] = await db.sql`
      select count(*)::int as n from pg_stat_activity
      where datname = ${db.name} and wait_event_type = 'Lock'`;
    if (n > 0) return;
    await warte(20);
  }
  throw new Error("Keine Verbindung wartet auf eine Sperre.");
}

interface Fall {
  sponsor: string;
  aktion: string;
  verein: string;
  av: string;
  person: string;
  sitzung: string;
}

/** Entwurfs-Aktion mit einem Verein ohne Zusage und einer angemeldeten Ansprechperson. */
async function fall(
  o: {
    sponsor?: string;
    beginn?: Date;
    ende?: Date;
    freischalten?: boolean;
  } = {},
): Promise<Fall> {
  const sponsor = o.sponsor ?? (await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`));
  const aktion = await legeAktionAn(db.sql, {
    sponsorId: sponsor,
    texte,
    beginn: o.beginn ?? new Date(Date.now() + 7 * TAG),
    ende: o.ende ?? new Date(Date.now() + 35 * TAG),
    freischalten: o.freischalten ?? false,
  });
  const verein = await legeVereinAn(db.sql, `SV Zusage ${++nummer}`);
  const av = await legeAktionJeVereinAn(db.sql, aktion, verein, false);
  const person = await legeAnsprechpersonAn(db.sql, verein);
  const sitzung = await sitzungFuer(verein, person);
  return { sponsor, aktion, verein, av, person, sitzung };
}

async function sitzungFuer(verein: string, person: string): Promise<string> {
  const sitzung = testPruefwert();
  await db.sql`
    insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
    values (${sitzung}, ${person}, ${verein}, now() + interval '7 days')`;
  return sitzung;
}

interface AktionImBereich {
  aktion_je_verein_id: string;
  zugesagt_am: string | null;
  fruehere_zusage: boolean;
  pruefwert: string | null;
  zusagetext: { version: number; text: string; pruefsumme: string } | null;
  [k: string]: unknown;
}

async function aktionen(sitzung: string): Promise<AktionImBereich[]> {
  const [{ a }] = await imVereinszugang(db.appSql, (tx) => tx`select intern.verein_aktionen(${sitzung}) as a`);
  return a as AktionImBereich[];
}

async function pruefwertFuer(f: Fall): Promise<string> {
  const eigene = (await aktionen(f.sitzung)).find((a) => a.aktion_je_verein_id === f.av);
  expect(eigene?.pruefwert).toMatch(/^[0-9a-f]{64}$/);
  return eigene!.pruefwert!;
}

async function zusagen(sitzung: string, av: string, pruefwert: string): Promise<string> {
  const [{ e }] = await imVereinszugang(
    db.appSql,
    (tx) => tx`select intern.zusagen(${sitzung}, ${av}, ${pruefwert}) as e`,
  );
  return e as string;
}

async function zugesagtAm(av: string): Promise<Date | null> {
  const [z] = await db.sql`select zugesagt_am from aktion_je_verein where id = ${av}`;
  return z.zugesagt_am as Date | null;
}

async function zusagenZahl(av: string): Promise<number> {
  const [{ n }] = await db.sql`select count(*)::int as n from zusage where aktion_je_verein_id = ${av}`;
  return n as number;
}

async function zugesagterFall(o: Parameters<typeof fall>[0] = {}): Promise<Fall> {
  const f = await fall(o);
  expect(await zusagen(f.sitzung, f.av, await pruefwertFuer(f))).toBe("zugesagt");
  return f;
}

describe("Zusagetext", () => {
  it("hat eine zweite Version als Entwurf mit Streichklausel, Version 1 bleibt unverändert", async () => {
    const zeilen = await db.sql`
      select version, text, pruefsumme from zusagetext
      where kampagnentyp = 'geld_je_teilnahme' and version in (1, 2) order by version`;
    expect(zeilen.map((z) => z.version)).toEqual([1, 2]);
    const [v1, v2] = zeilen;
    expect((v2.text as string).startsWith("ENTWURF, nicht rechtsgeprüft.")).toBe(true);
    for (const p of ["{sponsor}", "{betrag}", "{obergrenze}", "{beginn}", "{ende}", "{nachfrist}"]) {
      expect(v2.text).toContain(p);
    }
    expect(v2.text).toContain(
      "Hometurf darf ungültige Teilnahmen vor der Abrechnung streichen. Der Verein erfährt dann die Anzahl und den Grund.",
    );
    expect(v2.text).toContain(
      "Deine Bankverbindung schickst du per Mail an Hometurf. In der Plattform wird sie nicht gespeichert.",
    );
    expect(v2.text).not.toMatch(/Guthaben|Weiterleitung|Treuhand/);
    expect(v2.pruefsumme).toMatch(/^[0-9a-f]{64}$/);
    expect(v2.pruefsumme).not.toBe(v1.pruefsumme);
    expect(v1.text).not.toContain("streichen");
  });

  it("hat eine erste Version als Entwurf mit allen Platzhaltern und dem Satz zur Bankverbindung", async () => {
    const [t] = await db.sql`
      select version, text, pruefsumme from zusagetext where kampagnentyp = 'geld_je_teilnahme' order by version`;
    expect(t.version).toBe(1);
    expect((t.text as string).startsWith("ENTWURF, nicht rechtsgeprüft.")).toBe(true);
    for (const p of ["{sponsor}", "{betrag}", "{obergrenze}", "{beginn}", "{ende}", "{nachfrist}"]) {
      expect(t.text).toContain(p);
    }
    expect(t.text).toContain(
      "Deine Bankverbindung schickst du per Mail an Hometurf. In der Plattform wird sie nicht gespeichert.",
    );
    expect(t.pruefsumme).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ist unveränderlich: Ändern, Löschen und Leeren scheitern, die Version ist je Typ eindeutig", async () => {
    await expect(db.sql`update zusagetext set text = 'x'`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`delete from zusagetext`).rejects.toThrow(/unveränderlich/);
    await expect(db.sql`truncate zusagetext cascade`).rejects.toThrow(/unveränderlich/);
    await expect(
      db.sql`insert into zusagetext (kampagnentyp, version, text) values ('geld_je_teilnahme', 1, 'x')`,
    ).rejects.toThrow(/höher sein|duplicate key/);
  });

  it("nimmt nur eine neue Version an, die höher ist als alle bisherigen", async () => {
    await db.sql`insert into zusagetext (kampagnentyp, version, text)
                 select 'geld_je_teilnahme', max(version) + 5, 'ENTWURF, nicht rechtsgeprüft. Sprung'
                 from zusagetext where kampagnentyp = 'geld_je_teilnahme'`;
    await expect(
      db.sql`insert into zusagetext (kampagnentyp, version, text)
             select 'geld_je_teilnahme', max(version) - 1, 'ENTWURF, nicht rechtsgeprüft. Zurück'
             from zusagetext where kampagnentyp = 'geld_je_teilnahme'`,
    ).rejects.toThrow(/höher sein/);
  });

  it("setzt mit einer neuen Version die Zusagen nicht freigeschalteter Aktionen zurück, freigeschaltete nicht", async () => {
    const entwurf = await zugesagterFall();
    const frei = await zugesagterFall();
    await freischaltenFuerTests(db.sql, frei.aktion);
    const [{ v }] = await db.sql`select max(version) as v from zusagetext where kampagnentyp = 'geld_je_teilnahme'`;
    await db.sql`
      insert into zusagetext (kampagnentyp, version, text)
      values ('geld_je_teilnahme', ${(v as number) + 1}, ${"ENTWURF, nicht rechtsgeprüft. Neue Fassung " + nummer})`;
    expect(await zugesagtAm(entwurf.av)).toBeNull();
    expect(await zugesagtAm(frei.av)).not.toBeNull();
    // Die Zusagen bleiben als Nachweis erhalten.
    expect(await zusagenZahl(entwurf.av)).toBe(1);
    const [eigene] = await aktionen(entwurf.sitzung);
    expect(eigene.fruehere_zusage).toBe(true);
    expect(eigene.zusagetext?.version).toBe((v as number) + 1);
    // Neu zusagen geht mit dem neuen Text.
    expect(await zusagen(entwurf.sitzung, entwurf.av, eigene.pruefwert!)).toBe("zugesagt");
  });
});

describe("Zusagen", () => {
  it("legt Zusage und Momentaufnahme aus der Datenbank an und setzt zugesagt_am auf ihren Zeitpunkt", async () => {
    const f = await fall();
    const pruefwert = await pruefwertFuer(f);
    expect(await zusagen(f.sitzung, f.av, pruefwert)).toBe("zugesagt");
    const [z] = await db.sql`
      select z.*, g.betrag_cent, g.obergrenze_cent, t.version, s.name as aktueller_sponsor,
             a.beginn as a_beginn, a.ende as a_ende, a.nachfrist_stunden as a_nachfrist,
             ag.betrag_cent as a_betrag, ag.obergrenze_cent as a_obergrenze, av.zugesagt_am
      from zusage z
      join zusage_geld_je_teilnahme g on g.zusage_id = z.id
      join zusagetext t on t.id = z.zusagetext_id
      join aktion a on a.id = z.aktion_id
      join sponsor s on s.id = a.sponsor_id
      join aktion_geld_je_teilnahme ag on ag.aktion_id = a.id
      join aktion_je_verein av on av.id = z.aktion_je_verein_id
      where z.aktion_je_verein_id = ${f.av}`;
    expect(z).toMatchObject({
      aktion_id: f.aktion,
      verein_id: f.verein,
      ansprechperson_id: f.person,
      art: "erteilt",
      quelle_zusage_id: null,
      pruefwert,
    });
    expect(z.sponsor_name).toBe(z.aktueller_sponsor);
    expect(z.beginn).toEqual(z.a_beginn);
    expect(z.ende).toEqual(z.a_ende);
    expect(z.nachfrist_stunden).toBe(z.a_nachfrist);
    expect([z.betrag_cent, z.obergrenze_cent]).toEqual([z.a_betrag, z.a_obergrenze]);
    const [{ gleich }] = await db.sql`
      select av.zugesagt_am = z.zeitpunkt as gleich from aktion_je_verein av
      join zusage z on z.aktion_je_verein_id = av.id where av.id = ${f.av}`;
    expect(gleich).toBe(true);
    const [eigene] = await aktionen(f.sitzung);
    expect(eigene.zugesagt_am).not.toBeNull();
    expect(eigene.zusagetext).toBeNull();
    expect(eigene.pruefwert).toBeNull();
  });

  it("lehnt eine Abweichung ab und schreibt dann nichts", async () => {
    const f = await fall();
    expect(await zusagen(f.sitzung, f.av, testPruefwert())).toBe("geaendert");
    const alt = await pruefwertFuer(f);
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${f.aktion}`;
    expect(await zusagen(f.sitzung, f.av, alt)).toBe("geaendert");
    expect(await zusagenZahl(f.av)).toBe(0);
    expect(await zugesagtAm(f.av)).toBeNull();
    expect(await zusagen(f.sitzung, f.av, await pruefwertFuer(f))).toBe("zugesagt");
  });

  it("sagt nicht zweimal zu", async () => {
    const f = await zugesagterFall();
    const [{ pruefwert }] = await db.sql`select pruefwert from zusage where aktion_je_verein_id = ${f.av}`;
    expect(await zusagen(f.sitzung, f.av, pruefwert)).toBe("schon_zugesagt");
    expect(await zusagenZahl(f.av)).toBe(1);
  });

  it("sagt bei gleichzeitigem Doppelklick genau einmal zu", async () => {
    const f = await fall();
    const pruefwert = await pruefwertFuer(f);
    const ergebnisse = await Promise.all([1, 2, 3].map(() => zusagen(f.sitzung, f.av, pruefwert)));
    expect(ergebnisse.sort()).toEqual(["schon_zugesagt", "schon_zugesagt", "zugesagt"]);
    expect(await zusagenZahl(f.av)).toBe(1);
  });

  it("nimmt keine Zusage ohne Geldeinstellung an", async () => {
    const f = await fall();
    const pruefwert = await pruefwertFuer(f);
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${f.aktion}`;
    expect(await zusagen(f.sitzung, f.av, pruefwert)).toBe("keine_einstellungen");
    const [eigene] = await aktionen(f.sitzung);
    expect(eigene.pruefwert).toBeNull();
    expect(eigene.zusagetext).toBeNull();
    expect(await zusagenZahl(f.av)).toBe(0);
  });

  it("nimmt nach dem Ende keine Zusage mehr an, vor dem Ende auch bei laufender Aktion", async () => {
    const vorbei = await fall({
      beginn: new Date(Date.now() - 30 * TAG),
      ende: new Date(Date.now() - TAG),
    });
    expect(await zusagen(vorbei.sitzung, vorbei.av, await pruefwertFuer(vorbei))).toBe("beendet");
    expect(await zusagenZahl(vorbei.av)).toBe(0);
    const laeuft = await fall({
      beginn: new Date(Date.now() - TAG),
      ende: new Date(Date.now() + TAG),
    });
    expect(await zusagen(laeuft.sitzung, laeuft.av, await pruefwertFuer(laeuft))).toBe("zugesagt");
  });

  it("nimmt auch für eine schon freigeschaltete Aktion eine Zusage an", async () => {
    const f = await fall({ freischalten: true });
    expect(await zusagen(f.sitzung, f.av, await pruefwertFuer(f))).toBe("zugesagt");
  });
});

describe("Mandantentrennung", () => {
  it("lässt einen Verein nur eigene Aktionen sehen und zusagen", async () => {
    const a = await fall();
    const b = await fall({ sponsor: a.sponsor });
    const fremderPruefwert = await pruefwertFuer(a);
    expect(await zusagen(b.sitzung, a.av, fremderPruefwert)).toBe("ungueltig");
    expect(await zusagenZahl(a.av)).toBe(0);
    const sichtbar = await aktionen(b.sitzung);
    expect(sichtbar.map((x) => x.aktion_je_verein_id)).toEqual([b.av]);
  });

  it("verlangt eine gültige Sitzung mit aktiver Ansprechperson", async () => {
    const f = await fall();
    const pruefwert = await pruefwertFuer(f);
    expect(await zusagen(testPruefwert(), f.av, pruefwert)).toBe("ungueltig");
    expect(await aktionen(testPruefwert())).toEqual([]);
    await db.sql`update ansprechperson set ersetzt_am = now() where id = ${f.person}`;
    expect(await zusagen(f.sitzung, f.av, pruefwert)).toBe("ungueltig");
    expect(await aktionen(f.sitzung)).toEqual([]);
    expect(await zusagenZahl(f.av)).toBe(0);
  });

  it("hat RLS an und gibt die Tabellen keiner Rolle der Anwendung frei", async () => {
    const f = await fall();
    for (const tabelle of ["zusagetext", "zusage", "zusage_geld_je_teilnahme"]) {
      const [t] = await db.sql`
        select relrowsecurity, relforcerowsecurity from pg_class where oid = ${"public." + tabelle}::regclass`;
      expect({ tabelle, ...t }).toEqual({
        tabelle,
        relrowsecurity: true,
        relforcerowsecurity: true,
      });
      await expect(db.appSql.unsafe(`select * from public.${tabelle}`)).rejects.toThrow(/permission denied/);
      await expect(imVereinszugang(db.appSql, (tx) => tx.unsafe(`select * from public.${tabelle}`))).rejects.toThrow(
        /permission denied/,
      );
      await expect(
        imVereinsvorgang(db.appSql, f.verein, (tx) => tx.unsafe(`select * from public.${tabelle}`)),
      ).rejects.toThrow(/permission denied/);
    }
  });
});

describe("Nachweis", () => {
  it("lässt Zusagen und ihre Momentaufnahme nur anfügen", async () => {
    const f = await zugesagterFall();
    await expect(db.sql`update zusage set sponsor_name = 'x' where aktion_je_verein_id = ${f.av}`).rejects.toThrow(
      /nur angefügt/,
    );
    await expect(db.sql`delete from zusage where aktion_je_verein_id = ${f.av}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate zusage cascade`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`update zusage_geld_je_teilnahme set betrag_cent = 1`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`delete from zusage_geld_je_teilnahme`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate zusage_geld_je_teilnahme`).rejects.toThrow(/nur angefügt/);
  });

  it("setzt zugesagt_am nur mit einer passenden Zusage, zurücksetzen geht immer", async () => {
    const f = await fall();
    await expect(db.sql`update aktion_je_verein set zugesagt_am = now() where id = ${f.av}`).rejects.toThrow(
      /passenden Zusage/,
    );
    await expect(
      db.sql`insert into aktion_je_verein (aktion_id, verein_id, kennung, zugesagt_am)
             values (${f.aktion}, ${await legeVereinAn(db.sql, "SV Ohne")}, ${"ohne-" + nummer}, now())`,
    ).rejects.toThrow(/passenden Zusage/);
    // Zeitpunkt einer Zusage zu einer anderen Fassung passt nicht.
    const anderer = await zugesagterFall();
    await expect(
      db.sql`update aktion_je_verein set zugesagt_am = (select zeitpunkt from zusage where aktion_je_verein_id = ${anderer.av})
             where id = ${f.av}`,
    ).rejects.toThrow(/passenden Zusage/);
    await db.sql`update aktion_je_verein set zugesagt_am = null where id = ${anderer.av}`;
    expect(await zugesagtAm(anderer.av)).toBeNull();
  });

  it("lässt keine ältere Zusage wieder gelten", async () => {
    const f = await zugesagterFall();
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${f.aktion}`;
    expect(await zusagen(f.sitzung, f.av, await pruefwertFuer(f))).toBe("zugesagt");
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${f.aktion}`;
    expect(await zusagenZahl(f.av)).toBe(2);
    await expect(
      db.sql`update aktion_je_verein set zugesagt_am = (
               select zeitpunkt from zusage where aktion_je_verein_id = ${f.av} order by zeitpunkt limit 1)
             where id = ${f.av}`,
    ).rejects.toThrow(/passenden Zusage/);
  });

  it("hält eine Zusage mit fremder Ansprechperson oder fremdem Verein schon im Schema ab", async () => {
    const a = await fall();
    const b = await fall();
    const [t] = await db.sql`select id from zusagetext order by version desc limit 1`;
    await expect(
      db.sql`insert into zusage (aktion_je_verein_id, aktion_id, verein_id, zusagetext_id, ansprechperson_id, art,
               pruefwert, sponsor_name, beginn, ende, nachfrist_stunden)
             values (${a.av}, ${a.aktion}, ${a.verein}, ${t.id}, ${b.person}, 'erteilt', ${testPruefwert()},
               'x', now(), now() + interval '1 day', 0)`,
    ).rejects.toThrow(/foreign key/);
    await expect(
      db.sql`insert into zusage (aktion_je_verein_id, aktion_id, verein_id, zusagetext_id, ansprechperson_id, art,
               pruefwert, sponsor_name, beginn, ende, nachfrist_stunden)
             values (${a.av}, ${a.aktion}, ${b.verein}, ${t.id}, ${b.person}, 'erteilt', ${testPruefwert()},
               'x', now(), now() + interval '1 day', 0)`,
    ).rejects.toThrow(/foreign key/);
  });
});

describe("Rücksetzen vor der Freischaltung", () => {
  const aenderungen: [string, (f: Fall) => Promise<unknown>][] = [
    ["Beginn", (f) => db.sql`update aktion set beginn = beginn + interval '1 hour' where id = ${f.aktion}`],
    ["Ende", (f) => db.sql`update aktion set ende = ende + interval '1 hour' where id = ${f.aktion}`],
    ["Nachfrist", (f) => db.sql`update aktion set nachfrist_stunden = nachfrist_stunden + 1 where id = ${f.aktion}`],
    [
      "Sponsor der Aktion",
      async (f) =>
        db.sql`update aktion set sponsor_id = ${await legeSponsorAn(db.sql, `Anderer Sponsor ${++nummer}`)}
               where id = ${f.aktion}`,
    ],
    [
      "Betrag",
      (f) => db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${f.aktion}`,
    ],
    [
      "Obergrenze",
      (f) =>
        db.sql`update aktion_geld_je_teilnahme set obergrenze_cent = obergrenze_cent + 1 where aktion_id = ${f.aktion}`,
    ],
    ["Löschen der Geldeinstellung", (f) => db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${f.aktion}`],
    ["Sponsorname", (f) => db.sql`update sponsor set name = name || ' neu' where id = ${f.sponsor}`],
  ];

  it("hat für jede Spalte der Momentaufnahme einen Rücksetz-Test", async () => {
    // Spalten, die keine Werte der Aktion festhalten, sondern die Zusage selbst beschreiben.
    const ohneMomentaufnahme = [
      "id",
      "aktion_je_verein_id",
      "aktion_id",
      "verein_id",
      "zusagetext_id",
      "ansprechperson_id",
      "zeitpunkt",
      "art",
      "quelle_zusage_id",
      "pruefwert",
      "zusage_id",
    ];
    const spalten = await db.sql`
      select table_name || '.' || column_name as spalte from information_schema.columns
      where table_schema = 'public' and table_name in ('zusage', 'zusage_geld_je_teilnahme')
        and not (column_name = any(${ohneMomentaufnahme}))
      order by 1`;
    // Jede Spalte gehört zu einem der Fälle unten. Kommt eine hinzu, braucht sie Trigger und Test.
    const abgedeckt: Record<string, string> = {
      "zusage.sponsor_name": "Sponsorname",
      "zusage.beginn": "Beginn",
      "zusage.ende": "Ende",
      "zusage.nachfrist_stunden": "Nachfrist",
      "zusage_geld_je_teilnahme.betrag_cent": "Betrag",
      "zusage_geld_je_teilnahme.obergrenze_cent": "Obergrenze",
    };
    expect(spalten.map((z) => z.spalte)).toEqual(Object.keys(abgedeckt).sort());
    for (const fallName of Object.values(abgedeckt)) {
      expect(aenderungen.map(([was]) => was)).toContain(fallName);
    }
  });

  for (const [was, aendern] of aenderungen) {
    it(`setzt bei einer Änderung von ${was} die Zusage zurück und behält den Nachweis`, async () => {
      const f = await zugesagterFall();
      await aendern(f);
      expect(await zugesagtAm(f.av)).toBeNull();
      expect(await zusagenZahl(f.av)).toBe(1);
    });
  }

  it("setzt beim Anlegen einer Geldeinstellung zurück", async () => {
    // Ohne Geldeinstellung lässt die Datenbank keine Zusage gelten. Der Rücksetz-Trigger bleibt
    // als zweite Sicherung. Um ihn allein zu prüfen, wird die Prüfung von zugesagt_am hier nur in
    // dieser Transaktion abgeschaltet.
    const f = await zugesagterFall();
    await db.sql`delete from aktion_geld_je_teilnahme where aktion_id = ${f.aktion}`;
    await db.sql.begin(async (tx) => {
      await tx`alter table aktion_je_verein disable trigger aktion_je_verein_zugesagt_pruefen`;
      await tx`
        update aktion_je_verein av set zugesagt_am = z.zeitpunkt from zusage z
        where z.aktion_je_verein_id = av.id and av.id = ${f.av}`;
      await tx`alter table aktion_je_verein enable trigger aktion_je_verein_zugesagt_pruefen`;
    });
    expect(await zugesagtAm(f.av)).not.toBeNull();
    await db.sql`
      insert into aktion_geld_je_teilnahme (aktion_id, betrag_cent, obergrenze_cent) values (${f.aktion}, 300, 50000)`;
    expect(await zugesagtAm(f.av)).toBeNull();
  });

  it("lässt ein Rücksetzen durch kein Update aufheben, auch wenn die Werte wieder gleich sind", async () => {
    const wiederSetzen = (f: Fall) => db.sql`
      update aktion_je_verein av set zugesagt_am = (
        select z.zeitpunkt from zusage z where z.aktion_je_verein_id = av.id order by z.zeitpunkt desc limit 1)
      where av.id = ${f.av}`;
    const f = await zugesagterFall();
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${f.aktion}`;
    await expect(wiederSetzen(f)).rejects.toThrow(/passenden Zusage/);
    // Auch mit wieder gleichen Werten muss der Verein aktiv neu zusagen (Plan, Abschnitt 3).
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent - 1 where aktion_id = ${f.aktion}`;
    await expect(wiederSetzen(f)).rejects.toThrow(/passenden Zusage/);
    // Auch nicht nach neuer Version und Freischaltung.
    const g = await zugesagterFall();
    await db.sql`
      insert into zusagetext (kampagnentyp, version, text)
      select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Wieder " + ++nummer}
      from zusagetext where kampagnentyp = 'geld_je_teilnahme'`;
    expect(await zugesagtAm(g.av)).toBeNull();
    await freischaltenFuerTests(db.sql, g.aktion);
    await expect(wiederSetzen(g)).rejects.toThrow(/passenden Zusage/);
    // Neu zusagen geht in beiden Fällen.
    expect(await zusagen(f.sitzung, f.av, await pruefwertFuer(f))).toBe("zugesagt");
    expect(await zusagen(g.sitzung, g.av, await pruefwertFuer(g))).toBe("zugesagt");
  });

  it("lässt zugesagt_am nur mit einer Zusage aus derselben Transaktion zu, die zu den Werten passt", async () => {
    const f = await fall();
    // Eine passende Zusage, aber in einer früheren Transaktion angelegt.
    await db.sql`
      insert into zusage (aktion_je_verein_id, aktion_id, verein_id, zusagetext_id, ansprechperson_id, art, pruefwert,
                          sponsor_name, beginn, ende, nachfrist_stunden)
      select av.id, av.aktion_id, av.verein_id, t.id, ${f.person}, 'erteilt',
        intern.zusage_pruefwert(t.version, t.pruefsumme, g.betrag_cent, g.obergrenze_cent, a.beginn, a.ende,
                                a.nachfrist_stunden, s.name),
        s.name, a.beginn, a.ende, a.nachfrist_stunden
      from aktion_je_verein av join aktion a on a.id = av.aktion_id join sponsor s on s.id = a.sponsor_id
      join aktion_geld_je_teilnahme g on g.aktion_id = a.id
      cross join lateral (select id, version, pruefsumme from zusagetext order by version desc limit 1) t
      where av.id = ${f.av}`;
    await expect(
      db.sql`update aktion_je_verein set zugesagt_am = (select zeitpunkt from zusage where aktion_je_verein_id = ${f.av})
             where id = ${f.av}`,
    ).rejects.toThrow(/passenden Zusage/);
    // In derselben Transaktion, aber mit falschem Prüfwert.
    await expect(
      db.sql.begin(async (tx) => {
        await tx`
          insert into zusage (aktion_je_verein_id, aktion_id, verein_id, zusagetext_id, ansprechperson_id, art,
                              pruefwert, sponsor_name, beginn, ende, nachfrist_stunden)
          select z.aktion_je_verein_id, z.aktion_id, z.verein_id, z.zusagetext_id, z.ansprechperson_id, 'erteilt',
                 ${testPruefwert()}, z.sponsor_name, z.beginn, z.ende, z.nachfrist_stunden
          from zusage z where z.aktion_je_verein_id = ${f.av}`;
        await tx`update aktion_je_verein set zugesagt_am = now() where id = ${f.av}`;
      }),
    ).rejects.toThrow(/passenden Zusage/);
    // Der Weg der Testdaten: alles in einer Transaktion.
    await legeZusageAn(db.sql, f.av);
    expect(await zugesagtAm(f.av)).not.toBeNull();
  });

  it("setzt bei Änderungen ohne Einfluss auf die Zusage nicht zurück", async () => {
    const f = await zugesagterFall();
    await db.sql`update aktion set titel = titel || ' neu' where id = ${f.aktion}`;
    await db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent where aktion_id = ${f.aktion}`;
    await db.sql`update sponsor set name = name where id = ${f.sponsor}`;
    expect(await zugesagtAm(f.av)).not.toBeNull();
  });

  it("setzt den Sponsornamen für alle Entwurfs-Aktionen des Sponsors zurück", async () => {
    const a = await zugesagterFall();
    const b = await zugesagterFall({ sponsor: a.sponsor });
    const fremd = await zugesagterFall();
    await db.sql`update sponsor set name = name || ' neu' where id = ${a.sponsor}`;
    expect(await zugesagtAm(a.av)).toBeNull();
    expect(await zugesagtAm(b.av)).toBeNull();
    expect(await zugesagtAm(fremd.av)).not.toBeNull();
  });

  it("sperrt den Sponsornamen, solange eine freigeschaltete Aktion an ihm hängt", async () => {
    const a = await zugesagterFall();
    const b = await zugesagterFall({ sponsor: a.sponsor });
    await freischaltenFuerTests(db.sql, b.aktion);
    await expect(db.sql`update sponsor set name = name || ' neu' where id = ${a.sponsor}`).rejects.toThrow(
      /Name des Sponsors ist gesperrt/,
    );
    expect(await zugesagtAm(a.av)).not.toBeNull();
    expect(await zugesagtAm(b.av)).not.toBeNull();
  });

  it("lässt die Werte nach der Freischaltung gesperrt, die Zusage bleibt", async () => {
    const f = await zugesagterFall();
    await freischaltenFuerTests(db.sql, f.aktion);
    await expect(db.sql`update aktion set ende = ende + interval '1 hour' where id = ${f.aktion}`).rejects.toThrow();
    await expect(
      db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${f.aktion}`,
    ).rejects.toThrow();
    expect(await zugesagtAm(f.av)).not.toBeNull();
  });
});

describe("Nebenläufigkeit", () => {
  /**
   * Hält eine Änderung in einer offenen Transaktion, startet währenddessen die Zusage und
   * schließt die Transaktion erst, wenn die Zusage wartet. Die Zusage muss die Änderung sehen.
   */
  async function aenderungVorZusage(f: Fall, aendern: (tx: typeof db.sql) => Promise<unknown>) {
    const pruefwert = await pruefwertFuer(f);
    let zusage: Promise<string> | undefined;
    await db.sql.begin(async (tx) => {
      await aendern(tx as unknown as typeof db.sql);
      zusage = zusagen(f.sitzung, f.av, pruefwert);
      await warteAufSperre();
    });
    return zusage!;
  }

  it("lehnt eine Zusage ab, die während einer Änderung von Betrag, Ende, Sponsorname oder Zusagetext wartet", async () => {
    const faelle: [string, (f: Fall) => (tx: typeof db.sql) => Promise<unknown>][] = [
      [
        "Geld",
        (f) => (tx) =>
          tx`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${f.aktion}`,
      ],
      ["Aktion", (f) => (tx) => tx`update aktion set ende = ende + interval '1 hour' where id = ${f.aktion}`],
      ["Sponsorname", (f) => (tx) => tx`update sponsor set name = name || ' neu' where id = ${f.sponsor}`],
      [
        "Zusagetext",
        () => (tx) => tx`
          insert into zusagetext (kampagnentyp, version, text)
          select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Fassung " + ++nummer}
          from zusagetext where kampagnentyp = 'geld_je_teilnahme'`,
      ],
    ];
    for (const [was, aendern] of faelle) {
      const f = await fall();
      expect(await aenderungVorZusage(f, aendern(f)), was).toBe("geaendert");
      expect(await zusagenZahl(f.av), was).toBe(0);
      expect(await zugesagtAm(f.av), was).toBeNull();
    }
  });

  it("setzt eine Zusage zurück, die vor einer wartenden Änderung gespeichert wurde", async () => {
    const faelle: [string, (f: Fall) => Promise<unknown>][] = [
      [
        "Geld",
        (f) => db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${f.aktion}`,
      ],
      ["Aktion", (f) => db.sql`update aktion set ende = ende + interval '1 hour' where id = ${f.aktion}`],
      ["Sponsorname", (f) => db.sql`update sponsor set name = name || ' neu' where id = ${f.sponsor}`],
      [
        "Zusagetext",
        () => db.sql`
          insert into zusagetext (kampagnentyp, version, text)
          select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Fassung " + ++nummer}
          from zusagetext where kampagnentyp = 'geld_je_teilnahme'`,
      ],
    ];
    for (const [was, aendern] of faelle) {
      const f = await fall();
      const pruefwert = await pruefwertFuer(f);
      let aenderung: Promise<unknown> | undefined;
      await db.appSql.begin(async (tx) => {
        await tx`set local role verein_zugang`;
        const [{ e }] = await tx`select intern.zusagen(${f.sitzung}, ${f.av}, ${pruefwert}) as e`;
        expect(e, was).toBe("zugesagt");
        // Promise.resolve startet die Abfrage sofort. postgres.js führt sie sonst erst beim Warten aus.
        aenderung = Promise.resolve(aendern(f));
        await warteAufSperre();
      });
      await aenderung;
      expect(await zusagenZahl(f.av), was).toBe(1);
      expect(await zugesagtAm(f.av), was).toBeNull();
    }
  });

  it("läuft bei vielen gleichzeitigen Zusagen und Änderungen ohne Deadlock", async () => {
    const fehler: unknown[] = [];
    const merke = (p: Promise<unknown>) => p.catch((e) => fehler.push(e));
    // Zwei gleichzeitige neue Versionen dürfen an der eindeutigen oder höheren Version scheitern.
    const versionFehler: unknown[] = [];
    const merkeVersion = (p: Promise<unknown>) =>
      p.catch((e) => {
        const code = (e as { code?: string }).code;
        (code === "23505" || /höher sein/.test(String((e as Error).message)) ? versionFehler : fehler).push(e);
      });
    for (let runde = 0; runde < 8; runde++) {
      const a = await fall();
      const b = await fall({ sponsor: a.sponsor });
      const [pa, pb] = [await pruefwertFuer(a), await pruefwertFuer(b)];
      await Promise.all([
        merke(zusagen(a.sitzung, a.av, pa)),
        merke(zusagen(b.sitzung, b.av, pb)),
        merke(db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${a.aktion}`),
        merke(db.sql`update aktion set ende = ende + interval '1 hour' where id = ${b.aktion}`),
        merke(db.sql`update sponsor set name = name || ' x' where id = ${a.sponsor}`),
        merkeVersion(
          db.sql`insert into zusagetext (kampagnentyp, version, text)
                 select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Runde " + ++nummer}
                 from zusagetext where kampagnentyp = 'geld_je_teilnahme'`,
        ),
      ]);
    }
    // Kein anderer Fehler, also auch kein Deadlock.
    expect(fehler).toEqual([]);
    // Endzustand: Jede gültige Zusage passt zu den Werten, die jetzt gelten.
    const unpassend = await db.sql`
      select av.id from aktion_je_verein av
      join aktion a on a.id = av.aktion_id
      join sponsor s on s.id = a.sponsor_id
      join aktion_geld_je_teilnahme g on g.aktion_id = a.id
      cross join lateral (select z.pruefwert from zusage z where z.aktion_je_verein_id = av.id
                          order by z.zeitpunkt desc limit 1) z
      cross join lateral (select t.version, t.pruefsumme from zusagetext t where t.kampagnentyp = a.kampagnentyp
                          order by t.version desc limit 1) t
      where av.zugesagt_am is not null and a.status = 'entwurf'
        and z.pruefwert <> intern.zusage_pruefwert(t.version, t.pruefsumme, g.betrag_cent, g.obergrenze_cent,
                                                   a.beginn, a.ende, a.nachfrist_stunden, s.name)`;
    expect(unpassend).toEqual([]);
  });

  it("verklemmt nicht, wenn die Zusage mitten in ihren Sperren steht und eine Änderung dazukommt", async () => {
    // Eine dritte Transaktion hält jeweils eine der Zeilen, die intern.zusagen nacheinander sperrt.
    // Die Zusage hält dann alle Sperren davor und wartet. Erst danach kommt die Änderung, und erst
    // wenn auch sie wartet oder fertig ist, wird die dritte Transaktion beendet.
    const halte: Record<string, (f: Fall, tx: typeof db.sql) => Promise<unknown>> = {
      Sponsor: (f, tx) => tx`select 1 from sponsor where id = ${f.sponsor} for update`,
      Geld: (f, tx) => tx`select 1 from aktion_geld_je_teilnahme where aktion_id = ${f.aktion} for update`,
      Aktion: (f, tx) => tx`select 1 from aktion where id = ${f.aktion} for update`,
      AktionJeVerein: (f, tx) => tx`select 1 from aktion_je_verein where id = ${f.av} for update`,
      Ansprechperson: (f, tx) => tx`select 1 from ansprechperson where id = ${f.person} for update`,
    };
    const aendere: Record<string, (f: Fall) => Promise<unknown>> = {
      Geld: (f) =>
        db.sql`update aktion_geld_je_teilnahme set betrag_cent = betrag_cent + 1 where aktion_id = ${f.aktion}`,
      Aktion: (f) => db.sql`update aktion set ende = ende + interval '1 hour' where id = ${f.aktion}`,
      Sponsorname: (f) => db.sql`update sponsor set name = name || ' neu' where id = ${f.sponsor}`,
      Zusagetext: () => db.sql`
        insert into zusagetext (kampagnentyp, version, text)
        select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Mitte " + ++nummer}
        from zusagetext where kampagnentyp = 'geld_je_teilnahme'`,
    };
    // Auch mit schon bestehender Zusage: Dann fasst das Rücksetzen die Zeile aktion_je_verein an,
    // die die Zusage ebenfalls sperrt, bevor sie "schon_zugesagt" antwortet.
    for (const vorherZugesagt of [false, true])
      for (const [gehalten, halten] of Object.entries(halte)) {
        for (const [geaendert, aendern] of Object.entries(aendere)) {
          const fall_ = `${gehalten} gehalten, ${geaendert} geändert, vorher zugesagt: ${vorherZugesagt}`;
          const f = await fall();
          const pruefwert = await pruefwertFuer(f);
          if (vorherZugesagt) expect(await zusagen(f.sitzung, f.av, pruefwert)).toBe("zugesagt");
          let zusage: Promise<string> | undefined;
          let aenderung: Promise<unknown> | undefined;
          await db.sql.begin(async (tx) => {
            await halten(f, tx as unknown as typeof db.sql);
            zusage = zusagen(f.sitzung, f.av, pruefwert);
            await warteAufSperren(1);
            let fertig = false;
            aenderung = Promise.resolve(aendern(f)).finally(() => {
              fertig = true;
            });
            await warteAufSperren(2, () => fertig);
          });
          const [z, a] = await Promise.allSettled([zusage!, aenderung!]);
          expect(z, fall_).toMatchObject({ status: "fulfilled" });
          expect(a, fall_).toMatchObject({ status: "fulfilled" });
          expect(vorherZugesagt ? ["schon_zugesagt", "geaendert"] : ["zugesagt", "geaendert"], fall_).toContain(
            (z as PromiseFulfilledResult<string>).value,
          );
          // Wie auch immer die Reihenfolge war: Die Änderung setzt eine Zusage zurück.
          expect(await zugesagtAm(f.av), fall_).toBeNull();
        }
      }
  });

  it("lässt keine Zusage zur alten Version durch, wenn eine neue Version gerade eingespielt wird", async () => {
    // Die neue Version ist eingefügt, aber noch nicht gespeichert. Erst danach entsteht eine
    // Aktion; ihr Trigger hat sie also nicht gesehen. Die Zusage muss auf die neue Version warten.
    let zusage: Promise<string> | undefined;
    let f: Fall | undefined;
    await db.sql.begin(async (tx) => {
      await tx`
        insert into zusagetext (kampagnentyp, version, text)
        select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Offen " + ++nummer}
        from zusagetext where kampagnentyp = 'geld_je_teilnahme'`;
      f = await fall();
      const alterPruefwert = await pruefwertFuer(f);
      zusage = zusagen(f.sitzung, f.av, alterPruefwert);
      await warteAufSperre();
    });
    expect(await zusage!).toBe("geaendert");
    expect(await zusagenZahl(f!.av)).toBe(0);
    // Mit dem neuen Text geht es.
    const [eigene] = await aktionen(f!.sitzung);
    const [{ v }] = await db.sql`select max(version) as v from zusagetext where kampagnentyp = 'geld_je_teilnahme'`;
    expect(eigene.zusagetext?.version).toBe(v);
    expect(await zusagen(f!.sitzung, f!.av, eigene.pruefwert!)).toBe("zugesagt");
  });

  it("verklemmt nicht, wenn der Sponsorname mitten in seinen Sperren auf eine neue Version trifft", async () => {
    // Zwei Entwurfs-Aktionen eines Sponsors. Eine dritte Transaktion hält die mit der höheren id.
    // Der Trigger auf den Sponsornamen sperrt nach id aufsteigend, hält also die erste und wartet.
    // Dann kommt eine neue Version, deren Trigger ebenfalls aufsteigend sperrt. Bei falscher
    // Reihenfolge in einem der beiden Trigger entstünde ein Deadlock.
    const a = await zugesagterFall();
    const b = await zugesagterFall({ sponsor: a.sponsor });
    const hoehere = a.aktion > b.aktion ? a.aktion : b.aktion;
    let name: Promise<unknown> | undefined;
    let version: Promise<unknown> | undefined;
    await db.sql.begin(async (tx) => {
      await tx`select 1 from aktion where id = ${hoehere} for update`;
      name = Promise.resolve(db.sql`update sponsor set name = name || ' neu' where id = ${a.sponsor}`);
      await warteAufSperren(1);
      version = Promise.resolve(db.sql`
        insert into zusagetext (kampagnentyp, version, text)
        select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Mitte " + ++nummer}
        from zusagetext where kampagnentyp = 'geld_je_teilnahme'`);
      await warteAufSperren(2);
    });
    const [n, v] = await Promise.allSettled([name!, version!]);
    expect(n).toMatchObject({ status: "fulfilled" });
    expect(v).toMatchObject({ status: "fulfilled" });
    expect(await zugesagtAm(a.av)).toBeNull();
    expect(await zugesagtAm(b.av)).toBeNull();
  });

  it("ändert Sponsorname, Aktion und Zusagetext gleichzeitig ohne Deadlock, in beiden Reihenfolgen", async () => {
    const neueVersion = (tx: typeof db.sql) => tx`
      insert into zusagetext (kampagnentyp, version, text)
      select 'geld_je_teilnahme', max(version) + 1, ${"ENTWURF, nicht rechtsgeprüft. Paar " + ++nummer}
      from zusagetext where kampagnentyp = 'geld_je_teilnahme'`;
    const wege: Record<string, (f: Fall) => (tx: typeof db.sql) => Promise<unknown>> = {
      Sponsorname: (f) => (tx) => tx`update sponsor set name = name || ' neu' where id = ${f.sponsor}`,
      Aktion: (f) => (tx) => tx`update aktion set ende = ende + interval '1 hour' where id = ${f.aktion}`,
      Zusagetext: () => neueVersion,
    };
    const paare: [string, string][] = [
      ["Sponsorname", "Aktion"],
      ["Aktion", "Sponsorname"],
      ["Sponsorname", "Zusagetext"],
      ["Zusagetext", "Sponsorname"],
    ];
    for (const [zuerst, danach] of paare) {
      const f = await zugesagterFall();
      let zweiter: Promise<unknown> | undefined;
      await db.sql.begin(async (tx) => {
        await wege[zuerst](f)(tx as unknown as typeof db.sql);
        zweiter = Promise.resolve(wege[danach](f)(db.sql));
        await warteAufSperre();
      });
      await expect(zweiter!, `${zuerst} vor ${danach}`).resolves.toBeDefined();
      expect(await zugesagtAm(f.av), `${zuerst} vor ${danach}`).toBeNull();
      expect(await zusagenZahl(f.av)).toBe(1);
    }
  });
});

describe("Keine Bankverbindung (Regel 13)", () => {
  it("hat keine Spalte und keine Tabelle für Bankdaten", async () => {
    const treffer = await db.sql`
      select table_schema || '.' || table_name || '.' || column_name as wo from information_schema.columns
      where table_schema in ('public', 'intern') and (column_name ~* '(iban|bic|konto|bank)' or table_name ~* '(iban|bic|konto|bank)')`;
    expect(treffer).toEqual([]);
  });
});

describe("Auskunft und Löschen", () => {
  it("lässt Zusagen stehen, wenn nach normalem Ersetzen die Frist Name und Mail entfernt", async () => {
    const sponsor = await legeSponsorAn(db.sql, `Beispiel Stadtwerke ${++nummer}`);
    const aktion = await legeAktionAn(db.sql, {
      sponsorId: sponsor,
      texte,
      freischalten: false,
    });
    const verein = await legeVereinAn(db.sql, `SV Frist ${++nummer}`);
    const [{ id: person }] = await db.sql`
      insert into ansprechperson (verein_id, vorname, nachname, email, erstellt_am)
      values (${verein}, 'Erika', 'Beispiel', ${`frist-${++nummer}@beispiel.invalid`}, now() - interval '200 days')
      returning id`;
    const av = await legeAktionJeVereinAn(db.sql, aktion, verein);
    // Ersetzt ohne sofortiges Löschen, vor mehr als der Frist (Testwert 90 Tage).
    await db.sql`update ansprechperson set ersetzt_am = now() - interval '91 days' where id = ${person}`;
    await fristenAbarbeiten({ sql: db.appSql });
    const [p] =
      await db.sql`select vorname, nachname, email, daten_entfernt_am from ansprechperson where id = ${person}`;
    expect(p).toMatchObject({ vorname: null, nachname: null, email: null });
    expect(p.daten_entfernt_am).not.toBeNull();
    const [z] = await db.sql`select ansprechperson_id from zusage where aktion_je_verein_id = ${av}`;
    expect(z.ansprechperson_id).toBe(person);
    expect(await zugesagtAm(av)).not.toBeNull();
    const [{ a }] = await db.sql`select intern.ansprechperson_auskunft(${person}) as a`;
    expect(a.zusagen).toHaveLength(1);
  });

  it("enthält die Zusagen der Person und lässt sie nach dem Löschen ohne Personendaten stehen", async () => {
    const f = await zugesagterFall();
    const [{ a }] = await db.sql`select intern.ansprechperson_auskunft(${f.person}) as a`;
    expect(a.zusagen).toHaveLength(1);
    expect(a.zusagen[0]).toMatchObject({
      art: "erteilt",
      zusagetext_version: expect.any(Number),
    });
    const [{ a: ueberSitzung }] = await imVereinszugang(
      db.appSql,
      (tx) => tx`select intern.verein_auskunft(${f.sitzung}) as a`,
    );
    expect(ueberSitzung.zusagen).toEqual(a.zusagen);

    const [{ neu }] = await db.sql`
      select intern.ansprechperson_ersetzen(${f.person}, 'Max', 'Beispiel', ${`neu-${++nummer}@beispiel.invalid`}, true) as neu`;
    const [p] = await db.sql`select vorname, nachname, email from ansprechperson where id = ${f.person}`;
    expect(p).toEqual({ vorname: null, nachname: null, email: null });
    expect(await zusagenZahl(f.av)).toBe(1);
    expect(await zugesagtAm(f.av)).not.toBeNull();
    // Die Auskunft der neuen Person enthält die Zusage der Vorgängerin nicht.
    const [{ a: nachfolge }] = await db.sql`select intern.ansprechperson_auskunft(${neu}) as a`;
    expect(nachfolge.zusagen).toEqual([]);
  });
});
