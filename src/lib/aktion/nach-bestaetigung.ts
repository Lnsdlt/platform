import type { GeldJeTeilnahmeStand } from "@/kampagnentypen/geld-je-teilnahme";
import { ladeAktionsseite, type AktionsseitenAbhaengigkeiten, type Kopf } from "./aktionsseite";

/** Was die Seite nach dem Bestätigen zeigt (Plan 4.4). Nur Kopf und Zahlen, keine Personendaten. */
export interface StandDanach {
  kennung: string;
  kopf: Kopf;
  stand: GeldJeTeilnahmeStand;
  /** Die Aktion nimmt noch Anmeldungen an. Dann gibt es den Teilen-Knopf. */
  offen: boolean;
  /** Ende der Nachfrist, solange das Ergebnis nach dem Ende noch vorläufig ist, sonst null. */
  zaehltNochBis: Date | null;
}

/**
 * Stand der Aktionsseite, deren Link geklickt wurde. Für "bestätigt" und "schon dabei" gleich
 * gebaut, damit die Seite nicht verrät, ob die Adresse schon bei einem anderen Verein zählt.
 */
export async function standNachBestaetigung(
  d: AktionsseitenAbhaengigkeiten,
  kennung: string,
): Promise<StandDanach | null> {
  const seite = await ladeAktionsseite(d, kennung);
  if (seite.art === "laeuft") {
    return { kennung, kopf: seite.kopf, stand: seite.stand, offen: true, zaehltNochBis: null };
  }
  if (seite.art === "beendet") {
    return { kennung, kopf: seite.kopf, stand: seite.stand, offen: false, zaehltNochBis: seite.zaehltNochBis };
  }
  return null;
}
