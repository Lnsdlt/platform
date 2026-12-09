import { cookies } from "next/headers";
import { Seitentitel } from "@/app/_bausteine/kennzeichen";
import { aktionLesen } from "@/lib/betrieb/aktionen";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { AktionsKopf, type ReiterName } from "./kopf";

// Kopf der Seiten unter den Reitern einer Aktion (Entwurf BV5): Brotkrume, Titel mit Zustand
// und Reiter, ohne Kennzahlen und Ablaufzeile. Lädt die Aktion selbst; ohne Sitzung oder bei
// einem Fehler steht nur der Name des Reiters als Überschrift, die Seite zeigt ihre eigene Meldung.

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

const RUECKFALL: Partial<Record<ReiterName, string>> = { bericht: "Bericht", auszahlung: "Auszahlung", verlosung: "Verlosung" };

export async function ReiterKopf({ id, aktiv }: { id: string; aktiv: ReiterName }) {
  const a = await aktionFuerKopf(id);
  // Ohne Aktionsdaten bleibt wenigstens die Hauptüberschrift der Seite stehen.
  return a ? <AktionsKopf a={a} zahlen={[]} aktiv={aktiv} /> : <Seitentitel>{RUECKFALL[aktiv]}</Seitentitel>;
}

export { H2 } from "@/app/_bausteine/kennzeichen";
