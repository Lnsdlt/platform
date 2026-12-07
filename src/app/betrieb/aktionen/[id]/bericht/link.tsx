"use client";

import { useActionState } from "react";
import type { AktionsAntwort } from "../../texte";

type Antwort = { art: AktionsAntwort; link?: string };

/**
 * Knopf "Sponsor-Link erzeugen". Der Link steht nur im Zustand dieses Formulars und verschwindet
 * beim Neuladen der Seite. Schlichtes HTML ohne eigene Gestaltung.
 */
export function LinkErzeugen({
  aktion,
  aktionId,
  feld,
  texte,
  knopf,
}: {
  aktion: (vorher: Antwort | null, f: FormData) => Promise<Antwort>;
  aktionId: string;
  feld: string;
  texte: Record<AktionsAntwort, string>;
  knopf: string;
}) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  return (
    <form action={absenden}>
      <input type="hidden" name={feld} value={aktionId} />
      {antwort && <p role={antwort.art === "erledigt" ? "status" : "alert"}>{texte[antwort.art]}</p>}
      {antwort?.link && (
        <p>
          <label>
            Link für den Sponsor <input type="text" readOnly value={antwort.link} size={80} />
          </label>
        </p>
      )}
      <p>
        <button type="submit" disabled={laeuft}>
          {knopf}
        </button>
      </p>
    </form>
  );
}
