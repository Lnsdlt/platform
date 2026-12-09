import { cookies } from "next/headers";
import Link from "next/link";
import { Chip, META } from "@/app/_bausteine/kennzeichen";
import { KOPF, RECHTS, TABELLE, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import { H2, ReiterKopf } from "../reiter-kopf";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { auszahlungslisteLesen, type Auszahlungsliste, type AuszahlungsZeile } from "@/lib/betrieb/auszahlung";
import { centAlsEingabe } from "@/lib/betrieb/eingaben";
import { KORREKTUR_GRUENDE, KORREKTUR_GRUND_TEXT } from "@/lib/betrieb/korrekturgruende";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { euro } from "@/lib/geld";
import { euroMitVorzeichen } from "@/lib/geld-vorzeichen";
import { berlinTag, tagText } from "@/lib/tag";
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

function Tabelle({ zeilen }: { zeilen: AuszahlungsZeile[] }) {
  const k = (t: string, rechts = false) => (
    <th scope="col" className={`${KOPF} ${rechts ? RECHTS : ""}`}>
      {t}
    </th>
  );
  return (
    <div role="region" aria-label="Auszahlungsliste" tabIndex={0} className="relative max-w-full overflow-x-auto">
      <table className={TABELLE}>
        <thead>
          <tr>
            {k("Verein")}
            {k("Gezählt", true)}
            {k("Gestrichen", true)}
            {k("Grundbetrag", true)}
            {k("Korrekturen", true)}
            {k("Summe", true)}
            {k("Letzter Vermerk")}
            {k("Offen", true)}
          </tr>
        </thead>
        <tbody>
          {zeilen.map((z) => (
            <tr key={z.abrechnung_verein_id}>
              <th scope="row" className={ZEILENKOPF}>
                <span className="flex flex-col">
                  <a href={`#verein-${z.abrechnung_verein_id}`} className="py-[13px] font-semibold underline decoration-[1.5px] underline-offset-[3px]">
                    {z.verein}
                  </a>
                  <span className="text-[13px] font-normal text-grau">{z.kennung}</span>
                </span>
              </th>
              <td className={`${ZELLE} ${RECHTS}`}>{z.gezaehlt}</td>
              <td className={`${ZELLE} ${RECHTS}`}>{z.gestrichen}</td>
              <td className={`${ZELLE} ${RECHTS} whitespace-nowrap`}>{euro(z.grundbetrag_cent)}</td>
              <td className={`${ZELLE} ${RECHTS} whitespace-nowrap`}>{euroMitVorzeichen(z.korrekturen_cent, true)}</td>
              <td className={`${ZELLE} ${RECHTS} whitespace-nowrap font-semibold`}>{euro(z.summe_cent)}</td>
              <td className={`${ZELLE} whitespace-nowrap`}>{z.letzter_vermerk ? tagText(z.letzter_vermerk.datum) : "–"}</td>
              <td className={`${ZELLE} ${RECHTS} whitespace-nowrap`}>
                {z.offen_cent !== 0 ? <Chip>{euroMitVorzeichen(z.offen_cent)}</Chip> : euroMitVorzeichen(z.offen_cent)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Verein({ z, heute }: { z: AuszahlungsZeile; heute: string }) {
  const verein = <input type="hidden" name={FELD.abrechnungVerein} value={z.abrechnung_verein_id} />;
  return (
    <section id={`verein-${z.abrechnung_verein_id}`} className="flex min-w-0 scroll-mt-4 flex-col gap-2 border-t border-linie pt-4">
      <h3 className="m-0 text-[15px] leading-snug font-semibold">{z.verein}</h3>
      <p className="m-0 text-[14px]">
        Grundbetrag {euro(z.grundbetrag_cent)}, Summe {euro(z.summe_cent)}, vermerkt {euroMitVorzeichen(z.vermerkt_cent)}, offen{" "}
        {euroMitVorzeichen(z.offen_cent)}.
      </p>
      <h4 className="m-0 text-[13px] font-semibold text-grau">Korrekturen</h4>
      {z.korrekturen.length === 0 ? (
        <p className="m-0 text-[14px]">Keine.</p>
      ) : (
        <ul className="m-0 pl-5 text-[14px]">
          {z.korrekturen.map((k, i) => (
            <li key={i}>
              {zeitpunkt(new Date(k.zeitpunkt))}: {euroMitVorzeichen(k.betrag_cent, true)}, {KORREKTUR_GRUND_TEXT[k.grund]}
            </li>
          ))}
        </ul>
      )}
      <Formular aktion={korrekturAktion} knopf="Korrektur eintragen" texte={KORREKTUR_EINGETRAGEN} behalten art="neben" knopfZusatz={z.verein}>
        {verein}
        <div className="grid max-w-[640px] gap-3 sm:grid-cols-2 [&_label]:flex [&_label]:flex-col [&_label]:gap-1">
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
        </div>
      </Formular>
      <h4 className="m-0 text-[13px] font-semibold text-grau">Vermerke zur Auszahlung</h4>
      {z.vermerke.length === 0 ? (
        <p className="m-0 text-[14px]">Keine.</p>
      ) : (
        <ul className="m-0 pl-5 text-[14px]">
          {z.vermerke.map((v, i) => (
            <li key={i}>
              {tagText(v.datum)}: {euroMitVorzeichen(v.betrag_cent, true)}
            </li>
          ))}
        </ul>
      )}
      <Formular aktion={vermerkAktion} knopf="Vermerk eintragen" texte={VERMERKT} behalten art="neben" knopfZusatz={z.verein}>
        {verein}
        <div className="grid max-w-[640px] gap-3 sm:grid-cols-2 [&_label]:flex [&_label]:flex-col [&_label]:gap-1">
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
        </div>
      </Formular>
    </section>
  );
}

function Bereich({ l }: { l: Auszahlungsliste }) {
  if (!l.vereine || !l.eingefroren_am)
    return <p className="m-0 text-[14px]">Die Abrechnung dieser Aktion ist noch nicht eingefroren. Die Auszahlungsliste gibt es erst danach.</p>;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-[14px]">Eingefroren am {zeitpunkt(new Date(l.eingefroren_am))}.</p>
        {/* Herunterladen ist eine Datei, kein Seitenwechsel: gewöhnlicher Link. */}
        <a
          href={`/betrieb/aktionen/${l.aktion_id}/auszahlung/csv`}
          download
          className="relative inline-flex min-h-11 items-center rounded-full px-4 text-[14px] font-semibold text-schwarz no-underline shadow-[inset_0_0_0_1.5px_var(--color-schwarz)]"
        >
          Als CSV-Datei herunterladen
        </a>
      </div>
      <p className={`m-0 max-w-[760px] ${META} text-[14px]`}>{AUSZAHLUNG_HINWEIS}</p>
      {l.vereine.length === 0 ? (
        <p className="m-0 text-[14px]">Kein Verein in der Abrechnung.</p>
      ) : (
        <>
          <Tabelle zeilen={l.vereine} />
          <section aria-labelledby="je-verein" className="flex min-w-0 flex-col gap-3">
            <h2 id="je-verein" className={H2}>
              Je Verein
            </h2>
            <p className={`m-0 max-w-[760px] ${META} text-[14px]`}>{KORREKTUR_HINWEIS}</p>
            {l.vereine.map((z) => (
              <Verein key={z.abrechnung_verein_id} z={z} heute={berlinTag(new Date())} />
            ))}
          </section>
        </>
      )}
    </div>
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
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <ReiterKopf id={id} aktiv="auszahlung" />
      <Bereich l={liste} />
    </div>
  );
}

export default function BetriebAuszahlungSeite({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="min-w-0">
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
