import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { KnopfFormular } from "@/app/_teile/knopf-formular";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { protokolliereFehler } from "@/lib/server/fehler";
import { vereinsAbhaengigkeiten } from "@/lib/server/verein-abhaengigkeiten";
import { wirksameUmgebung } from "@/lib/umgebung";
import { sitzungsCookie, vereinsBereich, type VereinsBereich } from "@/lib/verein/zugang";
import { abmeldenAktion } from "./aktionen";
import { ABMELDE_TEXT, LOGIN_TEXT } from "./texte";

// Bereich des Vereins (Plan 3, Abschnitte 7 und 8). Er hängt an der Sitzung und wird bei jedem
// Aufruf neu erzeugt. Kein "use cache", damit sich Vereine nie im Zwischenspeicher vermischen.

function zeitpunkt(datum: Date): string {
  return datum.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "long", timeStyle: "short" });
}

function Bereich({ b }: { b: VereinsBereich }) {
  return (
    <>
      <h1>{b.verein}</h1>
      <p>
        Angemeldet als {b.ansprechperson.vorname} {b.ansprechperson.nachname} ({b.ansprechperson.email}). Die Sitzung
        endet am {zeitpunkt(b.sitzungLaeuftAb)}.
      </p>
      <KnopfFormular aktion={abmeldenAktion} knopf="Abmelden" texte={ABMELDE_TEXT} />
      {b.datenschutzhinweis && (
        <section>
          <h2>Datenschutzhinweis (Version {b.datenschutzhinweis.version})</h2>
          {b.datenschutzhinweis.text.split(/\n\s*\n/).map((absatz, i) => (
            <p key={i}>{absatz}</p>
          ))}
        </section>
      )}
    </>
  );
}

async function Inhalt() {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let bereich: VereinsBereich | null | "ohne_datenbank";
  try {
    const d = vereinsAbhaengigkeiten();
    bereich = d ? await vereinsBereich(d, speicher.get(sitzungsCookie(d.umgebung).name)?.value) : "ohne_datenbank";
  } catch (fehler) {
    protokolliereFehler("verein_bereich", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (bereich === "ohne_datenbank") return <p>Die Datenbank ist noch nicht eingerichtet.</p>;
  if (!bereich) {
    return (
      <>
        <h1>Bereich für Vereine</h1>
        <p>Du bist nicht angemeldet, oder deine Sitzung ist abgelaufen.</p>
        <p>
          <Link href="/verein/anmelden">Link zum Anmelden anfordern</Link>
        </p>
      </>
    );
  }
  return <Bereich b={bereich} />;
}

export default function VereinSeite() {
  return (
    <main>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
