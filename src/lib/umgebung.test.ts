import { describe, expect, it } from "vitest";
import { leseUmgebung } from "./umgebung";

describe("leseUmgebung", () => {
  it("nimmt ohne Angabe die lokale Umgebung", () => {
    expect(leseUmgebung(undefined)).toBe("lokal");
    expect(leseUmgebung("")).toBe("lokal");
  });

  it("akzeptiert die drei bekannten Umgebungen", () => {
    expect(leseUmgebung("lokal")).toBe("lokal");
    expect(leseUmgebung("test")).toBe("test");
    expect(leseUmgebung("produktion")).toBe("produktion");
  });

  it("bricht bei einem unbekannten Wert ab", () => {
    expect(() => leseUmgebung("prod")).toThrow(/unbekannten Wert/);
  });
});
