"use server";

import { mailsNachholen } from "@/lib/betrieb/mails-offen";
import { handlung } from "../handlung";
import type { NachholAntwort } from "./texte";

// Server Action zum Nachholen offener Bestätigungsmails (Plan Bauschritt 5, 5-D2). Den Ablauf
// mit Sperre, Herkunft, Sitzung und refresh() beschreibt ../handlung.ts. Die Mails verschickt
// die Bibliothek selbst, weil sie jede erfolgreiche Mail einzeln erledigt.

export async function mailsNachholenAktion(): Promise<NachholAntwort> {
  return handlung(
    "betrieb_mails_nachholen",
    (d, g) => mailsNachholen(d, g, (m) => d.versand.senden(m)),
    undefined,
    (r) => (r.gescheitert > 0 ? "teilweise" : undefined),
  );
}
