import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Erfolgsfall der Auskunft zu einer Freigabe-Anfrage (Plan 4a, Abschnitt 5): Datei mit no-store,
// nosniff und Dateinamen. Daten und Protokolleintrag prüft src/lib/betrieb/freigabe.test.ts.

const AUSKUNFT = { anfrage: { name: "Erika Beispiel", mail: "erika@sponsor.invalid" }, freigabe: null };
const freigabeAuskunft = vi.fn();
const ansprechpersonAuskunft = vi.fn();
vi.mock("@/lib/betrieb/freigabe", () => ({ freigabeAuskunft }));
vi.mock("@/lib/betrieb/vereine", () => ({ ansprechpersonAuskunft }));

const { POST } = await import("./route");
const ID = "00000000-0000-4000-8000-000000000001";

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
  vi.clearAllMocks();
});

describe("Auskunft zu einer Freigabe-Anfrage, Erfolgsfall", () => {
  it("liefert die Datei dieser Anfrage, nicht die einer Ansprechperson", async () => {
    freigabeAuskunft.mockResolvedValue({ art: "erledigt", auskunft: AUSKUNFT });
    const body = new FormData();
    body.set("anfrage", ID);
    const r = await POST(
      new NextRequest("http://localhost:3000/betrieb/auskunft", {
        method: "POST",
        body,
        headers: { origin: "http://localhost:3000", cookie: `hometurf_betrieb=${"A".repeat(43)}` },
      }),
    );
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-disposition")).toBe(`attachment; filename="auskunft-freigabe-${ID}.json"`);
    expect(await r.json()).toEqual(AUSKUNFT);
    expect(freigabeAuskunft).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ anfrageId: ID }));
    expect(ansprechpersonAuskunft).not.toHaveBeenCalled();
  });
});
