import type { GeldJeTeilnahmeStand } from "@/kampagnentypen/geld-je-teilnahme";
import { standZeilen } from "./texte";

/** Geldzähler eines Vereins. Schlichtes HTML ohne eigene Gestaltung [P4]. */
export function Stand({ stand, verein, offen }: { stand: GeldJeTeilnahmeStand; verein: string; offen: boolean }) {
  const z = standZeilen(stand, verein, offen);
  return (
    <section aria-label="Stand">
      <p>
        <meter min={0} max={stand.obergrenzeCent} value={stand.erreichtCent} aria-label={z.betrag} /> {z.betrag}
      </p>
      <p>{z.teilnahmen}</p>
      {z.steht && <p>{z.steht}</p>}
    </section>
  );
}
