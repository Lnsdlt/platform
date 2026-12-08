import { describe, expect, it } from "vitest";
import type { VereinDerAktion } from "./aktionen";
import { brauchtAufmerksamkeit, filterLesen, vereinsHinweise } from "./ueberblick";

// Hinweise und Filter „Braucht Aufmerksamkeit“ der Vereinstabelle (BV5). Erfundene Werte.
const v = (x: Partial<VereinDerAktion>): VereinDerAktion => ({
  aktion_je_verein_id: "av",
  verein_id: "v",
  name: "TSV Beispiel",
  kennung: "tsv-beispiel",
  zugesagt: true,
  zurueckgezogen: false,
  eingeladen: true,
  ansprechperson: true,
  teilnahmen: 0,
  teilnahmen_7_tage: 0,
  auffaellig: 0,
  abrechnung: null,
  letzte_teilnahme: null,
  ...x,
});

describe("vereinsHinweise", () => {
  it("ist leer, wenn alles passt", () => {
    expect(vereinsHinweise({ v: v({}), obergrenzeErreicht: false })).toEqual([]);
  });
  it("nennt je Zeile nur den nächsten fehlenden Schritt", () => {
    expect(vereinsHinweise({ v: v({ ansprechperson: false, eingeladen: false }), obergrenzeErreicht: false })).toEqual([
      "ohne_ansprechperson",
    ]);
    expect(vereinsHinweise({ v: v({ eingeladen: false, zugesagt: false }), obergrenzeErreicht: false })).toEqual([
      "nicht_eingeladen",
    ]);
    expect(vereinsHinweise({ v: v({ zugesagt: false }), obergrenzeErreicht: false })).toEqual(["keine_zusage"]);
  });
  it("zeigt bei Rückzug nur „zurückgezogen“", () => {
    expect(vereinsHinweise({ v: v({ zurueckgezogen: true, zugesagt: false }), obergrenzeErreicht: true })).toEqual(["zurueckgezogen"]);
  });
  it("nennt die erreichte Obergrenze", () => {
    expect(vereinsHinweise({ v: v({}), obergrenzeErreicht: true })).toEqual(["obergrenze"]);
  });
});

describe("brauchtAufmerksamkeit", () => {
  it("trifft fehlende Person, Einladung, Zusage und offen auffällige Teilnahmen", () => {
    expect(brauchtAufmerksamkeit({ v: v({}) })).toBe(false);
    expect(brauchtAufmerksamkeit({ v: v({ ansprechperson: false }) })).toBe(true);
    expect(brauchtAufmerksamkeit({ v: v({ eingeladen: false }) })).toBe(true);
    expect(brauchtAufmerksamkeit({ v: v({ zugesagt: false }) })).toBe(true);
    expect(brauchtAufmerksamkeit({ v: v({ auffaellig: 2 }) })).toBe(true);
  });
  it("lässt zurückgezogene ohne offene Auffälligkeiten weg", () => {
    expect(brauchtAufmerksamkeit({ v: v({ zurueckgezogen: true, zugesagt: false }) })).toBe(false);
    expect(brauchtAufmerksamkeit({ v: v({ zurueckgezogen: true, auffaellig: 1 }) })).toBe(true);
  });
});

describe("filterLesen", () => {
  it("kennt nur „aufmerksamkeit“, sonst alle", () => {
    expect(filterLesen("aufmerksamkeit")).toBe("aufmerksamkeit");
    expect(filterLesen("x")).toBe("alle");
    expect(filterLesen(undefined)).toBe("alle");
  });
});
