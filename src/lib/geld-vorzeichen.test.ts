import { describe, expect, it } from "vitest";
import { euroMitVorzeichen } from "./geld-vorzeichen";

describe("euroMitVorzeichen", () => {
  it("schreibt negative Beträge mit Minus, positive auf Wunsch mit Plus", () => {
    expect(euroMitVorzeichen(-400)).toBe("-4,00 €");
    expect(euroMitVorzeichen(150000)).toBe("1.500,00 €");
    expect(euroMitVorzeichen(150, true)).toBe("+1,50 €");
    expect(euroMitVorzeichen(0, true)).toBe("0,00 €");
    expect(() => euroMitVorzeichen(1.5)).toThrow();
  });
});
