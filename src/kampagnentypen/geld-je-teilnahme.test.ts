import { describe, expect, it } from "vitest";
import { KonfigurationsFehler } from "@/lib/konfiguration";
import { geldJeTeilnahme } from "./geld-je-teilnahme";
import { kampagnentyp } from "./index";

// Testwerte aus docs/plan-bauschritt-2.md, Abschnitt 3: 300 Cent je Teilnahme, 50.000 Cent Obergrenze.
const E = geldJeTeilnahme.einstellungenPruefen({ betragCent: 300, obergrenzeCent: 50_000 });

describe("Kampagnentyp Geld je Teilnahme: Einstellungen", () => {
  it("nimmt ganze Cent-Beträge an", () => {
    expect(E).toEqual({ betragCent: 300, obergrenzeCent: 50_000 });
  });

  it.each([
    ["Kommazahl", { betragCent: 2.5, obergrenzeCent: 50_000 }],
    ["Null", { betragCent: 0, obergrenzeCent: 50_000 }],
    ["negativ", { betragCent: -300, obergrenzeCent: 50_000 }],
    ["Text", { betragCent: "300", obergrenzeCent: 50_000 }],
    ["Obergrenze unter Betrag", { betragCent: 300, obergrenzeCent: 299 }],
    ["Obergrenze fehlt", { betragCent: 300 }],
    ["unsicher groß", { betragCent: 300, obergrenzeCent: 2 ** 53 }],
    ["größer als die Spalte integer", { betragCent: 300, obergrenzeCent: 2 ** 31 }],
    ["kein Objekt", null],
  ])("weist %s ab", (_name, roh) => {
    expect(() => geldJeTeilnahme.einstellungenPruefen(roh)).toThrow(KonfigurationsFehler);
  });

  it("kennt keine Standardwerte", () => {
    expect(() => geldJeTeilnahme.einstellungenPruefen({})).toThrow(KonfigurationsFehler);
  });
});

describe("Kampagnentyp Geld je Teilnahme: Stand", () => {
  it("rechnet null Teilnahmen als null Cent", () => {
    expect(geldJeTeilnahme.stand(E, 0)).toEqual({
      teilnahmen: 0,
      erreichtCent: 0,
      betragJeTeilnahmeCent: 300,
      obergrenzeCent: 50_000,
      obergrenzeErreicht: false,
    });
  });

  it("rechnet Anzahl mal Betrag in ganzen Cent", () => {
    const s = geldJeTeilnahme.stand(E, 7);
    expect(s.erreichtCent).toBe(2_100);
    expect(Number.isInteger(s.erreichtCent)).toBe(true);
    expect(s.obergrenzeErreicht).toBe(false);
  });

  it("bleibt knapp unter der Obergrenze offen", () => {
    // 166 · 300 = 49.800, die nächste Teilnahme ginge darüber.
    const s = geldJeTeilnahme.stand(E, 166);
    expect(s.erreichtCent).toBe(49_800);
    expect(s.obergrenzeErreicht).toBe(false);
  });

  it("deckelt bei der Obergrenze, auch wenn sie kein Vielfaches des Betrags ist", () => {
    const s = geldJeTeilnahme.stand(E, 167);
    expect(s.erreichtCent).toBe(50_000);
    expect(s.obergrenzeErreicht).toBe(true);
    expect(s.teilnahmen).toBe(167);
  });

  it("steht genau bei der Obergrenze, wenn sie ein Vielfaches ist", () => {
    const e = geldJeTeilnahme.einstellungenPruefen({ betragCent: 500, obergrenzeCent: 1_000 });
    expect(geldJeTeilnahme.stand(e, 1)).toMatchObject({ erreichtCent: 500, obergrenzeErreicht: false });
    expect(geldJeTeilnahme.stand(e, 2)).toMatchObject({ erreichtCent: 1_000, obergrenzeErreicht: true });
    expect(geldJeTeilnahme.stand(e, 3)).toMatchObject({ erreichtCent: 1_000, obergrenzeErreicht: true });
  });

  it("zählt Teilnahmen über der Obergrenze weiter, das Geld steht", () => {
    expect(geldJeTeilnahme.stand(E, 10_000)).toMatchObject({ teilnahmen: 10_000, erreichtCent: 50_000 });
  });

  it("läuft auch bei riesigen Zahlen nicht über", () => {
    const e = geldJeTeilnahme.einstellungenPruefen({ betragCent: 3, obergrenzeCent: 2 ** 31 - 1 });
    expect(geldJeTeilnahme.stand(e, 715_827_882)).toMatchObject({ erreichtCent: 2_147_483_646, obergrenzeErreicht: false });
    expect(geldJeTeilnahme.stand(e, 715_827_883)).toMatchObject({ erreichtCent: 2 ** 31 - 1, obergrenzeErreicht: true });
    const s = geldJeTeilnahme.stand(e, Number.MAX_SAFE_INTEGER);
    expect(s.erreichtCent).toBe(2 ** 31 - 1);
  });

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])("weist die Anzahl %s ab", (n) => {
    expect(() => geldJeTeilnahme.stand(E, n)).toThrow();
  });
});

describe("Verzeichnis der Kampagnentypen", () => {
  it("findet Geld je Teilnahme unter seinem Namen in der Datenbank", () => {
    expect(kampagnentyp("geld_je_teilnahme")).toBe(geldJeTeilnahme);
  });

  it("wirft bei einem unbekannten Typ", () => {
    expect(() => kampagnentyp("verlosung_pur")).toThrow(KonfigurationsFehler);
  });
});

describe("Platzhalter für das Materialpaket (Plan 3, Abschnitt 5)", () => {
  it("liefert Betrag und Obergrenze, aus ganzen Cent erst hier als Euro geschrieben", () => {
    const e = geldJeTeilnahme.einstellungenPruefen({ betragCent: 305, obergrenzeCent: 123_456 });
    expect(geldJeTeilnahme.platzhalter(e)).toEqual({ betrag: "3,05 €", obergrenze: "1.234,56 €" });
    expect(geldJeTeilnahme.platzhalter({ betragCent: 1, obergrenzeCent: 100 })).toEqual({
      betrag: "0,01 €",
      obergrenze: "1,00 €",
    });
  });

  it("nennt genau die Platzhalter, die es liefert", () => {
    expect([...geldJeTeilnahme.platzhalterNamen].sort()).toEqual(
      Object.keys(geldJeTeilnahme.platzhalter({ betragCent: 300, obergrenzeCent: 50_000 })).sort(),
    );
  });
});

describe("Kampagnentyp Geld je Teilnahme: Eckdaten für den Sponsor", () => {
  it("nennt Betrag, Obergrenze, Höchstzahl und Höchstsumme in Euro", () => {
    expect(geldJeTeilnahme.eckdaten(E, 30)).toEqual([
      { name: "Betrag je bestätigter Teilnahme", wert: "3,00 €" },
      { name: "Obergrenze je Verein", wert: "500,00 €" },
      { name: "Höchstzahl der Vereine", wert: "30" },
      { name: "Höchstsumme über alle Vereine", wert: "15.000,00 €" },
    ]);
  });

  it("rechnet die größte mögliche Höchstsumme ganzzahlig", () => {
    const gross = geldJeTeilnahme.einstellungenPruefen({ betragCent: 1, obergrenzeCent: 2 ** 31 - 1 });
    expect(geldJeTeilnahme.eckdaten(gross, 1000)[3].wert).toBe("21.474.836.470,00 €");
  });

  it("weist eine ungültige Höchstzahl ab", () => {
    expect(() => geldJeTeilnahme.eckdaten(E, 0)).toThrow(RangeError);
    expect(() => geldJeTeilnahme.eckdaten(E, 1.5)).toThrow(RangeError);
  });
});
