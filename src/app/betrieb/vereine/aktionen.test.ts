import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Server Actions der Vereinsverwaltung: Sperre, Herkunft und fehlende Einstellung (Plan 4a,
// Abschnitte 1 und 3). Die Logik prüft src/lib/betrieb/vereine.test.ts gegen eine echte Datenbank.

const kopf = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => kopf.get(name) ?? null }),
  cookies: async () => ({ get: () => ({ value: "A".repeat(43) }) }),
}));
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh }));

const a = await import("./aktionen");

const ALLE = [
  a.vereinAnlegenAktion,
  a.vereinAendernAktion,
  a.einladenAktion,
  a.einsetzenAktion,
  a.ersetzenAktion,
  a.loeschenAktion,
  a.rueckzugAktion,
];

function formular(): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    verein: "00000000-0000-4000-8000-000000000000",
    ansprechperson: "00000000-0000-4000-8000-000000000001",
    name: "SV Beispiel",
    kurzname: "SVB",
    vorname: "Erika",
    nachname: "Beispiel",
    email: "vorstand@beispiel.invalid",
    bestaetigt: "on",
    aktion_je_verein: "00000000-0000-4000-8000-000000000002",
    grund: "sonstiges",
  })) {
    f.set(k, v);
  }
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

describe("Server Actions der Vereinsverwaltung", () => {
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

  it("Löschen und Rückzug ohne Häkchen geschehen nicht, auch wenn der Browser es nicht verlangt", async () => {
    kopf.set("origin", "http://localhost:3000");
    const f = formular();
    f.delete("bestaetigt");
    expect(await a.loeschenAktion(null, f)).toBe("eingabe_fehler");
    expect(await a.rueckzugAktion(null, f)).toBe("eingabe_fehler");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("antworten ohne Adressliste mit fehler", async () => {
    vi.stubEnv("BETREIBER_ADRESSEN", "");
    kopf.set("origin", "http://localhost:3000");
    for (const aktion of ALLE) expect(await aktion(null, formular())).toBe("fehler");
  });
});
