import { leseBetreiberAdressen } from "@/lib/betrieb/adressen";
import type { BetriebsAbhaengigkeiten } from "@/lib/betrieb/zugang";
import { leseBetreiberSchluessel } from "@/lib/sicherheit/schluessel";
import { serverAbhaengigkeiten, type ServerAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";

// Eigene Abhängigkeiten des Betreiberbereichs (Plan 4a, Abschnitt 12). BETREIBER_ADRESSEN und
// BETREIBER_SCHLUESSEL werden nur hier gelesen, damit ein fehlender oder abgewiesener Wert weder
// die Seiten der Fans noch den Vereinsbereich lahmlegt.

export type ServerBetriebsAbhaengigkeiten = BetriebsAbhaengigkeiten & Pick<ServerAbhaengigkeiten, "versand">;

/**
 * Abhängigkeiten des Betreiberbereichs, oder null, wenn er aus ist: ohne Datenbank oder ohne
 * gültige BETREIBER_ADRESSEN. Ein fehlender oder abgewiesener BETREIBER_SCHLUESSEL wirft.
 */
export function betriebsAbhaengigkeiten(): ServerBetriebsAbhaengigkeiten | null {
  const d = serverAbhaengigkeiten();
  if (!d) return null;
  const adressen = leseBetreiberAdressen(process.env);
  if (!adressen) return null;
  // Verschieden von allen anderen Schlüsseln, auch von SITZUNG_SCHLUESSEL, wenn er gesetzt ist.
  const andere = [...Object.values(d.schluessel), process.env.SITZUNG_SCHLUESSEL].filter(
    (w): w is string => typeof w === "string" && w !== "",
  );
  return {
    sql: d.sql,
    schluessel: d.schluessel,
    betreiberSchluessel: leseBetreiberSchluessel(process.env, d.umgebung, andere),
    adressen,
    umgebung: d.umgebung,
    basisUrl: d.basisUrl,
    versand: d.versand,
  };
}
