"use client";

import { startTransition, useActionState, useEffect, useRef, type ReactNode } from "react";
import { KNOPF_HAUPT, KNOPF_NEBEN, Marke } from "@/app/_bausteine/knoepfe";
import { MENUEPUNKT, MENUEPUNKT_ZERSTOEREND } from "@/app/_bausteine/menue";

type Aktion<A extends string> = (vorher: A | null, formData: FormData) => Promise<A>;

/**
 * Formular einer Handlung mit Ergebnistext. Schlichtes HTML ohne eigene Gestaltung. Mit
 * `behalten` bleiben die Eingaben bei einer Ablehnung stehen (React leert ein Formular nach
 * jeder Server Action) und werden nur nach Erfolg zurückgesetzt, für lange Formulare. Mit
 * `ohneKnopf` bleibt nur der Ergebnistext stehen: für eine Handlung, die nach Erfolg nicht mehr
 * möglich ist, deren Meldung aber sichtbar bleiben soll. Mit `art` bekommt der Knopf die Gestalt
 * aus docs/design.md (Haupt- oder Nebenknopf); ohne bleibt er schlicht, bis seine Seite umgebaut ist.
 */
export function Formular<A extends string>({
  aktion,
  knopf,
  texte,
  behalten = false,
  ohneKnopf = false,
  art,
  knopfZusatz,
  children,
}: {
  aktion: Aktion<A>;
  knopf: string;
  texte: Record<A, string>;
  behalten?: boolean;
  ohneKnopf?: boolean;
  art?: "haupt" | "neben" | "menue" | "menue-zerstoerend";
  /** Zusatz für Bildschirmleser am Knopf, etwa der Vereinsname bei „Einladen“. */
  knopfZusatz?: string;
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
      {antwort && (
        <p role={antwort === "erledigt" ? "status" : "alert"} className={art ? "m-0 mb-2 text-[14px] leading-snug" : undefined}>
          {texte[antwort]}
        </p>
      )}
      {!ohneKnopf && art && (
        <button
          type="submit"
          disabled={laeuft}
          className={
            art === "haupt" ? KNOPF_HAUPT : art === "neben" ? KNOPF_NEBEN : art === "menue" ? MENUEPUNKT : MENUEPUNKT_ZERSTOEREND
          }
        >
          {art === "haupt" ? (
            <>
              <span>{knopf}</span>
              <Marke />
            </>
          ) : (
            <>
              {knopf}
              {knopfZusatz && <span className="sr-only">{` für ${knopfZusatz}`}</span>}
            </>
          )}
        </button>
      )}
      {!ohneKnopf && !art && (
        <p>
          <button type="submit" disabled={laeuft}>
            {knopf}
          </button>
        </p>
      )}
    </form>
  );
}
