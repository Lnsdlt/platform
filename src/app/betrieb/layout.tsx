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
      <div className="mx-auto w-full max-w-[1280px] flex-1 px-4 pt-6 lg:px-6 lg:pt-8">{children}</div>
      <Suspense fallback={null}>
        <Fuss />
      </Suspense>
      <Suspense fallback={null}>
        <LeisteUnten />
      </Suspense>
    </div>
  );
}
