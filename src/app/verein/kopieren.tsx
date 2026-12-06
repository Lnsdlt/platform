"use client";

import { useState } from "react";

/** Kopiert die endgültige Fassung eines Textes. Ohne Zwischenablage bleibt der Text zum Markieren stehen. */
export function Kopieren({ text }: { text: string }) {
  const [hinweis, setHinweis] = useState<string | null>(null);
  async function kopieren() {
    try {
      await navigator.clipboard.writeText(text);
      setHinweis("Text kopiert.");
    } catch {
      setHinweis("Kopieren ging nicht. Bitte markiere den Text oben und kopiere ihn selbst.");
    }
  }
  return (
    <p>
      <button type="button" onClick={kopieren}>
        Text kopieren
      </button>
      {hinweis && <span role="status"> {hinweis}</span>}
    </p>
  );
}
