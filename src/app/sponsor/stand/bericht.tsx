import { euro } from "@/lib/geld";
import { euroMitVorzeichen } from "@/lib/geld-vorzeichen";
import { anteilProzent, type Bericht, type WerbungImBericht } from "@/lib/sponsor/bericht";

// Gemeinsame Darstellung von Zwischenstand und Abschlussbericht für Sponsor und Betreiber (Plan 4b,
// Abschnitt 10). Schlichtes, druckbares HTML ohne eigene Gestaltung. Nur Zahlen je Verein.
// Ohne Hooks, damit Server- und Client-Seite sie gleich nutzen.

const ZEIT = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Tag aus JJJJ-MM-TT, schon in Europe/Berlin gerechnet. */
function tag(iso: string): string {
  const [j, m, t] = iso.split("-");
  return `${t}.${m}.${j}`;
}

export function berichtZeit(iso: string): string {
  return `${ZEIT.format(new Date(iso))} Uhr`;
}

function Kopf({ b }: { b: Bericht }) {
  return (
    <p>
      Aktion „{b.kopf.titel}“ von {b.kopf.sponsor}. Zeitraum: {berichtZeit(b.kopf.beginn)} bis {berichtZeit(b.kopf.ende)}.
      Bestätigungen zählen bis {berichtZeit(b.kopf.zaehlt_bis)}.
    </p>
  );
}

/** Werbe-Einwilligungen nur als Gesamtzahl über alle Vereine (docs/plan-pilot.md, Entscheidung 4). */
function Werbung({ w }: { w: WerbungImBericht }) {
  const p = anteilProzent(w);
  return (
    <>
      <h3>Werbe-Einwilligungen</h3>
      <p>
        {w.einwilligungen} von {w.teilnahmen} {w.teilnahmen === 1 ? "Teilnahme" : "Teilnahmen"}
        {p !== null && ` (${p} %)`}. Gezählt sind alle Vereine zusammen. Gezählt ist die Einwilligung bei der Teilnahme.
        Spätere Abmeldungen sind nicht abgezogen.
        {w.pflicht && " In dieser Aktion war die Einwilligung Voraussetzung für die Teilnahme."}
      </p>
    </>
  );
}

function Zwischenstand({ b }: { b: Extract<Bericht, { art: "zwischenstand" }> }) {
  return (
    <>
      <h2>Zwischenstand, vorläufig, vor Prüfung</h2>
      <Kopf b={b} />
      <p>
        Die Zahlen sind vorläufig. Vor der Abrechnung prüft Hometurf die Teilnahmen und streicht ungültige. Maßgeblich
        ist der Abschlussbericht.
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Verein</th>
            <th scope="col">Bestätigte Teilnahmen</th>
            <th scope="col">Betrag bis jetzt</th>
          </tr>
        </thead>
        <tbody>
          {b.vereine.map((v, i) => (
            <tr key={i}>
              <th scope="row">
                {v.name}
                {v.zurueckgezogen ? " (zurückgezogen)" : ""}
              </th>
              <td>{v.bestaetigt}</td>
              <td>{euro(v.betrag_cent)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Summe</th>
            <td>{b.summe.bestaetigt}</td>
            <td>{euro(b.summe.betrag_cent)}</td>
          </tr>
        </tfoot>
      </table>
      <Werbung w={b.werbung} />
    </>
  );
}

function Abschluss({ b }: { b: Extract<Bericht, { art: "abschluss" }> }) {
  const korrigiert = b.vereine.some((v) => v.korrekturen_cent !== 0);
  return (
    <>
      <h2>Abschlussbericht</h2>
      <Kopf b={b} />
      <p>Stichtag der Abrechnung: {berichtZeit(b.stichtag)}. Die Zahlen sind an diesem Tag eingefroren.</p>
      <table>
        <thead>
          <tr>
            <th scope="col">Verein</th>
            <th scope="col">Gezählte Teilnahmen</th>
            <th scope="col">Gestrichene Teilnahmen</th>
            <th scope="col">Betrag am Stichtag</th>
          </tr>
        </thead>
        {b.vereine.map((v, i) => (
          <tbody key={i}>
            <tr>
              <th scope="row">
                {v.name}
                {v.zurueckgezogen ? " (zurückgezogen)" : ""}
              </th>
              <td>{v.gezaehlt}</td>
              <td>{v.gestrichen}</td>
              <td>{euro(v.grundbetrag_cent)}</td>
            </tr>
            {/* Eigene Zeile: Der eingefrorene Teil bleibt unverändert (Abschnitt 10). */}
            {v.korrekturen_cent !== 0 && (
              <tr>
                <td>Korrektur nach dem Stichtag</td>
                <td />
                <td />
                <td>{euroMitVorzeichen(v.korrekturen_cent, true)}</td>
              </tr>
            )}
          </tbody>
        ))}
        <tfoot>
          <tr>
            <th scope="row">Summe am Stichtag</th>
            <td>{b.summe.gezaehlt}</td>
            <td>{b.summe.gestrichen}</td>
            <td>{euro(b.summe.grundbetrag_cent)}</td>
          </tr>
          {korrigiert && (
            <>
              <tr>
                <th scope="row">Korrekturen nach dem Stichtag</th>
                <td />
                <td />
                <td>{euroMitVorzeichen(b.summe.korrekturen_cent, true)}</td>
              </tr>
              <tr>
                <th scope="row">Summe mit Korrekturen</th>
                <td />
                <td />
                <td>{euroMitVorzeichen(b.summe.grundbetrag_cent + b.summe.korrekturen_cent)}</td>
              </tr>
            </>
          )}
        </tfoot>
      </table>
      <Werbung w={b.werbung} />
      {b.verlosung && (
        <>
          <h3>Verlosung</h3>
          <p>
            {b.verlosung.ausgelost_am ? `Ausgelost am ${tag(b.verlosung.ausgelost_am)}.` : "Noch nicht ausgelost."}
            {b.verlosung.uebergeben_am.length > 0 && ` Preis übergeben am ${b.verlosung.uebergeben_am.map(tag).join(", ")}.`}
          </p>
        </>
      )}
    </>
  );
}

export function BerichtAnsicht({ b }: { b: Bericht }) {
  return b.art === "zwischenstand" ? <Zwischenstand b={b} /> : <Abschluss b={b} />;
}
