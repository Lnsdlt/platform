import { describe, expect, it } from "vitest";
import type { Feld } from "@/lib/anmeldung/anmelden";
import { absaetze, abschluss, ANTWORT_TEXT, datenschutzSatz, einleitung, teilenSatz, FELD_TEXT, standZeilen, verlosungSatz, vorlaeufig, zeitpunkt } from "./texte";

const STAND = { teilnahmen: 7, erreichtCent: 2_100, betragJeTeilnahmeCent: 300, obergrenzeCent: 50_000 };

describe("Texte der Aktionsseite", () => {
  it("nennt Betrag, Obergrenze, Teilnahmen und Betrag je Teilnahme", () => {
    const z = standZeilen({ ...STAND, obergrenzeErreicht: false }, "TSV Beispielstadt", true);
    expect(z.betrag).toBe("21,00 € von 500,00 € für TSV Beispielstadt");
    expect(z.teilnahmen).toBe("7 bestätigte Teilnahmen, je Teilnahme 3,00 €");
    expect(z.steht).toBeNull();
  });

  it("sagt sichtbar, dass der Zähler an der Obergrenze steht [H G1]", () => {
    const z = standZeilen(
      { teilnahmen: 170, erreichtCent: 50_000, betragJeTeilnahmeCent: 300, obergrenzeCent: 50_000, obergrenzeErreicht: true },
      "TSV Beispielstadt",
      true,
    );
    expect(z.betrag).toBe("500,00 € von 500,00 € für TSV Beispielstadt");
    expect(z.steht).toMatch(/Obergrenze ist erreicht/);
    expect(z.steht).toMatch(/Zähler steht/);
    expect(z.steht).toMatch(/Mitmachen kannst du trotzdem/);
  });

  it("lädt nach dem Ende nicht mehr zum Mitmachen ein", () => {
    const z = standZeilen({ ...STAND, erreichtCent: 50_000, obergrenzeErreicht: true }, "V", false);
    expect(z.steht).toMatch(/Zähler steht/);
    expect(z.steht).not.toMatch(/Mitmachen/);
  });

  it("schreibt eine einzelne Teilnahme in der Einzahl", () => {
    expect(standZeilen({ ...STAND, teilnahmen: 1, erreichtCent: 300, obergrenzeErreicht: false }, "V", true).teilnahmen).toBe(
      "1 bestätigte Teilnahme, je Teilnahme 3,00 €",
    );
  });

  it("nennt nach dem Bestätigen in der Nachfrist das vorläufige Ergebnis", () => {
    expect(vorlaeufig(new Date("2026-12-31T22:59:00Z"))).toBe(
      "Das Ergebnis ist vorläufig. Bestätigungen zählen noch bis 31.12.2026, 23:59 Uhr.",
    );
  });

  it("schreibt Zeitpunkte in deutscher Zeit", () => {
    expect(zeitpunkt(new Date("2026-12-31T22:59:00Z"))).toBe("31.12.2026, 23:59 Uhr");
    expect(zeitpunkt(new Date("2026-07-01T10:00:00Z"))).toBe("01.07.2026, 12:00 Uhr");
  });

  it("hat einen Text für jedes Feld und jede Antwort", () => {
    const felder: Feld[] = ["vorname", "nachname", "email", "werbung", "alter"];
    for (const f of felder) expect(FELD_TEXT[f]).toBeTruthy();
    for (const art of ["angenommen", "nicht_offen", "gesperrt", "fehler", "zu_schnell", "abgelaufen"] as const) {
      expect(ANTWORT_TEXT[art]).toBeTruthy();
    }
  });

  it("antwortet nach dem Absenden neutral, ohne zu sagen, ob die Adresse bekannt ist", () => {
    expect(ANTWORT_TEXT.angenommen).not.toMatch(/bereits|schon|bekannt|neu/i);
  });
});

describe("Verlosung sichtbar erklärt", () => {
  it("sagt ohne Kopplung, dass Mitmachen die Teilnahme an der Verlosung ist", () => {
    const satz = verlosungSatz({ anWerbungGekoppelt: false });
    expect(satz).toMatch(/Mit „Mitmachen“ nimmst du an der Verlosung teil/);
    expect(satz).toMatch(/Teilnahmebedingungen/);
  });

  it("sagt mit Kopplung, dass das Häkchen bei Werbung die Teilnahme auslöst", () => {
    const satz = verlosungSatz({ anWerbungGekoppelt: true });
    expect(satz).toMatch(/Häkchen bei der Werbung/);
    expect(satz).toMatch(/Verlosung/);
    expect(satz).toMatch(/Teilnahmebedingungen/);
  });
});

describe("absaetze", () => {
  it("teilt einen Einwilligungstext an Leerzeilen, ohne ihn zu verändern", () => {
    expect(absaetze("Erster Absatz.\nNoch erster.\n\nZweiter.\r\n\r\nDritter.")).toEqual([
      "Erster Absatz.\nNoch erster.",
      "Zweiter.",
      "Dritter.",
    ]);
    expect(absaetze("Nur einer.")).toEqual(["Nur einer."]);
  });
});

describe("Datenschutz und Abschluss", () => {
  it("sagt am Knopf, dass Mitmachen die Datenschutzhinweise einschließt", () => {
    expect(datenschutzSatz()).toMatch(/Mit „Mitmachen“/);
    expect(datenschutzSatz()).toMatch(/Datenschutzhinweise/);
  });

  it("dankt nach dem Ende Sponsor und Teilnehmenden", () => {
    expect(abschluss({ titel: "T", sponsor: "Beispiel Stadtwerke", verein: "TSV Beispielstadt" })).toBe(
      "Die Aktion ist beendet. Danke an Beispiel Stadtwerke und an alle, die für TSV Beispielstadt mitgemacht haben!",
    );
  });
});

describe("Texte bei erreichter Obergrenze [H G1]", () => {
  const kopf = { titel: "T", sponsor: "Beispiel Stadtwerke", verein: "TSV Beispielstadt" };
  const offen = { ...STAND, obergrenzeErreicht: false };
  const voll = { ...STAND, erreichtCent: 50_000, obergrenzeErreicht: true };

  it("nennt in der Einleitung die Obergrenze", () => {
    expect(einleitung(kopf, offen)).toBe(
      "Beispiel Stadtwerke gibt TSV Beispielstadt 3,00 € für jede bestätigte Teilnahme, bis zu 500,00 €.",
    );
  });

  it("verspricht bei erreichter Obergrenze kein Geld mehr je Teilnahme", () => {
    expect(einleitung(kopf, voll)).not.toMatch(/für jede bestätigte Teilnahme/);
    expect(einleitung(kopf, voll)).toMatch(/500,00 €/);
    expect(teilenSatz(voll)).not.toMatch(/zählt/);
    expect(teilenSatz(offen)).toMatch(/jede bestätigte Teilnahme zählt/);
  });
});

describe("Standzeile bei erreichter Obergrenze", () => {
  it("nennt keinen Betrag je Teilnahme mehr", () => {
    const z = standZeilen({ ...STAND, teilnahmen: 168, erreichtCent: 50_000, obergrenzeErreicht: true }, "V", true);
    expect(z.teilnahmen).toBe("168 bestätigte Teilnahmen");
  });

  it("verspricht nach dem Absenden nicht, dass die Teilnahme Geld bringt", () => {
    expect(ANTWORT_TEXT.angenommen).not.toMatch(/zählt/);
  });
});
