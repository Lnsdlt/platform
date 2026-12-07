import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { legeBetriebseinstellungAn } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { fristenAnfrage, taeglicherLauf } from "./lauf";
import { FRISTEN_WARNUNG_STUNDEN, fristenWarnung } from "./warnung";

// Täglicher Lauf der Fristen (Plan 4a, Abschnitt 9, Zeile F) gegen eine echte Testdatenbank:
// Kopf mit CRON_SECRET, Eintrag in fristen_lauf, nur Zahlen, Abgleich nur mit gültiger Liste,
// unabhängig von MAIL_VERSAND, BETREIBER_SCHLUESSEL und den Schlüsseln der Fans. Erfundene
// Daten (Regel 2).

const GEHEIM = "test-cron-geheimnis-nur-fuer-tests-0000000006";

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

let nummer = 0;

/** Eingerichteter Betreiber mit TOTP-Schlüssel. */
async function betreiber(): Promise<string> {
  const mail = `betrieb-${++nummer}@beispiel.invalid`;
  await db.sql`
    insert into betreiber (mail, totp_schluessel, eingerichtet_am) values (${mail}, 'v1.erfunden', now())`;
  return mail;
}

async function totpSchluessel(mail: string): Promise<string | null> {
  const [b] = await db.sql`select totp_schluessel from betreiber where mail = ${mail}`;
  return b.totp_schluessel as string | null;
}

async function laeufe(): Promise<number> {
  const [{ n }] = await db.sql`select count(*)::int as n from fristen_lauf`;
  return n;
}

/** Nur die Variablen, die der Lauf braucht: kein MAIL_VERSAND, keine Schlüssel. */
function umgebung(zusatz: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return { APP_UMGEBUNG: "test", CRON_SECRET: GEHEIM, ...zusatz };
}

function anfrage(kopf: string | null, env = umgebung()) {
  return fristenAnfrage({ kopf, umgebung: env, sql: () => db.appSql });
}

/** Bericht einer erfolgreichen Anfrage, sonst Fehler. */
async function erfolg(kopf: string, env: Record<string, string | undefined>) {
  const r = await anfrage(kopf, env);
  if (r.status !== 200) throw new Error(`Status ${r.status}`);
  return r.daten;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("Täglicher Lauf", () => {
  it("arbeitet die Fristen ab, gleicht ab und trägt den Lauf mit Zahlen ein", async () => {
    const bleibt = await betreiber();
    const weg = await betreiber();
    const vorher = await laeufe();
    const r = await taeglicherLauf(db.appSql, [bleibt]);
    expect(r.abgleich).toBe(1);
    expect(Object.values(r).every((w) => typeof w === "number")).toBe(true);
    expect(Object.keys(r).sort()).toEqual(
      ["abgleich", "abrechnung", "betreiber", "fans", "pruefung", "sponsor", "unbestaetigteTeilnahmen", "verein", "zaehler"].sort(),
    );
    expect(await laeufe()).toBe(vorher + 1);
    const [l] = await db.sql`select bericht, abgleich from fristen_lauf order by zeitpunkt desc limit 1`;
    const { abgleich, ...bericht } = r;
    expect(l).toEqual({ bericht, abgleich });
    expect(await totpSchluessel(bleibt)).not.toBeNull();
    expect(await totpSchluessel(weg)).toBeNull();
  });

  it("gleicht ohne Liste nicht ab und löscht keinen TOTP-Schlüssel", async () => {
    const mail = await betreiber();
    const r = await taeglicherLauf(db.appSql, null);
    expect(r.abgleich).toBeNull();
    expect(await totpSchluessel(mail)).not.toBeNull();
  });
});

describe("Anfrage an /api/fristen", () => {
  it("ist ohne CRON_SECRET aus", async () => {
    const vorher = await laeufe();
    expect(await anfrage(`Bearer ${GEHEIM}`, umgebung({ CRON_SECRET: undefined }))).toEqual({ status: 404 });
    expect(await anfrage(`Bearer ${GEHEIM}`, umgebung({ CRON_SECRET: "" }))).toEqual({ status: 404 });
    expect(await laeufe()).toBe(vorher);
  });

  it("ist mit einem abgewiesenen CRON_SECRET aus und nennt den Wert nicht", async () => {
    const log: unknown[][] = [];
    vi.spyOn(console, "error").mockImplementation((...x: unknown[]) => void log.push(x));
    for (const env of [
      umgebung({ CRON_SECRET: "zu-kurz" }),
      umgebung({ CRON_SECRET: "nur-lokal-beispiel-cron-geheimnis-00000000" }),
      umgebung({ TOKEN_SCHLUESSEL: GEHEIM }),
      umgebung({ BETREIBER_SCHLUESSEL: GEHEIM }),
    ]) {
      expect(await anfrage(`Bearer ${env.CRON_SECRET}`, env)).toEqual({ status: 404 });
    }
    expect(JSON.stringify(log)).not.toContain(GEHEIM);
    expect(JSON.stringify(log)).not.toContain("zu-kurz");
  });

  it("antwortet ohne oder mit falschem Kopf mit 401 und läuft nicht", async () => {
    const vorher = await laeufe();
    for (const kopf of [null, "", GEHEIM, `Bearer ${GEHEIM}x`, `Bearer ${GEHEIM.slice(1)}`, `bearer ${GEHEIM}`, `Basic ${GEHEIM}`]) {
      expect(await anfrage(kopf)).toEqual({ status: 401 });
    }
    expect(await laeufe()).toBe(vorher);
  });

  it("läuft mit richtigem Kopf, ohne MAIL_VERSAND und ohne Schlüssel, und antwortet nur mit Zahlen", async () => {
    const mail = await betreiber();
    const vorher = await laeufe();
    const daten = await erfolg(`Bearer ${GEHEIM}`, umgebung({ BETREIBER_ADRESSEN: mail }));
    expect(Object.values(daten).every((w) => typeof w === "number")).toBe(true);
    expect(await laeufe()).toBe(vorher + 1);
    expect(await totpSchluessel(mail)).not.toBeNull();
  });

  it("lässt bei fehlender, leerer oder ungültiger BETREIBER_ADRESSEN nur den Abgleich aus", async () => {
    const mail = await betreiber();
    for (const adressen of [undefined, "", "   ", "keine-adresse"]) {
      const daten = await erfolg(`Bearer ${GEHEIM}`, umgebung({ BETREIBER_ADRESSEN: adressen }));
      expect(daten.abgleich).toBeNull();
    }
    expect(await totpSchluessel(mail)).not.toBeNull();
  });

  it("läuft auch in Produktion", async () => {
    const r = await anfrage(`Bearer ${GEHEIM}`, { VERCEL_ENV: "production", CRON_SECRET: GEHEIM });
    expect(r.status).toBe(200);
  });

  it("antwortet ohne Datenbank mit 503", async () => {
    expect(await fristenAnfrage({ kopf: `Bearer ${GEHEIM}`, umgebung: umgebung(), sql: () => null })).toEqual({
      status: 503,
    });
  });
});

describe("Warnung zum letzten Lauf", () => {
  it(`warnt ohne Lauf und nach mehr als ${FRISTEN_WARNUNG_STUNDEN} Stunden`, () => {
    const jetzt = new Date("2027-03-02T12:00:00Z");
    const vor = (stunden: number) => new Date(jetzt.getTime() - stunden * 3600_000);
    expect(FRISTEN_WARNUNG_STUNDEN).toBe(26);
    expect(fristenWarnung(null, jetzt)).toBe(true);
    expect(fristenWarnung(vor(1), jetzt)).toBe(false);
    expect(fristenWarnung(vor(26), jetzt)).toBe(false);
    expect(fristenWarnung(vor(26.01), jetzt)).toBe(true);
  });
});
