import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { StandDanach } from "@/lib/aktion/nach-bestaetigung";
import { Danach } from "./danach";

const BASIS: StandDanach = {
  kennung: "tsv-beispiel",
  kopf: { titel: "Beispielaktion", sponsor: "Beispiel Stadtwerke", verein: "TSV Beispielstadt" },
  stand: { teilnahmen: 5, erreichtCent: 1_500, betragJeTeilnahmeCent: 300, obergrenzeCent: 50_000, obergrenzeErreicht: false },
  offen: true,
  zaehltNochBis: null,
};
const html = (d: Partial<StandDanach>) => renderToStaticMarkup(createElement(Danach, { danach: { ...BASIS, ...d } }));

describe("Seite nach dem Bestätigen", () => {
  it("zeigt Stand, Teilen-Knopf und Link zur Aktionsseite, solange die Aktion läuft", () => {
    const h = html({});
    expect(h).toContain("15,00 € von 500,00 €");
    expect(h).toContain("Aktion teilen");
    expect(h).toContain('href="/aktion/tsv-beispiel"');
    expect(h).toContain("jede bestätigte Teilnahme zählt");
  });

  it("verspricht bei erreichter Obergrenze nichts und lädt nicht zum Mitmachen ohne Formular ein", () => {
    const h = html({ stand: { ...BASIS.stand, erreichtCent: 50_000, obergrenzeErreicht: true } });
    expect(h).toContain("der Zähler steht");
    expect(h).not.toContain("jede bestätigte Teilnahme zählt");
    expect(h).not.toContain("Mitmachen kannst du trotzdem");
  });

  it("zeigt nach dem Ende keinen Teilen-Knopf und in der Nachfrist vorläufig", () => {
    const h = html({ offen: false, zaehltNochBis: new Date("2026-12-31T22:59:00Z") });
    expect(h).not.toContain("Aktion teilen");
    expect(h).toContain("vorläufig");
    expect(h).toContain("31.12.2026, 23:59 Uhr");
  });
});
