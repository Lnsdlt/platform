import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AktionSeite, Auswahl } from "@/lib/betrieb/aktionen";
import { AktionFelder, regelnAusVorlage } from "./felder";
import { AKTIONSFELDER } from "./texte";

// Formular der Aktion: kein Standardwert ohne Vorlage (Plan 4a, Abschnitt 4); mit ausdrücklich
// gewählter Vorlage nur deren Regeln, nie Angebot oder Geld (docs/plan-pilot.md, Entscheidung 2).
// Erfundene Werte (Regel 2).

const auswahl: Auswahl = {
  sponsoren: [{ id: "00000000-0000-4000-8000-000000000001", name: "Beispiel Sponsor", gesperrt: false }],
  texte: {
    datenschutz: [{ id: "00000000-0000-4000-8000-0000000000d1", version: 1 }],
    werbung: [{ id: "00000000-0000-4000-8000-0000000000e1", version: 1 }],
    verlosung: [{ id: "00000000-0000-4000-8000-0000000000f1", version: 1 }],
  },
};

const vorlage = {
  id: "00000000-0000-4000-8000-0000000000a1",
  sponsor_id: auswahl.sponsoren[0].id,
  titel: "Alte Aktion",
  region: "Beispielregion",
  kampagnentyp: "geld_je_teilnahme",
  hoechstzahl_vereine: 30,
  beginn: "2027-01-01T10:00:00Z",
  ende: "2027-02-01T10:00:00Z",
  betrag_cent: 300,
  obergrenze_cent: 15000,
  nachfrist_stunden: 48,
  pruef_frist_tage: 14,
  frist_freigabe_name_tage: 1095,
  werbe_einwilligung: "kuer",
  text_werbung_id: auswahl.texte.werbung[0].id,
  text_datenschutz_id: auswahl.texte.datenschutz[0].id,
  altersabfrage: true,
  mindestalter: 16,
  frist_unbestaetigt_tage: 7,
  loeschfrist_ohne_werbung_tage: 30,
  verlosung: true,
  verlosung_an_werbung_gekoppelt: false,
  text_verlosung_id: auswahl.texte.verlosung[0].id,
  verlosung_preis: "Zwei Karten für ein Heimspiel",
  verlosung_gewinner: 1,
  verlosung_antwort_tage: 14,
  frist_gewinner_tage: 60,
} as unknown as AktionSeite;

const html = (p: object) => renderToStaticMarkup(createElement(AktionFelder, { auswahl, ...p }));

/** Wert eines Eingabefelds nach Namen, unabhängig von der Reihenfolge der Attribute. */
function wert(h: string, name: string): string | null {
  const feld = h.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`))?.[0];
  return feld?.match(/\svalue="([^"]*)"/)?.[1] ?? null;
}
/** Gewählte Option einer Auswahl nach Namen. */
function gewaehlt(h: string, name: string): string | null {
  const auswahl = h.match(new RegExp(`<select[^>]*name="${name}"[^>]*>(.*?)</select>`))?.[1] ?? "";
  return auswahl.match(/<option value="([^"]*)"[^>]*selected/)?.[1] ?? null;
}
/** Angehaktes Optionsfeld nach Namen. */
function angehakt(h: string, name: string): string | null {
  const feld = (h.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`, "g")) ?? []).find((f) => /\schecked/.test(f));
  return feld?.match(/\svalue="([^"]*)"/)?.[1] ?? null;
}

describe("Felder der Aktion beim Anlegen (Plan 4a, Abschnitt 4)", () => {
  const leer = html({});
  it("haben keine Vorauswahl: kein Radio angehakt, jede Auswahl auf der leeren Option", () => {
    expect(leer).not.toMatch(/\schecked=""/);
    const opt = leer.match(/<option[^>]*selected[^>]*>/g) ?? [];
    expect(opt.length).toBe(leer.match(/<select/g)!.length);
    for (const o of opt) expect(o).toContain('value=""');
  });

  it("haben keinen Standardwert in Text-, Zahl- und Zeitfeldern", () => {
    const eingaben = leer.match(/<input[^>]*type="(text|number|datetime-local)"[^>]*>/g) ?? [];
    expect(eingaben.length).toBeGreaterThan(10);
    for (const e of eingaben) expect(e).not.toMatch(/\svalue=/);
  });

  it("schicken genau die Felder, die die Server Action liest", () => {
    const namen = new Set([...leer.matchAll(/name="([^"]+)"/g)].map((m) => m[1]));
    expect([...namen].sort()).toEqual([...AKTIONSFELDER].sort());
  });
});

describe("Einstieg (docs/plan-pilot.md, PR 4)", () => {
  it("fragt nur Sponsor, Angebot, Vergütung und Zeitraum ab, alles Pflicht", () => {
    const h = html({ teil: "einstieg" });
    const namen = [...h.matchAll(/name="([^"]+)"/g)].map((m) => m[1]).sort();
    expect(namen).toEqual(["beginn", "betrag", "ende", "kampagnentyp", "obergrenze", "sponsor", "titel"]);
    for (const n of namen) expect(h, n).toMatch(new RegExp(`<(input|select)[^>]*required=""[^>]*name="${n}"|<(input|select)[^>]*name="${n}"[^>]*required=""`));
  });

  it("verlangt im ganzen Formular keine Regel als Pflicht (kurzer Entwurf)", () => {
    const h = html({});
    for (const n of ["region", "hoechstzahl", "nachfrist", "pruefFrist", "werbeEinwilligung", "altersabfrage", "verlosung", "textWerbung"]) {
      const felder = h.match(new RegExp(`<(input|select)[^>]*name="${n}"[^>]*>`, "g")) ?? [];
      expect(felder.length, n).toBeGreaterThan(0);
      for (const f of felder) expect(f, n).not.toContain("required");
    }
  });

  it("blendet Verlosungs- und Altersfelder erst bei „ja“ ein (ohne JavaScript)", () => {
    const h = html({});
    // Der Bereich ist ohne „ja“ versteckt und hängt an einer :has-Regel auf die Wahl „ja“.
    const verlosung = h.match(/<div data-nur-verlosung=""[^>]*>/)?.[0] ?? "";
    expect(verlosung).toMatch(/\bhidden\b/);
    expect(h).toContain("[&amp;:has(input[name=verlosung][value=ja]:checked)_[data-nur-verlosung]]:grid");
    expect(h).toContain("[&amp;:has(input[name=altersabfrage][value=ja]:checked)_[data-nur-alter]]:block");
    for (const n of ["verlosungPreis", "verlosungGewinner", "verlosungAntwortTage"]) {
      const i = h.indexOf(`name="${n}"`);
      expect(i, n).toBeGreaterThan(h.indexOf("data-nur-verlosung"));
    }
  });

  it("kennzeichnet Pflichtfelder sichtbar mit *", () => {
    expect(html({ teil: "einstieg" })).toContain("* Pflichtfeld");
    expect((html({ teil: "einstieg" }).match(/aria-hidden="true"[^>]*> \*<\/span>/g) ?? []).length).toBe(7);
  });
});

describe("Vorlage", () => {
  it("übernimmt nur Regeln, nie Grunddaten, Geld, Höchstzahl oder den Preis der Verlosung", () => {
    const r = regelnAusVorlage(vorlage);
    for (const k of ["sponsor_id", "titel", "region", "kampagnentyp", "hoechstzahl_vereine", "beginn", "ende", "betrag_cent", "obergrenze_cent", "verlosung_preis"]) {
      expect(r, k).not.toHaveProperty(k);
    }
    expect(r).toMatchObject({ nachfrist_stunden: 48, werbe_einwilligung: "kuer", altersabfrage: true, mindestalter: 16 });
    // Die Liste ist eingefroren: Jede neue Übernahme muss hier bewusst ergänzt werden.
    expect(Object.keys(r).sort()).toEqual(
      [
        "altersabfrage", "frist_freigabe_name_tage", "frist_gewinner_tage", "frist_unbestaetigt_tage",
        "loeschfrist_ohne_werbung_tage", "mindestalter", "nachfrist_stunden", "pruef_frist_tage",
        "text_datenschutz_id", "text_verlosung_id", "text_werbung_id", "verlosung", "verlosung_an_werbung_gekoppelt",
        "verlosung_antwort_tage", "verlosung_gewinner", "werbe_einwilligung",
      ].sort(),
    );
  });

  it("mit Vorlage stehen die Regeln da; Grunddaten, Geld, Zeitraum und Preis bleiben leer", () => {
    const h = html({ vorlage });
    expect(wert(h, "nachfrist")).toBe("48");
    expect(wert(h, "pruefFrist")).toBe("14");
    expect(wert(h, "mindestalter")).toBe("16");
    expect(wert(h, "verlosungGewinner")).toBe("1");
    expect(angehakt(h, "werbeEinwilligung")).toBe("kuer");
    expect(angehakt(h, "altersabfrage")).toBe("ja");
    expect(angehakt(h, "verlosung")).toBe("ja");
    expect(gewaehlt(h, "textWerbung")).toBe(auswahl.texte.werbung[0].id);
    for (const name of ["titel", "region", "betrag", "obergrenze", "hoechstzahl", "beginn", "ende", "verlosungPreis"]) {
      expect(wert(h, name), name).toBeNull();
    }
    expect(gewaehlt(h, "sponsor")).toBe("");
    expect(gewaehlt(h, "kampagnentyp")).toBe("");
  });
});
