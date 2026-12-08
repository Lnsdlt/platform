import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Server Action zum Nachholen offener Bestätigungsmails: Sperre, Herkunft und fehlende Einstellung
// (Plan Bauschritt 5, 5-D2). Die Logik prüft src/lib/betrieb/mails-offen.test.ts
// gegen eine echte Datenbank.

const kopf = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => kopf.get(name) ?? null }),
  cookies: async () => ({ get: () => ({ value: "A".repeat(43) }) }),
}));
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh }));

const { mailsNachholenAktion } = await import("./handlungen");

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

describe("Nachholen offener Bestätigungsmails", () => {
  it("lehnt ohne oder mit fremdem Origin ab, ohne Neuladen", async () => {
    expect(await mailsNachholenAktion()).toBe("abgelehnt");
    kopf.set("origin", "https://boese.invalid");
    expect(await mailsNachholenAktion()).toBe("abgelehnt");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("ist in Produktion gesperrt", async () => {
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    kopf.set("origin", "http://localhost:3000");
    expect(await mailsNachholenAktion()).toBe("gesperrt");
  });

  it("antwortet ohne Adressliste mit fehler", async () => {
    vi.stubEnv("BETREIBER_ADRESSEN", "");
    kopf.set("origin", "http://localhost:3000");
    expect(await mailsNachholenAktion()).toBe("fehler");
  });
});

describe("Anzahl auf der Startseite", () => {
  it("nennt nur die Zahl und sagt, dass alte Links verfallen", async () => {
    const { anzahlText } = await import("./texte");
    expect(anzahlText(0)).toBe("Keine.");
    expect(anzahlText(1)).toMatch(/^1 Bestätigungsmail ist .*alten gelten dann nicht mehr/);
    expect(anzahlText(3)).toMatch(/^3 Bestätigungsmails sind/);
  });
});
