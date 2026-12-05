import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Formular } from "@/lib/aktion/aktionsseite";
import { FELD, JA } from "@/lib/anmeldung/felder";
import { AnmeldeFormular } from "./formular";
import { datenschutzSatz, verlosungSatz } from "./texte";

// Das Formular muss genau die Felder schicken, die die Server Action liest (aktionen.ts).
function formular(mehr: Partial<Formular> = {}): string {
  const f: Formular = {
    werbungPflicht: false,
    mindestalter: null,
    verlosung: null,
    texte: { datenschutz: "Datenschutz Entwurf", werbung: "Werbung Entwurf", verlosung: null },
    marke: "marke-beispiel",
    ...mehr,
  };
  return renderToStaticMarkup(createElement(AnmeldeFormular, { formular: f, aktion: async () => ({ art: "fehler" as const }) }));
}

function feld(html: string, name: string): string | null {
  return new RegExp(`<input[^>]*name="${name}"[^>]*>`).exec(html)?.[0] ?? null;
}

describe("Anmeldeformular", () => {
  it("schickt die Felder unter den Namen, die die Server Action liest", () => {
    const html = formular({ mindestalter: 16 });
    for (const name of Object.values(FELD)) expect(feld(html, name), name).not.toBeNull();
    expect(feld(html, FELD.werbung)).toContain(`value="${JA}"`);
    expect(feld(html, FELD.alter)).toContain(`value="${JA}"`);
    expect(feld(html, FELD.marke)).toContain('value="marke-beispiel"');
  });

  it("macht die Werbe-Einwilligung nur bei Pflicht zum Pflichtfeld", () => {
    expect(feld(formular({ werbungPflicht: true }), FELD.werbung)).toContain("required");
    expect(feld(formular({ werbungPflicht: false }), FELD.werbung)).not.toContain("required");
  });

  it("fragt nach dem Alter nur, wenn die Aktion es verlangt", () => {
    expect(feld(formular(), FELD.alter)).toBeNull();
    expect(feld(formular({ mindestalter: 16 }), FELD.alter)).toContain("required");
  });

  it("nennt sichtbar am Knopf, was mit dem Absenden zum Datenschutz gespeichert wird", () => {
    const html = formular();
    expect(html).toContain(datenschutzSatz());
    expect(html.indexOf(datenschutzSatz())).toBeLessThan(html.indexOf('type="submit"'));
    // Der Satz steht nicht nur im zugeklappten Block.
    expect(html.slice(0, html.indexOf(datenschutzSatz()))).not.toMatch(/<details>(?![\s\S]*<\/details>)/);
  });

  it("nennt die Verlosung ohne Kopplung am Knopf und mit Kopplung an der Werbe-Checkbox", () => {
    const texte = { datenschutz: "D", werbung: "W", verlosung: "V" };
    const ohne = formular({ verlosung: { anWerbungGekoppelt: false }, texte });
    expect(ohne).toContain(verlosungSatz({ anWerbungGekoppelt: false }));
    const mit = formular({ verlosung: { anWerbungGekoppelt: true }, texte });
    const satz = verlosungSatz({ anWerbungGekoppelt: true });
    expect(mit.indexOf(satz)).toBeGreaterThan(mit.indexOf(`name="${FELD.werbung}"`));
    expect(mit).not.toContain(verlosungSatz({ anWerbungGekoppelt: false }));
    expect(formular()).not.toMatch(/Verlosung/);
  });
});
