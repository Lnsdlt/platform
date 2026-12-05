"use client";

import { useActionState, useEffect, useSyncExternalStore } from "react";
import { EINLOESE_FELD, EINLOESE_TEXT, type EinloeseAntwort } from "../texte";

type Aktion = (vorher: EinloeseAntwort | null, formData: FormData) => Promise<EinloeseAntwort>;

// Das Token steht im Fragment (#) des Links, also in keinem Zugriffsprotokoll. Es wird einmal
// gelesen und gemerkt, dann aus der Adresszeile entfernt. Erst der Knopf schickt es per POST,
// so verbraucht ein Mailprogramm, das Links vorab öffnet, den Link nicht (Plan 3, Abschnitt 1).
let gemerkt = "";

function lies(): string {
  const fragment = window.location.hash.slice(1);
  if (fragment) gemerkt = fragment;
  return gemerkt;
}

function nieAendern(): () => void {
  return () => {};
}

export function EinloeseFormular({ aktion }: { aktion: Aktion }) {
  // Auf dem Server gibt es kein Fragment: null heißt "noch nicht gelesen".
  const token = useSyncExternalStore<string | null>(nieAendern, lies, () => null);
  const [antwort, absenden, laeuft] = useActionState(aktion, null);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, [token]);

  // Beim Verlassen der Seite vergessen, damit ein späterer Aufruf ohne Fragment den alten,
  // schon verbrauchten Link nicht wieder anbietet.
  useEffect(
    () => () => {
      gemerkt = "";
    },
    [],
  );

  if (token === null) return <p>Einen Moment …</p>;
  if (token === "") return <p>Dieser Link ist unvollständig. Fordere einen neuen an.</p>;
  if (antwort?.art === "ungueltig" || antwort?.art === "gesperrt") {
    return <p role="status">{EINLOESE_TEXT[antwort.art]}</p>;
  }
  return (
    <form action={absenden}>
      <input type="hidden" name={EINLOESE_FELD.token} value={token} />
      {antwort && <p role="alert">{EINLOESE_TEXT[antwort.art]}</p>}
      <p>
        <button type="submit" disabled={laeuft}>
          Anmelden
        </button>
      </p>
    </form>
  );
}
