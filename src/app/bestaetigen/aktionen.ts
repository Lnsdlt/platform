"use server";

import { bestaetigeTeilnahme, type BestaetigungsErgebnis } from "@/lib/anmeldung/bestaetigen";
import { fuerBrowser } from "./texte";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";

/** Bestätigt per Knopf (POST) [P1]. Das Token prüft bestaetigeTeilnahme erneut. */
export async function bestaetigenAktion(token: string): Promise<BestaetigungsErgebnis> {
  if (fanVorgaengeGesperrt()) return "gesperrt";
  const d = serverAbhaengigkeiten();
  if (!d) return "ungueltig";
  return fuerBrowser(await bestaetigeTeilnahme(d, token));
}
