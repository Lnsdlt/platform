"use client";

import { useState } from "react";

/** Teilen-Knopf für die Aktionsseite (Plan 4.4). Teilt nur den Link der Seite, keine Daten. */
export function Teilen({ kennung, titel }: { kennung: string; titel: string }) {
  const [hinweis, setHinweis] = useState<string | null>(null);

  async function teilen() {
    const url = new URL(`/aktion/${kennung}`, window.location.origin).toString();
    try {
      if (navigator.share) {
        await navigator.share({ title: titel, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setHinweis("Link kopiert.");
    } catch (fehler) {
      // Abbruch des Teilen-Dialogs durch die Person: nichts zu tun.
      if (fehler instanceof DOMException && fehler.name === "AbortError") return;
      // Kein Teilen und kein Zugriff auf die Zwischenablage: Link zum Abschreiben.
      setHinweis(url);
    }
  }

  return (
    <p>
      <button type="button" onClick={teilen}>
        Aktion teilen
      </button>
      {hinweis && <span role="status"> {hinweis}</span>}
    </p>
  );
}
