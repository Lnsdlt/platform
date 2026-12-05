import type { Sql } from "postgres";
import { imVorgang } from "@/lib/db/vereinsvorgang";

// Fristen (Plan 4.9). Läuft auch in Produktion: Löschen nach Frist ist Pflicht und gibt nichts
// heraus. Den Zeitplan, der sie regelmäßig aufruft, gibt es erst mit dem Hosting.

export interface FristenBericht {
  unbestaetigteTeilnahmen: number;
  fans: number;
  adressPruefwerte: number;
  pruefmerkmale: number;
  nachweise: number;
  zaehler: number;
}

const FELDER = ["unbestaetigteTeilnahmen", "fans", "adressPruefwerte", "pruefmerkmale", "nachweise", "zaehler"] as const;

/** Arbeitet alle fälligen Fristen ab. Der Bericht enthält nur Zahlen. */
export async function fristenAbarbeiten(d: { sql: Sql }): Promise<FristenBericht> {
  const [{ bericht }] = await imVorgang(d.sql, (tx) => tx`select intern.fristen() as bericht`);
  const roh = bericht as Record<string, unknown>;
  const ergebnis = {} as FristenBericht;
  for (const feld of FELDER) ergebnis[feld] = Number(roh[feld]);
  return ergebnis;
}
