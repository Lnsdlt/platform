import { describe, expect, it } from "vitest";
import { leseUmgebung, wirksameUmgebung } from "./umgebung";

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

describe("wirksameUmgebung", () => {
  it("nimmt Vercel-Produktion immer als Produktion, auch ohne APP_UMGEBUNG", () => {
    expect(wirksameUmgebung({ VERCEL_ENV: "production" })).toBe("produktion");
    expect(wirksameUmgebung({ VERCEL_ENV: "production", APP_UMGEBUNG: "lokal" })).toBe("produktion");
  });

  it("folgt sonst APP_UMGEBUNG", () => {
    expect(wirksameUmgebung({})).toBe("lokal");
    expect(wirksameUmgebung({ VERCEL_ENV: "preview", APP_UMGEBUNG: "test" })).toBe("test");
  });
});
