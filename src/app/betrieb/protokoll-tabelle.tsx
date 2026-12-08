import type { ProtokollEintrag } from "@/lib/betrieb/zugang";
import { KOPF, TABELLE, ZELLE } from "@/app/_bausteine/tabelle";
import { HANDLUNG_TEXT, zeitpunktGenau } from "./texte";

/** Kennung gekürzt auf 8 Zeichen, die volle im title (BV5). */
function Kennung({ id }: { id: string }) {
  return (
    <span title={id} className="tabular-nums">
      {id.slice(0, 8)}
    </span>
  );
}

/** Einträge des Betriebsprotokolls. Zeigt nur Kennungen, keine Adressen. Sekunden nur hier. */
export function ProtokollTabelle({ eintraege }: { eintraege: ProtokollEintrag[] }) {
  if (eintraege.length === 0) return <p className="m-0 text-[14px] text-grau">Keine Einträge.</p>;
  const betroffen = (e: ProtokollEintrag) =>
    e.objekte.length
      ? e.objekte.map((o, j) => (
          <span key={o}>
            {j > 0 && ", "}
            <Kennung id={o} />
          </span>
        ))
      : "–";
  return (
    <>
      {/* Am Handy als Liste (BV5): Handlung, darunter Zeit, Betreiber und Betroffen. */}
      <ul className="m-0 list-none p-0 lg:hidden">
        {eintraege.map((e, i) => (
          <li key={i} className="flex flex-col gap-0.5 border-t border-linie py-2.5 last:border-b">
            <span className="font-semibold">{HANDLUNG_TEXT[e.handlung] ?? e.handlung}</span>
            <span className="text-[13px] leading-snug text-grau">
              {zeitpunktGenau(e.zeitpunkt)} · Betreiber {e.betreiberId ? <Kennung id={e.betreiberId} /> : "–"} · Betroffen{" "}
              {betroffen(e)}
            </span>
          </li>
        ))}
      </ul>
      <div className="hidden max-w-full lg:block">
        <table className={TABELLE}>
          <thead>
            <tr>
              <th scope="col" className={KOPF}>
                Zeitpunkt
              </th>
              <th scope="col" className={KOPF}>
                Handlung
              </th>
              <th scope="col" className={KOPF}>
                Betreiber
              </th>
              <th scope="col" className={KOPF}>
                Betroffen
              </th>
            </tr>
          </thead>
          <tbody>
            {eintraege.map((e, i) => (
              <tr key={i}>
                <td className={`${ZELLE} whitespace-nowrap`}>{zeitpunktGenau(e.zeitpunkt)}</td>
                <td className={ZELLE}>{HANDLUNG_TEXT[e.handlung] ?? e.handlung}</td>
                <td className={ZELLE}>{e.betreiberId ? <Kennung id={e.betreiberId} /> : "–"}</td>
                <td className={ZELLE}>{betroffen(e)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
