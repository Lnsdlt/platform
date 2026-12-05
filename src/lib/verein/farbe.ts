import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVereinszugang } from "@/lib/db/vereinsvorgang";
import { istTokenForm, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { herkunftErlaubt, type VereinsAbhaengigkeiten } from "@/lib/verein/zugang";

// Hauptfarbe des Vereins (Plan 3, Abschnitt 4, Q5): genau eine Farbe als #rrggbb. Die Schrift
// auf der Farbe ist schwarz oder weiß, je nachdem, was nach WCAG den höheren Kontrast hat.

export type Schriftfarbe = "schwarz" | "weiss";

/** Liest eine Farbe in der Form #rrggbb, in Kleinbuchstaben. Sonst null. */
export function farbeLesen(roh: unknown): string | null {
  if (typeof roh !== "string" || !/^#[0-9a-fA-F]{6}$/.test(roh)) return null;
  return roh.toLowerCase();
}

/** Relative Leuchtdichte nach WCAG 2.x. */
function leuchtdichte(farbe: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(farbe.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Kontrastverhältnis nach WCAG zwischen zwei Farben, von 1 bis 21. */
export function kontrast(a: string, b: string): number {
  const [hell, dunkel] = [leuchtdichte(a), leuchtdichte(b)].sort((x, y) => y - x);
  return (hell + 0.05) / (dunkel + 0.05);
}

/** Schwarz oder weiß, je nachdem, was auf der Farbe besser lesbar ist. Bei Gleichstand schwarz. */
export function schriftfarbe(farbe: string): Schriftfarbe {
  return kontrast(farbe, "#000000") >= kontrast(farbe, "#ffffff") ? "schwarz" : "weiss";
}

export type FarbErgebnis = "gespeichert" | "unveraendert" | "eingabe_fehler" | "ungueltig" | "abgelehnt" | "gesperrt";

/** Setzt die Hauptfarbe des eigenen Vereins. Die Schriftfarbe berechnet der Server. */
export async function farbeSetzen(
  d: VereinsAbhaengigkeiten,
  e: { sitzungToken: string | undefined; origin: string | null; farbe: unknown },
): Promise<FarbErgebnis> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return "abgelehnt";
  if (!istTokenForm(e.sitzungToken)) return "ungueltig";
  const farbe = farbeLesen(e.farbe);
  if (!farbe) return "eingabe_fehler";
  const sitzung = sitzungPruefwert(d.sitzungSchluessel, e.sitzungToken);
  const ergebnis = await imVereinszugang(d.sql, async (tx) => {
    const [{ e: r }] = await tx`select intern.verein_farbe_setzen(${sitzung}, ${farbe}, ${schriftfarbe(farbe)}) as e`;
    return r as string;
  });
  if (ergebnis !== "gespeichert" && ergebnis !== "unveraendert" && ergebnis !== "ungueltig") {
    throw new Error("Unerwartetes Ergebnis beim Setzen der Farbe.");
  }
  return ergebnis;
}
