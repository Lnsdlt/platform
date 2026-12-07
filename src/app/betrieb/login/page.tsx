import Link from "next/link";
import { EinloeseFormular } from "@/app/verein/login/formular";
import { einloesenAktion } from "../aktionen";

// Ziel des Links aus der Mail: /betrieb/login#<token>. Die Seite selbst kennt das Token nicht,
// erst der Knopf schickt es per POST. Das Formular ist dasselbe wie im Vereinsbereich.
export default function BetriebLoginSeite() {
  return (
    <main>
      <h1>Anmelden für Betreiber</h1>
      <EinloeseFormular aktion={einloesenAktion} />
      <p>
        <Link href="/betrieb/anmelden">Neuen Link anfordern</Link>
      </p>
    </main>
  );
}
