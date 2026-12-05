import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Plan 3, Abschnitt 1: Sitzungsabhängige Daten und Routen nutzen nie "use cache", damit sich
// Vereine im Zwischenspeicher nicht vermischen.

const ORDNER = ["../../app/verein", "../../lib/verein", "../../lib/server"].map((o) =>
  fileURLToPath(new URL(o, import.meta.url)),
);

function dateien(ordner: string): string[] {
  return readdirSync(ordner).flatMap((name) => {
    const pfad = join(ordner, name);
    if (statSync(pfad).isDirectory()) return dateien(pfad);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [pfad] : [];
  });
}

describe("Vereinsbereich ohne Zwischenspeicher", () => {
  it("enthält kein \"use cache\"", () => {
    const alle = ORDNER.flatMap(dateien);
    expect(alle.length).toBeGreaterThan(5);
    const funde = alle.filter((pfad) => /^\s*["']use cache/m.test(readFileSync(pfad, "utf8")));
    expect(funde).toEqual([]);
  });
});
