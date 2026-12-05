"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { WAPPEN_FELD } from "@/lib/verein/wappen-felder";
import { RECHTE_TEXT, WAPPEN_TEXT, type WappenAntwort } from "./texte";

/**
 * Upload des Wappens an den Route Handler /verein/wappen (Plan 3, Abschnitt 4). Schlichtes HTML
 * ohne eigene Gestaltung [P4]. Nach dem Speichern wird die Seite neu geladen.
 */
export function WappenFormular() {
  const router = useRouter();
  const [antwort, setAntwort] = useState<WappenAntwort | null>(null);
  const [laeuft, setLaeuft] = useState(false);

  async function absenden(ereignis: FormEvent<HTMLFormElement>) {
    ereignis.preventDefault();
    setLaeuft(true);
    let art: WappenAntwort = "fehler";
    try {
      const r = await fetch("/verein/wappen", { method: "POST", body: new FormData(ereignis.currentTarget) });
      const daten = (await r.json().catch(() => null)) as { art?: unknown } | null;
      if (typeof daten?.art === "string" && daten.art in WAPPEN_TEXT) art = daten.art as WappenAntwort;
    } catch {
      art = "fehler";
    }
    setAntwort(art);
    setLaeuft(false);
    if (art === "gespeichert") router.refresh();
  }

  return (
    <form onSubmit={absenden} encType="multipart/form-data">
      {antwort && <p role={antwort === "gespeichert" ? "status" : "alert"}>{WAPPEN_TEXT[antwort]}</p>}
      <p>
        <label>
          Wappen (PNG oder JPEG, höchstens 2 MB){" "}
          <input type="file" name={WAPPEN_FELD.datei} accept="image/png,image/jpeg" required />
        </label>
      </p>
      <p>
        <label>
          <input type="checkbox" name={WAPPEN_FELD.rechte} value="ja" required /> {RECHTE_TEXT}
        </label>
      </p>
      <button type="submit" disabled={laeuft}>
        Wappen hochladen
      </button>
    </form>
  );
}
