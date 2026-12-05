import { describe, expect, it } from "vitest";
import { ERGEBNIS_TEXT } from "./texte";

describe("Texte nach der Bestätigung", () => {
  it("sagt bei schon anderswo bestätigter Adresse dasselbe wie bei Erfolg [H G5]", () => {
    expect(ERGEBNIS_TEXT.schon_dabei).toBe(ERGEBNIS_TEXT.bestaetigt);
  });
});
