import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Auswahl } from "@/lib/betrieb/aktionen";
import { AktionFelder } from "./felder";
import { AKTIONSFELDER } from "./texte";

// Felder der Aktion (Plan 4a, Abschnitt 4): kein Standardwert und keine Vorauswahl beim Anlegen,
// und das Formular schickt genau die Felder, die die Server Action liest.

const AUSWAHL: Auswahl = {
  sponsoren: [{ id: "00000000-0000-4000-8000-000000000001", name: "Beispiel Stadtwerke", gesperrt: false }],
  texte: {
    datenschutz: [{ id: "00000000-0000-4000-8000-000000000002", version: 1 }],
    werbung: [{ id: "00000000-0000-4000-8000-000000000003", version: 1 }],
    verlosung: [{ id: "00000000-0000-4000-8000-000000000004", version: 1 }],
  },
};

const html = renderToStaticMarkup(createElement(AktionFelder, { auswahl: AUSWAHL }));

describe("Felder der Aktion beim Anlegen", () => {
  it("haben keine Vorauswahl: kein Radio angehakt, jede Auswahl auf der leeren Option", () => {
    expect(html).not.toMatch(/checked/);
    const gewaehlt = html.match(/<option[^>]*selected[^>]*>/g) ?? [];
    expect(gewaehlt.length).toBe(html.match(/<select/g)!.length);
    for (const o of gewaehlt) expect(o).toContain('value=""');
  });

  it("haben keinen Standardwert in Text-, Zahl- und Zeitfeldern", () => {
    const eingaben = html.match(/<input[^>]*type="(text|number|datetime-local)"[^>]*>/g) ?? [];
    expect(eingaben.length).toBeGreaterThan(10);
    for (const e of eingaben) expect(e).not.toMatch(/\svalue=/);
  });

  it("schicken genau die Felder, die die Server Action liest", () => {
    const namen = new Set([...html.matchAll(/name="([^"]+)"/g)].map((m) => m[1]));
    expect([...namen].sort()).toEqual([...AKTIONSFELDER].sort());
  });
});
