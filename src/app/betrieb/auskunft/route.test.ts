import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import * as route from "./route";

// Auskunft nur per POST, mit no-store und Herkunftsprüfung (Plan 4a, Abschnitte 1 und 3). Die
// Daten selbst prüft src/lib/betrieb/vereine.test.ts.

function anfrage(origin?: string): NextRequest {
  const body = new FormData();
  body.set("ansprechperson", "00000000-0000-4000-8000-000000000001");
  return new NextRequest("http://localhost:3000/betrieb/auskunft", {
    method: "POST",
    body,
    headers: origin ? { origin, cookie: `hometurf_betrieb=${"A".repeat(43)}` } : {},
  });
}

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("APP_UMGEBUNG", "test");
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
});

describe("Auskunft herunterladen", () => {
  it("gibt es nur als POST", () => {
    expect(Object.keys(route).filter((k) => /^[A-Z]+$/.test(k))).toEqual(["POST"]);
  });

  it("lehnt ohne oder mit fremdem Origin ab, mit no-store", async () => {
    for (const origin of [undefined, "https://boese.invalid"]) {
      const r = await route.POST(anfrage(origin));
      expect(r.status).toBe(403);
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.headers.get("content-disposition")).toBeNull();
    }
  });

  it("ist in Produktion gesperrt", async () => {
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    const r = await route.POST(anfrage("http://localhost:3000"));
    expect(r.status).toBe(403);
  });
});
