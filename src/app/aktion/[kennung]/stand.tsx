import type { GeldJeTeilnahmeStand } from "@/kampagnentypen/geld-je-teilnahme";
import { standZeilen } from "./texte";

/**
 * Geldzähler eines Vereins. Schlichtes HTML ohne eigene Gestaltung [P4].
 * einladen: Die Seite hat ein Formular, der Hinweis an der Obergrenze lädt zum Mitmachen ein.
 */
export function Stand({ stand, verein, einladen }: { stand: GeldJeTeilnahmeStand; verein: string; einladen: boolean }) {
  const z = standZeilen(stand, verein, einladen);
  return (
    <section aria-label="Stand">
      <p>
        <meter min={0} max={stand.obergrenzeCent} value={stand.erreichtCent} aria-hidden /> {z.betrag}
      </p>
      <p>{z.teilnahmen}</p>
      {z.steht && <p>{z.steht}</p>}
    </section>
  );
}
