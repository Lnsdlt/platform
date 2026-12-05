import { describe, expect, it } from "vitest";
import { domainVon, normalisiereAdresse } from "./adresse";
import { istWegwerfDomain } from "./wegwerf";

describe("normalisiereAdresse [P2]", () => {
  it("schreibt klein und entfernt Leerzeichen am Rand", () => {
    expect(normalisiereAdresse("  Erika.Beispiel@Beispiel.INVALID ")).toBe("erika.beispiel@beispiel.invalid");
  });

  it("entfernt den Zusatz nach + bei jedem Anbieter", () => {
    expect(normalisiereAdresse("erika+verein@beispiel.invalid")).toBe("erika@beispiel.invalid");
    expect(normalisiereAdresse("erika+a+b@web.example")).toBe("erika@web.example");
  });

  it("entfernt bei Gmail die Punkte und führt googlemail.com und gmail.com zusammen", () => {
    expect(normalisiereAdresse("E.Rika.B@gmail.com")).toBe("erikab@gmail.com");
    expect(normalisiereAdresse("e.rika+x@googlemail.com")).toBe("erika@gmail.com");
  });

  it("schreibt die Domain in ASCII und ohne Punkt am Ende, damit dieselbe Domain nur einmal zählt", () => {
    expect(normalisiereAdresse("erika@Müller.de")).toBe("erika@xn--mller-kva.de");
    expect(normalisiereAdresse("erika@xn--mller-kva.de")).toBe("erika@xn--mller-kva.de");
    expect(normalisiereAdresse("erika@beispiel.invalid.")).toBe("erika@beispiel.invalid");
  });

  it("prüft die Längen nach der Umwandlung in ASCII", () => {
    const label = "ü".repeat(45);
    const lang = `erika@${[label, label, label, label, label].join(".")}.invalid`;
    expect(lang.length).toBeLessThan(254);
    expect(normalisiereAdresse(lang)).toBeNull();
    expect(normalisiereAdresse(`erika@${"a".repeat(64)}.invalid`)).toBeNull();
    expect(normalisiereAdresse(`${"a".repeat(65)}@beispiel.invalid`)).toBeNull();
  });

  it("vereinheitlicht Unicode im lokalen Teil (NFC)", () => {
    expect(normalisiereAdresse("a\u0308b@beispiel.invalid")).toBe(normalisiereAdresse("\u00e4b@beispiel.invalid"));
  });

  it("weist unsichtbare Formatzeichen und Kompatibilitätszeichen ab", () => {
    expect(normalisiereAdresse("x\u200b@beispiel.invalid")).toBeNull();
    // Das Kelvin-Zeichen wird schon durch NFC zum gewöhnlichen K.
    expect(normalisiereAdresse("\u212Aim@beispiel.invalid")).toBe("kim@beispiel.invalid");
    expect(normalisiereAdresse("kim@\uFF42eispiel.invalid")).toBeNull();
  });

  it("lässt Punkte bei anderen Anbietern stehen", () => {
    expect(normalisiereAdresse("e.rika@beispiel.invalid")).toBe("e.rika@beispiel.invalid");
  });

  it("weist Ungültiges ab", () => {
    for (const roh of ["", "erika", "erika@", "@beispiel.invalid", "erika@beispiel", "er ika@beispiel.invalid",
      "+@beispiel.invalid", "erika@@beispiel.invalid", `${"a".repeat(250)}@beispiel.invalid`,
      "er\u0000ika@beispiel.invalid", "erika@beispiel.invalid\u0007", "<erika>@beispiel.invalid",
      "erika,b@beispiel.invalid", "erika;b@beispiel.invalid", '"erika"@beispiel.invalid',
      "erika@beispiel.invalid>"]) {
      expect(normalisiereAdresse(roh)).toBeNull();
    }
  });
});

describe("domainVon und Wegwerf-Adressen [P3]", () => {
  it("liefert die Domain einer normalisierten Adresse", () => {
    expect(domainVon("erika@beispiel.invalid")).toBe("beispiel.invalid");
  });

  it("erkennt Wegwerf-Domains aus der Liste, auch Unterdomains, andere nicht", () => {
    expect(istWegwerfDomain("mailinator.com")).toBe(true);
    expect(istWegwerfDomain("post.mailinator.com")).toBe(true);
    expect(istWegwerfDomain("beispiel.invalid")).toBe(false);
    expect(istWegwerfDomain("notmailinator.com")).toBe(false);
  });
});
