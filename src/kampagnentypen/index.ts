import { KonfigurationsFehler } from "@/lib/konfiguration";
import { geldJeTeilnahme } from "./geld-je-teilnahme";

const TYPEN = { geld_je_teilnahme: geldJeTeilnahme } as const;

export type KampagnentypName = keyof typeof TYPEN;

/** Kampagnentyp zum Namen aus der Datenbank. Ein unbekannter Name ist ein Einstellungsfehler. */
export function kampagnentyp(name: string): (typeof TYPEN)[KampagnentypName] {
  if (!Object.hasOwn(TYPEN, name)) {
    throw new KonfigurationsFehler("Unbekannter Kampagnentyp in aktion.kampagnentyp.");
  }
  return TYPEN[name as KampagnentypName];
}
