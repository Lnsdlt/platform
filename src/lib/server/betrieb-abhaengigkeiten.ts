import { leseBetreiberAdressen } from "@/lib/betrieb/adressen";
import type { VereinsAbhaengigkeiten } from "@/lib/betrieb/vereine";
import { leseBetreiberSchluessel, leseSitzungsSchluessel } from "@/lib/sicherheit/schluessel";
import { serverAbhaengigkeiten, type ServerAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import type { SponsorAbhaengigkeiten } from "@/lib/sponsor/freigabe";

// Eigene Abhängigkeiten des Betreiberbereichs (Plan 4a, Abschnitt 12). BETREIBER_ADRESSEN und
// BETREIBER_SCHLUESSEL werden nur hier gelesen, damit ein fehlender oder abgewiesener Wert weder
// die Seiten der Fans noch den Vereinsbereich lahmlegt.

export type ServerBetriebsAbhaengigkeiten = VereinsAbhaengigkeiten & Pick<ServerAbhaengigkeiten, "versand">;

/**
 * Abhängigkeiten des Betreiberbereichs, oder null, wenn er aus ist: ohne Datenbank oder ohne
 * gültige BETREIBER_ADRESSEN. Ein fehlender oder abgewiesener BETREIBER_SCHLUESSEL oder
 * SITZUNG_SCHLUESSEL wirft. SITZUNG_SCHLUESSEL braucht das Einladen von Vereinen (Abschnitt 12).
 */
export function betriebsAbhaengigkeiten(): ServerBetriebsAbhaengigkeiten | null {
  const d = serverAbhaengigkeiten();
  if (!d) return null;
  const adressen = leseBetreiberAdressen(process.env);
  if (!adressen) return null;
  const sitzungSchluessel = leseSitzungsSchluessel(process.env, d.umgebung, d.schluessel);
  // Verschieden von allen anderen Schlüsseln, auch von SITZUNG_SCHLUESSEL.
  const andere = [...Object.values(d.schluessel), sitzungSchluessel];
  return {
    sql: d.sql,
    schluessel: d.schluessel,
    betreiberSchluessel: leseBetreiberSchluessel(process.env, d.umgebung, andere),
    adressen,
    umgebung: d.umgebung,
    basisUrl: d.basisUrl,
    sitzungSchluessel,
    versand: d.versand,
  };
}

/**
 * Abhängigkeiten der Freigabeseite für den Sponsor (Plan 4a, Abschnitt 5), oder null ohne
 * Datenbank. Der Sponsor braucht weder die Adressliste noch eine Sitzung, nur den Teilschlüssel
 * für den Prüfwert seines Links. Ein fehlender oder abgewiesener Schlüssel wirft.
 */
export function sponsorAbhaengigkeiten(): SponsorAbhaengigkeiten | null {
  const d = serverAbhaengigkeiten();
  if (!d) return null;
  const sitzungSchluessel = leseSitzungsSchluessel(process.env, d.umgebung, d.schluessel);
  const andere = [...Object.values(d.schluessel), sitzungSchluessel];
  return {
    sql: d.sql,
    schluessel: d.schluessel,
    betreiberSchluessel: leseBetreiberSchluessel(process.env, d.umgebung, andere),
    umgebung: d.umgebung,
    basisUrl: d.basisUrl,
  };
}
