"use client";

import Link from "next/link";
import { createContext, useActionState, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Banner } from "@/app/_bausteine/banner";
import { KNOPF_HAUPT, KNOPF_NEBEN, Marke } from "@/app/_bausteine/knoepfe";

// Bestätigung vor einem Schritt, der sich nicht zurücknehmen lässt (Entwurf BV5: Freischalten,
// Einfrieren). Mit JavaScript öffnet der Hauptknopf einen <dialog> mit showModal(), der Fokus
// steht zuerst auf „Abbrechen“. Ohne JavaScript bleibt ein Formular mit Bestätigungsfeld
// (Pflichtfeld des Browsers). Das Ergebnis erscheint als Banner oben: Erfolg mit role="status",
// alles andere mit role="alert", jeweils mit dem Weg zurück zu „Offen“.

type Aktion<A extends string> = (vorher: A | null, formData: FormData) => Promise<A>;

type Ergebnis = { text: string; erfolg: boolean };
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
  const [ergebnis, setErgebnis] = useState<Ergebnis | null>(null);
  return (
    <ErgebnisKontext.Provider value={setErgebnis}>
      {ergebnis && <ErgebnisBanner e={ergebnis} />}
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

  // Mit JavaScript: Bestätigungsfeld ausblenden, Dialog-Knopf zeigen.
  useEffect(() => {
    if (ohneScript.current) ohneScript.current.hidden = true;
    if (mitScript.current) mitScript.current.hidden = false;
  }, []);

  const erledigt = antwort === "erledigt";
  return (
    <div className="flex flex-col gap-3">
      {antwort && !melde && <ErgebnisBanner e={{ text: texte[antwort], erfolg: erledigt }} />}
      {!erledigt && (
        <form ref={formular} action={absenden}>
          {felder}
          <div ref={ohneScript} className="flex flex-col items-start gap-2">
            <label>
              <input ref={feld} type="checkbox" name="bestaetigt" value="ja" required /> {feldText}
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
            className="m-auto w-[min(520px,calc(100vw-32px))] rounded-[18px] border-0 bg-grund p-6 text-schwarz backdrop:bg-schwarz/60"
          >
            <div className="flex flex-col gap-4">
              <h2 id={titelId} className="m-0 text-[18px] leading-snug font-semibold">
                {titel}
              </h2>
              <div className="flex flex-col gap-2 text-[15px] leading-snug [&_p]:my-0">{children}</div>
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
