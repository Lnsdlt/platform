"use client";

import { useActionState } from "react";
import { ZUSAGE_FELD, ZUSAGE_TEXT, type ZusageAntwort } from "./texte";

type Aktion = (vorher: ZusageAntwort | null, formData: FormData) => Promise<ZusageAntwort>;

/**
 * Knopf zum Zusagen. Mit dem Formular gehen nur die Kennung der Aktion für den Verein und der
 * Prüfwert der gezeigten Werte zurück, keine Werte selbst (Plan 3, Abschnitt 3). Schlichtes HTML
 * ohne eigene Gestaltung [P4].
 */
export function ZusageFormular({
  aktion,
  aktionJeVereinId,
  pruefwert,
}: {
  aktion: Aktion;
  aktionJeVereinId: string;
  pruefwert: string;
}) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  return (
    <form action={absenden}>
      {antwort && antwort !== "zugesagt" && <p role="alert">{ZUSAGE_TEXT[antwort]}</p>}
      <input type="hidden" name={ZUSAGE_FELD.aktionJeVerein} value={aktionJeVereinId} />
      <input type="hidden" name={ZUSAGE_FELD.pruefwert} value={pruefwert} />
      <button type="submit" disabled={laeuft}>
        Für unseren Verein zusagen
      </button>
    </form>
  );
}
