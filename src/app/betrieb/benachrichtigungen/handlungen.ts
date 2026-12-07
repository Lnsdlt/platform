"use server";

import { benachrichtigungenVersenden } from "@/lib/betrieb/benachrichtigungen";
import { handlung } from "../handlung";
import type { VersandAntwort } from "./texte";

// Server Action zum Versand der offenen Benachrichtigungen (Plan 4a, Abschnitt 4). Den Ablauf
// mit Sperre, Herkunft, Sitzung und refresh() beschreibt ../handlung.ts. Die Mails verschickt
// die Bibliothek selbst, weil sie jede erfolgreiche Mail einzeln markiert.

export async function benachrichtigungenVersendenAktion(): Promise<VersandAntwort> {
  return handlung(
    "betrieb_benachrichtigungen",
    (d, g) => benachrichtigungenVersenden(d, g, (m) => d.versand.senden(m)),
    undefined,
    (r) => (r.gescheitert > 0 ? "teilweise" : undefined),
  );
}
