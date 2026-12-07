"use client";

import { useActionState, useEffect, useState } from "react";
import type { Formular } from "@/lib/aktion/aktionsseite";
import type { FormularAntwort } from "@/lib/anmeldung/antwort";
import { FELD, JA } from "@/lib/anmeldung/felder";
import { absaetze, ANTWORT_TEXT, datenschutzSatz, FELD_TEXT, verlosungSatz } from "./texte";

type Aktion = (vorher: FormularAntwort | null, formData: FormData) => Promise<FormularAntwort>;
type Erneuern = () => Promise<string | null>;

/** Abstand, in dem die offene Seite still eine neue Formularmarke holt (5-C). Kürzer als das Höchstalter. */
const MARKE_ERNEUERN_MS = 5 * 60_000;
/**
 * Beim Zurückkehren in einen ruhenden Tab erst nach dieser Zeit: Eine frische Marke lässt die
 * Mindestzeit neu beginnen, und wer zurückkommt, tippt oft sofort. Ist die Marke doch abgelaufen,
 * kommt der Hinweis und die Seite holt eine neue.
 */
const MARKE_RUHE_MS = 30 * 60_000;

/** Platzhalter für die Vorschau: Sie hat keine Aktion, das Formular sendet nie etwas ab. */
async function keineAktion(): Promise<FormularAntwort> {
  throw new Error("Die Vorschau sendet nichts ab.");
}

/**
 * Formular der Aktionsseite. Schlichtes HTML ohne eigene Gestaltung [P4]. Die Werte stehen im
 * Zustand, damit sie nach einem Eingabefehler erhalten bleiben. Die Prüfung macht der Server.
 * Ohne aktion ist es nur Ansicht (Vorschau für den Sponsor): kein Ziel, Knopf gesperrt.
 */
export function AnmeldeFormular({
  formular,
  aktion,
  erneuern,
}: {
  formular: Formular;
  aktion?: Aktion;
  erneuern?: Erneuern;
}) {
  const [antwort, absenden, laeuft] = useActionState(aktion ?? keineAktion, null);
  const marke = useErneuerteMarke(formular.marke, erneuern, antwort);
  const [werte, setWerte] = useState({ vorname: "", nachname: "", email: "" });
  const [werbung, setWerbung] = useState(false);
  const [alter, setAlter] = useState(false);

  // Bei Fehlern und Hinweisen zur Marke bleibt das Formular mit den Eingaben stehen.
  if (antwort?.art === "angenommen" || antwort?.art === "nicht_offen" || antwort?.art === "gesperrt") {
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
      <input type="hidden" name={FELD.marke} value={marke} />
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
      {(antwort?.art === "zu_schnell" || antwort?.art === "abgelaufen") && <p role="alert">{ANTWORT_TEXT[antwort.art]}</p>}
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

/**
 * Formularmarke, still erneuert (Plan Bauschritt 5, 5-C): in festem Abstand, beim Zurückkehren
 * in einen lange ruhenden Tab und nach der Antwort "abgelaufen". Nach "zu_schnell" bleibt sie, damit
 * die Wartezeit nicht neu beginnt. Ohne erneuern (Vorschau) bleibt die Marke der Seite.
 */
function useErneuerteMarke(start: string, erneuern: Erneuern | undefined, antwort: FormularAntwort | null): string {
  const [marke, setMarke] = useState(start);

  // Nach einer abschließenden Antwort ist das Formular weg, dann wird nichts mehr geholt.
  const fertig = antwort?.art === "angenommen" || antwort?.art === "nicht_offen" || antwort?.art === "gesperrt";

  useEffect(() => {
    if (!erneuern || fertig) return;
    let geholt = Date.now();
    let aktiv = true;
    const holen = () => {
      geholt = Date.now();
      erneuern()
        .then((neu) => aktiv && neu && setMarke(neu))
        .catch(() => {});
    };
    const takt = window.setInterval(holen, MARKE_ERNEUERN_MS);
    // Timer ruhen in Tabs im Hintergrund und bei schlafendem Gerät.
    const sichtbar = () => {
      if (document.visibilityState === "visible" && Date.now() - geholt >= MARKE_RUHE_MS) holen();
    };
    document.addEventListener("visibilitychange", sichtbar);
    return () => {
      aktiv = false;
      window.clearInterval(takt);
      document.removeEventListener("visibilitychange", sichtbar);
    };
  }, [erneuern, fertig]);

  useEffect(() => {
    if (!erneuern || antwort?.art !== "abgelaufen") return;
    let aktiv = true;
    erneuern()
      .then((neu) => aktiv && neu && setMarke(neu))
      .catch(() => {});
    return () => {
      aktiv = false;
    };
  }, [erneuern, antwort]);

  return marke;
}
