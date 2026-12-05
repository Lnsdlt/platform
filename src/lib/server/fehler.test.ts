import { afterEach, describe, expect, it, vi } from "vitest";
import { KonfigurationsFehler } from "@/lib/konfiguration";
import { fehlerCode, protokolliereFehler } from "./fehler";

describe("Fehler ohne Personendaten (Regel 2)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gibt nur den SQLSTATE heraus, nie Meldung oder Detail", () => {
    const fehler = Object.assign(new Error("new row violates check constraint"), {
      code: "23514",
      detail: "Failing row contains (Erika, Muster, erika@beispiel.invalid)",
    });
    expect(fehlerCode(fehler)).toBe("23514");
    expect(fehlerCode(new Error("erika@beispiel.invalid"))).toBe("unbekannt");
    expect(fehlerCode({ code: "erika@beispiel.invalid" })).toBe("unbekannt");
    expect(fehlerCode(null)).toBe("unbekannt");
  });

  it("schreibt bei Fehlern in der Einstellung die Meldung ins Log, sie nennt nur den Namen", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    protokolliereFehler("anmelden", new KonfigurationsFehler("TOKEN_SCHLUESSEL ist ein Beispielwert und gilt nur lokal."));
    expect(JSON.stringify(log.mock.calls)).toContain("TOKEN_SCHLUESSEL ist ein Beispielwert");
  });

  it("schreibt ins Log nur Ort und Code", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fehler = Object.assign(new Error("Erika Muster"), { code: "23514", detail: "erika@beispiel.invalid" });
    protokolliereFehler("anmelden", fehler);
    const geschrieben = JSON.stringify(log.mock.calls);
    expect(geschrieben).toContain("23514");
    expect(geschrieben).not.toMatch(/Erika|Muster|erika@/);
  });
});
