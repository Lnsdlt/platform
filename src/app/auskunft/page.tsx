import { connection } from "next/server";
import { Suspense } from "react";
import { AUSKUNFT_KENNUNG } from "@/lib/fan/auskunft";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { auskunftAktion } from "./aktionen";
import { AuskunftsFormular } from "./formular";
import { AUSKUNFT_TEXT } from "./texte";

// Schlichtes HTML ohne eigene Gestaltung [P4]. Die Marke enthält den Zeitpunkt des Aufrufs,
// deshalb wird die Seite bei jedem Aufruf neu erzeugt [P3].

async function Inhalt() {
  await connection();
  if (fanVorgaengeGesperrt()) return <p>{AUSKUNFT_TEXT.gesperrt}</p>;
  let marke: string | null;
  try {
    const d = serverAbhaengigkeiten();
    marke = d ? formularMarke(d.schluessel, AUSKUNFT_KENNUNG, new Date()) : null;
  } catch (fehler) {
    protokolliereFehler("auskunftsseite", fehler);
    return <p>{AUSKUNFT_TEXT.fehler}</p>;
  }
  if (!marke) return <p>Die Datenbank ist noch nicht eingerichtet.</p>;
  return (
    <>
      <p>
        Gib deine E-Mail-Adresse ein. Wenn zu genau dieser Adresse Daten gespeichert sind, schicken wir sie dir per
        Mail an diese Adresse, von allen Vereinen.
      </p>
      <AuskunftsFormular marke={marke} aktion={auskunftAktion} />
    </>
  );
}

export default function AuskunftSeite() {
  return (
    <main>
      <h1>Auskunft über deine Daten</h1>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
