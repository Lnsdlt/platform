import { connection } from "next/server";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { LOGIN_KENNUNG } from "@/lib/betrieb/zugang";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { loginAnfordernAktion } from "../aktionen";
import { AUS_TEXT, LOGIN_TEXT } from "../texte";
import { Seitentitel } from "@/app/_bausteine/kennzeichen";
import { LoginFormular } from "./formular";

// Login-Link für Betreiber anfordern (Plan 4a, Abschnitt 1). Die Marke enthält den Zeitpunkt
// des Aufrufs, deshalb wird die Seite bei jedem Aufruf neu erzeugt. Kein "use cache".

async function Inhalt() {
  await connection();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let marke: string | null;
  try {
    const d = betriebsAbhaengigkeiten();
    marke = d ? formularMarke(d.schluessel, LOGIN_KENNUNG, new Date()) : null;
  } catch (fehler) {
    protokolliereFehler("betrieb_anmelden_seite", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (!marke) return <p>{AUS_TEXT}</p>;
  return (
    <>
      <p className="m-0 text-[14px]">Gib deine E-Mail-Adresse als Betreiber ein. Wir schicken dir einen Link zum Anmelden.</p>
      <LoginFormular marke={marke} aktion={loginAnfordernAktion} />
    </>
  );
}

export default function BetriebAnmeldenSeite() {
  return (
    <main className="flex w-full max-w-[440px] min-w-0 flex-col gap-5">
      <Seitentitel>Anmelden für Betreiber</Seitentitel>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
