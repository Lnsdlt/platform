import { cookies } from "next/headers";
import { aktionLesen } from "@/lib/betrieb/aktionen";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { AktionsKopf, type ReiterName } from "./kopf";

// Kopf der Seiten unter den Reitern einer Aktion (Entwurf BV5): Brotkrume, Titel mit Zustand
// und Reiter, ohne Kennzahlen und Ablaufzeile. Lädt die Aktion selbst; ohne Sitzung oder bei
// einem Fehler entfällt der Kopf, die Seite zeigt dann ihre eigene Meldung.

async function aktionFuerKopf(id: string) {
  const speicher = await cookies();
  try {
    const d = betriebsAbhaengigkeiten();
    return d ? await aktionLesen(d, speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value, id) : null;
  } catch (fehler) {
    protokolliereFehler("betrieb_reiter_kopf", fehler);
    return null;
  }
}

export async function ReiterKopf({ id, aktiv }: { id: string; aktiv: ReiterName }) {
  const a = await aktionFuerKopf(id);
  return a ? <AktionsKopf a={a} zahlen={[]} aktiv={aktiv} /> : null;
}

/** Überschrift zweiter Ebene in den Reiterseiten. */
export const H2 = "m-0 text-[16px] leading-snug font-semibold";
