"use client";

import { FragmentLink } from "@/app/_teile/fragment-link";
import { bestaetigenAktion, bestaetigungslinkPruefen } from "./aktionen";
import { BestaetigenFormular } from "./formular";
import { ERGEBNIS_TEXT } from "./texte";

// Ziel des Links aus der Bestätigungsmail: /bestaetigen#<token> (Plan Bauschritt 5, 5-B).
// Schlichtes HTML ohne eigene Gestaltung [P4]. Der Aufruf des Links bestätigt noch nichts, erst
// der Knopf (POST) [P1]. So lösen Sicherheitsfilter in Mailprogrammen nichts aus.
export default function BestaetigenSeite() {
  return (
    <main>
      <h1>Teilnahme bestätigen</h1>
      <FragmentLink pruefen={bestaetigungslinkPruefen} texte={ERGEBNIS_TEXT}>
        {(token) => <BestaetigenFormular aktion={() => bestaetigenAktion(token)} />}
      </FragmentLink>
    </main>
  );
}
