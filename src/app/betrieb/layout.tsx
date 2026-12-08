import type { ReactNode } from "react";
import { Suspense } from "react";
import { abmeldenAktion } from "./aktionen";
import { Kontomenue } from "./konto";
import { NavigationOben, NavigationUnten } from "./navigation";
import { rahmenLaden } from "./rahmen-daten";
import { FRISTEN_TEXT, zeitpunkt } from "./texte";

// Rahmen des Betreiberbereichs nach Entwurf BV5 (docs/design.md): schmale dunkle Leiste oben,
// am Handy Navigation als Leiste unten (sticky), Seitengrund creme, Fußzeile mit dem letzten Lauf
// der Fristen. Navigation und Konto nur mit gültiger Sitzung; Anmeldeseiten bleiben ohne.

async function Kopf() {
  const r = await rahmenLaden();
  if (r.art !== "angemeldet") return null;
  const { seite, punkte } = r.daten;
  const sitzungszeile = `Angemeldet als ${seite.mail}. Die Sitzung endet am ${zeitpunkt(seite.sitzungLaeuftAb)}.`;
  return (
    <>
      <div className="flex items-center gap-6">
        <NavigationOben zaehler={punkte.length} />
      </div>
      <div className="ml-auto">
        <Kontomenue sitzungszeile={sitzungszeile} abmelden={abmeldenAktion} />
      </div>
    </>
  );
}

/** Am Handy unten, klebt am unteren Rand und gibt am Ende den Fuß der Seite frei (Impressum). */
async function LeisteUnten() {
  const r = await rahmenLaden();
  if (r.art !== "angemeldet") return null;
  return <NavigationUnten zaehler={r.daten.punkte.length} />;
}

async function Fuss() {
  const r = await rahmenLaden();
  if (r.art !== "angemeldet") return null;
  const lauf = r.daten.seite.letzterFristenlauf;
  return (
    <div className="mx-auto mt-10 w-full max-w-[1280px] px-4 lg:px-6">
      <p className="m-0 border-t border-linie pt-3 text-[13px] text-grau">
        {lauf ? `Letzter Lauf der Fristen: ${zeitpunkt(lauf)}.` : FRISTEN_TEXT.keinLauf}
      </p>
    </div>
  );
}

/**
 * Formulare im Betriebsbereich nach BV5 (v5-field, v5-input): Beschriftung über dem Feld,
 * Felder 44 px hoch, weiß mit schwarzer Unterkante; Kästchen und Radios mit 44 px Klickziel. Gilt für alle Formulare unter /betrieb,
 * damit die Bausteine nicht in jedes Feld einzeln müssen.
 */
const FORMULARE = [
  "[&_form_p]:my-3",
  // Beschriftung über dem Feld, nur bei Text- und Auswahlfeldern; Kästchen und Radios stehen neben ihrem Text.
  "[&_form_label:not(:has(input[type=checkbox],input[type=radio]))]:text-[14px] [&_form_label:not(:has(input[type=checkbox],input[type=radio]))]:font-semibold",
  "[&_form_p>label:not(:has(input[type=checkbox],input[type=radio]))]:flex [&_form_p>label:not(:has(input[type=checkbox],input[type=radio]))]:flex-col [&_form_p>label:not(:has(input[type=checkbox],input[type=radio]))]:gap-1",
  "[&_label:has(input[type=checkbox],input[type=radio])]:inline-flex [&_label:has(input[type=checkbox],input[type=radio])]:min-h-11 [&_label:has(input[type=checkbox],input[type=radio])]:items-center [&_label:has(input[type=checkbox],input[type=radio])]:gap-2 [&_label:has(input[type=checkbox],input[type=radio])]:font-normal [&_fieldset_label]:mr-4",
  "[&_input:not([type=radio],[type=checkbox],[type=hidden])]:h-11 [&_input:not([type=radio],[type=checkbox],[type=hidden])]:w-full [&_input:not([type=radio],[type=checkbox],[type=hidden])]:rounded-t-md [&_input:not([type=radio],[type=checkbox],[type=hidden])]:border-0 [&_input:not([type=radio],[type=checkbox],[type=hidden])]:border-b-2 [&_input:not([type=radio],[type=checkbox],[type=hidden])]:border-schwarz [&_input:not([type=radio],[type=checkbox],[type=hidden])]:bg-weiss [&_input:not([type=radio],[type=checkbox],[type=hidden])]:px-2.5 [&_input:not([type=radio],[type=checkbox],[type=hidden])]:text-[16px] [&_input:not([type=radio],[type=checkbox],[type=hidden])]:font-normal",
  "[&_select]:h-11 [&_select]:w-full [&_select]:rounded-t-md [&_select]:border-0 [&_select]:border-b-2 [&_select]:border-schwarz [&_select]:bg-weiss [&_select]:px-2 [&_select]:text-[16px] [&_select]:font-normal",
  "[&_textarea]:w-full [&_textarea]:rounded-t-md [&_textarea]:border-0 [&_textarea]:border-b-2 [&_textarea]:border-schwarz [&_textarea]:bg-weiss [&_textarea]:p-2.5 [&_textarea]:text-[16px] [&_textarea]:font-normal",
  "[&_fieldset]:my-3 [&_fieldset]:border-0 [&_fieldset]:p-0 [&_legend]:mb-1 [&_legend]:text-[14px] [&_legend]:font-semibold",
  // Knöpfe ohne eigene Gestaltung (Seiten, die noch nicht umgebaut sind) sehen aus wie der Nebenknopf.
  "[&_button:not([class])]:inline-flex [&_button:not([class])]:min-h-11 [&_button:not([class])]:cursor-pointer [&_button:not([class])]:items-center [&_button:not([class])]:rounded-full [&_button:not([class])]:px-4 [&_button:not([class])]:text-[14px] [&_button:not([class])]:font-semibold [&_button:not([class])]:shadow-[inset_0_0_0_1.5px_var(--color-schwarz)]",
  // Tabellen, Überschriften und Absätze ohne eigene Gestaltung (Seiten und Teile, die noch nicht
  // einzeln umgebaut sind, etwa die Berichtsansicht) bekommen die Grundform aus docs/design.md.
  "[&_table:not([class])]:w-full [&_table:not([class])]:border-collapse [&_table:not([class])]:text-[14px] [&_table:not([class])]:tabular-nums",
  "[&_table:not([class])_thead_th]:border-b-[1.5px] [&_table:not([class])_thead_th]:border-schwarz [&_table:not([class])_thead_th]:px-2.5 [&_table:not([class])_thead_th]:py-2 [&_table:not([class])_thead_th]:text-left [&_table:not([class])_thead_th]:align-bottom [&_table:not([class])_thead_th]:text-[12px] [&_table:not([class])_thead_th]:font-semibold [&_table:not([class])_thead_th]:text-grau",
  "[&_table:not([class])_td]:border-b [&_table:not([class])_td]:border-linie [&_table:not([class])_td]:px-2.5 [&_table:not([class])_td]:py-2 [&_table:not([class])_td]:align-middle",
  "[&_table:not([class])_tbody_th]:border-b [&_table:not([class])_tbody_th]:border-linie [&_table:not([class])_tbody_th]:px-2.5 [&_table:not([class])_tbody_th]:py-2 [&_table:not([class])_tbody_th]:text-left [&_table:not([class])_tbody_th]:font-semibold",
  "[&_table:not([class])_tfoot_th]:border-b [&_table:not([class])_tfoot_th]:border-linie [&_table:not([class])_tfoot_th]:px-2.5 [&_table:not([class])_tfoot_th]:py-2 [&_table:not([class])_tfoot_th]:text-left [&_table:not([class])_tfoot_th]:font-semibold [&_table:not([class])_tfoot_td]:border-b [&_table:not([class])_tfoot_td]:border-linie [&_table:not([class])_tfoot_td]:px-2.5 [&_table:not([class])_tfoot_td]:py-2 [&_table:not([class])_tfoot_td]:font-semibold",
  "[&_table:not([class])_caption]:mb-1 [&_table:not([class])_caption]:text-left [&_table:not([class])_caption]:font-semibold",
  "[&_h2:not([class])]:mt-6 [&_h2:not([class])]:mb-2 [&_h2:not([class])]:text-[16px] [&_h2:not([class])]:font-semibold",
  "[&_h3:not([class])]:mt-4 [&_h3:not([class])]:mb-1 [&_h3:not([class])]:text-[15px] [&_h3:not([class])]:font-semibold",
  // :where hält die Spezifität klein, damit die Formularregel oben für Absätze in Formularen gilt.
  "[&_main_:where(p:not([class]))]:my-2 [&_main_:where(p:not([class]))]:text-[14px]",
  "[&_main_a:not([class])]:font-semibold [&_main_a:not([class])]:underline [&_main_a:not([class])]:decoration-[1.5px] [&_main_a:not([class])]:underline-offset-[3px]",
  "[&_input[type=radio]]:size-5 [&_input[type=checkbox]]:size-5 [&_input[type=radio]]:accent-schwarz [&_input[type=checkbox]]:accent-schwarz",
].join(" ");

export default function BetriebLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col bg-grund text-[15px] leading-[1.45] text-schwarz">
      {/* Fokus nicht unter der Leiste unten verstecken (WCAG 2.4.11), und im hellen Kontomenü
          innerhalb der dunklen Leiste wieder ein schwarzer Fokusring. Nur im Betriebsbereich. */}
      <style href="betrieb-scroll" precedence="default">
        {"@media (max-width: 1023.98px) { html { scroll-padding-bottom: 80px; } } .auf-dunkel .auf-hell :focus-visible { outline-color: var(--color-schwarz); }"}
      </style>
      <header className="auf-dunkel bg-schwarz text-creme">
        <div className="mx-auto flex min-h-14 w-full max-w-[1280px] items-center gap-6 px-4 py-1.5 lg:px-6">
          <span className="flex items-center gap-2.5">
            <span aria-hidden="true" className="grid size-[30px] place-items-center rounded-[9px] bg-orange text-schwarz">
              <svg width="20" height="20" viewBox="0 0 20 20">
                <path d="M3 15l7-8 7 8" fill="none" stroke="currentColor" strokeWidth="3" />
              </svg>
            </span>
            <span className="schrift-titel text-[14px] tracking-[-0.01em] text-creme">Hometurf</span>
          </span>
          <Suspense fallback={null}>
            <Kopf />
          </Suspense>
        </div>
      </header>
      <div className={`mx-auto w-full max-w-[1280px] flex-1 px-4 pt-6 lg:px-6 lg:pt-8 ${FORMULARE}`}>{children}</div>
      <Suspense fallback={null}>
        <Fuss />
      </Suspense>
      <Suspense fallback={null}>
        <LeisteUnten />
      </Suspense>
    </div>
  );
}
