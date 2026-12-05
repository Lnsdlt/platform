"use server";

import { loeschen } from "@/lib/fan/links";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import type { LoeschAntwort } from "./texte";

/** Löschen per Knopf (POST) [P1]. Das Token prüft loeschen erneut. */
export async function loeschenAktion(token: string): Promise<LoeschAntwort> {
  if (fanVorgaengeGesperrt()) return "gesperrt";
  try {
    const d = serverAbhaengigkeiten();
    if (!d) return "ungueltig";
    return await loeschen(d, token);
  } catch (fehler) {
    protokolliereFehler("loeschen", fehler);
    return "fehler";
  }
}
