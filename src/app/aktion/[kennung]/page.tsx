import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ladeAktionsseite, type Aktionsseite } from "@/lib/aktion/aktionsseite";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { anmeldenAktion, markeErneuernAktion } from "./aktionen";
import { Laeuft } from "./ansicht";
import { Stand } from "./stand";
import { abgerechnet, abschluss, ANTWORT_TEXT, vorlaeufig, zeitpunkt, ZURUECKGEZOGEN_TEXT } from "./texte";

// Schlichtes HTML ohne eigene Gestaltung [P4]. Der Geldzähler wird bei jedem Aufruf aus den
// Teilnahmen berechnet (Regel 10), nichts davon wird zwischengespeichert.

type Zustand = Aktionsseite | { art: "ohne_datenbank" } | { art: "fehler" };

async function Inhalt({ params }: { params: Promise<{ kennung: string }> }) {
  const { kennung } = await params;
  await connection();
  if (fanVorgaengeGesperrt()) return <Hinweis text={ANTWORT_TEXT.gesperrt} />;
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
      return <Hinweis text="Die Datenbank ist noch nicht eingerichtet." />;
    case "fehler":
      return <Hinweis text={ANTWORT_TEXT.fehler} />;
    case "gesperrt":
      return <Hinweis text={ANTWORT_TEXT.gesperrt} />;
    case "nicht_offen":
      return <Hinweis text="Diese Aktion ist noch nicht offen." />;
    case "zurueckgezogen":
      return <Hinweis text={ZURUECKGEZOGEN_TEXT} />;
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
        <Laeuft
          seite={z}
          aktion={anmeldenAktion.bind(null, kennung)}
          erneuern={markeErneuernAktion.bind(null, kennung)}
        />
      );
    case "beendet":
      return (
        <>
          <h1>{z.kopf.titel}</h1>
          <p>{abschluss(z.kopf)}</p>
          <h2>Ergebnis</h2>
          <Stand stand={z.stand} verein={z.kopf.verein} einladen={false} />
          {z.zaehltNochBis && <p>{vorlaeufig(z.zaehltNochBis)}</p>}
        </>
      );
    case "abgerechnet":
      return (
        <>
          <h1>{z.kopf.titel}</h1>
          <p>{abschluss(z.kopf)}</p>
          <h2>Ergebnis</h2>
          <p>{abgerechnet(z.kopf, z.betragCent)}</p>
        </>
      );
  }
}

/** Zustand ohne Aktion: Überschrift und ein Satz. */
function Hinweis({ text }: { text: string }) {
  return (
    <>
      <h1>Aktion</h1>
      <p>{text}</p>
    </>
  );
}

export default function AktionsSeite({ params }: PageProps<"/aktion/[kennung]">) {
  return (
    <main>
      {/* Ohne JavaScript bleibt der Ladehinweis stehen, weil die Seite gestreamt wird (5-C). */}
      <noscript>
        <p>Diese Seite braucht JavaScript. Bitte schalte es ein und lade die Seite neu.</p>
      </noscript>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
