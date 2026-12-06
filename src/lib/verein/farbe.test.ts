import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { legeAnsprechpersonAn, legeBetriebseinstellungAn, legeVereinAn } from "@/lib/db/testdaten";
import { erzeugeTestdatenbank, type Testdatenbank } from "@/lib/db/testdatenbank";
import { neuesToken, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";
import { farbeLesen, farbeSetzen, kontrast, schriftfarbe } from "./farbe";
import { vereinsBereich, type VereinsAbhaengigkeiten } from "./zugang";

// Hauptfarbe des Vereins (Plan 3, Abschnitt 4, Q5). Erfundene Daten (Regel 2).

const S: Schluessel = {
  pruefwert: "test-pruefwert-schluessel-nur-fuer-tests-0001",
  token: "test-token-schluessel-nur-fuer-tests-000000002",
  raten: "test-raten-schluessel-nur-fuer-tests-000000003",
};
const SITZUNG = "test-sitzung-schluessel-nur-fuer-tests-0000004";
const BASIS = "http://localhost:3000";

describe("Kontrast nach WCAG", () => {
  it("rechnet die bekannten Werte", () => {
    expect(kontrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(kontrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    // Bekannter Grenzwert: #767676 auf Weiß erreicht knapp 4,5 : 1.
    expect(kontrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it("wählt die Schrift mit dem höheren Kontrast", () => {
    expect(schriftfarbe("#ffffff")).toBe("schwarz");
    expect(schriftfarbe("#ffff00")).toBe("schwarz");
    expect(schriftfarbe("#000000")).toBe("weiss");
    expect(schriftfarbe("#000080")).toBe("weiss");
    expect(schriftfarbe("#cc0000")).toBe("weiss");
    // Mittleres Grau: Schwarz hat hier den etwas höheren Kontrast.
    expect(schriftfarbe("#777777")).toBe("schwarz");
    for (const f of ["#123456", "#abcdef", "#00ff00", "#808080", "#e30613"]) {
      const s = schriftfarbe(f);
      const gewaehlt = kontrast(f, s === "schwarz" ? "#000000" : "#ffffff");
      const andere = kontrast(f, s === "schwarz" ? "#ffffff" : "#000000");
      expect(gewaehlt, f).toBeGreaterThanOrEqual(andere);
    }
  });

  it("liest nur #rrggbb und speichert klein", () => {
    expect(farbeLesen("#AABBCC")).toBe("#aabbcc");
    for (const f of ["aabbcc", "#abc", "#aabbccdd", "#gggggg", " #aabbcc", null, 42]) expect(farbeLesen(f)).toBeNull();
  });
});

describe("Farbe setzen", () => {
  let db: Testdatenbank;
  beforeAll(async () => {
    db = await erzeugeTestdatenbank();
    await legeBetriebseinstellungAn(db.sql);
  });
  afterAll(async () => {
    await db.entfernen();
  });

  function abh(umgebung: Umgebung = "lokal"): VereinsAbhaengigkeiten {
    return { sql: db.appSql, schluessel: S, sitzungSchluessel: SITZUNG, umgebung, basisUrl: BASIS };
  }

  let nummer = 0;
  async function angemeldet() {
    const verein = await legeVereinAn(db.sql, `SV Farbe ${++nummer}`);
    const person = await legeAnsprechpersonAn(db.sql, verein);
    const token = neuesToken();
    await db.sql`
      insert into verein_sitzung (pruefwert, ansprechperson_id, verein_id, laeuft_ab)
      values (${sitzungPruefwert(SITZUNG, token)}, ${person}, ${verein}, now() + interval '7 days')`;
    return { verein, person, token };
  }

  const zeilen = async (verein: string) =>
    db.sql`select farbe, schriftfarbe from vereinsfarbe where verein_id = ${verein} order by nummer`;

  it("speichert Farbe und berechnete Schrift, eine Wiederholung nicht erneut", async () => {
    const v = await angemeldet();
    const e = { sitzungToken: v.token, origin: BASIS };
    expect(await farbeSetzen(abh(), { ...e, farbe: "#FFFF00" })).toBe("gespeichert");
    expect(await farbeSetzen(abh(), { ...e, farbe: "#ffff00" })).toBe("unveraendert");
    expect(await farbeSetzen(abh(), { ...e, farbe: "#000080" })).toBe("gespeichert");
    expect(await zeilen(v.verein)).toEqual([
      { farbe: "#ffff00", schriftfarbe: "schwarz" },
      { farbe: "#000080", schriftfarbe: "weiss" },
    ]);
    const b = await vereinsBereich(abh(), v.token);
    expect(b?.farbe).toMatchObject({ farbe: "#000080", schriftfarbe: "weiss" });
  });

  it("weist Herkunft, Sitzung, Form und Produktion ab und speichert nichts", async () => {
    const v = await angemeldet();
    const gut = { sitzungToken: v.token, origin: BASIS, farbe: "#123456" };
    expect(await farbeSetzen(abh(), { ...gut, origin: null })).toBe("abgelehnt");
    expect(await farbeSetzen(abh(), { ...gut, origin: "https://boese.invalid" })).toBe("abgelehnt");
    expect(await farbeSetzen(abh(), { ...gut, sitzungToken: undefined })).toBe("ungueltig");
    expect(await farbeSetzen(abh(), { ...gut, sitzungToken: neuesToken() })).toBe("ungueltig");
    expect(await farbeSetzen(abh(), { ...gut, farbe: "rot" })).toBe("eingabe_fehler");
    expect(await farbeSetzen(abh("produktion"), gut)).toBe("gesperrt");
    expect(await zeilen(v.verein)).toEqual([]);
  });

  it("setzt nur die Farbe des eigenen Vereins", async () => {
    const a = await angemeldet();
    const b = await angemeldet();
    await farbeSetzen(abh(), { sitzungToken: a.token, origin: BASIS, farbe: "#112233" });
    expect(await zeilen(b.verein)).toEqual([]);
    expect((await vereinsBereich(abh(), b.token))?.farbe).toBeNull();
  });
});
