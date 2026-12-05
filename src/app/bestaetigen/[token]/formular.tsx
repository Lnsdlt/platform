"use client";

import { useActionState } from "react";
import { Stand } from "@/app/aktion/[kennung]/stand";
import { Teilen } from "@/app/aktion/[kennung]/teilen";
import { vorlaeufig } from "@/app/aktion/[kennung]/texte";
import type { BestaetigungsAntwort } from "../aktionen";
import { ERGEBNIS_TEXT } from "../texte";

export function BestaetigenFormular({
  aktion,
}: {
  aktion: (vorher: BestaetigungsAntwort | null) => Promise<BestaetigungsAntwort>;
}) {
  const [antwort, ausfuehren, laeuft] = useActionState(aktion, null);
  if (antwort) {
    const danach = antwort.danach;
    return (
      <>
        <p role="status">{ERGEBNIS_TEXT[antwort.ergebnis]}</p>
        {danach && (
          <>
            <h2>So steht es jetzt</h2>
            <Stand stand={danach.stand} verein={danach.kopf.verein} offen={danach.offen} />
            {danach.zaehltNochBis && <p>{vorlaeufig(danach.zaehltNochBis)}</p>}
            {danach.offen && (
              <>
                <p>Erzähl anderen davon, jede bestätigte Teilnahme zählt.</p>
                <Teilen kennung={danach.kennung} titel={danach.kopf.titel} />
              </>
            )}
            <p>
              <a href={`/aktion/${danach.kennung}`}>Zur Aktionsseite</a>
            </p>
          </>
        )}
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
