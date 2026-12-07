import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { abmeldelinkPruefen, abmeldenAktion } from "./abmelden/aktionen";
import { bestaetigungslinkPruefen } from "./bestaetigen/aktionen";
import { loeschenAktion, loeschlinkPruefen } from "./loeschen/aktionen";

// Links aus Mails an Fans tragen das Token im Fragment (Plan Bauschritt 5, 5-B): nie im Pfad, also
// in keinem Zugriffsprotokoll. Die Seiten prüfen es per POST, ohne etwas zu ändern [P1].
// Erfundene Werte (Regel 2).

const WURZEL = process.cwd();
const ZWECKE = ["bestaetigen", "abmelden", "loeschen"];

function stelleUmgebungEin() {
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("APP_UMGEBUNG", "test");
  // Wird nie erreicht: Port 1 lehnt jede Verbindung ab.
  vi.stubEnv("DATABASE_URL", "postgres://niemand@localhost:1/keine");
  vi.stubEnv("PRUEFWERT_SCHLUESSEL", "test-pruefwert-schluessel-nur-fuer-tests-0001");
  vi.stubEnv("TOKEN_SCHLUESSEL", "test-token-schluessel-nur-fuer-tests-000000002");
  vi.stubEnv("RATEN_SCHLUESSEL", "test-raten-schluessel-nur-fuer-tests-000000003");
  vi.stubEnv("APP_BASIS_URL", "http://localhost:3000");
  vi.stubEnv("MAIL_VERSAND", "speicher");
}

describe("Links aus Mails an Fans", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("bauen das Token in keiner Mail in den Pfad", () => {
    const ordner = join(WURZEL, "src/lib/mail");
    for (const datei of readdirSync(ordner).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))) {
      const inhalt = readFileSync(join(ordner, datei), "utf8");
      for (const z of ZWECKE) expect(inhalt, datei).not.toMatch(new RegExp(`/${z}/\\$\\{`));
    }
  });

  it("haben keine Seiten mit Token im Pfad mehr", () => {
    for (const z of ZWECKE) {
      expect(existsSync(join(WURZEL, "src/app", z, "[token]"))).toBe(false);
      expect(existsSync(join(WURZEL, "src/app", z, "page.tsx"))).toBe(true);
    }
  });

  it("sind in Produktion gesperrt, ohne die Datenbank zu fragen", async () => {
    stelleUmgebungEin();
    vi.stubEnv("APP_UMGEBUNG", "produktion");
    const token = "A".repeat(43);
    expect(await bestaetigungslinkPruefen(token)).toBe("gesperrt");
    expect(await abmeldelinkPruefen(token)).toBe("gesperrt");
    expect(await loeschlinkPruefen(token)).toBe("gesperrt");
    expect(await abmeldenAktion(token)).toBe("gesperrt");
    expect(await loeschenAktion(token)).toBe("gesperrt");
  });

  it("weisen Werte ab, die kein Token sind, ohne die Datenbank zu fragen", async () => {
    stelleUmgebungEin();
    for (const wert of [undefined, null, 42, { token: "x" }, "", "kurz", "A".repeat(43) + "/"]) {
      expect(await bestaetigungslinkPruefen(wert)).toBe("ungueltig");
      expect(await abmeldelinkPruefen(wert)).toBe("ungueltig");
      expect(await loeschlinkPruefen(wert)).toBe("ungueltig");
      expect(await abmeldenAktion(wert)).toBe("ungueltig");
      expect(await loeschenAktion(wert)).toBe("ungueltig");
    }
  });

  it("schreiben bei einem Fehler nie das Token ins Log", async () => {
    stelleUmgebungEin();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const token = "Erfundenes_Token_nur_fuer_Tests_".padEnd(43, "0");
    expect(await bestaetigungslinkPruefen(token)).toBe("fehler");
    expect(await abmeldelinkPruefen(token)).toBe("fehler");
    expect(await loeschlinkPruefen(token)).toBe("fehler");
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(token);
  });
});
