"use client";

import { useActionState, type ReactNode } from "react";
import type { HandlungsAntwort } from "./texte";

type Aktion = (vorher: HandlungsAntwort | null, formData: FormData) => Promise<HandlungsAntwort>;

/** Formular einer Handlung mit Ergebnistext. Schlichtes HTML ohne eigene Gestaltung. */
export function Formular({
  aktion,
  knopf,
  texte,
  children,
}: {
  aktion: Aktion;
  knopf: string;
  texte: Record<HandlungsAntwort, string>;
  children?: ReactNode;
}) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  return (
    <form action={absenden}>
      {children}
      {antwort && <p role={antwort === "erledigt" ? "status" : "alert"}>{texte[antwort]}</p>}
      <p>
        <button type="submit" disabled={laeuft}>
          {knopf}
        </button>
      </p>
    </form>
  );
}
