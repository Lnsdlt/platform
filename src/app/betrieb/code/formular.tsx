"use client";

import { useActionState } from "react";
import { KNOPF_HAUPT, Marke } from "@/app/_bausteine/knoepfe";
import { CODE_FELD, CODE_TEXT, type CodeAntwort } from "../texte";

type Aktion = (vorher: CodeAntwort | null, formData: FormData) => Promise<CodeAntwort>;

/** Eingabe des Codes aus der Authenticator-App. */
export function CodeFormular({ aktion, knopf }: { aktion: Aktion; knopf: string }) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  // Nach diesen Antworten hilft ein weiterer Code nicht, es braucht einen neuen Link oder Hometurf.
  if (
    antwort &&
    ["angemeldet", "vorsitzung_beendet", "gesperrt_fehlversuche", "nicht_entschluesselbar", "ungueltig", "gesperrt"].includes(
      antwort.art,
    )
  ) {
    return <p role="status">{CODE_TEXT[antwort.art]}</p>;
  }
  return (
    <form action={absenden}>
      {antwort && <p role="alert">{CODE_TEXT[antwort.art]}</p>}
      <p className="my-0 [&_label]:flex [&_label]:flex-col [&_label]:gap-1">
        <label>
          Code{" "}
          <input
            type="text"
            name={CODE_FELD.code}
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
          />
        </label>
      </p>
      <p className="mt-4 mb-0">
        <button type="submit" disabled={laeuft} className={KNOPF_HAUPT}>
          <span>{knopf}</span>
          <Marke />
        </button>
      </p>
    </form>
  );
}
