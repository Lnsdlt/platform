"use client";

import { useActionState } from "react";
import { KI_FELD, KI_TEXT, type KiAntwort } from "./texte";

type Aktion = (vorher: KiAntwort | null, formData: FormData) => Promise<KiAntwort>;

/**
 * Knopf "KI-Vorschlag holen" für einen Kanal und eine Tonlage (Plan 3, Abschnitt 6). Zurück gehen
 * nur Kennung der Aktion, Kanal und Tonlage; der Verein gibt keinen freien Text ein.
 * Schlichtes HTML ohne eigene Gestaltung [P4].
 */
export function KiFormular({
  aktion,
  aktionJeVereinId,
  kanal,
  tonlage,
  knopf,
}: {
  aktion: Aktion;
  aktionJeVereinId: string;
  kanal: string;
  tonlage: string;
  knopf: string;
}) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  return (
    <form action={absenden}>
      {antwort && <p role={antwort === "vorgeschlagen" ? "status" : "alert"}>{KI_TEXT[antwort]}</p>}
      <input type="hidden" name={KI_FELD.aktionJeVerein} value={aktionJeVereinId} />
      <input type="hidden" name={KI_FELD.kanal} value={kanal} />
      <input type="hidden" name={KI_FELD.tonlage} value={tonlage} />
      <button type="submit" disabled={laeuft}>
        {laeuft ? "Die KI schreibt …" : knopf}
      </button>
    </form>
  );
}
