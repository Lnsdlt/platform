import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { RUECKZUG_GRUENDE, vereinLesen, type AktionDesVereins, type VereinSeite } from "@/lib/betrieb/vereine";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { zeitpunkt } from "../../protokoll-tabelle";
import { AUS_TEXT, LOGIN_TEXT } from "../../texte";
import {
  einladenAktion,
  einsetzenAktion,
  ersetzenAktion,
  loeschenAktion,
  rueckzugAktion,
  vereinAendernAktion,
} from "../aktionen";
import { AuskunftKnopf } from "../auskunft-knopf";
import { PersonFelder, VereinFelder } from "../felder";
import { Formular } from "../formular";
import {
  EINGELADEN,
  EINGESETZT,
  ERSETZT,
  FELD,
  GEAENDERT,
  GELOESCHT,
  RUECKZUG_GRUND_TEXT,
  ZURUECKGEZOGEN,
} from "../texte";

// Seite eines Vereins (Plan 4a, Abschnitte 3 und 8). Zeigt Name und Mail der aktiven
// Ansprechperson; die Lesefunktion schreibt dafür den Eintrag „angezeigt“. Kein "use cache".

function Zusage({ a }: { a: AktionDesVereins }) {
  if (a.zurueckgezogen) {
    return (
      <>
        zurückgezogen am {zeitpunkt(new Date(a.zurueckgezogen.zeitpunkt))} ({RUECKZUG_GRUND_TEXT[a.zurueckgezogen.grund]})
      </>
    );
  }
  return <>{a.zugesagt ? "zugesagt" : "keine Zusage"}</>;
}

/** Aktionen des Vereins mit Zusage-Zustand und Rückzug (Abschnitte 7 und 8). */
function Aktionen({ aktionen }: { aktionen: AktionDesVereins[] }) {
  if (aktionen.length === 0) return <p>Keine.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Aktion</th>
          <th>Kennung</th>
          <th>Status</th>
          <th>Zusage</th>
          <th>Rückzug</th>
        </tr>
      </thead>
      <tbody>
        {aktionen.map((a) => (
          <tr key={a.aktion_je_verein_id}>
            <td>{a.titel}</td>
            <td>{a.kennung}</td>
            <td>{a.status === "freigeschaltet" ? "freigeschaltet" : "Entwurf"}</td>
            <td>
              <Zusage a={a} />
            </td>
            <td>
              {a.rueckzug_moeglich ? (
                <Formular aktion={rueckzugAktion} knopf="Rückzug eintragen" texte={ZURUECKGEZOGEN}>
                  <input type="hidden" name={FELD.aktionJeVerein} value={a.aktion_je_verein_id} />
                  <label>
                    Grund{" "}
                    <select name={FELD.grund} required defaultValue="">
                      <option value="" disabled>
                        bitte wählen
                      </option>
                      {RUECKZUG_GRUENDE.map((g) => (
                        <option key={g} value={g}>
                          {RUECKZUG_GRUND_TEXT[g]}
                        </option>
                      ))}
                    </select>
                  </label>{" "}
                  <label>
                    <input type="checkbox" name={FELD.bestaetigt} required /> Ja, endgültig zurückziehen
                  </label>
                </Formular>
              ) : (
                "–"
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Bereich({ v }: { v: VereinSeite }) {
  const hidden = <input type="hidden" name={FELD.verein} value={v.id} />;
  return (
    <>
      <h1>{v.name}</h1>
      <p>
        <Link href="/betrieb/vereine">Zurück zur Liste</Link>
      </p>
      <h2>Name ändern</h2>
      <Formular aktion={vereinAendernAktion} knopf="Speichern" texte={GEAENDERT}>
        {hidden}
        <VereinFelder name={v.name} kurzname={v.kurzname} />
      </Formular>

      <h2>Ansprechperson</h2>
      {v.ansprechperson ? (
        <>
          <p>
            {v.ansprechperson.vorname} {v.ansprechperson.nachname}, {v.ansprechperson.email}, seit{" "}
            {zeitpunkt(new Date(v.ansprechperson.erstellt_am))}.
          </p>
          <Formular aktion={einladenAktion} knopf="Einladen" texte={EINGELADEN}>
            {hidden}
          </Formular>
          <AuskunftKnopf id={v.ansprechperson.id} />
          <h3>Ersetzen</h3>
          <Formular aktion={ersetzenAktion} knopf="Ersetzen und neue Person einladen" texte={ERSETZT}>
            <input type="hidden" name={FELD.ansprechperson} value={v.ansprechperson.id} />
            <PersonFelder />
            <p>
              <label>
                <input type="checkbox" name={FELD.datenEntfernen} value="ja" /> Name und Mail der bisherigen Person
                sofort löschen
              </label>
            </p>
          </Formular>
          <h3>Löschen</h3>
          <p>Entfernt Name und Mail sofort und beendet Sitzungen und Links. Zusagen bleiben ohne Personendaten.</p>
          <Formular aktion={loeschenAktion} knopf="Ansprechperson löschen" texte={GELOESCHT}>
            <input type="hidden" name={FELD.ansprechperson} value={v.ansprechperson.id} />
            <label>
              <input type="checkbox" name={FELD.bestaetigt} required /> Ja, Name und Mail endgültig löschen
            </label>
          </Formular>
        </>
      ) : (
        <>
          <p>Keine aktive Ansprechperson.</p>
          <h3>Einsetzen</h3>
          <Formular aktion={einsetzenAktion} knopf="Einsetzen und einladen" texte={EINGESETZT}>
            {hidden}
            <PersonFelder />
          </Formular>
        </>
      )}

      <h2>Aktionen</h2>
      <p>
        Einen Rückzug meldet der Verein per Mail. Danach nimmt seine Aktionsseite keine Anmeldungen mehr an; bis
        dahin bestätigte Teilnahmen bleiben gezählt. Eine Wiederaufnahme in derselben Aktion gibt es nicht.
      </p>
      <Aktionen aktionen={v.aktionen} />

      <h2>Frühere Ansprechpersonen</h2>
      {v.fruehere.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Kennung</th>
              <th>Seit</th>
              <th>Ersetzt</th>
              <th>Daten gelöscht</th>
              <th>Auskunft</th>
            </tr>
          </thead>
          <tbody>
            {v.fruehere.map((p) => (
              <tr key={p.id}>
                <td>{p.id}</td>
                <td>{zeitpunkt(new Date(p.erstellt_am))}</td>
                <td>{zeitpunkt(new Date(p.ersetzt_am))}</td>
                <td>{p.daten_entfernt_am ? zeitpunkt(new Date(p.daten_entfernt_am)) : "–"}</td>
                <td>
                  <AuskunftKnopf id={p.id} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

async function Inhalt({ params }: { params: Promise<{ id: string }> }) {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  const { id } = await params;
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: VereinSeite | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      seite = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      seite = await vereinLesen(d, token, id);
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_verein", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (seite === "aus") return <p>{AUS_TEXT}</p>;
  if (!seite) {
    return (
      <p>
        Diesen Verein gibt es nicht, oder du bist nicht angemeldet.{" "}
        <Link href="/betrieb/vereine">Zur Liste</Link>
      </p>
    );
  }
  return <Bereich v={seite} />;
}

export default function BetriebVereinSeite({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
