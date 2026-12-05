import { describe, expect, it } from "vitest";
import { ERGEBNIS_TEXT, fuerBrowser } from "./texte";

describe("Texte nach der Bestätigung", () => {
  it("sagt bei schon anderswo bestätigter Adresse dasselbe wie bei Erfolg [H G5]", () => {
    expect(ERGEBNIS_TEXT.schon_dabei).toBe(ERGEBNIS_TEXT.bestaetigt);
  });

  it("schickt dem Browser auch im Ergebnis nicht, dass die Adresse schon anderswo zählt", () => {
    expect(fuerBrowser("schon_dabei")).toBe("bestaetigt");
    expect(fuerBrowser("abgelaufen")).toBe("abgelaufen");
  });
});
