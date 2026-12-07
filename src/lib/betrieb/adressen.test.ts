import { describe, expect, it } from "vitest";
import { leseBetreiberAdressen } from "./adressen";

describe("BETREIBER_ADRESSEN", () => {
  it("liest eine oder mehrere Adressen, klein geschrieben und ohne Doppelte", () => {
    expect(leseBetreiberAdressen({ BETREIBER_ADRESSEN: "betrieb@beispiel.invalid" })).toEqual([
      "betrieb@beispiel.invalid",
    ]);
    expect(
      leseBetreiberAdressen({ BETREIBER_ADRESSEN: " Eins@Beispiel.invalid, zwei@beispiel.invalid,eins@beispiel.invalid" }),
    ).toEqual(["eins@beispiel.invalid", "zwei@beispiel.invalid"]);
  });

  it("schaltet den Bereich ab, wenn die Variable fehlt, leer oder fehlerhaft ist", () => {
    for (const wert of [undefined, "", "  ", "keine-adresse", "a@beispiel.invalid,", "a@beispiel.invalid,b c@x.invalid", "@x.invalid"]) {
      expect(leseBetreiberAdressen({ BETREIBER_ADRESSEN: wert }), String(wert)).toBeNull();
    }
    const viele = Array.from({ length: 21 }, (_, i) => `b${i}@beispiel.invalid`).join(",");
    expect(leseBetreiberAdressen({ BETREIBER_ADRESSEN: viele })).toBeNull();
  });
});
