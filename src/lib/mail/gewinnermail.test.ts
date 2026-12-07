import { describe, expect, it } from "vitest";
import { baueGewinnermail } from "./gewinnermail";

// Gewinnermail (Plan 4b, Abschnitte 9 und 12). Erfundene Daten (Regel 2).
describe("Gewinnermail", () => {
  const daten = {
    an: "gewinn@beispiel.invalid",
    verein: "TSV Beispielstadt",
    aktion: "Frühjahrsaktion",
    preis: "Zwei Karten für ein Heimspiel",
    antwort_tage: 14,
    bezug: "a1b2c3",
  };
  const links = { abmelden: "abmelde-token", loeschen: "loesch-token" };

  it("kommt von Hometurf mit Preis, Antwortfrist, Bezug, Verfall und Links", () => {
    const m = baueGewinnermail("http://localhost:3000", daten, links);
    expect(m).toMatchObject({ an: "gewinn@beispiel.invalid", absenderName: "Hometurf", betreff: "Du hast gewonnen" });
    expect(m.text.startsWith("ENTWURF, nicht rechtsgeprüft.")).toBe(true);
    for (const teil of [
      '"Frühjahrsaktion" für TSV Beispielstadt',
      "Zwei Karten für ein Heimspiel",
      "innerhalb von 14 Tagen",
      "als Bezug a1b2c3 an",
      "verfällt der Gewinn",
      "http://localhost:3000/abmelden/abmelde-token",
      "http://localhost:3000/loeschen/loesch-token",
    ]) {
      expect(m.text).toContain(teil);
    }
  });

  it("nimmt Werte nur einzeilig auf", () => {
    const m = baueGewinnermail("http://localhost:3000", { ...daten, preis: "Ball\nBetreff: x" }, links);
    expect(m.text).toContain("Ball Betreff: x");
  });
});
