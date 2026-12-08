"use client";

import { useState } from "react";
import { KNOPF_NEBEN } from "@/app/_bausteine/knoepfe";
import { FELD } from "./texte";

// Auskunft herunterladen (Plan 4a, Abschnitt 3): per POST über fetch, nicht als Formular. Unter
// Referrer-Policy no-referrer schickt der Browser bei einem Formular-POST "Origin: null", und die
// Herkunftsprüfung lehnt ab. fetch sendet die echte Herkunft. Die Datei entsteht im Browser.

const FEHLER = "Das hat gerade nicht geklappt. Bitte versuch es später noch einmal.";

/** `feld` und `art` unterscheiden Ansprechperson und Freigabe-Anfrage (Abschnitte 3 und 5). */
export function AuskunftKnopf({
  id,
  feld = FELD.ansprechperson,
  art = "ansprechperson",
  zusatz,
}: {
  id: string;
  feld?: string;
  art?: string;
  /** Kontext für Bildschirmleser, wenn mehrere gleichlautende Knöpfe auf der Seite stehen. */
  zusatz?: string;
}) {
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  async function laden() {
    setLaeuft(true);
    setFehler(null);
    try {
      const body = new FormData();
      body.set(feld, id);
      const antwort = await fetch("/betrieb/auskunft", { method: "POST", body, cache: "no-store" });
      if (!antwort.ok) {
        // Nur die eigenen Texte der Route zeigen, nie eine Fehlerseite als Text.
        const eigen = antwort.headers.get("content-type")?.startsWith("text/plain");
        setFehler(eigen ? await antwort.text() : FEHLER);
        return;
      }
      const url = URL.createObjectURL(await antwort.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `auskunft-${art}-${id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setFehler(FEHLER);
    } finally {
      setLaeuft(false);
    }
  }

  return (
    <>
      <button type="button" onClick={laden} disabled={laeuft} className={KNOPF_NEBEN}>
        Auskunft herunterladen
        {zusatz && <span className="sr-only">{` für ${zusatz}`}</span>}
      </button>
      {fehler && (
        <span role="alert" className="text-[13px] text-fehler">
          {fehler}
        </span>
      )}
    </>
  );
}
