import { describe, expect, it } from "vitest";
import { leseSchluessel, leseSitzungsSchluessel } from "./schluessel";

// SITZUNG_SCHLUESSEL (Plan 3, Abschnitt 12): dieselben Prüfungen wie die anderen Schlüssel.

const ANDERE = {
  PRUEFWERT_SCHLUESSEL: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  TOKEN_SCHLUESSEL: "test-token-schluessel-nur-fuer-tests-000000002",
  RATEN_SCHLUESSEL: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const andere = leseSchluessel(ANDERE, "test");

describe("leseSitzungsSchluessel", () => {
  it("liest einen gültigen Schlüssel", () => {
    const wert = "test-sitzung-schluessel-nur-fuer-tests-0000004";
    expect(leseSitzungsSchluessel({ ...ANDERE, SITZUNG_SCHLUESSEL: wert }, "test", andere)).toBe(wert);
  });

  it("verlangt mindestens 32 Zeichen und nennt nie den Wert", () => {
    expect(() => leseSitzungsSchluessel(ANDERE, "lokal", andere)).toThrow(/SITZUNG_SCHLUESSEL fehlt/);
    const kurz = "zu-kurz-1234";
    expect(() => leseSitzungsSchluessel({ SITZUNG_SCHLUESSEL: kurz }, "lokal", andere)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(kurz) }),
    );
  });

  it("muss von den anderen Schlüsseln verschieden sein", () => {
    for (const wert of Object.values(ANDERE)) {
      expect(() => leseSitzungsSchluessel({ SITZUNG_SCHLUESSEL: wert }, "test", andere)).toThrow(/verschieden/);
    }
  });

  it("weist den Beispielwert außerhalb von lokal ab und erlaubt ihn lokal", () => {
    const beispiel = "nur-lokal-beispiel-sitzung-schluessel-00";
    expect(leseSitzungsSchluessel({ SITZUNG_SCHLUESSEL: beispiel }, "lokal", andere)).toBe(beispiel);
    for (const art of ["test", "produktion"] as const) {
      expect(() => leseSitzungsSchluessel({ SITZUNG_SCHLUESSEL: beispiel }, art, andere)).toThrow(/Beispielwert/);
    }
  });
});
