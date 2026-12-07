import { describe, expect, it } from "vitest";
import { leseBetreiberSchluessel, leseCronSecret, leseSchluessel, leseSitzungsSchluessel } from "./schluessel";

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

describe("leseBetreiberSchluessel", () => {
  const WERT = "test-betreiber-schluessel-nur-fuer-tests-00005";
  const sonstige = [...Object.values(andere), "test-sitzung-schluessel-nur-fuer-tests-0000004"];

  it("leitet getrennte Teilschlüssel ab, die vom Ausgangsschlüssel abhängen", () => {
    const s = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: WERT }, "test", sonstige);
    expect(s.totp).toHaveLength(32);
    const teile = [s.totp.toString("hex"), s.link, s.sitzung, s.sponsor];
    expect(new Set(teile).size).toBe(4);
    for (const t of teile) expect(t).not.toContain(Buffer.from(WERT).toString("hex"));
    const gleich = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: WERT }, "test", sonstige);
    expect(gleich.link).toBe(s.link);
    const anders = leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: `${WERT}x` }, "test", sonstige);
    expect(anders.link).not.toBe(s.link);
  });

  it("weist fehlende, kurze, doppelte und außerhalb von lokal die Beispielwerte ab, ohne den Wert zu nennen", () => {
    expect(() => leseBetreiberSchluessel({}, "lokal", sonstige)).toThrow(/BETREIBER_SCHLUESSEL fehlt/);
    expect(() => leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: "kurz" }, "lokal", sonstige)).toThrow(
      /kürzer als 32/,
    );
    expect(() => leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: sonstige[0] }, "test", sonstige)).toThrow(
      /verschieden/,
    );
    const beispiel = "nur-lokal-beispiel-betreiber-schluessel-0";
    expect(() => leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: beispiel }, "test", sonstige)).toThrow(/Beispielwert/);
    expect(leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: beispiel }, "lokal", sonstige).link).toMatch(/^[0-9a-f]{64}$/);
    try {
      leseBetreiberSchluessel({ BETREIBER_SCHLUESSEL: sonstige[0] }, "test", sonstige);
    } catch (fehler) {
      expect(String(fehler)).not.toContain(sonstige[0]);
    }
  });
});

// CRON_SECRET (Plan 4a, Abschnitt 12): dieselben Prüfungen, verglichen nur mit gesetzten Schlüsseln.
describe("leseCronSecret", () => {
  const GEHEIM = "test-cron-geheimnis-nur-fuer-tests-0000000006";

  it("liest den Wert, auch ohne die übrigen Schlüssel, und gibt ohne Wert null", () => {
    expect(leseCronSecret({ CRON_SECRET: GEHEIM }, "produktion")).toBe(GEHEIM);
    expect(leseCronSecret({ ...ANDERE, CRON_SECRET: GEHEIM }, "test")).toBe(GEHEIM);
    expect(leseCronSecret({}, "test")).toBeNull();
    expect(leseCronSecret({ CRON_SECRET: "" }, "test")).toBeNull();
  });

  it("weist kurze, doppelte und außerhalb von lokal die Beispielwerte ab, ohne den Wert zu nennen", () => {
    expect(() => leseCronSecret({ CRON_SECRET: "kurz" }, "lokal")).toThrow(/kürzer als 32/);
    for (const name of ["PRUEFWERT_SCHLUESSEL", "TOKEN_SCHLUESSEL", "RATEN_SCHLUESSEL", "SITZUNG_SCHLUESSEL", "BETREIBER_SCHLUESSEL"]) {
      const env = { ...ANDERE, [name]: GEHEIM, CRON_SECRET: GEHEIM };
      expect(() => leseCronSecret(env, "test")).toThrow(/verschieden/);
      try {
        leseCronSecret(env, "test");
      } catch (fehler) {
        expect(String(fehler)).not.toContain(GEHEIM);
      }
    }
    const beispiel = "nur-lokal-beispiel-cron-geheimnis-00000000";
    expect(() => leseCronSecret({ CRON_SECRET: beispiel }, "test")).toThrow(/Beispielwert/);
    expect(leseCronSecret({ CRON_SECRET: beispiel }, "lokal")).toBe(beispiel);
  });
});
