import { Bestaetigen } from "./bestaetigen";

// Ziel des Links aus der Bestätigungsmail: /bestaetigen#<token> (Plan Bauschritt 5, 5-B).
// Schlichtes HTML ohne eigene Gestaltung [P4]. Der Aufruf des Links bestätigt noch nichts, erst
// der Knopf (POST) [P1]. So lösen Sicherheitsfilter in Mailprogrammen nichts aus.
export default function BestaetigenSeite() {
  return (
    <main>
      <h1>Teilnahme bestätigen</h1>
      <Bestaetigen />
    </main>
  );
}
