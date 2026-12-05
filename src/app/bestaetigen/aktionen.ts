"use server";

import { bestaetigeTeilnahme, type BestaetigungsErgebnis } from "@/lib/anmeldung/bestaetigen";
import { serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";

/** Bestätigt per Knopf (POST) [P1]. Das Token prüft bestaetigeTeilnahme erneut. */
export async function bestaetigenAktion(token: string): Promise<BestaetigungsErgebnis> {
  const d = serverAbhaengigkeiten();
  if (!d) return "ungueltig";
  return bestaetigeTeilnahme(d, token);
}
