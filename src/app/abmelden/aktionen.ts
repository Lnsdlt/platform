"use server";

import { abmelden } from "@/lib/fan/links";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import type { AbmeldeAntwort } from "./texte";

/** Abmelden per Knopf (POST) [P1]. Das Token prüft abmelden erneut. */
export async function abmeldenAktion(token: string): Promise<AbmeldeAntwort> {
  if (fanVorgaengeGesperrt()) return "gesperrt";
  try {
    const d = serverAbhaengigkeiten();
    if (!d) return "ungueltig";
    return await abmelden(d, token);
  } catch (fehler) {
    protokolliereFehler("abmelden", fehler);
    return "fehler";
  }
}
