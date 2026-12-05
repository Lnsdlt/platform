"use server";

import type { GeldJeTeilnahmeStand } from "@/kampagnentypen/geld-je-teilnahme";
import { ladeAktionsseite, type Kopf } from "@/lib/aktion/aktionsseite";
import { bestaetige, type BestaetigungsErgebnis } from "@/lib/anmeldung/bestaetigen";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { fuerBrowser } from "./texte";

export interface BestaetigungsAntwort {
  ergebnis: BestaetigungsErgebnis;
  /** Neuer Stand des Vereins für die Seite danach (Plan 4.4), sonst null. */
  danach: { kennung: string; kopf: Kopf; stand: GeldJeTeilnahmeStand; offen: boolean } | null;
}

/** Bestätigt per Knopf (POST) [P1]. Das Token prüft bestaetige erneut. */
export async function bestaetigenAktion(token: string): Promise<BestaetigungsAntwort> {
  if (fanVorgaengeGesperrt()) return { ergebnis: "gesperrt", danach: null };
  let d;
  let b;
  try {
    d = serverAbhaengigkeiten();
    if (!d) return { ergebnis: "ungueltig", danach: null };
    b = await bestaetige(d, token);
  } catch (fehler) {
    protokolliereFehler("bestaetigen", fehler);
    return { ergebnis: "fehler", danach: null };
  }
  const ergebnis = fuerBrowser(b.ergebnis);
  if (!b.kennung) return { ergebnis, danach: null };
  // Bei "bestätigt" und "schon dabei" gleich: der Stand des Vereins, dessen Link geklickt wurde.
  try {
    const seite = await ladeAktionsseite(d, b.kennung);
    if (seite.art !== "laeuft" && seite.art !== "beendet") return { ergebnis, danach: null };
    return {
      ergebnis,
      danach: { kennung: b.kennung, kopf: seite.kopf, stand: seite.stand, offen: seite.art === "laeuft" },
    };
  } catch (fehler) {
    // Die Bestätigung ist schon gespeichert. Nur der Stand fehlt dann auf der Seite.
    protokolliereFehler("stand_nach_bestaetigen", fehler);
    return { ergebnis, danach: null };
  }
}
