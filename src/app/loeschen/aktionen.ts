"use server";

import type { LinkStand } from "@/app/_teile/fragment-link";
import { istFanLink, loeschen } from "@/lib/fan/links";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import type { LoeschAntwort } from "./texte";

/** Prüft das Token aus dem Fragment für die Seite, ohne etwas zu ändern [P1]. Ins Log kommt nie das Token. */
export async function loeschlinkPruefen(token: unknown): Promise<LinkStand> {
  if (fanVorgaengeGesperrt()) return "gesperrt";
  try {
    const d = serverAbhaengigkeiten();
    if (!d) return "ohne_datenbank";
    return (await istFanLink(d, token, "loeschen")) ? "gueltig" : "ungueltig";
  } catch (fehler) {
    protokolliereFehler("loeschseite", fehler);
    return "fehler";
  }
}

/** Löschen per Knopf (POST) [P1]. Das Token prüft loeschen erneut. */
export async function loeschenAktion(token: unknown): Promise<LoeschAntwort> {
  if (fanVorgaengeGesperrt()) return "gesperrt";
  try {
    const d = serverAbhaengigkeiten();
    if (!d) return "ungueltig";
    return await loeschen(d, token);
  } catch (fehler) {
    protokolliereFehler("loeschen", fehler);
    return "fehler";
  }
}
