import { describe, expect, it } from "vitest";
import { baueAuskunftsmail, type AuskunftDaten } from "./auskunftsmail";

// Streichungen in der Auskunft (Plan 4b, Abschnitt 11, Zeile C2). Erfundene Daten (Regel 2).
describe("Auskunftsmail mit Streichungen", () => {
  const daten: AuskunftDaten = {
    loeschen: false,
    fans: [
      {
        nr: null,
        verein: "TSV Beispielstadt",
        vorname: "Erika",
        nachname: "Beispiel",
        email: "erika@beispiel.invalid",
        erstellt_am: "2027-03-01T10:00:00Z",
        teilnahmen: [
          {
            aktion: "Frühjahrsaktion",
            angemeldet_am: "2027-03-01T10:00:00Z",
            bestaetigt_am: "2027-03-01T10:05:00Z",
            pruef_domain: null,
            pruef_wegwerf: null,
            pruef_ip: false,
            streichungen: [
              { art: "gestrichen", grund: "wegwerf", zeitpunkt: "2027-04-02T08:00:00Z" },
              { art: "aufgehoben", grund: null, zeitpunkt: "2027-04-03T08:00:00Z" },
              { art: "behalten", grund: null, zeitpunkt: "2027-04-04T08:00:00Z" },
            ],
            los: { rang: 4, zustand: "wartend" },
          },
        ],
        einwilligungen: [],
        offene_namen: [],
      },
    ],
    anmeldungen: [],
  };

  it("nennt Streichung mit Grund und Aufhebung, in Europe/Berlin", () => {
    const m = baueAuskunftsmail("erika@beispiel.invalid", daten, "http://localhost:3000", { abmelden: [], loeschen: "x" });
    expect(m.text).toContain("Gestrichen am 02.04.2027, 10:00 Uhr, Grund: Wegwerf-Adresse");
    expect(m.text).toContain("Streichung aufgehoben am 03.04.2027, 10:00 Uhr");
    expect(m.text).toContain("Geprüft und weiter gezählt am 04.04.2027, 10:00 Uhr");
  });

  it("nennt das gezogene Los mit Rang und Stand (Plan 4b, Abschnitt 9)", () => {
    const m = baueAuskunftsmail("erika@beispiel.invalid", daten, "http://localhost:3000", { abmelden: [], loeschen: "x" });
    expect(m.text).toContain("Bei der Verlosung gezogen, Rang 4: Ersatzgewinner");
  });
});
