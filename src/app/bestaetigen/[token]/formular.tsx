"use client";

import { useActionState } from "react";
import type { BestaetigungsAntwort } from "../aktionen";
import { ERGEBNIS_TEXT } from "../texte";
import { Danach } from "./danach";

export function BestaetigenFormular({
  aktion,
}: {
  aktion: (vorher: BestaetigungsAntwort | null) => Promise<BestaetigungsAntwort>;
}) {
  const [antwort, ausfuehren, laeuft] = useActionState(aktion, null);
  if (antwort) {
    return (
      <>
        <p role="status">{ERGEBNIS_TEXT[antwort.ergebnis]}</p>
        {antwort.danach && <Danach danach={antwort.danach} />}
      </>
    );
  }
  return (
    <form action={ausfuehren}>
      <button type="submit" disabled={laeuft}>
        Teilnahme bestätigen
      </button>
    </form>
  );
}
