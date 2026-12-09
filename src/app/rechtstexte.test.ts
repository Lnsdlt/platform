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
  it("sind von jeder Seite verlinkt: Das Wurzel-Layout verlinkt beide, andere Layouts liegen nur darin", () => {
    // Verschachtelte Layouts (etwa der Rahmen des Betriebs) ersetzen das Wurzel-Layout nicht,
    // solange sie kein eigenes <html> oder <body> rendern und es keine weitere Wurzel gibt.
    const layouts = globSync("src/app/**/layout.tsx", { cwd: WURZEL });
    expect(layouts).toContain("src/app/layout.tsx");
    for (const l of layouts.filter((x) => x !== "src/app/layout.tsx")) {
      expect(l).not.toMatch(/\(/);
      expect(readFileSync(join(WURZEL, l), "utf8")).not.toMatch(/<html|<body/);
    }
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
