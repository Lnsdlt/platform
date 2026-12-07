import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { legeBetriebseinstellungAn } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { BETREIBERROLLE, FRISTENROLLE, imZugang, SPONSORROLLE, ZUGANGSROLLE } from "@/lib/db/vereinsvorgang";

// Protokoll der täglichen Läufe (Plan 4a, Abschnitt 9, Zeile F): Tabelle fristen_lauf nur
// anfügen, eintragen nur über intern.fristen_lauf_eintragen in der Rolle fristen_zugang, nur
// Zahlen. RLS und Revoke prüft src/lib/db/rls.test.ts für alle Tabellen.

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
  await legeBetriebseinstellungAn(db.sql);
});
afterAll(async () => {
  await db.entfernen();
});

const BERICHT = { unbestaetigteTeilnahmen: 2, fans: 0, pruefung: 1, zaehler: 5, verein: 0, betreiber: 0, sponsor: 0 };

async function eintragen(bericht: unknown, abgleich: number | null) {
  return imZugang(db.appSql, FRISTENROLLE, (tx) =>
    tx`select intern.fristen_lauf_eintragen(${tx.json(bericht as never)}, ${abgleich})`);
}

async function fehlercode(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (fehler) {
    return String((fehler as { code?: unknown }).code);
  }
  return "kein Fehler";
}

describe("fristen_lauf", () => {
  it("trägt einen Lauf mit Zeitpunkt, Bericht und Abgleich ein", async () => {
    await eintragen(BERICHT, 1);
    await eintragen(BERICHT, null);
    const zeilen = await db.sql`select bericht, abgleich, zeitpunkt from fristen_lauf order by zeitpunkt`;
    expect(zeilen.map((z) => [z.bericht, z.abgleich])).toEqual([
      [BERICHT, 1],
      [BERICHT, null],
    ]);
    expect(zeilen[0].zeitpunkt).toBeInstanceOf(Date);
  });

  it("nimmt nur Zahlen an", async () => {
    for (const bericht of [{ fans: "viele" }, { fans: -1 }, { fans: 1.5 }, [1, 2], "text", { fans: { x: 1 } }]) {
      expect(await fehlercode(eintragen(bericht, null))).toBe("22023");
    }
    expect(await fehlercode(eintragen(BERICHT, -1))).toBe("23514");
  });

  it("wird nur angefügt: Ändern, Löschen und Leeren sind gesperrt, auch für den Verwaltungszugang", async () => {
    await eintragen(BERICHT, 0);
    await expect(db.sql`update fristen_lauf set abgleich = 7`).rejects.toMatchObject({ code: "23001" });
    await expect(db.sql`delete from fristen_lauf`).rejects.toMatchObject({ code: "23001" });
    await expect(db.sql`truncate fristen_lauf`).rejects.toMatchObject({ code: "23001" });
  });

  it("ist nur für fristen_zugang aufrufbar", async () => {
    for (const rolle of [ZUGANGSROLLE, BETREIBERROLLE, SPONSORROLLE] as const) {
      expect(
        await fehlercode(imZugang(db.appSql, rolle, (tx) => tx`select intern.fristen_lauf_eintragen('{}'::jsonb, null)`)),
      ).toBe("42501");
    }
    expect(await fehlercode(db.appSql`select intern.fristen_lauf_eintragen('{}'::jsonb, null)`)).toBe("42501");
    // fristen_zugang liest die Tabelle nicht.
    expect(await fehlercode(imZugang(db.appSql, FRISTENROLLE, (tx) => tx`select * from public.fristen_lauf`))).toBe("42501");
  });
});
