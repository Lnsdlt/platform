import { Stand } from "@/app/aktion/[kennung]/stand";
import { Teilen } from "@/app/aktion/[kennung]/teilen";
import { teilenSatz, vorlaeufig } from "@/app/aktion/[kennung]/texte";
import type { StandDanach } from "@/lib/aktion/nach-bestaetigung";

/** Neuer Stand nach dem Bestätigen (Plan 4.4). Diese Seite hat kein Formular, lädt also nicht zum Mitmachen ein. */
export function Danach({ danach }: { danach: StandDanach }) {
  return (
    <>
      <h2>So steht es jetzt</h2>
      <Stand stand={danach.stand} verein={danach.kopf.verein} einladen={false} />
      {danach.zaehltNochBis && <p>{vorlaeufig(danach.zaehltNochBis)}</p>}
      {danach.offen && (
        <>
          <p>{teilenSatz(danach.stand)}</p>
          <Teilen kennung={danach.kennung} titel={danach.kopf.titel} />
        </>
      )}
      <p>
        <a href={`/aktion/${danach.kennung}`}>Zur Aktionsseite</a>
      </p>
    </>
  );
}
