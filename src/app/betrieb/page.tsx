import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { KnopfFormular } from "@/app/_teile/knopf-formular";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { betriebsCookie, betriebsStartseite, type BetriebsStartseite } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { abmeldenAktion } from "./aktionen";
import { ProtokollTabelle, zeitpunkt } from "./protokoll-tabelle";
import { ABMELDE_TEXT, AUS_TEXT, LOGIN_TEXT } from "./texte";

// Startseite des Betreibers (Plan 4a, Abschnitt 1). Sie hängt an der Sitzung mit zweitem Faktor
// und wird bei jedem Aufruf neu erzeugt. Kein "use cache".

async function Inhalt() {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: BetriebsStartseite | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      seite = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      seite = await betriebsStartseite(d, token);
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_startseite", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (seite === "aus") return <p>{AUS_TEXT}</p>;
  if (!seite) {
    return (
      <>
        <p>Du bist nicht angemeldet, oder deine Sitzung ist abgelaufen.</p>
        <p>
          <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
        </p>
      </>
    );
  }
  return (
    <>
      <p>
        Angemeldet als {seite.mail}. Die Sitzung endet am {zeitpunkt(seite.sitzungLaeuftAb)}.
      </p>
      <KnopfFormular aktion={abmeldenAktion} knopf="Abmelden" texte={ABMELDE_TEXT} />
      <p>
        <Link href="/betrieb/aktionen">Aktionen</Link>
      </p>
      <p>
        <Link href="/betrieb/vereine">Vereine</Link>
      </p>
      <h2>Letzte Ereignisse</h2>
      <ProtokollTabelle eintraege={seite.ereignisse} />
      <p>
        <Link href="/betrieb/protokoll">Ganzes Protokoll</Link>
      </p>
      <h2>Betriebseinstellungen</h2>
      <table>
        <tbody>
          {Object.entries(seite.einstellungen).map(([name, wert]) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{wert}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export default function BetriebSeite() {
  return (
    <main>
      <h1>Betrieb</h1>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
