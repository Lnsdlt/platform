import { describe, expect, it } from "vitest";
import { berlinAnzeige, berlinZeit, centAlsEingabe, datum, euroInCent, euroMitVorzeichenInCent, ganzzahl } from "./eingaben";

// Eingaben der Aktion (Plan 4a, Abschnitt 4): Beträge ohne Gleitkomma, Zeiten in Europe/Berlin.

describe("euroInCent", () => {
  it("rechnet Euro mit höchstens zwei Nachkommastellen in ganze Cent um", () => {
    expect(euroInCent("3")).toBe(300);
    expect(euroInCent("3,00")).toBe(300);
    expect(euroInCent("3,5")).toBe(350);
    expect(euroInCent("0,01")).toBe(1);
    expect(euroInCent(" 1500,25 ")).toBe(150025);
    expect(euroInCent("0,29")).toBe(29);
    expect(euroInCent("21474836,47")).toBe(2147483647);
  });

  it("weist zu viele Nachkommastellen, negative, leere und zu große Werte ab", () => {
    for (const w of ["3,999", "-3", "-0,01", "", "abc", "3.5", "1e3", "3,", ",5", "21474836,48", "0", "0,00", null, 3]) {
      expect(euroInCent(w), String(w)).toBeNull();
    }
  });
});

describe("centAlsEingabe", () => {
  it("zeigt gespeicherte Cent wieder als Euro-Eingabe, die euroInCent unverändert liest", () => {
    for (const [cent, text] of [[1, "0,01"], [29, "0,29"], [350, "3,50"], [150025, "1500,25"], [2147483647, "21474836,47"]] as const) {
      expect(centAlsEingabe(cent)).toBe(text);
      expect(euroInCent(text)).toBe(cent);
    }
  });
});

describe("ganzzahl", () => {
  it("nimmt nur ganze Zahlen im Bereich", () => {
    expect(ganzzahl("0", 0, 10)).toBe(0);
    expect(ganzzahl("10", 0, 10)).toBe(10);
    for (const w of ["11", "-1", "1,5", "", "1e1", " ", null]) expect(ganzzahl(w, 0, 10), String(w)).toBeNull();
  });
});

describe("berlinZeit", () => {
  it("liest die Eingabe als Ortszeit in Berlin, im Winter und im Sommer", () => {
    expect(berlinZeit("2027-01-15T10:00")).toEqual({ art: "ok", zeit: new Date("2027-01-15T09:00:00Z") });
    expect(berlinZeit("2027-07-15T10:00")).toEqual({ art: "ok", zeit: new Date("2027-07-15T08:00:00Z") });
  });

  it("weist eine Zeit ab, die es am letzten Sonntag im März nicht gibt", () => {
    expect(berlinZeit("2027-03-28T02:30")).toEqual({ art: "gibt_es_nicht" });
    expect(berlinZeit("2027-03-28T01:59")).toEqual({ art: "ok", zeit: new Date("2027-03-28T00:59:00Z") });
    expect(berlinZeit("2027-03-28T03:00")).toEqual({ art: "ok", zeit: new Date("2027-03-28T01:00:00Z") });
  });

  it("weist eine Zeit ab, die es am letzten Sonntag im Oktober doppelt gibt", () => {
    expect(berlinZeit("2027-10-31T02:30")).toEqual({ art: "doppelt" });
    expect(berlinZeit("2027-10-31T01:59")).toEqual({ art: "ok", zeit: new Date("2027-10-30T23:59:00Z") });
    expect(berlinZeit("2027-10-31T03:00")).toEqual({ art: "ok", zeit: new Date("2027-10-31T02:00:00Z") });
  });

  it("weist kaputte Eingaben ab", () => {
    for (const w of ["", "2027-02-30T10:00", "2027-01-15", "2027-01-15T25:00", "morgen", null]) {
      expect(berlinZeit(w), String(w)).toEqual({ art: "ungueltig" });
    }
  });

  it("zeigt eine gespeicherte Zeit wieder als Eingabe in Berlin", () => {
    expect(berlinAnzeige(new Date("2027-07-15T08:00:00Z"))).toBe("2027-07-15T10:00");
    expect(berlinAnzeige(new Date("2027-10-31T01:30:00Z"))).toBe("2027-10-31T02:30");
  });
});

describe("Betrag mit Vorzeichen (Plan 4b, Abschnitte 7 und 8)", () => {
  it("liest plus und minus, auch das typografische Minus, nie 0", () => {
    expect(euroMitVorzeichenInCent("3,50")).toBe(350);
    expect(euroMitVorzeichenInCent("+3,5")).toBe(350);
    expect(euroMitVorzeichenInCent("-3")).toBe(-300);
    expect(euroMitVorzeichenInCent(" − 0,01 ")).toBe(-1);
    for (const w of ["0", "-0,00", "", "-", "--1", "+-1", "1.5", "1,234", "-1e3", 5, null]) {
      expect(euroMitVorzeichenInCent(w), String(w)).toBeNull();
    }
  });
});

describe("Datum aus type=date", () => {
  it("nimmt nur Tage, die es gibt", () => {
    expect(datum("2026-12-09")).toBe("2026-12-09");
    expect(datum("2028-02-29")).toBe("2028-02-29");
    for (const w of ["2027-02-29", "2026-13-01", "2026-12-9", "09.12.2026", "", 1, null]) expect(datum(w), String(w)).toBeNull();
  });
});
