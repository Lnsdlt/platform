"use client";

import { useActionState, useState } from "react";
import type { Formular } from "@/lib/aktion/aktionsseite";
import type { FormularAntwort } from "@/lib/anmeldung/antwort";
import { ANTWORT_TEXT, FELD_TEXT } from "./texte";

type Aktion = (vorher: FormularAntwort | null, formData: FormData) => Promise<FormularAntwort>;

/**
 * Formular der Aktionsseite. Schlichtes HTML ohne eigene Gestaltung [P4]. Die Werte stehen im
 * Zustand, damit sie nach einem Eingabefehler erhalten bleiben. Die Prüfung macht der Server.
 */
export function AnmeldeFormular({ formular, aktion }: { formular: Formular; aktion: Aktion }) {
  const [antwort, absenden, laeuft] = useActionState(aktion, null);
  const [werte, setWerte] = useState({ vorname: "", nachname: "", email: "" });
  const [werbung, setWerbung] = useState(false);
  const [alter, setAlter] = useState(false);

  if (antwort && antwort.art !== "eingabe_fehler") {
    return <p role="status">{ANTWORT_TEXT[antwort.art]}</p>;
  }
  const fehler = new Set(antwort?.felder ?? []);
  const feld = (name: "vorname" | "nachname" | "email") => ({
    name,
    value: werte[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setWerte({ ...werte, [name]: e.target.value }),
    "aria-invalid": fehler.has(name) || undefined,
    "aria-describedby": fehler.has(name) ? `${name}-fehler` : undefined,
  });

  return (
    <form action={absenden}>
      <input type="hidden" name="marke" value={formular.marke} />
      {/* Verstecktes Feld gegen Bots [P3]. Menschen sehen und füllen es nicht. */}
      <div hidden>
        <label>
          Webseite
          <input type="text" name="webseite" tabIndex={-1} autoComplete="off" defaultValue="" />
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
            name="werbung"
            value="ja"
            required={formular.werbungPflicht}
            checked={werbung}
            onChange={(e) => setWerbung(e.target.checked)}
          />{" "}
          {formular.texte.werbung}
          {formular.werbungPflicht ? " (nötig für die Teilnahme)" : " (freiwillig)"}
        </label>
        {fehler.has("werbung") && <span> {FELD_TEXT.werbung}</span>}
      </p>

      {formular.mindestalter !== null && (
        <p>
          <label>
            <input
              type="checkbox"
              name="alter"
              value="ja"
              required
              checked={alter}
              onChange={(e) => setAlter(e.target.checked)}
            />{" "}
            Ich bin mindestens {formular.mindestalter} Jahre alt.
          </label>
          {fehler.has("alter") && <span> {FELD_TEXT.alter}</span>}
        </p>
      )}

      {formular.verlosung && formular.texte.verlosung && (
        <details>
          <summary>
            Verlosung:{" "}
            {formular.verlosung.anWerbungGekoppelt
              ? "Teilnahme nur mit Einwilligung in Werbung"
              : "Teilnahmebedingungen"}
          </summary>
          <p>{formular.texte.verlosung}</p>
        </details>
      )}

      <details>
        <summary>Datenschutz</summary>
        <p>{formular.texte.datenschutz}</p>
      </details>

      {antwort?.art === "eingabe_fehler" && <p role="alert">Bitte prüf deine Angaben.</p>}
      <p>
        <button type="submit" disabled={laeuft}>
          Mitmachen
        </button>
      </p>
    </form>
  );
}
