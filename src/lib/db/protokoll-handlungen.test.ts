import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HANDLUNG_TEXT } from "@/app/betrieb/texte";
import { erzeugeTestdatenbank, type Testdatenbank } from "./testdatenbank";

// Jede erlaubte Handlung im Protokoll des Betreibers hat einen lesbaren Namen auf den Seiten
// /betrieb und /betrieb/protokoll (Plan 4a, Abschnitt 8).

let db: Testdatenbank;
beforeAll(async () => {
  db = await erzeugeTestdatenbank();
});
afterAll(async () => {
  await db.entfernen();
});

describe("Handlungen im Protokoll", () => {
  it("haben genau die Namen, die die Prüfregel der Tabelle erlaubt", async () => {
    const [{ def }] = await db.sql`
      select pg_get_constraintdef(oid) as def from pg_constraint
      where conname = 'betreiber_protokoll_handlung_check'`;
    const erlaubt = [...(def as string).matchAll(/'([a-z_0-9]+)'/g)].map((m) => m[1]).sort();
    expect(erlaubt.length).toBeGreaterThan(20);
    expect(Object.keys(HANDLUNG_TEXT).sort()).toEqual(erlaubt);
  });
});
