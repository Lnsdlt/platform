"use server";

import { standNachBestaetigung, type StandDanach } from "@/lib/aktion/nach-bestaetigung";
import { bestaetige, istBestaetigungslink, type BestaetigungsErgebnis } from "@/lib/anmeldung/bestaetigen";
import type { LinkStand } from "@/app/_teile/fragment-link";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { fuerBrowser } from "./texte";

export interface BestaetigungsAntwort {
  ergebnis: BestaetigungsErgebnis;
  /** Neuer Stand des Vereins für die Seite danach (Plan 4.4), sonst null. */
  danach: StandDanach | null;
}

/** Prüft das Token aus dem Fragment für die Seite, ohne etwas zu ändern [P1]. Ins Log kommt nie das Token. */
export async function bestaetigungslinkPruefen(token: unknown): Promise<LinkStand> {
  if (fanVorgaengeGesperrt()) return "gesperrt";
  try {
    const d = serverAbhaengigkeiten();
    if (!d) return "ohne_datenbank";
    return (await istBestaetigungslink(d, token)) ? "gueltig" : "ungueltig";
  } catch (fehler) {
    protokolliereFehler("bestaetigungsseite", fehler);
    return "fehler";
  }
}

/** Bestätigt per Knopf (POST) [P1]. Das Token prüft bestaetige erneut. */
export async function bestaetigenAktion(token: unknown): Promise<BestaetigungsAntwort> {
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
    return { ergebnis, danach: await standNachBestaetigung(d, b.kennung) };
  } catch (fehler) {
    // Die Bestätigung ist schon gespeichert. Nur der Stand fehlt dann auf der Seite.
    protokolliereFehler("stand_nach_bestaetigen", fehler);
    return { ergebnis, danach: null };
  }
}
