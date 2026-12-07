import { KonfigurationsFehler } from "@/lib/konfiguration";
import { geldJeTeilnahme } from "./geld-je-teilnahme";

const TYPEN = { geld_je_teilnahme: geldJeTeilnahme } as const;

export type KampagnentypName = keyof typeof TYPEN;

/** Namen aller Kampagnentypen, wie in der Spalte aktion.kampagnentyp. */
export const KAMPAGNENTYP_NAMEN = Object.keys(TYPEN) as KampagnentypName[];

export function istKampagnentyp(name: unknown): name is KampagnentypName {
  return typeof name === "string" && Object.hasOwn(TYPEN, name);
}

/** Kampagnentyp zum Namen aus der Datenbank. Ein unbekannter Name ist ein Einstellungsfehler. */
export function kampagnentyp(name: string): (typeof TYPEN)[KampagnentypName] {
  if (!Object.hasOwn(TYPEN, name)) {
    throw new KonfigurationsFehler("Unbekannter Kampagnentyp in aktion.kampagnentyp.");
  }
  return TYPEN[name as KampagnentypName];
}
