"use client";

import { useActionState } from "react";
import { FARB_FELD, FARB_TEXT, type FarbAntwort } from "./texte";

type Aktion = (vorher: FarbAntwort | null, formData: FormData) => Promise<FarbAntwort>;

/** Hauptfarbe setzen (Plan 3, Abschnitt 4, Q5). Schlichtes HTML ohne eigene Gestaltung [P4]. */
export function FarbeFormular({ aktion, farbe }: { aktion: Aktion; farbe: string | null }) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  return (
    <form action={absenden}>
      {antwort && <p role={antwort === "gespeichert" ? "status" : "alert"}>{FARB_TEXT[antwort]}</p>}
      <p>
        <label>
          Hauptfarbe <input type="color" name={FARB_FELD.farbe} defaultValue={farbe ?? "#000000"} required />
        </label>
      </p>
      <button type="submit" disabled={laeuft}>
        Farbe speichern
      </button>
    </form>
  );
}
