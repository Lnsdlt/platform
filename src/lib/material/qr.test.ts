import { describe, expect, it } from "vitest";
import { qrErzeugen } from "./qr";

describe("QR-Code", () => {
  it("erzeugt ein SVG mit festen Abmessungen, gleich für gleiche Adressen, verschieden für andere", () => {
    const a = qrErzeugen("https://hometurf.invalid/aktion/tsv-beispiel");
    expect(a.datenUrl.startsWith("data:image/svg+xml;base64,")).toBe(true);
    const svg = Buffer.from(a.datenUrl.split(",")[1], "base64").toString();
    const groesse = (a.module + 8) * 10;
    expect(svg).toContain(`width="${groesse}px" height="${groesse}px"`);
    expect(qrErzeugen("https://hometurf.invalid/aktion/tsv-beispiel")).toEqual(a);
    expect(qrErzeugen("https://hometurf.invalid/aktion/sv-anders").datenUrl).not.toBe(a.datenUrl);
  });

  it("nimmt nur eine vollständige Adresse", () => {
    for (const x of ["", "/aktion/tsv", "javascript:alert(1)", "https://a.invalid/x y"]) {
      expect(() => qrErzeugen(x)).toThrow();
    }
  });
});
