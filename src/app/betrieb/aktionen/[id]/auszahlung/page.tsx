import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { auszahlungslisteLesen, type Auszahlungsliste, type AuszahlungsZeile } from "@/lib/betrieb/auszahlung";
import { centAlsEingabe } from "@/lib/betrieb/eingaben";
import { KORREKTUR_GRUENDE, KORREKTUR_GRUND_TEXT } from "@/lib/betrieb/korrekturgruende";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { euro } from "@/lib/geld";
import { euroMitVorzeichen } from "@/lib/geld-vorzeichen";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { zeitpunkt } from "../../../texte";
import { AUS_TEXT, LOGIN_TEXT } from "../../../texte";
import { Formular } from "../../../vereine/formular";
import { korrekturAktion, vermerkAktion } from "../../handlungen";
import { AUSZAHLUNG_HINWEIS, FELD, KORREKTUR_EINGETRAGEN, KORREKTUR_HINWEIS, VERMERKT } from "../../texte";

// Auszahlungsliste je Aktion nach dem Stichtag (Plan 4b, Abschnitte 7 und 8): eine Zeile je
// Verein der Abrechnung, auch mit 0 €, Korrekturen und Vermerke zur Auszahlung. Nur Zahlen und
// Namen der Vereine. Gerechnet hat Postgres. Kein "use cache".

/** "JJJJ-MM-TT" als "TT.MM.JJJJ". */
function tag(iso: string): string {
  const [j, m, t] = iso.split("-");
  return `${t}.${m}.${j}`;
}

function Tabelle({ zeilen }: { zeilen: AuszahlungsZeile[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Verein</th>
          <th>Kennung</th>
          <th>Gezählt</th>
          <th>Gestrichen</th>
          <th>Grundbetrag</th>
          <th>Korrekturen</th>
          <th>Summe</th>
          <th>Letzter Vermerk</th>
          <th>Offen</th>
        </tr>
      </thead>
      <tbody>
        {zeilen.map((z) => (
          <tr key={z.abrechnung_verein_id}>
            <td>
              <a href={`#verein-${z.abrechnung_verein_id}`}>{z.verein}</a>
            </td>
            <td>{z.kennung}</td>
            <td>{z.gezaehlt}</td>
            <td>{z.gestrichen}</td>
            <td>{euro(z.grundbetrag_cent)}</td>
            <td>{euroMitVorzeichen(z.korrekturen_cent, true)}</td>
            <td>{euro(z.summe_cent)}</td>
            <td>{z.letzter_vermerk ? tag(z.letzter_vermerk.datum) : "–"}</td>
            <td>{euroMitVorzeichen(z.offen_cent)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Verein({ z, heute }: { z: AuszahlungsZeile; heute: string }) {
  const verein = <input type="hidden" name={FELD.abrechnungVerein} value={z.abrechnung_verein_id} />;
  return (
    <section id={`verein-${z.abrechnung_verein_id}`}>
      <h3>{z.verein}</h3>
      <p>
        Grundbetrag {euro(z.grundbetrag_cent)}, Summe {euro(z.summe_cent)}, vermerkt {euroMitVorzeichen(z.vermerkt_cent)}, offen{" "}
        {euroMitVorzeichen(z.offen_cent)}.
      </p>
      <h4>Korrekturen</h4>
      {z.korrekturen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <ul>
          {z.korrekturen.map((k, i) => (
            <li key={i}>
              {zeitpunkt(new Date(k.zeitpunkt))}: {euroMitVorzeichen(k.betrag_cent, true)}, {KORREKTUR_GRUND_TEXT[k.grund]}
            </li>
          ))}
        </ul>
      )}
      <Formular aktion={korrekturAktion} knopf="Korrektur eintragen" texte={KORREKTUR_EINGETRAGEN} behalten>
        {verein}
        <label>
          Betrag in Euro, mit Minus für weniger{" "}
          <input name={FELD.betrag} required inputMode="decimal" placeholder="-3,00" autoComplete="off" />
        </label>{" "}
        <label>
          Grund{" "}
          <select name={FELD.grund} required defaultValue="">
            <option value="">bitte wählen</option>
            {KORREKTUR_GRUENDE.map((g) => (
              <option key={g} value={g}>
                {KORREKTUR_GRUND_TEXT[g]}
              </option>
            ))}
          </select>
        </label>
      </Formular>
      <h4>Vermerke zur Auszahlung</h4>
      {z.vermerke.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <ul>
          {z.vermerke.map((v, i) => (
            <li key={i}>
              {tag(v.datum)}: {euroMitVorzeichen(v.betrag_cent, true)}
            </li>
          ))}
        </ul>
      )}
      <Formular aktion={vermerkAktion} knopf="Vermerk eintragen" texte={VERMERKT} behalten>
        {verein}
        <label>
          Datum <input type="date" name={FELD.datum} required defaultValue={heute} max={heute} />
        </label>{" "}
        <label>
          Betrag in Euro, mit Minus für zurückerhalten{" "}
          <input
            name={FELD.betrag}
            required
            inputMode="decimal"
            autoComplete="off"
            defaultValue={z.offen_cent > 0 ? centAlsEingabe(z.offen_cent) : ""}
          />
        </label>
      </Formular>
    </section>
  );
}

const TAG_BERLIN = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function Bereich({ l }: { l: Auszahlungsliste }) {
  return (
    <>
      <h1>Auszahlung: {l.titel}</h1>
      <p>
        <Link href={`/betrieb/aktionen/${l.aktion_id}`} prefetch={false}>
          Zurück zur Aktion
        </Link>
      </p>
      {!l.vereine || !l.eingefroren_am ? (
        <p>Die Abrechnung dieser Aktion ist noch nicht eingefroren. Die Auszahlungsliste gibt es erst danach.</p>
      ) : (
        <>
          <p>Eingefroren am {zeitpunkt(new Date(l.eingefroren_am))}.</p>
          <p>{AUSZAHLUNG_HINWEIS}</p>
          <p>
            <a href={`/betrieb/aktionen/${l.aktion_id}/auszahlung/csv`} download>
              Als CSV-Datei herunterladen
            </a>
          </p>
          {l.vereine.length === 0 ? (
            <p>Kein Verein in der Abrechnung.</p>
          ) : (
            <>
              <Tabelle zeilen={l.vereine} />
              <h2>Je Verein</h2>
              <p>{KORREKTUR_HINWEIS}</p>
              {l.vereine.map((z) => (
                <Verein key={z.abrechnung_verein_id} z={z} heute={TAG_BERLIN.format(new Date())} />
              ))}
            </>
          )}
        </>
      )}
    </>
  );
}

async function Inhalt({ params }: { params: Promise<{ id: string }> }) {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  const { id } = await params;
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let liste: Auszahlungsliste | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    liste = d ? await auszahlungslisteLesen(d, speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value, id) : "aus";
  } catch (fehler) {
    protokolliereFehler("betrieb_auszahlung", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (liste === "aus") return <p>{AUS_TEXT}</p>;
  if (!liste) {
    return (
      <p>
        Diese Aktion gibt es nicht, oder du bist nicht angemeldet. <Link href="/betrieb/aktionen">Zur Liste</Link>
      </p>
    );
  }
  return <Bereich l={liste} />;
}

export default function BetriebAuszahlungSeite({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
