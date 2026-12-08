import { describe, expect, it } from "vitest";
import { naechsterSchritt } from "./naechster-schritt";

// Spalte „Nächster Schritt“ der Aktionsliste (BV5). Erfundene Werte.
const JETZT = new Date("2027-04-05T12:00:00Z");
const basis = { einfrieren_ab: "2027-04-03T00:59:00Z", abgerechnet: false, offene_auszahlungen: 0 };

describe("naechsterSchritt", () => {
  it("folgt im Entwurf dem Freigabe-Stand", () => {
    expect(naechsterSchritt({ ...basis, zustand: "entwurf" }, "keine", JETZT)).toBe("Freigabe anfragen");
    expect(naechsterSchritt({ ...basis, zustand: "entwurf" }, "veraltet", JETZT)).toBe("Freigabe neu anfragen");
    expect(naechsterSchritt({ ...basis, zustand: "entwurf" }, "angefragt", JETZT)).toBe("Freigabe des Sponsors abwarten");
    expect(naechsterSchritt({ ...basis, zustand: "entwurf" }, "freigegeben", JETZT)).toBe("Aktion freischalten");
  });

  it("hat während der Laufzeit keinen Schritt", () => {
    expect(naechsterSchritt({ ...basis, zustand: "laeuft" }, undefined, JETZT)).toBeNull();
    expect(naechsterSchritt({ ...basis, zustand: "freigeschaltet" }, undefined, JETZT)).toBeNull();
  });

  it("nennt das Einfrieren erst, wenn es geht", () => {
    expect(naechsterSchritt({ ...basis, zustand: "beendet" }, undefined, JETZT)).toBe("Abrechnung einfrieren");
    expect(naechsterSchritt({ ...basis, zustand: "beendet" }, undefined, new Date("2027-04-03T00:00:00Z"))).toBeNull();
  });

  it("nennt nach der Abrechnung die offenen Auszahlungen", () => {
    expect(naechsterSchritt({ ...basis, zustand: "beendet", abgerechnet: true, offene_auszahlungen: 3 }, undefined, JETZT)).toBe(
      "Auszahlung: 3 offen",
    );
    expect(naechsterSchritt({ ...basis, zustand: "beendet", abgerechnet: true }, undefined, JETZT)).toBeNull();
  });
});
