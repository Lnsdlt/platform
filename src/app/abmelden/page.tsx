"use client";

import { FragmentLink } from "@/app/_teile/fragment-link";
import { KnopfFormular } from "@/app/_teile/knopf-formular";
import { abmeldenAktion, abmeldelinkPruefen } from "./aktionen";
import { ABMELDE_TEXT } from "./texte";

// Ziel des Abmelde-Links: /abmelden#<token> (Plan Bauschritt 5, 5-B). Schlichtes HTML ohne eigene
// Gestaltung [P4]. Der Aufruf des Links ändert nichts, erst der Knopf (POST) [P1].
export default function AbmeldenSeite() {
  return (
    <main>
      <h1>Keine Mails mehr</h1>
      <FragmentLink pruefen={abmeldelinkPruefen} texte={ABMELDE_TEXT}>
        {(token) => (
          <>
            <p>
              Mit dem Knopf widerrufst du deine Einwilligung in Werbung von diesem Verein. Deine Teilnahme an der
              Aktion zählt weiter.
            </p>
            <KnopfFormular aktion={() => abmeldenAktion(token)} knopf="Keine Werbung mehr" texte={ABMELDE_TEXT} />
          </>
        )}
      </FragmentLink>
    </main>
  );
}
