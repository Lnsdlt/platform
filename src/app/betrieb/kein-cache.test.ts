import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import nextConfig, { GESCHUETZTE_PFADE, SCHUTZ_HEADER } from "../../../next.config";

// Plan 4a, Abschnitt 1: Betrieb nutzt nie "use cache" und wird mit Schutz-Headern ausgeliefert.

const ORDNER = ["../../app/betrieb", "../../lib/betrieb", "../../lib/server"].map((o) =>
  fileURLToPath(new URL(o, import.meta.url)),
);

function dateien(ordner: string): string[] {
  return readdirSync(ordner).flatMap((name) => {
    const pfad = join(ordner, name);
    if (statSync(pfad).isDirectory()) return dateien(pfad);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [pfad] : [];
  });
}

describe("Betriebsbereich ohne Zwischenspeicher", () => {
  it("enthält kein \"use cache\"", () => {
    const alle = ORDNER.flatMap(dateien);
    expect(alle.length).toBeGreaterThan(5);
    const funde = alle.filter((pfad) => /^\s*["']use cache/m.test(readFileSync(pfad, "utf8")));
    expect(funde).toEqual([]);
  });

  it("liefert Betrieb und Sponsor mit Schutz-Headern aus", async () => {
    const regeln = await nextConfig.headers!();
    expect(regeln.map((r) => r.source)).toEqual(["/betrieb", "/betrieb/:path*", "/sponsor", "/sponsor/:path*"]);
    expect(GESCHUETZTE_PFADE).toHaveLength(4);
    const werte = Object.fromEntries(SCHUTZ_HEADER.map((h) => [h.key, h.value]));
    expect(werte).toEqual({
      "Content-Security-Policy": "frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    });
    for (const r of regeln) expect(r.headers).toEqual(SCHUTZ_HEADER);
  });
});
