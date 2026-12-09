"use client";

import Link from "next/link";
import { createContext, useActionState, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Banner } from "@/app/_bausteine/banner";
import { KNOPF_HAUPT, KNOPF_NEBEN, Marke } from "@/app/_bausteine/knoepfe";

// Bestätigung vor einem Schritt, der sich nicht zurücknehmen lässt (Entwurf BV5: Freischalten,
// Einfrieren). Mit JavaScript öffnet der Hauptknopf einen <dialog> mit showModal(), der Fokus
// steht zuerst auf „Abbrechen“. Ohne JavaScript bleibt ein Formular mit Bestätigungsfeld
// (Pflichtfeld des Browsers). Das Ergebnis erscheint als Banner oben: Erfolg mit role="status",
// alles andere mit role="alert", jeweils mit dem Weg zurück zu „Offen“.

type Aktion<A extends string> = (vorher: A | null, formData: FormData) => Promise<A>;

type Ergebnis = { text: string; erfolg: boolean };
/** Gleich FELD.bestaetigt der Aktionen; die Server Actions prüfen den Wert "ja". */
const FELD_BESTAETIGT = "bestaetigt";
const ErgebnisKontext = createContext<((e: Ergebnis) => void) | null>(null);

function ErgebnisBanner({ e }: { e: Ergebnis }) {
  return (
    <Banner art={e.erfolg ? "erfolg" : "achtung"}>
      {e.text}{" "}
      <Link href="/betrieb" prefetch={false} className="font-semibold underline decoration-[1.5px] underline-offset-[3px]">
        Zu „Offen“
      </Link>
    </Banner>
  );
}

/**
 * Hält das Ergebnis einer Bestätigung oben auf der Seite. Nach dem Freischalten oder Einfrieren
 * baut der Server die Seite neu auf und der Knopf verschwindet; dieser Rahmen bleibt stehen,
 * darum bleibt das Banner sichtbar.
 */
export function MitErgebnis({ children }: { children: ReactNode }) {
  const [ergebnis, setErgebnis] = useState<(Ergebnis & { nr: number }) | null>(null);
  // Eine Erfolgsmeldung bleibt stehen; eine spätere Antwort (etwa ein zweiter Klick gegen den
  // schon erledigten Schritt) überschreibt sie nicht. Jede neue Meldung ist ein neues Banner
  // (key), damit es angesagt wird und den Fokus bekommt, auch nach „Meldung ausblenden“.
  const melde = useCallback(
    (e: Ergebnis) => setErgebnis((alt) => (alt?.erfolg ? alt : { ...e, nr: (alt?.nr ?? 0) + 1 })),
    [],
  );
  return (
    <ErgebnisKontext.Provider value={melde}>
      {ergebnis && <ErgebnisBanner key={ergebnis.nr} e={ergebnis} />}
      {children}
    </ErgebnisKontext.Provider>
  );
}

export function Bestaetigung<A extends string>({
  aktion,
  knopf,
  titel,
  feldText,
  texte,
  felder,
  children,
}: {
  aktion: Aktion<A>;
  /** Text des Hauptknopfs, auch im Dialog. */
  knopf: string;
  /** Überschrift des Dialogs, etwa „Aktion freischalten?“. */
  titel: string;
  /** Text des Bestätigungsfelds ohne JavaScript. */
  feldText: string;
  texte: Record<A, string>;
  /** Versteckte Felder der Handlung. */
  felder: ReactNode;
  /** Inhalt des Dialogs. */
  children: ReactNode;
}) {
  const melde = useContext(ErgebnisKontext);
  // Die Hülle meldet das Ergebnis an MitErgebnis, bevor der Server die Seite neu aufbaut und
  // diese Komponente verschwindet. Ohne JavaScript gibt es im Betriebsbereich ohnehin keinen
  // Inhalt (Suspense-Streaming), das Bestätigungsfeld ist nur ein Rückfall.
  const [antwort, absenden, laeuft] = useActionState<A | null, FormData>(async (vorher, daten) => {
    const r = await aktion(vorher, daten);
    melde?.({ text: texte[r], erfolg: r === "erledigt" });
    return r;
  }, null);
  const formular = useRef<HTMLFormElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const feld = useRef<HTMLInputElement>(null);
  const ohneScript = useRef<HTMLDivElement>(null);
  const mitScript = useRef<HTMLButtonElement>(null);
  const titelId = useId();
  const textId = useId();

  // Mit JavaScript: Bestätigungsfeld ausblenden, Dialog-Knopf zeigen.
  useEffect(() => {
    if (ohneScript.current) ohneScript.current.hidden = true;
    if (mitScript.current) mitScript.current.hidden = false;
  }, []);

  const erledigt = antwort === "erledigt";
  return (
    <div className="flex flex-col gap-3">
      {/* Nur ohne MitErgebnis darüber. */}
      {antwort && !melde && <ErgebnisBanner e={{ text: texte[antwort], erfolg: erledigt }} />}
      {!erledigt && (
        <form ref={formular} action={absenden}>
          {felder}
          <div ref={ohneScript} className="flex flex-col items-start gap-2">
            <label>
              <input ref={feld} type="checkbox" name={FELD_BESTAETIGT} value="ja" required /> {feldText}
            </label>
            <button type="submit" disabled={laeuft} className={KNOPF_HAUPT}>
              <span>{knopf}</span>
              <Marke />
            </button>
          </div>
          <button ref={mitScript} type="button" hidden disabled={laeuft} onClick={() => dialog.current?.showModal()} className={`${KNOPF_HAUPT} [&[hidden]]:hidden`}>
            <span>{knopf}</span>
            <Marke />
          </button>
          <dialog
            ref={dialog}
            aria-labelledby={titelId}
            aria-describedby={textId}
            // Ein Link im Dialog (etwa „Erst prüfen“) führt auf dieselbe Seite: Dialog vorher schließen.
            onClickCapture={(e) => {
              if ((e.target as HTMLElement).closest("a")) dialog.current?.close();
            }}
            className="m-auto w-[min(520px,calc(100vw-32px))] rounded-[18px] border-0 bg-grund p-6 text-schwarz backdrop:bg-schwarz/60"
          >
            <div className="flex flex-col gap-4">
              <h2 id={titelId} className="m-0 text-[18px] leading-snug font-semibold">
                {titel}
              </h2>
              <div id={textId} className="flex flex-col gap-2 text-[15px] leading-snug [&_p]:my-0">
                {children}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" autoFocus onClick={() => dialog.current?.close()} className={KNOPF_NEBEN}>
                  Abbrechen
                </button>
                <button
                  type="button"
                  className={KNOPF_HAUPT}
                  onClick={() => {
                    if (feld.current) feld.current.checked = true;
                    dialog.current?.close();
                    formular.current?.requestSubmit();
                  }}
                >
                  <span>{knopf}</span>
                  <Marke />
                </button>
              </div>
            </div>
          </dialog>
        </form>
      )}
    </div>
  );
}
