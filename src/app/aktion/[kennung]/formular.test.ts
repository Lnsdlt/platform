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
  it("trennt den Hinweis Pflicht oder freiwillig sichtbar vom Werbetext", () => {
    const html = formular({ werbungPflicht: true });
    const label = /<label>(?:(?!<\/label>)[\s\S])*Werbung Entwurf(?:(?!<\/label>)[\s\S])*<\/label>/.exec(html)?.[0] ?? "";
    expect(label).not.toContain("nötig");
    expect(html).toContain("nötig für die Teilnahme");
  });

  it("zeigt eine deutsche Seite für unbekannte Adressen", async () => {
    const { default: NichtGefunden } = await import("@/app/not-found");
    expect(renderToStaticMarkup(createElement(NichtGefunden))).toMatch(/gibt es nicht/);
  });

  it("schickt die Felder unter den Namen, die die Server Action liest", () => {
    const html = formular({ mindestalter: 16 });
    for (const name of Object.values(FELD)) expect(feld(html, name), name).not.toBeNull();
    expect(feld(html, FELD.werbung)).toContain(`value="${JA}"`);
    expect(feld(html, FELD.alter)).toContain(`value="${JA}"`);
    expect(feld(html, FELD.marke)).toContain('value="marke-beispiel"');
  });

  it("lässt den Knopf mit einer Server Action frei (die Vorschau für den Sponsor sperrt ihn)", () => {
    expect(/<button[^>]*type="submit"[^>]*>/.exec(formular())?.[0]).not.toContain("disabled");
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
    // Der Satz sagt "unten": Der Block mit dem Datenschutztext steht danach.
    expect(datenschutzSatz()).toMatch(/unten/);
    expect(html.indexOf("<summary>Datenschutz</summary>")).toBeGreaterThan(html.indexOf(datenschutzSatz()));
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
