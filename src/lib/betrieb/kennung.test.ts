import { describe, expect, it } from "vitest";
import { KENNUNG_FORM, ZUFALLSZEICHEN, kennungBilden, kennungStamm } from "./kennung";

// Kennung je Verein (Plan 4a, Abschnitt 4, E3): Kurzname plus vier Zufallszeichen.

describe("kennungStamm", () => {
  it("schreibt klein, ersetzt Umlaute und ß und andere Zeichen durch Bindestriche", () => {
    expect(kennungStamm("TSG 1896 Bürstadt")).toBe("tsg-1896-buerstadt");
    expect(kennungStamm("Äöü ß Ç")).toBe("aeoeue-ss");
    expect(kennungStamm("SV Grün-Weiß")).toBe("sv-gruen-weiss");
  });

  it("fasst Bindestriche zusammen und entfernt sie am Anfang und Ende", () => {
    expect(kennungStamm("--SV  --  Nord--")).toBe("sv-nord");
    expect(kennungStamm("-a")).toBe("a");
  });

  it("kürzt auf 55 Zeichen ohne Bindestrich am Ende", () => {
    const lang = "a".repeat(54) + " b" + "c".repeat(10);
    expect(lang.length).toBeGreaterThanOrEqual(60);
    expect(kennungStamm(lang)).toBe("a".repeat(54));
    expect(kennungStamm("x".repeat(60))).toBe("x".repeat(55));
  });

  it("ergibt verein, wenn nichts übrig bleibt", () => {
    expect(kennungStamm("!!! ??? ***")).toBe("verein");
    expect(kennungStamm("")).toBe("verein");
  });
});

describe("kennungBilden", () => {
  it("hängt einen Bindestrich und vier Zeichen ohne verwechselbare an", () => {
    for (let i = 0; i < 200; i++) {
      const k = kennungBilden("TSG 1896");
      expect(k).toMatch(/^tsg-1896-[a-z0-9]{4}$/);
      for (const c of k.slice(-4)) expect(ZUFALLSZEICHEN).toContain(c);
    }
    expect(ZUFALLSZEICHEN).not.toMatch(/[0o1li]/);
  });

  it("passt immer zur Prüfung der Spalte, auch in den Grenzfällen", () => {
    for (const kurz of ["x".repeat(60), "-- --", "Ü", "a", "1", "a-", "SV  --  Nord", "ß".repeat(40)]) {
      const k = kennungBilden(kurz);
      expect(k, kurz).toMatch(KENNUNG_FORM);
      expect(k.length, kurz).toBeLessThanOrEqual(60);
    }
  });

  it("nutzt die übergebene Zufallsquelle", () => {
    expect(kennungBilden("SV", () => 0)).toBe(`sv-${ZUFALLSZEICHEN[0].repeat(4)}`);
  });
});
