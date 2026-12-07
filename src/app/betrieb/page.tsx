import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { KnopfFormular } from "@/app/_teile/knopf-formular";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { benachrichtigungenLesen, type OffeneBenachrichtigung } from "@/lib/betrieb/benachrichtigungen";
import { mailsOffenLesen } from "@/lib/betrieb/mails-offen";
import { aktionUeberblick, pruefEndeVon, pruefWarnung, type FristArt } from "@/lib/betrieb/ueberblick";
import { betriebsCookie, betriebsStartseite, type BetriebsStartseite } from "@/lib/betrieb/zugang";
import { fristenWarnung } from "@/lib/fristen/warnung";
import { auslosenWarnung } from "@/lib/betrieb/verlosung";
import { euro } from "@/lib/geld";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { abmeldenAktion } from "./aktionen";
import { benachrichtigungenVersendenAktion } from "./benachrichtigungen/handlungen";
import { ART_TEXT, VERSAND_TEXT } from "./benachrichtigungen/texte";
import { mailsNachholenAktion } from "./mails-offen/handlungen";
import { anzahlText, NACHHOL_TEXT } from "./mails-offen/texte";
import { ProtokollTabelle } from "./protokoll-tabelle";
import { Formular } from "./vereine/formular";
import { ABMELDE_TEXT, AUS_TEXT, FRISTEN_TEXT, LOGIN_TEXT, VERLOSUNG_WARNUNG, pruefWarnungText, zeitpunkt } from "./texte";

const FRIST_TEXT: Record<FristArt, string> = {
  ende: "Ende",
  nachfrist: "Ende der Nachfrist",
  pruefung: "Ende der Prüffrist",
};

/** Warnungen zur Prüffrist (Plan 4b, Abschnitt 1): 7 Tage vorher, fällig bis zum nächsten Lauf, und deutlich, wenn das Netz scheiterte. */
function PruefWarnungen({ seite, jetzt }: { seite: BetriebsStartseite; jetzt: Date }) {
  const liste = seite.aktionen.flatMap((a) => {
    const w = pruefWarnung(a, jetzt, seite.letzterFristenlauf);
    return w ? [{ a, w }] : [];
  });
  if (liste.length === 0) return null;
  return (
    <ul role="alert">
      {liste.map(({ a, w }) => (
        <li key={a.id}>
          <Link href={`/betrieb/aktionen/${a.id}`} prefetch={false}>
            {a.titel}
          </Link>
          {`: ${pruefWarnungText(w, pruefEndeVon(a))}`}
        </li>
      ))}
    </ul>
  );
}

function LaufendeAktionen({ seite }: { seite: BetriebsStartseite }) {
  const jetzt = new Date();
  if (seite.aktionen.length === 0) return <p>Keine.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Aktion</th>
          <th scope="col">Teilnahmen</th>
          <th scope="col">Betrag bis jetzt</th>
          <th scope="col">Nächste Frist</th>
        </tr>
      </thead>
      <tbody>
        {seite.aktionen.map((a) => {
          const u = aktionUeberblick(a, jetzt);
          return (
            <tr key={a.id}>
              <td>
                <Link href={`/betrieb/aktionen/${a.id}`} prefetch={false}>
                  {a.titel}
                </Link>
              </td>
              <td>{u.teilnahmen}</td>
              <td>{euro(u.betragCent)}</td>
              <td>{u.naechsteFrist ? `${FRIST_TEXT[u.naechsteFrist.art]}: ${zeitpunkt(u.naechsteFrist.zeitpunkt)}` : "–"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Startseite des Betreibers (Plan 4a, Abschnitt 1). Sie hängt an der Sitzung mit zweitem Faktor
// und wird bei jedem Aufruf neu erzeugt. Kein "use cache".

async function Inhalt() {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: BetriebsStartseite | null | "aus";
  let offen: OffeneBenachrichtigung[] = [];
  let mailsOffen = 0;
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      seite = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      seite = await betriebsStartseite(d, token);
      if (seite) {
        offen = (await benachrichtigungenLesen(d, token)) ?? [];
        mailsOffen = (await mailsOffenLesen(d, token)) ?? 0;
      }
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
      <h2>Freigeschaltete Aktionen ohne Abrechnung</h2>
      <PruefWarnungen seite={seite} jetzt={new Date()} />
      <LaufendeAktionen seite={seite} />
      <h2>Offene Auszahlungen</h2>
      {seite.offeneAuszahlungen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <ul>
          {seite.offeneAuszahlungen.map((a) => (
            <li key={a.id}>
              <Link href={`/betrieb/aktionen/${a.id}/auszahlung`} prefetch={false}>
                {a.titel}
              </Link>
              : {a.vereine === 1 ? "1 Verein" : `${a.vereine} Vereine`} mit offenem Betrag
            </li>
          ))}
        </ul>
      )}
      <h2>Offene Verlosungen</h2>
      {seite.verlosungen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <ul>
          {seite.verlosungen.map((v) => {
            const warnung = auslosenWarnung(v, new Date());
            return (
              <li key={v.id}>
                <Link href={`/betrieb/aktionen/${v.id}/verlosung`} prefetch={false}>
                  {v.titel}
                </Link>
                {v.ausgelost
                  ? `: ${v.offene_plaetze === 1 ? "1 Gewinner" : `${v.offene_plaetze} Gewinner`} ohne Übergabe, Frist für Gewinner bis ${zeitpunkt(new Date(v.frist_bis!))}`
                  : `: noch nicht ausgelost, Auslosen bis ${zeitpunkt(new Date(v.auslosen_bis))}`}
                {warnung && <span role="alert">{` ${VERLOSUNG_WARNUNG[warnung]}`}</span>}
              </li>
            );
          })}
        </ul>
      )}
      <h2>Fristen</h2>
      <p>
        {seite.letzterFristenlauf
          ? `Letzter Lauf der Fristen: ${zeitpunkt(seite.letzterFristenlauf)}.`
          : FRISTEN_TEXT.keinLauf}
      </p>
      {fristenWarnung(seite.letzterFristenlauf, new Date()) && <p role="alert">{FRISTEN_TEXT.warnung}</p>}
      <h2>Offene Benachrichtigungen an Vereine</h2>
      {offen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <>
          <table>
            <thead>
              <tr>
                <th scope="col">Art</th>
                <th scope="col">Verein</th>
                <th scope="col">Aktion</th>
                <th scope="col">Fällig seit</th>
                <th scope="col">Hinweis</th>
              </tr>
            </thead>
            <tbody>
              {offen.map((b) => (
                <tr key={b.id}>
                  <td>{ART_TEXT[b.art]}</td>
                  <td>{b.verein}</td>
                  <td>
                    <Link href={`/betrieb/aktionen/${b.aktion_id}`} prefetch={false}>
                      {b.aktion}
                    </Link>
                  </td>
                  <td>{zeitpunkt(new Date(b.faellig_seit))}</td>
                  <td>{b.wartet_auf_person ? "Wartet auf eine aktive Ansprechperson" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Formular aktion={benachrichtigungenVersendenAktion} knopf="Offene Benachrichtigungen verschicken" texte={VERSAND_TEXT} />
        </>
      )}
      <h2>Offene Bestätigungsmails an Fans</h2>
      <p>{anzahlText(mailsOffen)}</p>
      {mailsOffen > 0 && <Formular aktion={mailsNachholenAktion} knopf="Bestätigungsmails nachholen" texte={NACHHOL_TEXT} />}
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
