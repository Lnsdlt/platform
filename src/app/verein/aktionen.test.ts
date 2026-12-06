import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Server Actions des Vereinsbereichs: Herkunft, Sitzung und Einstellung (Plan 3, Abschnitte 1 und 12).
// Die Logik selbst prüft src/lib/verein/zugang.test.ts gegen eine echte Datenbank. Hier steht die
// Anbindung an Next.js: Kopfzeilen, Cookie und das Verhalten bei fehlender Einstellung.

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
vi.mock("next/server", () => ({ after: vi.fn() }));
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));

const { abmeldenAktion, einloesenAktion, farbeSetzenAktion, kiVorschlagenAktion, loginAnfordernAktion, zusagenAktion } =
  await import("./aktionen");

const KI_FORMULAR = { aktion_je_verein: "00000000-0000-4000-8000-000000000000", kanal: "whatsapp", tonlage: "locker" };

const SCHLUESSEL = {
  PRUEFWERT_SCHLUESSEL: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  TOKEN_SCHLUESSEL: "test-token-schluessel-nur-fuer-tests-000000002",
  RATEN_SCHLUESSEL: "test-raten-schluessel-nur-fuer-tests-000000003",
};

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
  for (const [k, v] of Object.entries(SCHLUESSEL)) vi.stubEnv(k, v);
  vi.stubEnv("SITZUNG_SCHLUESSEL", "test-sitzung-schluessel-nur-fuer-tests-0000004");
  vi.stubEnv("APP_BASIS_URL", "http://localhost:3000");
  vi.stubEnv("MAIL_VERSAND", "speicher");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Herkunftsprüfung in den Server Actions", () => {
  for (const [fall, origin] of [
    ["ohne Origin", undefined],
    ["mit fremdem Origin", "https://boese.invalid"],
  ] as const) {
    it(`lehnt Abmelden ${fall} ab und lässt den Cookie stehen`, async () => {
      if (origin) kopf.set("origin", origin);
      cookieSpeicher.get.mockReturnValue({ value: "A".repeat(43) });
      expect(await abmeldenAktion()).toBe("abgelehnt");
      expect(cookieSpeicher.delete).not.toHaveBeenCalled();
    });

    it(`lehnt Einlösen ${fall} ab und setzt keinen Cookie`, async () => {
      if (origin) kopf.set("origin", origin);
      expect(await einloesenAktion(null, formular({ token: "A".repeat(43) }))).toEqual({ art: "abgelehnt" });
      expect(cookieSpeicher.set).not.toHaveBeenCalled();
    });

    it(`lehnt Zusagen ${fall} ab, ohne die Seite neu zu laden`, async () => {
      if (origin) kopf.set("origin", origin);
      cookieSpeicher.get.mockReturnValue({ value: "A".repeat(43) });
      const f = formular({ aktion_je_verein: "00000000-0000-4000-8000-000000000000", pruefwert: "a".repeat(64) });
      expect(await zusagenAktion(null, f)).toBe("abgelehnt");
      expect(refresh).not.toHaveBeenCalled();
    });

    it(`lehnt Farbe setzen ${fall} ab, ohne die Seite neu zu laden`, async () => {
      if (origin) kopf.set("origin", origin);
      cookieSpeicher.get.mockReturnValue({ value: "A".repeat(43) });
      expect(await farbeSetzenAktion(null, formular({ farbe: "#112233" }))).toBe("abgelehnt");
      expect(refresh).not.toHaveBeenCalled();
    });

    it(`lehnt einen KI-Vorschlag ${fall} ab, ohne die Seite neu zu laden`, async () => {
      vi.stubEnv("KI_ANBIETER", "ersatz");
      if (origin) kopf.set("origin", origin);
      cookieSpeicher.get.mockReturnValue({ value: "A".repeat(43) });
      expect(await kiVorschlagenAktion(null, formular(KI_FORMULAR))).toBe("abgelehnt");
      expect(refresh).not.toHaveBeenCalled();
    });

    it(`lehnt Login anfordern ${fall} ab`, async () => {
      if (origin) kopf.set("origin", origin);
      const antwort = await loginAnfordernAktion(
        null,
        formular({ email: "x@beispiel.invalid", webseite: "", marke: "" }),
      );
      expect(antwort).toEqual({ art: "abgelehnt" });
    });
  }

  it("meldet ohne Sitzung ab und löscht den Cookie, ohne die Datenbank zu fragen", async () => {
    kopf.set("origin", "http://localhost:3000");
    expect(await abmeldenAktion()).toBe("abgemeldet");
    expect(cookieSpeicher.delete).toHaveBeenCalledWith(
      expect.objectContaining({ name: "__Host-hometurf_verein", path: "/", secure: true, httpOnly: true }),
    );
  });
});

describe("Sperre und Einstellung", () => {
  it("sperrt Login, Einlösen und Zusagen in Produktion vor allem anderen", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    kopf.set("origin", "http://localhost:3000");
    expect(await loginAnfordernAktion(null, formular({ email: "x@beispiel.invalid" }))).toEqual({ art: "gesperrt" });
    expect(await einloesenAktion(null, formular({ token: "A".repeat(43) }))).toEqual({ art: "gesperrt" });
    cookieSpeicher.get.mockReturnValue({ value: "A".repeat(43) });
    const f = formular({ aktion_je_verein: "00000000-0000-4000-8000-000000000000", pruefwert: "a".repeat(64) });
    expect(await zusagenAktion(null, f)).toBe("gesperrt");
    expect(await farbeSetzenAktion(null, formular({ farbe: "#112233" }))).toBe("gesperrt");
    vi.stubEnv("KI_ANBIETER", "ersatz");
    expect(await kiVorschlagenAktion(null, formular(KI_FORMULAR))).toBe("gesperrt");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("antwortet beim KI-Vorschlag ohne Sitzung oder ohne KI, ohne die Datenbank zu fragen", async () => {
    kopf.set("origin", "http://localhost:3000");
    vi.stubEnv("KI_ANBIETER", "ersatz");
    expect(await kiVorschlagenAktion(null, formular(KI_FORMULAR))).toBe("ungueltig");
    cookieSpeicher.get.mockReturnValue({ value: "A".repeat(43) });
    expect(await kiVorschlagenAktion(null, formular({ ...KI_FORMULAR, kanal: "fax" }))).toBe("ungueltig");
    vi.stubEnv("KI_ANBIETER", "");
    expect(await kiVorschlagenAktion(null, formular(KI_FORMULAR))).toBe("nicht_verfuegbar");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("antwortet bei falschem KI_ANBIETER mit fehler und nennt im Log nur die Variable", async () => {
    kopf.set("origin", "http://localhost:3000");
    cookieSpeicher.get.mockReturnValue({ value: "A".repeat(43) });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    vi.stubEnv("KI_ANBIETER", "ersatz");
    // In Produktion sperrt schon die Sperre; in der Testumgebung prüft die Einstellung selbst.
    expect(await kiVorschlagenAktion(null, formular(KI_FORMULAR))).toBe("gesperrt");
    vi.stubEnv("APP_UMGEBUNG", "test");
    vi.stubEnv("KI_ANBIETER", "unbekannt-xyz");
    expect(await kiVorschlagenAktion(null, formular(KI_FORMULAR))).toBe("fehler");
    const geschrieben = JSON.stringify(log.mock.calls);
    expect(geschrieben).toContain("KI_ANBIETER");
    expect(geschrieben).not.toContain("unbekannt-xyz");
    log.mockRestore();
  });

  it("antwortet bei Farbe ohne Sitzung oder in falscher Form, ohne die Datenbank zu fragen", async () => {
    kopf.set("origin", "http://localhost:3000");
    expect(await farbeSetzenAktion(null, formular({ farbe: "#112233" }))).toBe("ungueltig");
    cookieSpeicher.get.mockReturnValue({ value: "A".repeat(43) });
    expect(await farbeSetzenAktion(null, formular({ farbe: "rot" }))).toBe("eingabe_fehler");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("antwortet bei Zusagen ohne Sitzung mit ungueltig, ohne die Datenbank zu fragen", async () => {
    kopf.set("origin", "http://localhost:3000");
    const f = formular({ aktion_je_verein: "00000000-0000-4000-8000-000000000000", pruefwert: "a".repeat(64) });
    expect(await zusagenAktion(null, f)).toBe("ungueltig");
  });

  it("antwortet ohne SITZUNG_SCHLUESSEL mit fehler und nennt im Log nur die Variable", async () => {
    vi.stubEnv("SITZUNG_SCHLUESSEL", "");
    kopf.set("origin", "http://localhost:3000");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await einloesenAktion(null, formular({ token: "A".repeat(43) }))).toEqual({ art: "fehler" });
    expect(JSON.stringify(log.mock.calls)).toContain("SITZUNG_SCHLUESSEL");
    log.mockRestore();
  });

  it("weist den Beispielwert von SITZUNG_SCHLUESSEL außerhalb von lokal ab, ohne ihn zu nennen", async () => {
    const beispiel = "nur-lokal-beispiel-sitzung-schluessel-00";
    vi.stubEnv("SITZUNG_SCHLUESSEL", beispiel);
    kopf.set("origin", "http://localhost:3000");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await abmeldenAktion()).toBe("fehler");
    const geschrieben = JSON.stringify(log.mock.calls);
    expect(geschrieben).toContain("SITZUNG_SCHLUESSEL");
    expect(geschrieben).not.toContain(beispiel);
    log.mockRestore();
  });

  it("lässt die Abhängigkeiten der Fans ohne SITZUNG_SCHLUESSEL funktionieren", async () => {
    vi.stubEnv("SITZUNG_SCHLUESSEL", "");
    const { serverAbhaengigkeiten } = await import("@/lib/server/abhaengigkeiten");
    expect(serverAbhaengigkeiten()).not.toBeNull();
  });
});
