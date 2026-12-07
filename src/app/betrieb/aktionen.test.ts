import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Server Actions des Betriebsbereichs: Sperre, Herkunft und fehlende Einstellung (Plan 4a,
// Abschnitt 1). Die Logik prüft src/lib/betrieb/zugang.test.ts gegen eine echte Datenbank.

const kopf = new Map<string, string>();
const cookieSpeicher = {
  get: vi.fn((): { value: string } | undefined => undefined),
  set: vi.fn(),
  delete: vi.fn(),
};

vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => kopf.get(name) ?? null }),
  cookies: async () => cookieSpeicher,
}));
const after = vi.fn();
vi.mock("next/server", () => ({ after }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

const { abmeldenAktion, codeAktion, einloesenAktion, loginAnfordernAktion } = await import("./aktionen");

function formular(werte: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(werte)) f.set(k, v);
  return f;
}

beforeEach(() => {
  kopf.clear();
  cookieSpeicher.get.mockReset();
  cookieSpeicher.get.mockReturnValue(undefined);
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

const TOKEN = "A".repeat(43);

describe("Herkunftsprüfung", () => {
  for (const [fall, origin] of [
    ["ohne Origin", undefined],
    ["mit fremdem Origin", "https://boese.invalid"],
  ] as const) {
    it(`lehnt Einlösen ${fall} ab und setzt keinen Cookie`, async () => {
      if (origin) kopf.set("origin", origin);
      expect(await einloesenAktion(null, formular({ token: TOKEN }))).toEqual({ art: "abgelehnt" });
      expect(cookieSpeicher.set).not.toHaveBeenCalled();
    });

    it(`lehnt den Code ${fall} ab und setzt keinen Cookie`, async () => {
      if (origin) kopf.set("origin", origin);
      cookieSpeicher.get.mockReturnValue({ value: TOKEN });
      expect(await codeAktion(null, formular({ code: "123456" }))).toEqual({ art: "abgelehnt" });
      expect(cookieSpeicher.set).not.toHaveBeenCalled();
      expect(cookieSpeicher.delete).not.toHaveBeenCalled();
    });

    it(`lehnt Abmelden ${fall} ab und lässt die Cookies stehen`, async () => {
      if (origin) kopf.set("origin", origin);
      cookieSpeicher.get.mockReturnValue({ value: TOKEN });
      expect(await abmeldenAktion()).toBe("abgelehnt");
      expect(cookieSpeicher.delete).not.toHaveBeenCalled();
    });

    it(`lehnt Login anfordern ${fall} ab, ohne danach etwas zu tun`, async () => {
      if (origin) kopf.set("origin", origin);
      const antwort = await loginAnfordernAktion(null, formular({ email: "betrieb@beispiel.invalid" }));
      expect(antwort.art).not.toBe("angenommen");
      expect(after).not.toHaveBeenCalled();
    });
  }
});

describe("Sperre in Produktion", () => {
  it("sperrt Login, Einlösen und Code, bevor irgendetwas geprüft wird", async () => {
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    kopf.set("origin", "http://localhost:3000");
    expect(await loginAnfordernAktion(null, formular({ email: "betrieb@beispiel.invalid" }))).toEqual({
      art: "gesperrt",
    });
    expect(await einloesenAktion(null, formular({ token: TOKEN }))).toEqual({ art: "gesperrt" });
    expect(await codeAktion(null, formular({ code: "123456" }))).toEqual({ art: "gesperrt" });
    expect(after).not.toHaveBeenCalled();
    expect(cookieSpeicher.set).not.toHaveBeenCalled();
  });
});

describe("Ohne Einstellung", () => {
  it("antwortet ohne Adressliste mit fehler und ohne Cookie", async () => {
    vi.stubEnv("BETREIBER_ADRESSEN", "");
    kopf.set("origin", "http://localhost:3000");
    expect(await einloesenAktion(null, formular({ token: TOKEN }))).toEqual({ art: "fehler" });
    expect(await codeAktion(null, formular({ code: "123456" }))).toEqual({ art: "fehler" });
    expect(await abmeldenAktion()).toBe("fehler");
    expect(cookieSpeicher.set).not.toHaveBeenCalled();
  });
});
