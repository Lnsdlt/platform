import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Laeuft } from "@/app/aktion/[kennung]/ansicht";
import { geldJeTeilnahme } from "@/kampagnentypen/geld-je-teilnahme";
import type { SponsorVorschau } from "@/lib/sponsor/freigabe";

// Freigabeseite für den Sponsor (Plan 4a, Abschnitt 5, Zeile D1b): Server Actions mit Sperre,
// Herkunft und Fehlern ohne Personendaten im Log, Musterformular ohne Absenden, kein
// Zwischenspeicher. Die Logik prüft src/lib/sponsor/freigabe.test.ts gegen eine echte Datenbank.
// Die Schutz-Header für /sponsor prüft src/app/betrieb/kein-cache.test.ts.

const kopf = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => kopf.get(name) ?? null }),
}));

const a = await import("./aktionen");

const TOKEN = "A".repeat(43);

function formular(): FormData {
  const f = new FormData();
  f.set("token", TOKEN);
  f.set("name", "Hedwig Geheim");
  f.set("stand", "0".repeat(64));
  return f;
}

beforeEach(() => {
  kopf.clear();
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("APP_UMGEBUNG", "test");
  // Nicht erreichbar: Die Fälle hier enden vor der Datenbank oder mit einem Verbindungsfehler.
  vi.stubEnv("DATABASE_URL", "postgres://niemand@127.0.0.1:1/keine");
  vi.stubEnv("PRUEFWERT_SCHLUESSEL", "test-pruefwert-schluessel-nur-fuer-tests-0001");
  vi.stubEnv("TOKEN_SCHLUESSEL", "test-token-schluessel-nur-fuer-tests-000000002");
  vi.stubEnv("RATEN_SCHLUESSEL", "test-raten-schluessel-nur-fuer-tests-000000003");
  vi.stubEnv("SITZUNG_SCHLUESSEL", "test-sitzung-schluessel-nur-fuer-tests-0000004");
  vi.stubEnv("BETREIBER_SCHLUESSEL", "test-betreiber-schluessel-nur-fuer-tests-00005");
  vi.stubEnv("APP_BASIS_URL", "http://localhost:3000");
  vi.stubEnv("MAIL_VERSAND", "speicher");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Server Actions der Freigabeseite", () => {
  it("lehnen ohne oder mit fremdem Origin ab", async () => {
    for (const origin of [undefined, "https://boese.invalid"]) {
      kopf.clear();
      if (origin) kopf.set("origin", origin);
      expect(await a.vorschauAktion(formular())).toEqual({ art: "abgelehnt" });
      expect(await a.freigebenAktion(null, formular())).toBe("abgelehnt");
    }
  });

  it("sind in Produktion gesperrt", async () => {
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    kopf.set("origin", "http://localhost:3000");
    expect(await a.vorschauAktion(formular())).toEqual({ art: "gesperrt" });
    expect(await a.freigebenAktion(null, formular())).toBe("gesperrt");
  });

  it("melden einen Fehler der Datenbank ohne Token und Namen im Log", async () => {
    const log: unknown[][] = [];
    for (const m of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, m).mockImplementation((...x: unknown[]) => void log.push(x));
    }
    kopf.set("origin", "http://localhost:3000");
    kopf.set("x-forwarded-for", "203.0.113.7, 10.0.0.1");
    expect(await a.vorschauAktion(formular())).toEqual({ art: "fehler" });
    expect(await a.freigebenAktion(null, formular())).toBe("fehler");
    expect(log.length).toBeGreaterThan(0);
    const text = JSON.stringify(log.map((x) => x.map(String)));
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("Hedwig");
  }, 20_000);
});

describe("Musterformular der Vorschau", () => {
  const seite: SponsorVorschau["seite"] = {
    art: "laeuft",
    kopf: { titel: "Beispielaktion", sponsor: "Beispiel Sponsor", verein: "Musterverein" },
    stand: geldJeTeilnahme.stand(geldJeTeilnahme.einstellungenPruefen({ betragCent: 300, obergrenzeCent: 50_000 }), 12),
    ende: new Date("2027-01-31T22:59:00Z"),
    formular: {
      werbungPflicht: false,
      mindestalter: null,
      verlosung: null,
      texte: { datenschutz: "Datenschutz Entwurf", werbung: "Werbung Entwurf", verlosung: null },
      marke: "",
    },
  };

  it("hat kein Ziel zum Absenden und einen gesperrten Knopf", () => {
    const html = renderToStaticMarkup(createElement(Laeuft, { seite }));
    expect(html).toContain("Musterverein");
    const form = /<form[^>]*>/.exec(html)?.[0] ?? "";
    expect(form).not.toBe("");
    expect(form).not.toContain("action=");
    expect(/<button[^>]*type="submit"[^>]*>/.exec(html)?.[0]).toContain("disabled");
  });
});

describe("Freigabeseite ohne Zwischenspeicher", () => {
  const ORDNER = ["../../../app/sponsor", "../../../lib/sponsor"].map((o) => fileURLToPath(new URL(o, import.meta.url)));

  function dateien(ordner: string): string[] {
    return readdirSync(ordner).flatMap((name) => {
      const pfad = join(ordner, name);
      if (statSync(pfad).isDirectory()) return dateien(pfad);
      return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [pfad] : [];
    });
  }

  it("enthält kein \"use cache\"", () => {
    const alle = ORDNER.flatMap(dateien);
    expect(alle.length).toBeGreaterThanOrEqual(5);
    expect(alle.filter((pfad) => /^\s*["']use cache/m.test(readFileSync(pfad, "utf8")))).toEqual([]);
  });
});
