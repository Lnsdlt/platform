"use server";

import { bestaetigeTeilnahme, type BestaetigungsErgebnis } from "@/lib/anmeldung/bestaetigen";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { fuerBrowser } from "./texte";

/** Bestätigt per Knopf (POST) [P1]. Das Token prüft bestaetigeTeilnahme erneut. */
export async function bestaetigenAktion(token: string): Promise<BestaetigungsErgebnis> {
  if (fanVorgaengeGesperrt()) return "gesperrt";
  try {
    const d = serverAbhaengigkeiten();
    if (!d) return "ungueltig";
    return fuerBrowser(await bestaetigeTeilnahme(d, token));
  } catch (fehler) {
    protokolliereFehler("bestaetigen", fehler);
    return "fehler";
  }
}
