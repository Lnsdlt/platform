import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Chip, Seitentitel } from "./kennzeichen";
import { Hauptknopf, Nebenknopf } from "./knoepfe";
import { Menue } from "./menue";
import { Brotkrume, Filter, Reiter } from "./navigation";
import { NamensLink } from "./tabelle";

// Zugänglichkeit der Bausteine (docs/design.md): Zustand für Bildschirmleser, Klickziele,
// alles ohne JavaScript bedienbar. Farben und Maße prüft das Foto, nicht dieser Test.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const html = (e: any, p: object, ...k: unknown[]) => renderToStaticMarkup(createElement(e, p, ...(k as never[])));

describe("Knöpfe", () => {
  it("sind ohne href echte Absendeknöpfe mit 44 px Mindesthöhe", () => {
    const h = html(Hauptknopf, {}, "Aktion freischalten");
    expect(h).toMatch(/^<button type="submit"/);
    expect(h).toContain("min-h-11");
    expect(h).toContain('aria-hidden="true"');
    expect(html(Nebenknopf, {}, "Einladen")).toMatch(/^<button type="submit"/);
  });

  it("sind mit href Links", () => {
    expect(html(Hauptknopf, { href: "/betrieb/aktionen/1" }, "Zur Abrechnung")).toMatch(/^<a [^>]*href="\/betrieb\/aktionen\/1"/);
  });
});

describe("Chip", () => {
  it("versteckt das Zeichen vor Bildschirmlesern", () => {
    const h = html(Chip, { art: "achtung" }, "3 offen auffällig");
    expect(h).toContain('<span aria-hidden="true" class="font-extrabold">!</span>');
    expect(h).toContain("3 offen auffällig");
    expect(html(Chip, {}, "Entwurf")).not.toContain("aria-hidden");
  });
});

describe("Seitentitel", () => {
  it("ist die Überschrift erster Ebene", () => {
    expect(html(Seitentitel, {}, "Offen")).toMatch(/^<h1 /);
  });
});

describe("Navigation", () => {
  const ziele = [
    { href: "/a", text: "Übersicht", aktiv: true },
    { href: "/b", text: "Einstellungen" },
  ];

  it("Reiter sind Links mit aria-current=page, kein role=tab", () => {
    const h = html(Reiter, { ziele, label: "Bereiche der Aktion" });
    expect(h).toContain('aria-label="Bereiche der Aktion"');
    expect(h).toMatch(/<a(?=[^>]*href="\/a")(?=[^>]*aria-current="page")/);
    expect(h).not.toMatch(/<a(?=[^>]*href="\/b")(?=[^>]*aria-current)/);
    expect(h).not.toContain('role="tab"');
  });

  it("Filter markieren den aktiven mit aria-current=true", () => {
    expect(html(Filter, { ziele, label: "Filter" })).toMatch(/<a(?=[^>]*href="\/a")(?=[^>]*aria-current="true")/);
  });

  it("Brotkrume: letzter Eintrag ist die aktuelle Seite und kein Link", () => {
    const h = html(Brotkrume, { ziele: [{ href: "/betrieb/aktionen", text: "Aktionen" }, { href: "/x", text: "Sommercup" }] });
    expect(h).toContain('aria-label="Brotkrume"');
    expect(h).toContain('<span aria-current="page" class="text-grau">Sommercup</span>');
    expect(h).not.toContain('href="/x"');
  });
});

describe("Menü", () => {
  it("geht über details/summary auf und trägt eine Beschriftung", () => {
    const h = html(Menue, { label: "Weitere Handlungen für TuS Beispiel" }, "x");
    expect(h).toMatch(/^<details/);
    expect(h).toContain('<summary aria-label="Weitere Handlungen für TuS Beispiel"');
  });
});

describe("Namenslink", () => {
  it("hat 13 px Polsterung für ein 44 px hohes Klickziel", () => {
    expect(html(NamensLink, { href: "/v/1" }, "TSV Beispiel")).toContain("py-[13px]");
  });
});
