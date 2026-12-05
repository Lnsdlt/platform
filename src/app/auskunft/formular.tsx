"use client";

import { useActionState } from "react";
import { AUSKUNFT_FELD, AUSKUNFT_TEXT, type AuskunftsAntwort } from "./texte";

type Aktion = (vorher: AuskunftsAntwort | null, formData: FormData) => Promise<AuskunftsAntwort>;

/** Formular der Auskunftsseite. Schlichtes HTML ohne eigene Gestaltung [P4]. */
export function AuskunftsFormular({ marke, aktion }: { marke: string; aktion: Aktion }) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  if (antwort && antwort.art !== "eingabe_fehler" && antwort.art !== "fehler") {
    return <p role="status">{AUSKUNFT_TEXT[antwort.art]}</p>;
  }
  const fehler = antwort?.art === "eingabe_fehler";
  return (
    <form action={absenden}>
      <input type="hidden" name={AUSKUNFT_FELD.marke} value={marke} />
      {/* Verstecktes Feld gegen Bots [P3]. Menschen sehen und füllen es nicht. */}
      <div hidden>
        <label>
          Webseite
          <input type="text" name={AUSKUNFT_FELD.falle} tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      <p>
        <label>
          E-Mail-Adresse{" "}
          <input
            type="email"
            name={AUSKUNFT_FELD.email}
            required
            maxLength={254}
            autoComplete="email"
            aria-invalid={fehler || undefined}
            aria-describedby={fehler ? "email-fehler" : undefined}
          />
        </label>
        {fehler && <span id="email-fehler"> {AUSKUNFT_TEXT.eingabe_fehler}</span>}
      </p>
      {antwort?.art === "fehler" && <p role="alert">{AUSKUNFT_TEXT.fehler}</p>}
      <p>
        <button type="submit" disabled={laeuft}>
          Auskunft anfordern
        </button>
      </p>
    </form>
  );
}
