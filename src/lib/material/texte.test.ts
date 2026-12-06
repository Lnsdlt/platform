import { describe, expect, it } from "vitest";
import { aktionsLink, allgemeinePlatzhalter, mitKennzeichnung, platzhalterImRahmen, rahmenFuellen } from "./texte";

// Plan 3, Abschnitt 5: Ein Text ist ein Rahmen mit Platzhaltern. Die Werte setzt der Code ein,
// nie die KI. Die Werbekennzeichnung steht außerhalb des Rahmens. Erfundene Daten.

describe("Rahmen füllen", () => {
  const werte = { verein: "TSV Beispiel", betrag: "3,00 €", link: "https://beispiel.invalid/aktion/tsv" };

  it("setzt jeden Platzhalter ein, auch mehrfach", () => {
    expect(rahmenFuellen("{verein}: {betrag} je Teilnahme. {verein} sagt danke. {link}", werte)).toBe(
      "TSV Beispiel: 3,00 € je Teilnahme. TSV Beispiel sagt danke. https://beispiel.invalid/aktion/tsv",
    );
  });

  it("ersetzt in einem Durchlauf: ein Wert, der wie ein Platzhalter aussieht, bleibt stehen", () => {
    expect(rahmenFuellen("{verein} {betrag}", { verein: "{betrag}", betrag: "1,00 €" })).toBe("{betrag} 1,00 €");
  });

  it("wirft bei einem unbekannten Platzhalter statt ihn stehen zu lassen", () => {
    expect(() => rahmenFuellen("{verein} {iban}", werte)).toThrow(/Platzhalter/);
  });

  it("findet die Platzhalter eines Rahmens", () => {
    expect(platzhalterImRahmen("{a} und {b_c} und {a}, aber nicht { x } oder {X}")).toEqual(["a", "b_c", "a"]);
  });
});

describe("Allgemeine Bausteine", () => {
  it("baut den Link zur Aktionsseite aus Basisadresse und Kennung", () => {
    expect(aktionsLink("https://hometurf.invalid", "tsv-beispiel")).toBe(
      "https://hometurf.invalid/aktion/tsv-beispiel",
    );
    expect(aktionsLink("https://hometurf.invalid/", "tsv-beispiel")).toBe(
      "https://hometurf.invalid/aktion/tsv-beispiel",
    );
  });

  it("schreibt den Zeitraum in deutscher Zeit", () => {
    const w = allgemeinePlatzhalter({
      verein: "TSV Beispiel",
      sponsor: "Beispiel Stadtwerke",
      beginn: new Date("2027-03-01T08:00:00Z"),
      ende: new Date("2027-03-31T21:59:00Z"),
      link: "https://hometurf.invalid/aktion/tsv",
    });
    expect(w).toEqual({
      verein: "TSV Beispiel",
      sponsor: "Beispiel Stadtwerke",
      zeitraum: "01.03.2027, 09:00 Uhr bis 31.03.2027, 23:59 Uhr",
      link: "https://hometurf.invalid/aktion/tsv",
    });
  });
});

describe("Werbekennzeichnung", () => {
  it("steht vor dem Text, getrennt durch eine Leerzeile", () => {
    expect(mitKennzeichnung("#Werbung", "Macht mit!")).toBe("#Werbung\n\nMacht mit!");
  });
});
