import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AktionSeite, Auswahl } from "@/lib/betrieb/aktionen";
import { AktionFelder, regelnAusVorlage } from "./felder";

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

describe("Vorlage", () => {
  it("übernimmt nur Regeln, nie Grunddaten, Geld, Höchstzahl oder den Preis der Verlosung", () => {
    const r = regelnAusVorlage(vorlage);
    for (const k of ["sponsor_id", "titel", "region", "kampagnentyp", "hoechstzahl_vereine", "beginn", "ende", "betrag_cent", "obergrenze_cent", "verlosung_preis"]) {
      expect(r, k).not.toHaveProperty(k);
    }
    expect(r).toMatchObject({ nachfrist_stunden: 48, werbe_einwilligung: "kuer", altersabfrage: true, mindestalter: 16 });
  });

  it("ohne Vorlage ist nichts vorbelegt: kein Wert, kein Häkchen, keine Auswahl", () => {
    const h = html({});
    expect(h).not.toMatch(/<input(?![^>]*type="(radio|checkbox|hidden)")[^>]*value=/);
    expect(h).not.toContain("checked");
    expect(h).not.toMatch(/<option value="[^"]+"[^>]*selected/);
  });

  it("mit Vorlage stehen die Regeln da, Titel, Region und Geld bleiben leer", () => {
    const h = html({ vorlage });
    expect(h).toMatch(/name="nachfrist"[^>]*value="48"|value="48"[^>]*name="nachfrist"/);
    expect(h).not.toContain("Alte Aktion");
    expect(h).not.toContain("Beispielregion");
    expect(h).not.toContain("Zwei Karten");
    expect(h).not.toMatch(/name="betrag"[^>]*value=|value="3"/);
  });
});
