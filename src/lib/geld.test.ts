import { describe, expect, it } from "vitest";
import { euro } from "./geld";

describe("euro", () => {
  it.each([
    [0, "0,00 €"],
    [5, "0,05 €"],
    [300, "3,00 €"],
    [49_800, "498,00 €"],
    [50_000, "500,00 €"],
    [1_500_000, "15.000,00 €"],
    [123_456_789, "1.234.567,89 €"],
  ])("schreibt %i Cent als %s", (cent, text) => {
    expect(euro(cent)).toBe(text);
  });

  it.each([-1, 1.5, Number.NaN])("weist %s ab", (cent) => {
    expect(() => euro(cent)).toThrow();
  });
});
