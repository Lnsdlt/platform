import { randomInt } from "node:crypto";

// Kennung je Verein (Plan 4a, Abschnitt 4, E3). Beispiel: tsg-1896-k7m2.

/** Prüfung der Spalte aktion_je_verein.kennung. */
export const KENNUNG_FORM = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;

/** Zufallszeichen ohne die verwechselbaren 0, o, 1, l und i. */
export const ZUFALLSZEICHEN = "abcdefghjkmnpqrstuvwxyz23456789";

const UMSCHRIFT: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

/** Lesbarer Teil der Kennung aus dem Kurznamen, höchstens 55 Zeichen. */
export function kennungStamm(kurzname: string): string {
  const stamm = kurzname
    .toLowerCase()
    .replace(/[äöüß]/g, (z) => UMSCHRIFT[z])
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 55)
    .replace(/-+$/, "");
  return stamm || "verein";
}

/** Kurzname plus Bindestrich plus vier Zufallszeichen aus node:crypto. */
export function kennungBilden(kurzname: string, zufall: (max: number) => number = randomInt): string {
  let rest = "";
  for (let i = 0; i < 4; i++) rest += ZUFALLSZEICHEN[zufall(ZUFALLSZEICHEN.length)];
  return `${kennungStamm(kurzname)}-${rest}`;
}
