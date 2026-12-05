import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { KnopfFormular } from "@/app/_teile/knopf-formular";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { protokolliereFehler } from "@/lib/server/fehler";
import { vereinsAbhaengigkeiten } from "@/lib/server/verein-abhaengigkeiten";
import { wirksameUmgebung } from "@/lib/umgebung";
import type { AnsprechpersonAuskunft } from "@/lib/verein/ansprechperson";
import { sitzungsCookie, vereinsAuskunft, vereinsBereich, type VereinsBereich } from "@/lib/verein/zugang";
import { abmeldenAktion } from "./aktionen";
import { ABMELDE_TEXT, LOGIN_TEXT } from "./texte";

// Bereich des Vereins (Plan 3, Abschnitte 7 und 8). Er hängt an der Sitzung und wird bei jedem
// Aufruf neu erzeugt. Kein "use cache", damit sich Vereine nie im Zwischenspeicher vermischen.

function zeitpunkt(datum: Date): string {
  return datum.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "long", timeStyle: "short" });
}

function zeit(wert: string | null): string {
  return wert ? zeitpunkt(new Date(wert)) : "–";
}

/** Auskunft über die eigenen Daten (Plan 3, Abschnitt 8, H5). Schlichte Tabellen ohne Gestaltung. */
function Auskunft({ a }: { a: AnsprechpersonAuskunft }) {
  return (
    <section>
      <h2>Was zu dir gespeichert ist</h2>
      <p>
        {a.person.vorname} {a.person.nachname}, {a.person.email}, Ansprechperson von {a.person.verein} seit{" "}
        {zeit(a.person.erstellt_am)}.
      </p>
      <h3>Links zum Anmelden</h3>
      {a.links.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Art</th>
              <th scope="col">Erzeugt</th>
              <th scope="col">Gültig bis</th>
              <th scope="col">Eingelöst</th>
            </tr>
          </thead>
          <tbody>
            {a.links.map((l, i) => (
              <tr key={i}>
                <td>{l.zweck === "einladung" ? "Einladung" : "Login"}</td>
                <td>{zeit(l.erstellt_am)}</td>
                <td>{zeit(l.gueltig_bis)}</td>
                <td>{zeit(l.verbraucht_am)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Sitzungen</h3>
      {a.sitzungen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Begonnen</th>
              <th scope="col">Läuft ab</th>
              <th scope="col">Beendet</th>
            </tr>
          </thead>
          <tbody>
            {a.sitzungen.map((s, i) => (
              <tr key={i}>
                <td>{zeit(s.erstellt_am)}</td>
                <td>{zeit(s.laeuft_ab)}</td>
                <td>{zeit(s.beendet_am)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>
        Abgelaufene Links und Sitzungen werden regelmäßig gelöscht. Wenn deine Daten gelöscht werden sollen, schreib an
        Hometurf.
      </p>
    </section>
  );
}

function Bereich({ b, a }: { b: VereinsBereich; a: AnsprechpersonAuskunft | null }) {
  return (
    <>
      <h1>{b.verein}</h1>
      <p>
        Angemeldet als {b.ansprechperson.vorname} {b.ansprechperson.nachname} ({b.ansprechperson.email}). Die Sitzung
        endet am {zeitpunkt(b.sitzungLaeuftAb)}.
      </p>
      <KnopfFormular aktion={abmeldenAktion} knopf="Abmelden" texte={ABMELDE_TEXT} />
      {a && <Auskunft a={a} />}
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
  let auskunft: AnsprechpersonAuskunft | null = null;
  try {
    const d = vereinsAbhaengigkeiten();
    if (d) {
      const token = speicher.get(sitzungsCookie(d.umgebung).name)?.value;
      bereich = await vereinsBereich(d, token);
      if (bereich) auskunft = await vereinsAuskunft(d, token);
    } else {
      bereich = "ohne_datenbank";
    }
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
  return <Bereich b={bereich} a={auskunft} />;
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
