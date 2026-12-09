import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "./fassungen";

// Prüfsummen der Fassungen (Plan 4a, Abschnitt 5). Gezählt werden alle Dateien unter src/, die
// von den Einstiegen aus importiert werden, ohne Tests. Dateien der Ausnahmeliste zählen mit
// ihrem Inhalt nicht, ihre eigenen Importe schon. Ändert sich eine zählende Datei, schlägt der
// Test fehl: Dann die Fassung in fassungen.ts erhöhen und die neue Prüfsumme hier eintragen.
// Eine neue Fassung macht alle Freigaben im Entwurf ungültig und wirkt sofort auf laufende
// Aktionen [P3].

const WURZEL = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/** Prüfsumme je Fassung. Eine neue Fassung bekommt eine neue Zeile, alte bleiben stehen. */
const AKTIONSSEITE: Record<number, string> = {
  1: "5c63c31a1c5825b4323c803d67273840767a418c5f57c6a78b508ba10e3eaa83",
  2: "7ed46d242e5e449171748e7a32718f4ec415f45fec01a1d4f4441d48e4a60580",
  3: "62adaa2b17bf55be9331c4b0eeaedc14801d4348f396468783a36d16c36cda60",
  4: "e6e029f8a671a34f44d6e41c6d18a2e50ff5433d0ba23fdc38aaf8c3ea580649",
  5: "d9286099f20c77cc2aee9e46ee589c60dcec9189fe3192f9b6eb0797769bc75c",
  6: "77f743dca8bc73ea953f0e374da6eed298f2eb3b2cd040edef00f2c5b6293e90",
  7: "061da8bc573fec6e7ea1312b5e81559f23b95f208d4d3b4733ab9d6cf9e04628",
  8: "150dc24cc57fe36c708f56b9f914cba74c3a7c376d20d2801c5ac69d3c96d571",
  9: "a6975485c492dd74a6b4be02f1991b46c8ef25cffe4f0c432736d3f405c715c2",
  10: "a99174ccefc544476ad08fe68fa7157dbc4761a5b01b77ce30c81447f7884cee",
};
const MATERIAL: Record<number, string> = {
  1: "59649fd7c0660d6b9d1789bcb7c7e2343fb2ce5e91949588472e9ad916c7f4c9",
  2: "2fe904580f37d69f346abdbb354e1bd4b81e03fae050b4d8a0a7aa3d82f96b60",
  3: "cb061de1daa074317353f200b4a2e6b3490bf9246e2cab244b3536d215f4e388",
  4: "b72b03a0d2096ca20c26511f7d379c609340c705aa9a3f55b3317866b2e0eeca",
  5: "2cc3a24d690c55df5ae052db25d5a45ef7b75fdcb1367542f45d4e8aad13f87b",
  6: "43ec19af1421086442bd803d9c1839da0f0266264289b14229d9171ea7ffd67b",
  7: "a62dec0f5b3558a9f960f76b2877ac72666f0f560570c4d9c17641e2da43bd08",
};

// Rein technische Module ohne sichtbaren Inhalt, je mit Begründung.
const TECHNIK: Record<string, string> = {
  "src/lib/db/vereinsvorgang.ts": "Datenbankzugriff und Rollenwechsel",
  "src/lib/konfiguration.ts": "Lesen von Umgebungsvariablen",
  "src/lib/mail/versand.ts": "Mailversand, ohne Text",
  "src/lib/server/abhaengigkeiten.ts": "Zusammenbau der Abhängigkeiten des Servers",
  "src/lib/server/fehler.ts": "Protokollieren von Fehlercodes",
  "src/lib/sicherheit/pruefwerte.ts": "Prüfwerte und Tokens",
  "src/lib/sicherheit/schluessel.ts": "Lesen und Prüfen der Schlüssel",
  "src/lib/umgebung.ts": "Erkennen der Umgebung",
  "src/lib/anmeldung/sperre.ts": "Sperre für Produktion bis zur Abnahme",
};
const AUSNAHMEN_AKTIONSSEITE: Record<string, string> = { ...TECHNIK };
// Das Material erreicht Abhängigkeiten und Fehlerprotokoll des Servers nicht.
const TECHNIK_MATERIAL = Object.fromEntries(
  Object.entries(TECHNIK).filter(([d]) => !["src/lib/server/abhaengigkeiten.ts", "src/lib/server/fehler.ts"].includes(d)),
);
const AUSNAHMEN_MATERIAL: Record<string, string> = {
  ...TECHNIK_MATERIAL,
  "src/lib/verein/zugang.ts": "Anmeldung und Sitzung des Vereins",
  "src/lib/verein/einladen.ts": "Einladen von Vereinen, nur für lokale Skripte",
  "src/lib/verein/ansprechperson.ts": "Verwaltung der Ansprechperson",
  "src/lib/mail/vereinsmail.ts": "Mails an Vereine, nicht Teil des Materials",
  "src/lib/db/testdaten.ts": "Erfundene Testdaten für lokale Skripte",
  "src/lib/freigabe/fassungen.ts": "Nummern der Fassungen, erreicht über die Testdaten",
};

/** Layouts auf dem Pfad zu einer Seite, gefunden über die Ordner, nicht über Importe. */
function layouts(seite: string): string[] {
  const funde: string[] = [];
  let ordner = dirname(resolve(WURZEL, seite));
  const app = resolve(WURZEL, "src/app");
  while (ordner.startsWith(app)) {
    for (const n of ["layout.tsx", "layout.ts"]) if (existsSync(join(ordner, n))) funde.push(relative(WURZEL, join(ordner, n)));
    ordner = dirname(ordner);
  }
  return funde;
}

const EINSTIEGE_AKTIONSSEITE = [
  "src/app/aktion/[kennung]/page.tsx",
  "src/app/bestaetigen/page.tsx",
  "src/app/bestaetigen/danach.tsx",
  "src/app/bestaetigen/texte.ts",
  ...layouts("src/app/aktion/[kennung]/page.tsx"),
  ...layouts("src/app/bestaetigen/page.tsx"),
];
const EINSTIEGE_MATERIAL = [
  "src/lib/material/paket.ts",
  "src/lib/material/bilder.ts",
  "src/lib/material/layout.tsx",
  "src/lib/material/texte.ts",
];

const IMPORT = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function aufloesen(von: string, spez: string): string | null {
  let basis: string;
  if (spez.startsWith("@/")) basis = resolve(WURZEL, "src", spez.slice(2));
  else if (spez.startsWith(".")) basis = resolve(dirname(resolve(WURZEL, von)), spez);
  else return null; // Pakete aus node_modules zählen nicht.
  for (const endung of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    const pfad = basis + endung;
    if (existsSync(pfad) && statSync(pfad).isFile()) return relative(WURZEL, pfad);
  }
  throw new Error(`Import ${spez} aus ${von} nicht gefunden.`);
}

/** Alle erreichten Dateien unter src/, ohne Tests. */
function erreicht(einstiege: string[]): string[] {
  const gesehen = new Set<string>();
  const stapel = [...einstiege];
  while (stapel.length) {
    const datei = stapel.pop()!;
    if (gesehen.has(datei)) continue;
    gesehen.add(datei);
    if (datei.endsWith(".css")) continue;
    for (const m of readFileSync(resolve(WURZEL, datei), "utf8").matchAll(IMPORT)) {
      const ziel = aufloesen(datei, m[1] ?? m[2] ?? m[3]);
      if (ziel && ziel.startsWith("src/") && !/\.test\.tsx?$/.test(ziel)) stapel.push(ziel);
    }
  }
  return [...gesehen].sort();
}

function pruefsumme(einstiege: string[], ausnahmen: Record<string, string>): string {
  const h = createHash("sha256");
  for (const datei of erreicht(einstiege)) {
    if (datei in ausnahmen) continue;
    h.update(`${datei}\n`);
    h.update(readFileSync(resolve(WURZEL, datei)));
    h.update("\n");
  }
  return h.digest("hex");
}

describe("Fassung der Aktionsseite", () => {
  it("passt zur Prüfsumme der zählenden Dateien", () => {
    expect(
      pruefsumme(EINSTIEGE_AKTIONSSEITE, AUSNAHMEN_AKTIONSSEITE),
      `Aktionsseite geändert: AKTIONSSEITE_FASSUNG erhöhen und die Prüfsumme in fassungen.test.ts eintragen [P3].`,
    ).toBe(AKTIONSSEITE[AKTIONSSEITE_FASSUNG]);
  });

  it("zählt Bestätigungsmail, Geldformat, Texte und Layout, und jede Ausnahme wird erreicht", () => {
    const dateien = erreicht(EINSTIEGE_AKTIONSSEITE);
    for (const d of [
      "src/lib/mail/bestaetigungsmail.ts",
      "src/lib/geld.ts",
      "src/lib/aktion/aktionsseite.ts",
      "src/app/layout.tsx",
      "src/app/globals.css",
    ]) {
      expect(dateien).toContain(d);
      expect(AUSNAHMEN_AKTIONSSEITE).not.toHaveProperty(d);
    }
    for (const d of Object.keys(AUSNAHMEN_AKTIONSSEITE)) expect(dateien, d).toContain(d);
  });
});

describe("Fassung des Materials", () => {
  it("passt zur Prüfsumme der zählenden Dateien", () => {
    expect(
      pruefsumme(EINSTIEGE_MATERIAL, AUSNAHMEN_MATERIAL),
      `Material geändert: MATERIAL_FASSUNG erhöhen und die Prüfsumme in fassungen.test.ts eintragen [P3].`,
    ).toBe(MATERIAL[MATERIAL_FASSUNG]);
  });

  it("zählt Texte und Layout des Materials, und jede Ausnahme wird erreicht", () => {
    const dateien = erreicht(EINSTIEGE_MATERIAL);
    for (const d of ["src/lib/material/texte.ts", "src/lib/material/layout.tsx", "src/lib/geld.ts"]) {
      expect(dateien).toContain(d);
      expect(AUSNAHMEN_MATERIAL).not.toHaveProperty(d);
    }
    for (const d of Object.keys(AUSNAHMEN_MATERIAL)) expect(dateien, d).toContain(d);
  });
});

describe("Datei der Fassungen", () => {
  it("hat keine Importe, damit das lokale Skript sie direkt laden kann", () => {
    const text = readFileSync(resolve(WURZEL, "src/lib/freigabe/fassungen.ts"), "utf8");
    expect(text).not.toMatch(/^\s*import\s/m);
    expect(Number.isInteger(AKTIONSSEITE_FASSUNG) && AKTIONSSEITE_FASSUNG > 0).toBe(true);
    expect(Number.isInteger(MATERIAL_FASSUNG) && MATERIAL_FASSUNG > 0).toBe(true);
  });

  it("die Liste der Einstiege nennt nur vorhandene Dateien", () => {
    for (const d of [...EINSTIEGE_AKTIONSSEITE, ...EINSTIEGE_MATERIAL]) expect(existsSync(resolve(WURZEL, d)), d).toBe(true);
    expect(readdirSync(resolve(WURZEL, "src/app"))).toContain("layout.tsx");
  });
});
