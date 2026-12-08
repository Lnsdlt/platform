"use client";

import { useActionState } from "react";
import { KNOPF_HAUPT, Marke } from "@/app/_bausteine/knoepfe";
import { LOGIN_FELD, LOGIN_TEXT, type LoginAntwort } from "../texte";

type Aktion = (vorher: LoginAntwort | null, formData: FormData) => Promise<LoginAntwort>;

/** Formular zum Anfordern eines Login-Links für Betreiber. */
export function LoginFormular({ marke, aktion }: { marke: string; aktion: Aktion }) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  if (antwort?.art === "angenommen" || antwort?.art === "gesperrt") {
    return <p role="status">{LOGIN_TEXT[antwort.art]}</p>;
  }
  const fehler = antwort?.art === "eingabe_fehler";
  return (
    <form action={absenden}>
      <input type="hidden" name={LOGIN_FELD.marke} value={marke} />
      {/* Verstecktes Feld gegen Bots. Menschen sehen und füllen es nicht. */}
      <div hidden>
        <label>
          Webseite
          <input type="text" name={LOGIN_FELD.falle} tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
      <p className="my-0 flex flex-col gap-1 [&_label]:flex [&_label]:flex-col [&_label]:gap-1">
        <label>
          E-Mail-Adresse{" "}
          <input
            type="email"
            name={LOGIN_FELD.email}
            required
            maxLength={254}
            autoComplete="email"
            aria-invalid={fehler || undefined}
            aria-describedby={fehler ? "email-fehler" : undefined}
          />
        </label>
        {fehler && (
          <span id="email-fehler" className="text-[13px] text-fehler">
            {LOGIN_TEXT.eingabe_fehler}
          </span>
        )}
      </p>
      {(antwort?.art === "fehler" || antwort?.art === "abgelehnt") && <p role="alert">{LOGIN_TEXT[antwort.art]}</p>}
      <p className="mt-4 mb-0">
        <button type="submit" disabled={laeuft} className={KNOPF_HAUPT}>
          <span>Link anfordern</span>
          <Marke />
        </button>
      </p>
    </form>
  );
}
