import { leseKiAnbieter, type KiAnbieter } from "@/lib/ki/schnittstelle";
import type { KiAbhaengigkeiten } from "@/lib/ki/vorschlag";
import { leseSitzungsSchluessel } from "@/lib/sicherheit/schluessel";
import { serverAbhaengigkeiten, type ServerAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import type { VereinsAbhaengigkeiten } from "@/lib/verein/zugang";

// Eigene Abhängigkeiten des Vereinsbereichs (Plan 3, Abschnitt 12). SITZUNG_SCHLUESSEL und
// KI_ANBIETER werden nur hier gelesen, damit ein fehlender oder abgewiesener Wert die Seiten der
// Fans nicht lahmlegt.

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

/** KI-Anbieter aus KI_ANBIETER, oder null: dann gibt es nur feste Vorlagen. Wirft bei falschem Wert. */
export function kiAnbieter(d: Pick<ServerVereinsAbhaengigkeiten, "umgebung">): KiAnbieter | null {
  return leseKiAnbieter(process.env, d.umgebung);
}

/** Abhängigkeiten für KI-Vorschläge, oder null ohne Datenbank. */
export function kiAbhaengigkeiten(): KiAbhaengigkeiten | null {
  const d = vereinsAbhaengigkeiten();
  return d ? { ...d, ki: kiAnbieter(d) } : null;
}
