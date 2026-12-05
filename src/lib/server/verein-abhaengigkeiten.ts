import { leseSitzungsSchluessel } from "@/lib/sicherheit/schluessel";
import { serverAbhaengigkeiten, type ServerAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import type { VereinsAbhaengigkeiten } from "@/lib/verein/zugang";

// Eigene Abhängigkeiten des Vereinsbereichs (Plan 3, Abschnitt 12). SITZUNG_SCHLUESSEL wird nur
// hier gelesen, damit ein fehlender oder abgewiesener Wert die Seiten der Fans nicht lahmlegt.

export type ServerVereinsAbhaengigkeiten = VereinsAbhaengigkeiten & Pick<ServerAbhaengigkeiten, "versand">;

/** Abhängigkeiten des Vereinsbereichs, oder null, wenn die Datenbank nicht eingerichtet ist. */
export function vereinsAbhaengigkeiten(): ServerVereinsAbhaengigkeiten | null {
  const d = serverAbhaengigkeiten();
  if (!d) return null;
  return {
    sql: d.sql,
    schluessel: d.schluessel,
    sitzungSchluessel: leseSitzungsSchluessel(process.env, d.umgebung, d.schluessel),
    umgebung: d.umgebung,
    basisUrl: d.basisUrl,
    versand: d.versand,
  };
}
