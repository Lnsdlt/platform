import { connection } from "next/server";
import { Suspense } from "react";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import { protokolliereFehler } from "@/lib/server/fehler";
import { vereinsAbhaengigkeiten } from "@/lib/server/verein-abhaengigkeiten";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { wirksameUmgebung } from "@/lib/umgebung";
import { LOGIN_KENNUNG } from "@/lib/verein/zugang";
import { loginAnfordernAktion } from "../aktionen";
import { LOGIN_TEXT } from "../texte";
import { LoginFormular } from "./formular";

// Login-Link anfordern (Plan 3, Abschnitt 1). Die Marke enthält den Zeitpunkt des Aufrufs,
// deshalb wird die Seite bei jedem Aufruf neu erzeugt. Kein "use cache" im Vereinsbereich.

async function Inhalt() {
  await connection();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let marke: string | null;
  try {
    const d = vereinsAbhaengigkeiten();
    marke = d ? formularMarke(d.schluessel, LOGIN_KENNUNG, new Date()) : null;
  } catch (fehler) {
    protokolliereFehler("verein_anmelden_seite", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (!marke) return <p>Die Datenbank ist noch nicht eingerichtet.</p>;
  return (
    <>
      <p>
        Gib die E-Mail-Adresse ein, mit der du als Ansprechperson deines Vereins eingetragen bist. Wir schicken dir
        einen Link zum Anmelden an diese Adresse.
      </p>
      <LoginFormular marke={marke} aktion={loginAnfordernAktion} />
    </>
  );
}

export default function VereinAnmeldenSeite() {
  return (
    <main>
      <h1>Anmelden für Vereine</h1>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
