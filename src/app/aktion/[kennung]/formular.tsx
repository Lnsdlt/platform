"use client";

import { useActionState, useState } from "react";
import type { Formular } from "@/lib/aktion/aktionsseite";
import type { FormularAntwort } from "@/lib/anmeldung/antwort";
import { FELD, JA } from "@/lib/anmeldung/felder";
import { absaetze, ANTWORT_TEXT, datenschutzSatz, FELD_TEXT, verlosungSatz } from "./texte";

type Aktion = (vorher: FormularAntwort | null, formData: FormData) => Promise<FormularAntwort>;

/** Platzhalter für die Vorschau: Sie hat keine Aktion, das Formular sendet nie etwas ab. */
async function keineAktion(): Promise<FormularAntwort> {
  throw new Error("Die Vorschau sendet nichts ab.");
}

/**
 * Formular der Aktionsseite. Schlichtes HTML ohne eigene Gestaltung [P4]. Die Werte stehen im
 * Zustand, damit sie nach einem Eingabefehler erhalten bleiben. Die Prüfung macht der Server.
 * Ohne aktion ist es nur Ansicht (Vorschau für den Sponsor): kein Ziel, Knopf gesperrt.
 */
export function AnmeldeFormular({ formular, aktion }: { formular: Formular; aktion?: Aktion }) {
  const [antwort, absenden, laeuft] = useActionState(aktion ?? keineAktion, null);
  const [werte, setWerte] = useState({ vorname: "", nachname: "", email: "" });
  const [werbung, setWerbung] = useState(false);
  const [alter, setAlter] = useState(false);

  // Bei einem unerwarteten Fehler bleibt das Formular mit den Eingaben stehen.
  if (antwort && antwort.art !== "eingabe_fehler" && antwort.art !== "fehler") {
    return <p role="status">{ANTWORT_TEXT[antwort.art]}</p>;
  }
  const fehler = new Set(antwort?.art === "eingabe_fehler" ? antwort.felder : []);
  const feld = (name: "vorname" | "nachname" | "email") => ({
    name: FELD[name],
    value: werte[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setWerte({ ...werte, [name]: e.target.value }),
    "aria-invalid": fehler.has(name) || undefined,
    "aria-describedby": fehler.has(name) ? `${name}-fehler` : undefined,
  });

  return (
    <form action={aktion ? absenden : undefined} onSubmit={aktion ? undefined : (e) => e.preventDefault()}>
      <input type="hidden" name={FELD.marke} value={formular.marke} />
      {/* Verstecktes Feld gegen Bots [P3]. Menschen sehen und füllen es nicht. */}
      <div hidden>
        <label>
          Webseite
          <input type="text" name={FELD.falle} tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>

      <p>
        <label>
          Vorname <input type="text" required maxLength={100} autoComplete="given-name" {...feld("vorname")} />
        </label>
        {fehler.has("vorname") && <span id="vorname-fehler"> {FELD_TEXT.vorname}</span>}
      </p>
      <p>
        <label>
          Nachname <input type="text" required maxLength={100} autoComplete="family-name" {...feld("nachname")} />
        </label>
        {fehler.has("nachname") && <span id="nachname-fehler"> {FELD_TEXT.nachname}</span>}
      </p>
      <p>
        <label>
          E-Mail-Adresse <input type="email" required maxLength={254} autoComplete="email" {...feld("email")} />
        </label>
        {fehler.has("email") && <span id="email-fehler"> {FELD_TEXT.email}</span>}
      </p>

      <p>
        <label>
          <input
            type="checkbox"
            name={FELD.werbung}
            value={JA}
            required={formular.werbungPflicht}
            checked={werbung}
            onChange={(e) => setWerbung(e.target.checked)}
            aria-describedby={[
              "werbung-hinweis",
              formular.verlosung?.anWerbungGekoppelt ? "werbung-verlosung" : null,
              fehler.has("werbung") ? "werbung-fehler" : null,
            ]
              .filter(Boolean)
              .join(" ")}
            aria-invalid={fehler.has("werbung") || undefined}
          />{" "}
          {formular.texte.werbung}
        </label>
      </p>
      {/* Eigener Zusatz, getrennt vom versionierten Wortlaut (Regel 6). */}
      <p id="werbung-hinweis">
        {formular.werbungPflicht ? "Diese Einwilligung ist nötig für die Teilnahme." : "Diese Einwilligung ist freiwillig."}
        {fehler.has("werbung") && <span id="werbung-fehler"> {FELD_TEXT.werbung}</span>}
      </p>
      {/* Bei Kopplung steht direkt an der Checkbox, dass sie auch die Verlosung auslöst. */}
      {formular.verlosung?.anWerbungGekoppelt && <p id="werbung-verlosung">{verlosungSatz(formular.verlosung)}</p>}

      {formular.mindestalter !== null && (
        <p>
          <label>
            <input
              type="checkbox"
              name={FELD.alter}
              value={JA}
              required
              checked={alter}
              onChange={(e) => setAlter(e.target.checked)}
              aria-describedby={fehler.has("alter") ? "alter-fehler" : undefined}
              aria-invalid={fehler.has("alter") || undefined}
            />{" "}
            Ich bin mindestens {formular.mindestalter} Jahre alt.
          </label>
          {fehler.has("alter") && <span id="alter-fehler"> {FELD_TEXT.alter}</span>}
        </p>
      )}

      {formular.verlosung && formular.texte.verlosung && (
        <details>
          <summary>Teilnahmebedingungen der Verlosung</summary>
          <Text text={formular.texte.verlosung} />
        </details>
      )}

      {antwort?.art === "eingabe_fehler" && <p role="alert">Bitte prüf deine Angaben.</p>}
      {antwort?.art === "fehler" && <p role="alert">{ANTWORT_TEXT.fehler}</p>}
      {/* Ohne Kopplung nimmt jede Anmeldung teil. Das steht direkt am Knopf. */}
      {formular.verlosung && !formular.verlosung.anWerbungGekoppelt && <p>{verlosungSatz(formular.verlosung)}</p>}
      <p>{datenschutzSatz()}</p>
      <details>
        <summary>Datenschutz</summary>
        <Text text={formular.texte.datenschutz} />
      </details>
      <p>
        <button type="submit" disabled={laeuft || !aktion}>
          Mitmachen
        </button>
      </p>
    </form>
  );
}

/** Einwilligungstext in Absätzen, Wortlaut unverändert (Regel 6). */
function Text({ text }: { text: string }) {
  return absaetze(text).map((absatz, i) => <p key={i}>{absatz}</p>);
}
