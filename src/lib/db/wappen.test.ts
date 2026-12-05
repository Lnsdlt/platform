import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fristenAbarbeiten } from "@/lib/fan/fristen";
import { legeAnsprechpersonAn, legeBetriebseinstellungAn, legeVereinAn, testPruefwert } from "./testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";
import { imVereinszugang } from "./vereinsvorgang";

// Bauschritt 3, C: Wappen und Farbe in der Datenbank (docs/plan-bauschritt-3.md, Abschnitte 2,
// 4 und 8). Sperren, Fristen, Begrenzung, Mandantentrennung und Auskunft. Erfundene Daten.

let db: Testdatenbank;
let bild: Buffer;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
  bild = await sharp({ create: { width: 8, height: 6, channels: 3, background: "#00aa00" } })
    .png()
    .toBuffer();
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

interface Verein {
  verein: string;
  person: string;
  sitzung: string;
}

async function verein(): Promise<Verein> {
  const v = await legeVereinAn(db.sql, `SV Bild ${++nummer}`);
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

const alsVerein = <T>(arbeit: Parameters<typeof imVereinszugang<T>>[1]) => imVereinszugang<T>(db.appSql, arbeit);

async function zaehlen(sitzung: string): Promise<string> {
  const [{ e }] = await alsVerein((tx) => tx`select intern.verein_upload_zaehlen(${sitzung}) as e`);
  return e as string;
}

async function speichern(sitzung: string, png: Buffer = bild, rechte = true): Promise<string> {
  const [{ e }] = await alsVerein(
    (tx) => tx`select intern.verein_wappen_speichern(${sitzung}, ${png}, 8, 6, ${rechte}) as e`,
  );
  return e as string;
}

async function farbe(sitzung: string, f: string, s = "weiss"): Promise<string> {
  const [{ e }] = await alsVerein((tx) => tx`select intern.verein_farbe_setzen(${sitzung}, ${f}, ${s}) as e`);
  return e as string;
}

/** Wappen direkt mit Zeitpunkt anlegen, für Fristen. */
async function altesWappen(v: Verein, vorTagen: number, farbwert: string): Promise<string> {
  const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: farbwert } })
    .png()
    .toBuffer();
  const [{ id }] = await db.sql`
    insert into vereinsbild (verein_id, png, breite, hoehe, rechte_bestaetigt_am, hochgeladen_von, hochgeladen_am)
    values (${v.verein}, ${png}, 4, 4, now(), ${v.person}, now() - make_interval(days => ${vorTagen}))
    returning id`;
  return id;
}

async function wappenIds(v: string): Promise<string[]> {
  return (await db.sql`select id from vereinsbild where verein_id = ${v} order by nummer`).map((r) => r.id);
}

describe("Tabellen vereinsbild und vereinsfarbe", () => {
  it("speichert nur PNG, berechnet die Prüfsumme selbst und sperrt Ändern und Leeren", async () => {
    const v = await verein();
    expect(await speichern(v.sitzung)).toBe("gespeichert");
    const [w] =
      await db.sql`select id, pruefsumme, encode(sha256(png), 'hex') as soll from vereinsbild where verein_id = ${v.verein}`;
    expect(w.pruefsumme).toBe(w.soll);
    await expect(
      alsVerein(
        (tx) => tx`select intern.verein_wappen_speichern(${v.sitzung}, ${Buffer.from("GIF89a-kein-png")}, 8, 6, true)`,
      ),
    ).rejects.toThrow(/check constraint/);
    await expect(db.sql`update vereinsbild set breite = 7 where id = ${w.id}`).rejects.toThrow(/nicht geändert/);
    await expect(db.sql`truncate vereinsbild`).rejects.toThrow(/nicht geleert/);
    await expect(db.sql`delete from vereinsbild where id = ${w.id}`).rejects.toThrow(/nach der Frist/);

    expect(await farbe(v.sitzung, "#112233")).toBe("gespeichert");
    await expect(db.sql`update vereinsfarbe set farbe = '#000000' where verein_id = ${v.verein}`).rejects.toThrow(
      /nur angefügt/,
    );
    await expect(db.sql`delete from vereinsfarbe where verein_id = ${v.verein}`).rejects.toThrow(/nur angefügt/);
    await expect(db.sql`truncate vereinsfarbe`).rejects.toThrow(/nur angefügt/);
    await expect(farbe(v.sitzung, "#GGGGGG")).rejects.toThrow(/check constraint/);
    await expect(farbe(v.sitzung, "#112233", "grau")).rejects.toThrow(/check constraint/);
  });

  it("speichert ohne Rechte-Häkchen nichts und eine Wiederholung nicht erneut", async () => {
    const v = await verein();
    expect(await speichern(v.sitzung, bild, false)).toBe("ungueltig");
    expect(await speichern(v.sitzung)).toBe("gespeichert");
    expect(await speichern(v.sitzung)).toBe("unveraendert");
    expect(await wappenIds(v.verein)).toHaveLength(1);
  });

  it("löscht ein ersetztes Wappen erst nach der Frist, das geltende nie", async () => {
    const v = await verein();
    const alt = await altesWappen(v, 40, "#111111");
    const ersetzt = await altesWappen(v, 31, "#222222");
    const jung = await altesWappen(v, 10, "#333333");
    const neu = await altesWappen(v, 0, "#444444");
    // "alt" ist seit 31 Tagen ersetzt, "ersetzt" seit 10 Tagen, "jung" seit heute.
    await expect(db.sql`delete from vereinsbild where id = ${ersetzt}`).rejects.toThrow(/nach der Frist/);
    await expect(db.sql`delete from vereinsbild where id = ${neu}`).rejects.toThrow(/nach der Frist/);
    await fristenAbarbeiten({ sql: db.appSql });
    expect(await wappenIds(v.verein)).toEqual([ersetzt, jung, neu]);
    // Ein einzelnes altes Wappen bleibt, auch wenn es sehr alt ist.
    const w = await verein();
    const einziges = await altesWappen(w, 400, "#555555");
    await fristenAbarbeiten({ sql: db.appSql });
    expect(await wappenIds(w.verein)).toEqual([einziges]);
    expect(alt).toBeDefined();
  });
});

describe("Begrenzung der Uploads (H7)", () => {
  it("lässt 10 Versuche je Tag zu, am Folgetag wieder einen", async () => {
    const v = await verein();
    for (let i = 0; i < 10; i++) expect(await zaehlen(v.sitzung)).toBe("erlaubt");
    expect(await zaehlen(v.sitzung)).toBe("begrenzt");
    // Die zehn Versuche auf gestern legen (Berliner Tag): heute geht es wieder.
    await db.sql`update upload_versuch set zeitpunkt = zeitpunkt - interval '1 day' where verein_id = ${v.verein}`;
    expect(await zaehlen(v.sitzung)).toBe("erlaubt");
  });

  it("zählt gleichzeitige Versuche nacheinander", async () => {
    const v = await verein();
    for (let i = 0; i < 9; i++) await zaehlen(v.sitzung);
    let ergebnisse: Promise<string[]> | undefined;
    await db.sql.begin(async (tx) => {
      await tx`select 1 from verein where id = ${v.verein} for no key update`;
      ergebnisse = Promise.all([zaehlen(v.sitzung), zaehlen(v.sitzung)]);
      await warteAufSperren(2);
    });
    expect((await ergebnisse!).sort()).toEqual(["begrenzt", "erlaubt"]);
    const [{ n }] = await db.sql`select count(*)::int as n from upload_versuch where verein_id = ${v.verein}`;
    expect(n).toBe(10);
  });

  it("löscht Versuche erst nach Ende ihres Tages in Europe/Berlin", async () => {
    const v = await verein();
    const tagesbeginn = db.sql`(date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin')`;
    await db.sql`
      insert into upload_versuch (verein_id, zeitpunkt) values
        (${v.verein}, ${tagesbeginn}),
        (${v.verein}, ${tagesbeginn} - interval '1 second'),
        (${v.verein}, now())`;
    await fristenAbarbeiten({ sql: db.appSql });
    const rest = await db.sql`
      select zeitpunkt >= ${tagesbeginn} as heute from upload_versuch where verein_id = ${v.verein}`;
    expect(rest.map((r) => r.heute)).toEqual([true, true]);
  });
});

describe("Mandantentrennung und Sitzung", () => {
  it("schreibt und liest nur für den Verein der Sitzung", async () => {
    const a = await verein();
    const b = await verein();
    await speichern(a.sitzung);
    await farbe(a.sitzung, "#aa0000");
    const [{ pruefsumme }] = await db.sql`select pruefsumme from vereinsbild where verein_id = ${a.verein}`;
    const [{ png }] = await alsVerein(
      (tx) => tx`select intern.verein_wappen_lesen(${b.sitzung}, ${pruefsumme}) as png`,
    );
    expect(png).toBeNull();
    const [{ bereich }] = await alsVerein((tx) => tx`select intern.verein_bereich(${b.sitzung}) as bereich`);
    expect(bereich.wappen).toBeNull();
    expect(bereich.farbe).toBeNull();
    const [{ eigen }] = await alsVerein((tx) => tx`select intern.verein_bereich(${a.sitzung}) as eigen`);
    expect(Object.keys(eigen.wappen).sort()).toEqual(["breite", "hochgeladen_am", "hoehe", "pruefsumme"]);
    expect(eigen.farbe).toMatchObject({ farbe: "#aa0000", schriftfarbe: "weiss" });
  });

  it("zählt Versuche und erkennt Wiederholungen je Verein getrennt", async () => {
    const a = await verein();
    const b = await verein();
    for (let i = 0; i < 10; i++) await zaehlen(a.sitzung);
    expect(await zaehlen(a.sitzung)).toBe("begrenzt");
    expect(await zaehlen(b.sitzung)).toBe("erlaubt");
    expect(await speichern(a.sitzung)).toBe("gespeichert");
    expect(await speichern(b.sitzung)).toBe("gespeichert");
    expect(await farbe(a.sitzung, "#445566")).toBe("gespeichert");
    expect(await farbe(b.sitzung, "#445566")).toBe("gespeichert");
  });

  it("gibt abgelaufenen, beendeten, fremden und ersetzten Sitzungen nichts", async () => {
    const v = await verein();
    const abgelaufen = testPruefwert();
    await db.sql`
      insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, erstellt_am, laeuft_ab)
      values (${abgelaufen}, ${v.person}, ${v.verein}, now() - interval '2 days', now() - interval '1 second')`;
    const beendet = await sitzungFuer(v.verein, v.person);
    await db.sql`update verein_sitzung set beendet_am = now() where pruefwert = ${beendet}`;
    for (const s of [abgelaufen, beendet, testPruefwert()]) {
      expect(await zaehlen(s)).toBe("ungueltig");
      expect(await speichern(s)).toBe("ungueltig");
      expect(await farbe(s, "#010101")).toBe("ungueltig");
    }
    await db.sql`select intern.ansprechperson_ersetzen(${v.person}, 'Max', 'Beispiel', ${`neu-${++nummer}@beispiel.invalid`}, false)`;
    expect(await zaehlen(v.sitzung)).toBe("ungueltig");
    expect(await speichern(v.sitzung)).toBe("ungueltig");
    expect((await db.sql`select 1 from upload_versuch where verein_id = ${v.verein}`).length).toBe(0);
    expect(await wappenIds(v.verein)).toEqual([]);
  });

  it("lässt die Tabellen ohne Funktion für keine Rolle der Anwendung lesbar", async () => {
    for (const t of ["vereinsbild", "vereinsfarbe", "upload_versuch"]) {
      await expect(
        alsVerein((tx) => tx.unsafe(`select * from public.${t}`)),
        t,
      ).rejects.toThrow(/permission denied/);
      for (const rolle of [
        "hometurf_server",
        "fan_vorgang",
        "verein_zugang",
        "anon",
        "authenticated",
        "service_role",
      ]) {
        const [{ darf }] = await db.sql`
          select has_table_privilege(${rolle}, ${"public." + t}, 'select,insert,update,delete') as darf`;
        expect(darf, `${rolle} ${t}`).toBe(false);
      }
    }
  });
});

describe("Auskunft, Ersetzen und Löschen", () => {
  it("zeigt Wappen und Farben der Person, nicht die der Vorgängerin, und lässt sie nach dem Löschen ohne Personendaten", async () => {
    const v = await verein();
    await speichern(v.sitzung);
    await farbe(v.sitzung, "#00ff00", "schwarz");
    const [{ a }] = await db.sql`select intern.ansprechperson_auskunft(${v.person}) as a`;
    expect(a.wappen).toHaveLength(1);
    expect(Object.keys(a.wappen[0]).sort()).toEqual([
      "breite",
      "hochgeladen_am",
      "hoehe",
      "pruefsumme",
      "rechte_bestaetigt_am",
    ]);
    expect(a.farben).toEqual([expect.objectContaining({ farbe: "#00ff00", schriftfarbe: "schwarz" })]);

    // Ersetzen mit sofortigem Löschen der bisherigen Person.
    const [{ neu }] = await db.sql`
      select intern.ansprechperson_ersetzen(${v.person}, 'Max', 'Beispiel', ${`neu-${++nummer}@beispiel.invalid`}, true) as neu`;
    const [p] = await db.sql`select vorname, nachname, email from ansprechperson where id = ${v.person}`;
    expect(p).toEqual({ vorname: null, nachname: null, email: null });
    const [{ n }] = await db.sql`select count(*)::int as n from vereinsbild where hochgeladen_von = ${v.person}`;
    expect(n).toBe(1);
    const [{ f }] = await db.sql`select count(*)::int as f from vereinsfarbe where gesetzt_von = ${v.person}`;
    expect(f).toBe(1);
    // Die Nachfolgerin sieht das geltende Wappen im Bereich, aber nicht in ihrer Auskunft.
    const [{ b }] = await db.sql`select intern.ansprechperson_auskunft(${neu}) as b`;
    expect(b.wappen).toEqual([]);
    expect(b.farben).toEqual([]);
    const sitzung = await sitzungFuer(v.verein, neu);
    const [{ bereich }] = await alsVerein((tx) => tx`select intern.verein_bereich(${sitzung}) as bereich`);
    expect(bereich.wappen).not.toBeNull();
    expect(bereich.farbe).toMatchObject({ farbe: "#00ff00" });
  });
});
