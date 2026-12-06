"use client";

import { useActionState } from "react";
import { FREIGABE_FELD, FREIGABE_TEXT, type FreigabeAntwort } from "./texte";

type Aktion = (vorher: FreigabeAntwort | null, formData: FormData) => Promise<FreigabeAntwort>;

/**
 * Knopf zum Freigeben eines Textes (Plan 3, Abschnitte 5 und 6). Zurück gehen nur die Kennungen
 * der Aktion und der Vorlage oder des KI-Vorschlags und die gezeigte Version der
 * Werbekennzeichnung, nie der Text.
 * Schlichtes HTML ohne eigene Gestaltung [P4].
 */
export function FreigabeFormular({
  aktion,
  aktionJeVereinId,
  vorlageId,
  textvorschlagId,
  kennzeichnungVersion,
}: {
  aktion: Aktion;
  aktionJeVereinId: string;
  kennzeichnungVersion: number;
} & ({ vorlageId: string; textvorschlagId?: never } | { textvorschlagId: string; vorlageId?: never })) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  return (
    <form action={absenden}>
      {antwort && antwort !== "freigegeben" && <p role="alert">{FREIGABE_TEXT[antwort]}</p>}
      <input type="hidden" name={FREIGABE_FELD.aktionJeVerein} value={aktionJeVereinId} />
      {vorlageId !== undefined ? (
        <input type="hidden" name={FREIGABE_FELD.vorlage} value={vorlageId} />
      ) : (
        <input type="hidden" name={FREIGABE_FELD.textvorschlag} value={textvorschlagId} />
      )}
      <input type="hidden" name={FREIGABE_FELD.kennzeichnung} value={String(kennzeichnungVersion)} />
      <button type="submit" disabled={laeuft}>
        Diesen Text freigeben
      </button>
    </form>
  );
}
