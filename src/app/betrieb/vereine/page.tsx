import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { vereineLesen, type VereinInListe } from "@/lib/betrieb/vereine";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { AUS_TEXT, LOGIN_TEXT } from "../texte";
import { vereinAnlegenAktion } from "./aktionen";
import { PersonFelder, VereinFelder } from "./felder";
import { Formular } from "./formular";
import { ANGELEGT } from "./texte";

// Liste bekannter Vereine (Plan 4a, Abschnitte 3 und 8): ohne Name und Mail der Ansprechperson.
// Hängt an der Sitzung, kein "use cache". Links auf die Seite eines Vereins laden nicht vorab,
// weil diese Seite beim Aufruf den Eintrag „angezeigt“ schreibt.

function janein(wert: boolean): string {
  return wert ? "ja" : "nein";
}

async function Inhalt() {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let liste: VereinInListe[] | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      liste = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      liste = await vereineLesen(d, token);
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_vereine", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (liste === "aus") return <p>{AUS_TEXT}</p>;
  if (!liste) {
    return (
      <p>
        Du bist nicht angemeldet. <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
      </p>
    );
  }
  return (
    <>
      {liste.length === 0 ? (
        <p>Noch keine Vereine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Kurzname</th>
              <th>Ansprechperson</th>
              <th>Wappen</th>
              <th>Farbe</th>
              <th>Aktionen</th>
            </tr>
          </thead>
          <tbody>
            {liste.map((v) => (
              <tr key={v.id}>
                <td>
                  <Link href={`/betrieb/vereine/${v.id}`} prefetch={false}>
                    {v.name}
                  </Link>
                </td>
                <td>{v.kurzname}</td>
                <td>{janein(v.ansprechperson)}</td>
                <td>{janein(v.wappen)}</td>
                <td>{janein(v.farbe)}</td>
                <td>{v.aktionen}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h2>Verein anlegen</h2>
      <Formular aktion={vereinAnlegenAktion} knopf="Verein anlegen" texte={ANGELEGT}>
        <VereinFelder />
        <h3>Ansprechperson</h3>
        <PersonFelder />
      </Formular>
    </>
  );
}

export default function BetriebVereineSeite() {
  return (
    <main>
      <h1>Vereine</h1>
      <p>
        <Link href="/betrieb">Zurück zum Betrieb</Link>
      </p>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
