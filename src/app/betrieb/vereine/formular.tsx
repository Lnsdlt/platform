"use client";

import { startTransition, useActionState, useEffect, useRef, type ReactNode } from "react";

type Aktion<A extends string> = (vorher: A | null, formData: FormData) => Promise<A>;

/**
 * Formular einer Handlung mit Ergebnistext. Schlichtes HTML ohne eigene Gestaltung. Mit
 * `behalten` bleiben die Eingaben bei einer Ablehnung stehen (React leert ein Formular nach
 * jeder Server Action) und werden nur nach Erfolg zurückgesetzt, für lange Formulare. Mit
 * `ohneKnopf` bleibt nur der Ergebnistext stehen: für eine Handlung, die nach Erfolg nicht mehr
 * möglich ist, deren Meldung aber sichtbar bleiben soll.
 */
export function Formular<A extends string>({
  aktion,
  knopf,
  texte,
  behalten = false,
  ohneKnopf = false,
  children,
}: {
  aktion: Aktion<A>;
  knopf: string;
  texte: Record<A, string>;
  behalten?: boolean;
  ohneKnopf?: boolean;
  children?: ReactNode;
}) {
  const [antwort, absenden, laeuft] = useActionState<A | null, FormData>(aktion, null);
  const formular = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (behalten && antwort === "erledigt") formular.current?.reset();
  }, [behalten, antwort]);
  return (
    <form
      ref={formular}
      action={absenden}
      onSubmit={
        behalten
          ? (e) => {
              e.preventDefault();
              const daten = new FormData(e.currentTarget);
              startTransition(() => absenden(daten));
            }
          : undefined
      }
    >
      {children}
      {antwort && <p role={antwort === "erledigt" ? "status" : "alert"}>{texte[antwort]}</p>}
      {!ohneKnopf && (
        <p>
          <button type="submit" disabled={laeuft}>
            {knopf}
          </button>
        </p>
      )}
    </form>
  );
}
