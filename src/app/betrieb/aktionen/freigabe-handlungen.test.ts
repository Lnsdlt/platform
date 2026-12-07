import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Server Actions und Auskunft zur Freigabe durch den Sponsor (Plan 4a, Abschnitt 5, Zeile D1):
// Sperre, Herkunft und fehlende Einstellung. Die Logik prüft src/lib/betrieb/freigabe.test.ts
// gegen eine echte Datenbank.

const kopf = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => kopf.get(name) ?? null }),
  cookies: async () => ({ get: () => ({ value: "A".repeat(43) }) }),
}));
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh }));

const a = await import("./handlungen");
const route = await import("../auskunft/route");

const ALLE = [a.freigabeAnfragenAktion, a.freigabeWiderrufenAktion, a.freigabeNameEntfernenAktion];

function formular(): FormData {
  const f = new FormData();
  f.set("aktion", "00000000-0000-4000-8000-000000000000");
  f.set("anfrage", "00000000-0000-4000-8000-000000000001");
  f.set("freigabe", "00000000-0000-4000-8000-000000000002");
  f.set("name", "Erika Beispiel");
  f.set("email", "erika@sponsor.invalid");
  return f;
}

beforeEach(() => {
  kopf.clear();
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("APP_UMGEBUNG", "test");
  // Wird nie verbunden: Alle Fälle hier enden vor der Datenbank.
  vi.stubEnv("DATABASE_URL", "postgres://niemand@localhost:1/keine");
  vi.stubEnv("PRUEFWERT_SCHLUESSEL", "test-pruefwert-schluessel-nur-fuer-tests-0001");
  vi.stubEnv("TOKEN_SCHLUESSEL", "test-token-schluessel-nur-fuer-tests-000000002");
  vi.stubEnv("RATEN_SCHLUESSEL", "test-raten-schluessel-nur-fuer-tests-000000003");
  vi.stubEnv("SITZUNG_SCHLUESSEL", "test-sitzung-schluessel-nur-fuer-tests-0000004");
  vi.stubEnv("BETREIBER_SCHLUESSEL", "test-betreiber-schluessel-nur-fuer-tests-00005");
  vi.stubEnv("BETREIBER_ADRESSEN", "betrieb@beispiel.invalid");
  vi.stubEnv("APP_BASIS_URL", "http://localhost:3000");
  vi.stubEnv("MAIL_VERSAND", "speicher");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Server Actions der Freigabe", () => {
  it("lehnen ohne oder mit fremdem Origin ab, ohne Neuladen", async () => {
    for (const origin of [undefined, "https://boese.invalid"]) {
      kopf.clear();
      if (origin) kopf.set("origin", origin);
      for (const aktion of ALLE) expect(await aktion(null, formular())).toBe("abgelehnt");
    }
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sind in Produktion gesperrt", async () => {
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    kopf.set("origin", "http://localhost:3000");
    for (const aktion of ALLE) expect(await aktion(null, formular())).toBe("gesperrt");
  });

  it("antworten ohne Adressliste mit fehler", async () => {
    vi.stubEnv("BETREIBER_ADRESSEN", "");
    kopf.set("origin", "http://localhost:3000");
    for (const aktion of ALLE) expect(await aktion(null, formular())).toBe("fehler");
  });
});

describe("Auskunft zu einer Freigabe-Anfrage", () => {
  function anfrage(origin?: string): NextRequest {
    const body = new FormData();
    body.set("anfrage", "00000000-0000-4000-8000-000000000001");
    return new NextRequest("http://localhost:3000/betrieb/auskunft", {
      method: "POST",
      body,
      headers: origin ? { origin, cookie: `hometurf_betrieb=${"A".repeat(43)}` } : {},
    });
  }

  it("lehnt ohne oder mit fremdem Origin und in Produktion ab, mit no-store", async () => {
    for (const origin of [undefined, "https://boese.invalid"]) {
      const r = await route.POST(anfrage(origin));
      expect(r.status).toBe(403);
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.headers.get("content-disposition")).toBeNull();
    }
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    expect((await route.POST(anfrage("http://localhost:3000"))).status).toBe(403);
  });
});
