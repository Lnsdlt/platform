"use client";

import { useActionState } from "react";
import type { BestaetigungsErgebnis } from "@/lib/anmeldung/bestaetigen";
import { ERGEBNIS_TEXT } from "../texte";

export function BestaetigenFormular({
  aktion,
}: {
  aktion: (vorher: BestaetigungsErgebnis | null) => Promise<BestaetigungsErgebnis>;
}) {
  const [ergebnis, ausfuehren, laeuft] = useActionState(aktion, null);
  if (ergebnis) return <p role="status">{ERGEBNIS_TEXT[ergebnis]}</p>;
  return (
    <form action={ausfuehren}>
      <button type="submit" disabled={laeuft}>
        Teilnahme bestätigen
      </button>
    </form>
  );
}
