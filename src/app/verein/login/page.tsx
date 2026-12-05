import Link from "next/link";
import { einloesenAktion } from "../aktionen";
import { EinloeseFormular } from "./formular";

// Ziel des Links aus der Mail: /verein/login#<token>. Die Seite selbst kennt das Token nicht.
export default function VereinLoginSeite() {
  return (
    <main>
      <h1>Anmelden für Vereine</h1>
      <EinloeseFormular aktion={einloesenAktion} />
      <p>
        <Link href="/verein/anmelden">Neuen Link anfordern</Link>
      </p>
    </main>
  );
}
