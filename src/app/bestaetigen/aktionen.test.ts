import { afterEach, describe, expect, it, vi } from "vitest";
import { bestaetigenAktion } from "./aktionen";

describe("Server Action Bestätigen bei fehlerhafter Einstellung", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("antwortet mit fehler und nennt im Log die Variable, nie ihren Wert", async () => {
    const beispiel = "nur-lokal-beispiel-pruefwert-schluessel";
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("APP_UMGEBUNG", "test");
    // Wird nie verbunden: Die Einstellung scheitert vorher.
    vi.stubEnv("DATABASE_URL", "postgres://niemand@localhost:1/keine");
    vi.stubEnv("PRUEFWERT_SCHLUESSEL", beispiel);
    vi.stubEnv("TOKEN_SCHLUESSEL", "test-token-schluessel-nur-fuer-tests-000000002");
    vi.stubEnv("RATEN_SCHLUESSEL", "test-raten-schluessel-nur-fuer-tests-000000003");
    vi.stubEnv("APP_BASIS_URL", "http://localhost:3000");
    vi.stubEnv("MAIL_VERSAND", "speicher");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await bestaetigenAktion("A".repeat(43))).toEqual({ ergebnis: "fehler", danach: null });
    const geschrieben = JSON.stringify(log.mock.calls);
    expect(geschrieben).toContain("PRUEFWERT_SCHLUESSEL");
    expect(geschrieben).not.toContain(beispiel);
  });
});
