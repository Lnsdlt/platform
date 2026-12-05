import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ladeAktionsseite, type Aktionsseite } from "@/lib/aktion/aktionsseite";
import { euro } from "@/lib/geld";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { anmeldenAktion } from "./aktionen";
import { AnmeldeFormular } from "./formular";
import { Stand } from "./stand";
import { ANTWORT_TEXT, zeitpunkt } from "./texte";

// Schlichtes HTML ohne eigene Gestaltung [P4]. Der Geldzähler wird bei jedem Aufruf aus den
// Teilnahmen berechnet (Regel 10), nichts davon wird zwischengespeichert.

type Zustand = Aktionsseite | { art: "ohne_datenbank" } | { art: "fehler" };

async function Inhalt({ params }: { params: Promise<{ kennung: string }> }) {
  const { kennung } = await params;
  await connection();
  if (fanVorgaengeGesperrt()) return <p>{ANTWORT_TEXT.gesperrt}</p>;
  let z: Zustand;
  try {
    const d = serverAbhaengigkeiten();
    z = d ? await ladeAktionsseite(d, kennung) : { art: "ohne_datenbank" };
  } catch (fehler) {
    protokolliereFehler("aktionsseite", fehler);
    z = { art: "fehler" };
  }

  switch (z.art) {
    case "unbekannt":
      notFound();
    case "ohne_datenbank":
      return <p>Die Datenbank ist noch nicht eingerichtet.</p>;
    case "fehler":
      return <p>{ANTWORT_TEXT.fehler}</p>;
    case "gesperrt":
      return <p>{ANTWORT_TEXT.gesperrt}</p>;
    case "nicht_offen":
      return <p>Diese Aktion ist noch nicht offen.</p>;
    case "vor_beginn":
      return (
        <>
          <h1>{z.kopf.titel}</h1>
          <p>
            {z.kopf.sponsor} unterstützt {z.kopf.verein}.
          </p>
          <p>Die Aktion beginnt am {zeitpunkt(z.beginn)}.</p>
        </>
      );
    case "laeuft":
      return (
        <>
          <h1>{z.kopf.titel}</h1>
          <p>
            {z.kopf.sponsor} gibt {z.kopf.verein} {euro(z.stand.betragJeTeilnahmeCent)} für jede bestätigte
            Teilnahme. Mach mit bis {zeitpunkt(z.ende)}.
          </p>
          <Stand stand={z.stand} verein={z.kopf.verein} offen />
          <h2>Mitmachen</h2>
          <AnmeldeFormular formular={z.formular} aktion={anmeldenAktion.bind(null, kennung)} />
        </>
      );
    case "beendet":
      return (
        <>
          <h1>{z.kopf.titel}</h1>
          <p>Die Aktion ist beendet. Danke an alle, die mitgemacht haben!</p>
          <h2>Ergebnis</h2>
          <Stand stand={z.stand} verein={z.kopf.verein} offen={false} />
          {z.zaehltNochBis && (
            <p>Das Ergebnis ist vorläufig. Bestätigungen zählen noch bis {zeitpunkt(z.zaehltNochBis)}.</p>
          )}
        </>
      );
  }
}

export default function AktionsSeite({ params }: PageProps<"/aktion/[kennung]">) {
  return (
    <main>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
