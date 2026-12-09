import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Server Actions der Aktionen: Sperre, Herkunft und fehlende Einstellung (Plan 4a, Abschnitte 1
// und 4). Die Logik prüft src/lib/betrieb/aktionen.test.ts gegen eine echte Datenbank.

const kopf = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (name: string) => kopf.get(name) ?? null }),
  cookies: async () => ({ get: () => ({ value: "A".repeat(43) }) }),
}));
const refresh = vi.fn();
vi.mock("next/cache", () => ({ refresh }));

const a = await import("./handlungen");

const ALLE = [
  a.sponsorSpeichernAktion,
  a.aktionAnlegenAktion,
  a.aktionSpeichernAktion,
  a.vereineHinzufuegenAktion,
  a.vereinEntfernenAktion,
  a.kennungAendernAktion,
  a.einladenAktion,
  a.alleEinladenAktion,
  a.freischaltenAktion,
];

function formular(): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    aktion: "00000000-0000-4000-8000-000000000000",
    bestaetigt: "ja",
    verein: "00000000-0000-4000-8000-000000000001",
    aktion_je_verein: "00000000-0000-4000-8000-000000000002",
    sponsor_id: "",
    name: "Beispiel Stadtwerke",
    kennung: "tsg-beispiel-abcd",
    sponsor: "00000000-0000-4000-8000-000000000003",
    titel: "Saisonstart",
    region: "Bergstraße",
    kampagnentyp: "geld_je_teilnahme",
    hoechstzahl: "30",
    fristFreigabeName: "1095",
    beginn: "2027-03-01T10:00",
    ende: "2027-04-30T18:00",
    nachfrist: "48",
    fristUnbestaetigt: "7",
    pruefFrist: "14",
    loeschfristOhneWerbung: "30",
    werbeEinwilligung: "kuer",
    altersabfrage: "nein",
    mindestalter: "",
    verlosung: "nein",
    gekoppelt: "nein",
    textDatenschutz: "00000000-0000-4000-8000-000000000004",
    textWerbung: "00000000-0000-4000-8000-000000000005",
    textVerlosung: "",
    betrag: "3",
    obergrenze: "500",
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

describe("Server Actions der Aktionen", () => {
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

  it("Hinzufügen ohne angehakten Verein geschieht nicht", async () => {
    kopf.set("origin", "http://localhost:3000");
    const f = formular();
    f.delete("verein");
    expect(await a.vereineHinzufuegenAktion(null, f)).toBe("eingabe_fehler");
  });
});

describe("Keine Bankverbindung (Regel 13)", () => {
  it("die Formulare der Aktionen haben kein Feld für Bank, IBAN, BIC oder Konto", () => {
    const ordner = fileURLToPath(new URL(".", import.meta.url));
    const quellen = readdirSync(ordner, { recursive: true, encoding: "utf8" })
      .filter((n) => /\.tsx?$/.test(n) && !n.endsWith(".test.ts"))
      .map((n) => readFileSync(`${ordner}/${n}`, "utf8"));
    expect(quellen.length).toBeGreaterThan(3);
    for (const q of quellen) expect(q).not.toMatch(/iban|\bbic\b|konto|bank/i);
  });
});

describe("Bestätigung vor unumkehrbaren Schritten (BV5)", () => {
  it("lehnt Freischalten und Einfrieren ohne Bestätigung ab, bevor etwas geschieht", async () => {
    for (const aktion of [a.freischaltenAktion, a.einfrierenAktion]) {
      const f = formular();
      f.delete("bestaetigt");
      expect(await aktion(null, f)).toBe("unbestaetigt");
    }
  });
});
