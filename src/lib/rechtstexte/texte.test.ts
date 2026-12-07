import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DATENSCHUTZERKLAERUNG, IMPRESSUM, PLATZHALTER, RECHTSTEXTE_IM_ENTWURF, type Rechtstext } from "./texte";

// Versionierung von Impressum und Datenschutzerklärung (Plan Bauschritt 5, 5-E): Eine Änderung
// am Wortlaut braucht eine neue Fassung mit neuem Stand und eine neue Zeile hier. Alte Zeilen
// bleiben stehen.

const PRUEFSUMMEN: Record<string, Record<number, string>> = {
  Impressum: {
    1: "1dccbcae7d5b14a9a4a2e8c0709d7378d723620874bcd7a5c3701470e5ecb1e0",
  },
  Datenschutzerklärung: {
    1: "1f7d5132265f887db7ba6f6f9980e46bba0dac6b66fbe96b5abe669f499ed4f9",
  },
};

function pruefsumme(t: Rechtstext): string {
  return createHash("sha256").update(JSON.stringify(t)).digest("hex");
}

describe.each([IMPRESSUM, DATENSCHUTZERKLAERUNG])("$titel", (text) => {
  it("ändert den Wortlaut nur mit neuer Fassung", () => {
    expect(
      pruefsumme(text),
      `${text.titel} geändert: Fassung erhöhen, Stand setzen und die Prüfsumme hier eintragen.`,
    ).toBe(PRUEFSUMMEN[text.titel][text.fassung]);
  });

  it("hat ein gültiges Datum als Stand", () => {
    expect(text.stand).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${text.stand}T00:00:00Z`).toISOString().slice(0, 10)).toBe(text.stand);
  });

  it("enthält Platzhalter nur als Entwurf", () => {
    const platzhalter = JSON.stringify(text).match(PLATZHALTER) ?? [];
    if (!text.entwurf) expect(platzhalter).toEqual([]);
    expect(JSON.stringify(text)).not.toMatch(/PLATZHALTER(?!: [^\]]+\])/);
  });
});

describe("Sperre beim Freischalten", () => {
  it("gilt, solange einer der Texte im Entwurf ist", () => {
    expect(RECHTSTEXTE_IM_ENTWURF).toBe(IMPRESSUM.entwurf || DATENSCHUTZERKLAERUNG.entwurf);
  });
});
