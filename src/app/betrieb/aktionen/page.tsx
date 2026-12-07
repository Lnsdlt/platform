import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { aktionenLesen } from "@/lib/betrieb/aktionen";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { zeitpunkt } from "../protokoll-tabelle";
import { AUS_TEXT, LOGIN_TEXT } from "../texte";
import { Formular } from "../vereine/formular";
import { AktionFelder } from "./felder";
import { aktionAnlegenAktion, sponsorSpeichernAktion } from "./handlungen";
import { AKTION_ANGELEGT, FELD, SPONSOR_ANGELEGT, SPONSOR_GEAENDERT, ZUSTAND_TEXT } from "./texte";

// Aktionen und Sponsoren (Plan 4a, Abschnitte 4 und 8). Hängt an der Sitzung, kein "use cache".

async function Inhalt() {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: Awaited<ReturnType<typeof aktionenLesen>> | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      seite = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      seite = await aktionenLesen(d, token);
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_aktionen", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (seite === "aus") return <p>{AUS_TEXT}</p>;
  if (!seite) {
    return (
      <p>
        Du bist nicht angemeldet. <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
      </p>
    );
  }
  return (
    <>
      {seite.aktionen.length === 0 ? (
        <p>Noch keine Aktionen.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Titel</th>
              <th>Region</th>
              <th>Sponsor</th>
              <th>Zustand</th>
              <th>Beginn</th>
              <th>Ende</th>
              <th>Vereine</th>
            </tr>
          </thead>
          <tbody>
            {seite.aktionen.map((a) => (
              <tr key={a.id}>
                <td>
                  <Link href={`/betrieb/aktionen/${a.id}`} prefetch={false}>
                    {a.titel}
                  </Link>
                </td>
                <td>{a.region}</td>
                <td>{a.sponsor}</td>
                <td>{ZUSTAND_TEXT[a.zustand]}</td>
                <td>{zeitpunkt(new Date(a.beginn))}</td>
                <td>{zeitpunkt(new Date(a.ende))}</td>
                <td>{a.vereine}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Aktion anlegen</h2>
      {seite.sponsoren.length === 0 ? (
        <p>Lege zuerst einen Sponsor an.</p>
      ) : (
        <Formular aktion={aktionAnlegenAktion} knopf="Aktion im Entwurf anlegen" texte={AKTION_ANGELEGT} behalten>
          <AktionFelder auswahl={seite} />
        </Formular>
      )}

      <h2>Sponsor anlegen</h2>
      <Formular aktion={sponsorSpeichernAktion} knopf="Sponsor anlegen" texte={SPONSOR_ANGELEGT}>
        <p>
          <label>
            Name <input type="text" name={FELD.name} required maxLength={200} autoComplete="off" />
          </label>
        </p>
      </Formular>

      {seite.sponsoren.length > 0 && (
        <>
          <h2>Sponsor umbenennen</h2>
          <p>Gesperrt, solange eine freigeschaltete Aktion an ihm hängt. Setzt Zusagen im Entwurf zurück.</p>
          <Formular aktion={sponsorSpeichernAktion} knopf="Umbenennen" texte={SPONSOR_GEAENDERT}>
            <p>
              <label>
                Sponsor{" "}
                <select name={FELD.sponsorId} required defaultValue="">
                  <option value="" disabled>
                    Bitte wählen
                  </option>
                  {seite.sponsoren.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </p>
            <p>
              <label>
                Neuer Name <input type="text" name={FELD.name} required maxLength={200} autoComplete="off" />
              </label>
            </p>
          </Formular>
        </>
      )}
    </>
  );
}

export default function BetriebAktionenSeite() {
  return (
    <main>
      <h1>Aktionen</h1>
      <p>
        <Link href="/betrieb">Zurück zum Betrieb</Link>
      </p>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
