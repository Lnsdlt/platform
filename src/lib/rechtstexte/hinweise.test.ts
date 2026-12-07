import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { imVorgang } from "@/lib/db/vereinsvorgang";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { ladeDatenschutzhinweise } from "./hinweise";

// Hinweise in der Datenschutzerklärung (Plan Bauschritt 5, 5-E) gegen eine echte Testdatenbank.
// Erfundene Texte (Regel 2).

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
});
afterAll(async () => {
  await db.entfernen();
});

describe("Datenschutzhinweise für die Datenschutzerklärung", () => {
  it("liefert je Gruppe die neueste Version aus der Datenbank", async () => {
    const vorher = await ladeDatenschutzhinweise(db.appSql);
    expect(vorher.map((h) => h.art)).toEqual(["fan", "verein", "sponsor"]);
    for (const h of vorher) expect(h.text.length).toBeGreaterThan(0);

    await db.sql`
      insert into datenschutzhinweis_verein (version, text)
      values ((select max(version) + 1 from datenschutzhinweis_verein), 'Neuer erfundener Hinweis')`;
    const nachher = await ladeDatenschutzhinweise(db.appSql);
    const verein = nachher.find((h) => h.art === "verein")!;
    expect(verein.text).toBe("Neuer erfundener Hinweis");
    expect(verein.version).toBe(vorher.find((h) => h.art === "verein")!.version + 1);
  });

  it("öffnet der Rolle der Fan-Vorgänge die Tabellen selbst nicht", async () => {
    for (const tabelle of ["einwilligungstext", "datenschutzhinweis_verein", "datenschutzhinweis_sponsor"]) {
      // Entweder kein Recht oder RLS ohne passende Regel: Sichtbar ist nichts.
      const sichtbar = await imVorgang(db.appSql, (tx) => tx.unsafe(`select text from public.${tabelle}`)).catch(
        (fehler: Error) => (/permission denied/.test(fehler.message) ? [] : Promise.reject(fehler)),
      );
      expect(sichtbar, tabelle).toEqual([]);
    }
  });
});
