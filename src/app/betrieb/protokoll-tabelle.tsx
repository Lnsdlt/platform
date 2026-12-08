import type { ProtokollEintrag } from "@/lib/betrieb/zugang";
import { HANDLUNG_TEXT, zeitpunktGenau } from "./texte";

/** Einträge des Betriebsprotokolls als schlichte Tabelle. Zeigt nur Ids, keine Adressen. */
export function ProtokollTabelle({ eintraege }: { eintraege: ProtokollEintrag[] }) {
  if (eintraege.length === 0) return <p>Keine Einträge.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Zeitpunkt</th>
          <th>Handlung</th>
          <th>Betreiber</th>
          <th>Betroffen</th>
        </tr>
      </thead>
      <tbody>
        {eintraege.map((e, i) => (
          <tr key={i}>
            <td>{zeitpunktGenau(e.zeitpunkt)}</td>
            <td>{HANDLUNG_TEXT[e.handlung] ?? e.handlung}</td>
            <td>{e.betreiberId ?? "–"}</td>
            <td>{e.objekte.length ? e.objekte.join(", ") : "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
