import { afterEach, describe, expect, it, vi } from "vitest";
import { serverAbhaengigkeiten } from "./abhaengigkeiten";
import { betriebsAbhaengigkeiten } from "./betrieb-abhaengigkeiten";
import { vereinsAbhaengigkeiten } from "./verein-abhaengigkeiten";

// Plan 4a, Abschnitt 12: Fehlen BETREIBER_ADRESSEN oder BETREIBER_SCHLUESSEL oder werden sie
// abgewiesen, ist nur der Betreiberbereich betroffen.

const GRUND = {
  APP_UMGEBUNG: "test",
  DATABASE_URL: "postgres://hometurf_server:x@localhost:54322/gibtsnicht",
  PRUEFWERT_SCHLUESSEL: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  TOKEN_SCHLUESSEL: "test-token-schluessel-nur-fuer-tests-000000002",
  RATEN_SCHLUESSEL: "test-raten-schluessel-nur-fuer-tests-000000003",
  SITZUNG_SCHLUESSEL: "test-sitzung-schluessel-nur-fuer-tests-0000004",
  APP_BASIS_URL: "http://localhost:3000",
  MAIL_VERSAND: "speicher",
  VERCEL_ENV: "",
};

function setze(werte: Record<string, string>) {
  for (const [name, wert] of Object.entries(werte)) vi.stubEnv(name, wert);
}

describe("Abhängigkeiten des Betreiberbereichs", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("ist aus ohne gültige BETREIBER_ADRESSEN, ohne Fans und Vereine zu stören", () => {
    for (const adressen of ["", "keine-adresse"]) {
      setze({ ...GRUND, BETREIBER_ADRESSEN: adressen, BETREIBER_SCHLUESSEL: "" });
      expect(betriebsAbhaengigkeiten()).toBeNull();
      expect(serverAbhaengigkeiten()).not.toBeNull();
      expect(vereinsAbhaengigkeiten()).not.toBeNull();
    }
  });

  it("wirft bei fehlendem, doppeltem oder außerhalb von lokal beispielhaftem Schlüssel, Fans und Vereine laufen weiter", () => {
    for (const schluessel of ["", GRUND.SITZUNG_SCHLUESSEL, GRUND.RATEN_SCHLUESSEL, "nur-lokal-beispiel-betreiber-schluessel-0"]) {
      setze({ ...GRUND, BETREIBER_ADRESSEN: "betrieb@beispiel.invalid", BETREIBER_SCHLUESSEL: schluessel });
      expect(() => betriebsAbhaengigkeiten()).toThrow(/BETREIBER_SCHLUESSEL/);
      expect(serverAbhaengigkeiten()).not.toBeNull();
      expect(vereinsAbhaengigkeiten()).not.toBeNull();
    }
  });

  it("wirft ohne SITZUNG_SCHLUESSEL, den das Einladen braucht, Fans laufen weiter", () => {
    setze({
      ...GRUND,
      SITZUNG_SCHLUESSEL: "",
      BETREIBER_ADRESSEN: "betrieb@beispiel.invalid",
      BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005",
    });
    expect(() => betriebsAbhaengigkeiten()).toThrow(/SITZUNG_SCHLUESSEL/);
    expect(serverAbhaengigkeiten()).not.toBeNull();
  });

  it("liest Adressen und Schlüssel, wenn beide gültig sind", () => {
    setze({
      ...GRUND,
      BETREIBER_ADRESSEN: "Betrieb@Beispiel.invalid",
      BETREIBER_SCHLUESSEL: "test-betreiber-schluessel-nur-fuer-tests-00005",
    });
    const d = betriebsAbhaengigkeiten();
    expect(d?.adressen).toEqual(["betrieb@beispiel.invalid"]);
    expect(d?.betreiberSchluessel.link).toMatch(/^[0-9a-f]{64}$/);
    expect(d?.sitzungSchluessel).toBe(GRUND.SITZUNG_SCHLUESSEL);
  });
});
