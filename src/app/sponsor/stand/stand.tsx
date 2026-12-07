"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { StandSeitenAntwort } from "./aktionen";
import { BerichtAnsicht, berichtZeit } from "./bericht";
import { FELD, STAND_FEHLER_TEXT } from "./texte";

// Zwischenstand und Abschlussbericht für den Sponsor (Plan 4b, Abschnitt 10). Das Token steht im
// Fragment des Links, also in keinem Zugriffsprotokoll. Es wird einmal gelesen, aus der
// Adresszeile entfernt und nur per POST übertragen, wie bei der Freigabeseite.

let gemerkt = "";

function lies(): string {
  const fragment = window.location.hash.slice(1);
  if (fragment) gemerkt = fragment;
  return gemerkt;
}

function nieAendern(): () => void {
  return () => {};
}

export function Stand({ laden }: { laden: (f: FormData) => Promise<StandSeitenAntwort> }) {
  // Auf dem Server gibt es kein Fragment: null heißt "noch nicht gelesen".
  const token = useSyncExternalStore<string | null>(nieAendern, lies, () => null);
  const [antwort, setAntwort] = useState<StandSeitenAntwort | null>(null);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let aktiv = true;
    const f = new FormData();
    f.set(FELD.token, token);
    laden(f)
      .then((a) => aktiv && setAntwort(a))
      .catch(() => aktiv && setAntwort({ art: "fehler" }));
    return () => {
      aktiv = false;
    };
  }, [token, laden]);

  if (token === null) return <p>Einen Moment …</p>;
  if (token === "") return <p>Dieser Link ist unvollständig. Bitte öffne den Link von Hometurf.</p>;
  if (antwort === null) return <p>Der Bericht wird geladen …</p>;
  if (antwort.art !== "bericht") return <p role="alert">{STAND_FEHLER_TEXT[antwort.art]}</p>;
  return (
    <>
      <BerichtAnsicht b={antwort.bericht} />
      <p>
        {antwort.gueltigBis
          ? `Dieser Link gilt bis ${berichtZeit(antwort.gueltigBis)}.`
          : "Nach dem Stichtag zeigt dieser Link den Abschlussbericht."}{" "}
        Zum Aufbewahren die Seite drucken oder als PDF speichern.
      </p>
    </>
  );
}
