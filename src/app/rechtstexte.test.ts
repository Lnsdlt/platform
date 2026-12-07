import { existsSync, globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RechtstextAbschnitte } from "./_teile/rechtstext";
import { DATENSCHUTZERKLAERUNG, IMPRESSUM } from "@/lib/rechtstexte/texte";

// Impressum und Datenschutzerklärung (Plan Bauschritt 5, 5-E): auf jeder Seite verlinkt,
// Platzhalter sichtbar markiert.

const WURZEL = process.cwd();

describe("Impressum und Datenschutzerklärung", () => {
  it("sind von jeder Seite verlinkt: Es gibt genau ein Layout, und es verlinkt beide", () => {
    expect(globSync("src/app/**/layout.tsx", { cwd: WURZEL })).toEqual(["src/app/layout.tsx"]);
    const layout = readFileSync(join(WURZEL, "src/app/layout.tsx"), "utf8");
    expect(layout).toContain('href="/impressum"');
    expect(layout).toContain('href="/datenschutz"');
    expect(existsSync(join(WURZEL, "src/app/impressum/page.tsx"))).toBe(true);
    expect(existsSync(join(WURZEL, "src/app/datenschutz/page.tsx"))).toBe(true);
  });

  it("markieren jeden Platzhalter sichtbar", () => {
    for (const text of [IMPRESSUM, DATENSCHUTZERKLAERUNG]) {
      const html = renderToStaticMarkup(createElement(RechtstextAbschnitte, { text }));
      const anzahl = JSON.stringify(text).match(/\[PLATZHALTER: /g)?.length ?? 0;
      expect(anzahl).toBeGreaterThan(0);
      expect(html.match(/<mark>\[PLATZHALTER: [^<]+\]<\/mark>/g)?.length).toBe(anzahl);
    }
  });
});
