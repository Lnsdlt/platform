"use client";

import { useActionState } from "react";

/**
 * Ein Knopf, der eine gebundene Server Action per POST auslöst [P1], danach der Text zum
 * Ergebnis. Schlichtes HTML ohne eigene Gestaltung [P4].
 */
export function KnopfFormular<E extends string>({
  aktion,
  knopf,
  texte,
}: {
  aktion: () => Promise<E>;
  knopf: string;
  texte: Record<E, string>;
}) {
  const [ergebnis, ausfuehren, laeuft] = useActionState<E | null>(aktion, null);
  // Nach einem unerwarteten Fehler bleibt der Knopf für einen neuen Versuch.
  if (ergebnis && ergebnis !== "fehler") return <p role="status">{texte[ergebnis]}</p>;
  return (
    <form action={ausfuehren}>
      {ergebnis === "fehler" && <p role="alert">{texte[ergebnis]}</p>}
      <button type="submit" disabled={laeuft}>
        {knopf}
      </button>
    </form>
  );
}
