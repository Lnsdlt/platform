"use client";

import { useEffect } from "react";

/**
 * Nach dem richtigen Code: volle Navigation nach /betrieb statt Wechsel im Client. Sonst behielte
 * Next.js die Code-Seite samt Geheimnis der Einrichtung versteckt im DOM und im Verlauf.
 */
export function Weiter() {
  useEffect(() => {
    window.location.replace("/betrieb");
  }, []);
  return (
    <p role="status">
      Angemeldet. <a href="/betrieb">Weiter zum Betrieb</a>
    </p>
  );
}
