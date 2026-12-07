"use server";

import type { LinkStand } from "@/app/_teile/fragment-link";
import { istFanLink, abmelden } from "@/lib/fan/links";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import type { AbmeldeAntwort } from "./texte";

/** Prüft das Token aus dem Fragment für die Seite, ohne etwas zu ändern [P1]. Ins Log kommt nie das Token. */
export async function abmeldelinkPruefen(token: unknown): Promise<LinkStand> {
  if (fanVorgaengeGesperrt()) return "gesperrt";
  try {
    const d = serverAbhaengigkeiten();
    if (!d) return "ohne_datenbank";
    return (await istFanLink(d, token, "abmelden")) ? "gueltig" : "ungueltig";
  } catch (fehler) {
    protokolliereFehler("abmeldeseite", fehler);
    return "fehler";
  }
}

/** Abmelden per Knopf (POST) [P1]. Das Token prüft abmelden erneut. */
export async function abmeldenAktion(token: unknown): Promise<AbmeldeAntwort> {
  if (fanVorgaengeGesperrt()) return "gesperrt";
  try {
    const d = serverAbhaengigkeiten();
    if (!d) return "ungueltig";
    return await abmelden(d, token);
  } catch (fehler) {
    protokolliereFehler("abmelden", fehler);
    return "fehler";
  }
}
