import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import nextConfig, { GESCHUETZTE_PFADE, SCHUTZ_HEADER } from "../../../next.config";

// Plan 4a, Abschnitt 1: Betrieb und Sponsor nutzen nie "use cache" und wird mit Schutz-Headern ausgeliefert.

const ORDNER = ["../../app/betrieb", "../../lib/betrieb", "../../lib/server", "../../app/sponsor", "../../lib/sponsor"].map((o) =>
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

  it("lädt Seiten mit Personendaten nie im Voraus: jeder Link auf eine Detailseite hat prefetch={false}", () => {
    // Ein vorab geladener Link würde „angezeigt“ ins Protokoll schreiben, ohne dass jemand die
    // Seite geöffnet hat (Abschnitt 1, Protokoll). Detailseiten erkennt man an einer Adresse mit ${…}.
    const links = dateien(ORDNER[0])
      .filter((pfad) => pfad.endsWith(".tsx"))
      .flatMap((pfad) => readFileSync(pfad, "utf8").match(/<Link\b[^>]*href=\{`[^`]*\$\{[^>]*>/g) ?? []);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link).toContain("prefetch={false}");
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
