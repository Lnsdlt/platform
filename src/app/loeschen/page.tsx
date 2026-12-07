"use client";

import { FragmentLink } from "@/app/_teile/fragment-link";
import { KnopfFormular } from "@/app/_teile/knopf-formular";
import { loeschenAktion, loeschlinkPruefen } from "./aktionen";
import { LOESCH_TEXT } from "./texte";

// Ziel des Lösch-Links: /loeschen#<token> (Plan Bauschritt 5, 5-B). Schlichtes HTML ohne eigene
// Gestaltung [P4]. Der Aufruf des Links löscht nichts, erst der Knopf (POST) [P1].
export default function LoeschenSeite() {
  return (
    <main>
      <h1>Deine Daten löschen</h1>
      <FragmentLink pruefen={loeschlinkPruefen} texte={LOESCH_TEXT}>
        {(token) => (
          <>
            <p>
              Mit dem Knopf löschst du deinen Namen und deine E-Mail-Adresse bei allen Vereinen, bei denen du mit
              dieser Adresse angemeldet bist. Bestätigte Teilnahmen zählen weiter für den Verein, als Zahl ohne Namen
              und Adresse. Nicht bestätigte Anmeldungen werden ganz gelöscht. Das lässt sich nicht rückgängig machen.
            </p>
            <KnopfFormular aktion={() => loeschenAktion(token)} knopf="Meine Daten löschen" texte={LOESCH_TEXT} />
          </>
        )}
      </FragmentLink>
    </main>
  );
}
