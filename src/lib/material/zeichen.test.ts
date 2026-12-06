import { ImageResponse } from "next/og";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { erlaubteZeichen, pruefeSchriftzeichen, SchriftzeichenFehler, unerlaubteZeichen } from "./zeichen";

// Plan 3, Abschnitt 5: Satori lädt fehlende Zeichen und Emoji von fremden Servern nach. Texte
// für Bilder werden deshalb vorher gegen die mitgelieferte Schrift Geist geprüft. Der Test
// ersetzt fetch so, dass jeder Abruf nach außen scheitert. Abrufe von data:-Adressen sind die
// eingebauten WebAssembly-Teile und bleiben erlaubt.

const echtesFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = echtesFetch;
});

async function abrufeNachAussen(text: string): Promise<string[]> {
  const abrufe: string[] = [];
  globalThis.fetch = vi.fn(async (ziel: string | URL | Request, init?: RequestInit) => {
    const adresse = ziel instanceof Request ? ziel.url : String(ziel);
    if (adresse.startsWith("data:")) return echtesFetch(ziel, init);
    abrufe.push(adresse);
    throw new Error("Kein Abruf nach außen im Test.");
  }) as typeof fetch;
  const bild = new ImageResponse(
    createElement("div", { style: { display: "flex", flexWrap: "wrap", fontSize: 16 } }, text),
    { width: 1200, height: 600 },
  );
  await bild.arrayBuffer().catch(() => undefined);
  return abrufe;
}

describe("Zeichen für Bilder", () => {
  it("zeichnet jedes erlaubte Zeichen ohne Abruf nach außen, darunter Umlaute, ß und €", async () => {
    const alle = erlaubteZeichen()
      .filter((z) => z !== "\n")
      .join("");
    for (const z of "äöüÄÖÜß€„“–") expect(alle).toContain(z);
    expect(await abrufeNachAussen(alle)).toEqual([]);
  });

  it("würde ein fehlendes Zeichen nachladen: der Test oben kann also scheitern", async () => {
    expect(await abrufeNachAussen("中")).not.toEqual([]);
  });

  it.each(["😀", "中", "­", "Ĕ", "ſ", "​", "\t", "\u0000", "✓"])("weist %j ab", (z) => {
    expect(unerlaubteZeichen(`TSV ${z} Beispiel`)).toEqual([z]);
    expect(() => pruefeSchriftzeichen(`TSV ${z} Beispiel`, "Vereinsname")).toThrow(SchriftzeichenFehler);
  });

  it("lässt übliche Namen mit Umlauten, Akzenten und Satzzeichen durch", () => {
    for (const name of ["TSV Müßig-Öhringen 1903 e. V.", "SC Łódź & Söhne", "„Café Rüdiger“ – Bäckerei"]) {
      expect(unerlaubteZeichen(name)).toEqual([]);
      expect(() => pruefeSchriftzeichen(name, "Name")).not.toThrow();
    }
  });

  it("nennt jedes unerlaubte Zeichen nur einmal und erlaubt Zeilenumbrüche", () => {
    expect(unerlaubteZeichen("a😀b😀c\nd")).toEqual(["😀"]);
  });
});
