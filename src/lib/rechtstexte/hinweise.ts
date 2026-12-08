import type { Sql } from "postgres";
import { imVorgang } from "@/lib/db/vereinsvorgang";

// Vorhandene Datenschutzhinweise für die Datenschutzerklärung (Plan Bauschritt 5, 5-E): je
// Gruppe die neueste Version, versioniert und unveränderlich in der Datenbank. Ohne Personendaten.

export type HinweisArt = "fan" | "verein" | "sponsor";
export type Datenschutzhinweis = { art: HinweisArt; version: number; text: string };

const REIHENFOLGE: HinweisArt[] = ["fan", "verein", "sponsor"];

export async function ladeDatenschutzhinweise(sql: Sql): Promise<Datenschutzhinweis[]> {
  const zeilen = await imVorgang(sql, (tx) => tx`select art, version, text from intern.datenschutzhinweise()`);
  return REIHENFOLGE.flatMap((art) => {
    const z = zeilen.find((zeile) => zeile.art === art);
    return z ? [{ art, version: z.version as number, text: z.text as string }] : [];
  });
}
