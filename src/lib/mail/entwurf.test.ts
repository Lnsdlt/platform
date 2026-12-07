import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ENTWURF_ZEILE, MAILTEXTE_IM_ENTWURF } from "./entwurf";

// Die Kennzeichnung ungeprüfter Mails steht an einer Stelle (Plan Bauschritt 5, 5-A). Nur so kann
// das Freischalten in Produktion zuverlässig erkennen, ob noch eine Mail im Entwurf ist.

const ORDNER = join(process.cwd(), "src/lib/mail");
const mails = readdirSync(ORDNER)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "entwurf.ts")
  .map((f) => ({ datei: f, inhalt: readFileSync(join(ORDNER, f), "utf8") }));

describe("Kennzeichen ungeprüfter Mailtexte", () => {
  it("steht nirgends als eigener Text, nur über ENTWURF_ZEILE", () => {
    for (const m of mails) expect(m.inhalt.replaceAll("ENTWURF_ZEILE", ""), m.datei).not.toMatch(/ENTWURF/);
  });

  it("stimmt mit MAILTEXTE_IM_ENTWURF überein", () => {
    const imEntwurf = mails.filter((m) => m.inhalt.includes("ENTWURF_ZEILE")).map((m) => m.datei);
    expect(MAILTEXTE_IM_ENTWURF).toBe(imEntwurf.length > 0);
    expect(ENTWURF_ZEILE).toBe("ENTWURF, nicht rechtsgeprüft.");
  });
});
