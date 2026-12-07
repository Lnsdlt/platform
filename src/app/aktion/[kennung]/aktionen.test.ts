import { afterEach, describe, expect, it, vi } from "vitest";
import { formularMarkeStand } from "@/lib/sicherheit/pruefwerte";
import { markeErneuernAktion } from "./aktionen";

// Stille Erneuerung der Formularmarke (Plan Bauschritt 5, 5-C). Ohne Datenbank: Die Marke braucht
// nur den Schlüssel. Erfundene Werte (Regel 2).

const TOKEN_SCHLUESSEL = "test-token-schluessel-nur-fuer-tests-000000002";

function stelleUmgebungEin() {
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("APP_UMGEBUNG", "test");
  vi.stubEnv("DATABASE_URL", "postgres://niemand@localhost:1/keine");
  vi.stubEnv("PRUEFWERT_SCHLUESSEL", "test-pruefwert-schluessel-nur-fuer-tests-0001");
  vi.stubEnv("TOKEN_SCHLUESSEL", TOKEN_SCHLUESSEL);
  vi.stubEnv("RATEN_SCHLUESSEL", "test-raten-schluessel-nur-fuer-tests-000000003");
  vi.stubEnv("APP_BASIS_URL", "http://localhost:3000");
  vi.stubEnv("MAIL_VERSAND", "speicher");
}

describe("Formularmarke erneuern", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("gibt eine frische Marke für genau diese Aktionsseite", async () => {
    stelleUmgebungEin();
    const marke = await markeErneuernAktion("tsv-beispiel");
    expect(marke).not.toBeNull();
    const s = { pruefwert: "", token: TOKEN_SCHLUESSEL, raten: "" };
    const zeiten = { mindestSekunden: 3, hoechstalterMinuten: 60 };
    const spaeter = new Date(Date.now() + 5_000);
    expect(formularMarkeStand(s, marke!, "tsv-beispiel", zeiten, spaeter)).toBe("gueltig");
    expect(formularMarkeStand(s, marke!, "andere-seite", zeiten, spaeter)).toBe("falsch");
    // Frisch: Die Wartezeit beginnt neu.
    expect(formularMarkeStand(s, marke!, "tsv-beispiel", zeiten, new Date())).toBe("zu_schnell");
  });

  it("gibt nichts für Werte, die keine Kennung sind", async () => {
    stelleUmgebungEin();
    for (const falsch of ["", "../betrieb", "A".repeat(200), 42, null, { kennung: "tsv-beispiel" }]) {
      expect(await markeErneuernAktion(falsch)).toBeNull();
    }
  });

  it("gibt in Produktion nichts", async () => {
    stelleUmgebungEin();
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    expect(await markeErneuernAktion("tsv-beispiel")).toBeNull();
  });
});
