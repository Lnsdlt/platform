import { cookies } from "next/headers";
import Link from "next/link";
import { Chip, META, Panel } from "@/app/_bausteine/kennzeichen";
import { KNOPF_NEBEN } from "@/app/_bausteine/knoepfe";
import { KOPF, RECHTS, TABELLE, Textlink, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import { H2, ReiterKopf } from "../reiter-kopf";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import {
  auszahlungslisteLesen,
  GRUENDE_JE_ART,
  istBuchungsart,
  vorschauNach,
  type Auszahlungsliste,
  type AuszahlungsZeile,
  type Buchungsart,
} from "@/lib/betrieb/auszahlung";
import { centAlsEingabe, euroInCent } from "@/lib/betrieb/eingaben";
import { KORREKTUR_GRUENDE, KORREKTUR_GRUND_TEXT, type KorrekturGrund } from "@/lib/betrieb/korrekturgruende";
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
import { buchenAktion } from "../../handlungen";
import { AUSZAHLUNG_HINWEIS, FELD, GEBUCHT } from "../../texte";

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

const ART_TEXT: Record<Buchungsart, { titel: string; knopf: string; betrag: string }> = {
  auszahlung: { titel: "Auszahlung vermerken", knopf: "Weiter", betrag: "Ausgezahlt in Euro" },
  kuerzen: { titel: "Anspruch kürzen", knopf: "Weiter", betrag: "Weniger in Euro" },
  rueckzahlung: { titel: "Rückzahlung vermerken", knopf: "Weiter", betrag: "Zurückerhalten in Euro" },
  erhoehen: { titel: "Anspruch erhöhen", knopf: "Weiter", betrag: "Mehr in Euro" },
};

const FELDER = "grid gap-3 sm:grid-cols-2 [&_label]:flex [&_label]:flex-col [&_label]:gap-1 [&_p]:m-0!";

/** Eine Buchung als GET-Formular: Erst die Vorschau mit Restbetrag, dann speichern (ohne JavaScript). */
function BuchungFormular({ z, art, heute }: { z: AuszahlungsZeile; art: Buchungsart; heute: string }) {
  const t = ART_TEXT[art];
  return (
    <details className="group border-t border-linie-stark">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 text-[14px] font-semibold [&::-webkit-details-marker]:hidden">
        {t.titel}
        <span aria-hidden="true" className="ml-auto text-[18px] leading-none text-grau transition-transform group-open:rotate-45">+</span>
      </summary>
      <form method="get" className="flex flex-col gap-3 pb-3">
        <input type="hidden" name="v" value={z.abrechnung_verein_id} />
        <input type="hidden" name="art" value={art} />
        <div className={FELDER}>
          <p>
            <label>
              {t.betrag}
              <input
                name="betrag"
                required
                inputMode="decimal"
                pattern="\d{1,8}(,\d{1,2})?"
                autoComplete="off"
                defaultValue={art === "auszahlung" && z.offen_cent > 0 ? centAlsEingabe(z.offen_cent) : undefined}
              />
            </label>
          </p>
          {art === "kuerzen" || art === "erhoehen" ? (
            <p>
              <label>
                Grund
                <select name="grund" required defaultValue="">
                  <option value="">Bitte wählen</option>
                  {GRUENDE_JE_ART[art].map((g) => (
                    <option key={g} value={g}>
                      {KORREKTUR_GRUND_TEXT[g]}
                    </option>
                  ))}
                </select>
              </label>
            </p>
          ) : (
            <p>
              <label>
                Datum
                <input type="date" name="datum" required defaultValue={heute} max={heute} />
              </label>
            </p>
          )}
        </div>
        <p className="m-0">
          <button type="submit" className={KNOPF_NEBEN}>
            {t.knopf}
            <span className="sr-only"> zu {t.titel} für {z.verein}</span>
          </button>
        </p>
      </form>
    </details>
  );
}

/** Ein Verein als Karte: Anspruch · ausgezahlt · offen, darunter die Handlungen und der Verlauf. */
function Verein({ z, heute, gespeichert }: { z: AuszahlungsZeile; heute: string; gespeichert: boolean }) {
  const verlauf = z.korrekturen.length + z.vermerke.length;
  return (
    <section
      id={`verein-${z.abrechnung_verein_id}`}
      aria-labelledby={`verein-${z.abrechnung_verein_id}-name`}
      className="flex min-w-0 scroll-mt-4 flex-col gap-2 border-t border-linie pt-4"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 id={`verein-${z.abrechnung_verein_id}-name`} className="m-0 text-[15px] leading-snug font-semibold">
          {z.verein}
        </h3>
        {gespeichert && <span className="text-[13px] font-semibold">Gespeichert</span>}
      </div>
      <p className="m-0 text-[15px] tabular-nums">
        Anspruch {euro(z.summe_cent)} · ausgezahlt {euroMitVorzeichen(z.vermerkt_cent)} ·{" "}
        <span className="font-semibold">offen {euroMitVorzeichen(z.offen_cent)}</span>
      </p>
      <p className={`m-0 ${META} text-[13px]`}>
        {z.gezaehlt} gezählt, {z.gestrichen} gestrichen · Grundbetrag {euro(z.grundbetrag_cent)}
        {z.korrekturen_cent !== 0 && ` · Korrekturen ${euroMitVorzeichen(z.korrekturen_cent, true)}`}
      </p>
      <div className="flex max-w-[640px] flex-col">
        <BuchungFormular z={z} art="auszahlung" heute={heute} />
        <BuchungFormular z={z} art="kuerzen" heute={heute} />
        <details className="group border-t border-linie-stark">
          <summary className={`flex min-h-11 cursor-pointer list-none items-center gap-3 text-[14px] ${META} [&::-webkit-details-marker]:hidden`}>
            Seltener: Rückzahlung, Anspruch erhöhen
            <span aria-hidden="true" className="ml-auto text-[18px] leading-none text-grau transition-transform group-open:rotate-45">+</span>
          </summary>
          <div className="flex flex-col pl-3">
            <BuchungFormular z={z} art="rueckzahlung" heute={heute} />
            <BuchungFormular z={z} art="erhoehen" heute={heute} />
          </div>
        </details>
        {verlauf > 0 && (
          <details className="group border-y border-linie-stark">
            <summary className={`flex min-h-11 cursor-pointer list-none items-center gap-3 text-[14px] ${META} [&::-webkit-details-marker]:hidden`}>
              Verlauf ({verlauf})
              <span aria-hidden="true" className="ml-auto text-[18px] leading-none text-grau transition-transform group-open:rotate-45">+</span>
            </summary>
            <ul className="m-0 list-none p-0 pb-2 text-[14px]">
              {z.vermerke.map((v, i) => (
                <li key={`v${i}`}>
                  {tagText(v.datum)}: {v.betrag_cent >= 0 ? "ausgezahlt" : "zurückerhalten"} {euro(Math.abs(v.betrag_cent))}
                </li>
              ))}
              {z.korrekturen.map((k, i) => (
                <li key={`k${i}`}>
                  {zeitpunkt(new Date(k.zeitpunkt))}: Anspruch {k.betrag_cent >= 0 ? "erhöht" : "gekürzt"} um {euro(Math.abs(k.betrag_cent))},{" "}
                  {KORREKTUR_GRUND_TEXT[k.grund]}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}

interface Anfrage {
  v: string;
  art: Buchungsart;
  betrag: string;
  cent: number;
  grund?: KorrekturGrund;
  datum?: string;
}

/** Vorschau-Werte aus der Adresse; ungültig ergibt null (dann keine Vorschau, nur ein Hinweis). */
function anfrageLesen(q: Record<string, string | string[] | undefined>): Anfrage | null | "fehler" {
  const eins = (k: string) => (Array.isArray(q[k]) ? q[k]![0] : q[k]) as string | undefined;
  if (!eins("v")) return null;
  const art = eins("art");
  const betrag = eins("betrag") ?? "";
  const cent = euroInCent(betrag);
  if (!istBuchungsart(art) || cent === null || cent <= 0) return "fehler";
  const g = eins("grund");
  const grund = (KORREKTUR_GRUENDE as readonly string[]).includes(g ?? "") ? (g as KorrekturGrund) : undefined;
  if ((art === "kuerzen" || art === "erhoehen") && (!grund || !GRUENDE_JE_ART[art].includes(grund))) return "fehler";
  const datum = eins("datum");
  if ((art === "auszahlung" || art === "rueckzahlung") && !datum) return "fehler";
  return { v: eins("v")!, art, betrag, cent, grund, datum };
}

/** Prüfen vor dem Speichern: was sich ändert und welcher Rest bleibt. */
function Vorschau({ l, a, z }: { l: Auszahlungsliste; a: Anfrage; z: AuszahlungsZeile }) {
  const n = vorschauNach(z, a.art, a.cent);
  const t = ART_TEXT[a.art];
  return (
    <Panel label="Prüfen und speichern">
      <div className="flex flex-col gap-3">
        <h2 className={H2}>
          {t.titel}: {z.verein}
        </h2>
        <p className="m-0 text-[15px]">
          {a.art === "auszahlung" || a.art === "rueckzahlung" ? `${euro(a.cent)} am ${tagText(a.datum!)}` : `${euro(a.cent)}, ${KORREKTUR_GRUND_TEXT[a.grund!]}`}
        </p>
        <dl className="m-0 grid max-w-[480px] grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1 text-[15px] tabular-nums">
          <dt className={META}> </dt>
          <dd className={`m-0 text-right ${META} text-[13px]`}>jetzt</dd>
          <dd className={`m-0 text-right ${META} text-[13px]`}>danach</dd>
          <dt>Anspruch</dt>
          <dd className="m-0 text-right">{euro(z.summe_cent)}</dd>
          <dd className="m-0 text-right">{euroMitVorzeichen(n.anspruch_cent)}</dd>
          <dt>Ausgezahlt</dt>
          <dd className="m-0 text-right">{euroMitVorzeichen(z.vermerkt_cent)}</dd>
          <dd className="m-0 text-right">{euroMitVorzeichen(n.ausgezahlt_cent)}</dd>
          <dt className="font-semibold">Offen</dt>
          <dd className="m-0 text-right">{euroMitVorzeichen(z.offen_cent)}</dd>
          <dd className="m-0 text-right font-semibold">{euroMitVorzeichen(n.offen_cent)}</dd>
        </dl>
        {n.anspruchNegativ && (
          <p className="m-0 text-[14px] font-semibold text-fehler">Geht nicht: Der Anspruch fiele unter 0 €. Bitte den Betrag ändern.</p>
        )}
        {n.mehrAlsOffen && !n.anspruchNegativ && (
          <p className="m-0 text-[14px] font-semibold">Achtung: Das ist mehr als offen. Danach ist der Verein überzahlt.</p>
        )}
        <div className="flex flex-wrap items-center gap-4">
          {!n.anspruchNegativ && (
            <Formular aktion={buchenAktion} knopf="Speichern" texte={GEBUCHT} art="haupt">
              <input type="hidden" name={FELD.aktion} value={l.aktion_id} />
              <input type="hidden" name={FELD.abrechnungVerein} value={z.abrechnung_verein_id} />
              <input type="hidden" name={FELD.art} value={a.art} />
              <input type="hidden" name={FELD.betrag} value={a.betrag} />
              {a.grund && <input type="hidden" name={FELD.grund} value={a.grund} />}
              {a.datum && <input type="hidden" name={FELD.datum} value={a.datum} />}
            </Formular>
          )}
          <Textlink href={`/betrieb/aktionen/${l.aktion_id}/auszahlung#verein-${z.abrechnung_verein_id}`} leise>
            Abbrechen
          </Textlink>
        </div>
        <p className={`m-0 ${META} text-[13px]`}>Jeder Eintrag kommt neu dazu und lässt sich nicht ändern oder löschen.</p>
      </div>
    </Panel>
  );
}

function Bereich({ l, anfrage, gespeichert }: { l: Auszahlungsliste; anfrage: Anfrage | null | "fehler"; gespeichert: string | undefined }) {
  if (!l.vereine || !l.eingefroren_am)
    return <p className="m-0 text-[14px]">Die Abrechnung dieser Aktion ist noch nicht eingefroren. Die Auszahlungsliste gibt es erst danach.</p>;
  const ziel = anfrage && anfrage !== "fehler" ? l.vereine.find((z) => z.abrechnung_verein_id === anfrage.v) : undefined;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {anfrage === "fehler" && (
        <p role="alert" className="m-0 text-[14px] font-semibold text-fehler">
          Bitte einen Betrag über 0 € mit höchstens zwei Nachkommastellen und, je nach Art, Grund oder Datum angeben.
        </p>
      )}
      {anfrage && anfrage !== "fehler" && ziel && <Vorschau l={l} a={anfrage} z={ziel} />}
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
          {/* Am Laptop zusätzlich die ganze Liste; am Handy reichen die Karten. */}
          <div className="hidden lg:block">
            <Tabelle zeilen={l.vereine} />
          </div>
          <section aria-labelledby="je-verein" className="flex min-w-0 flex-col gap-3">
            <h2 id="je-verein" className={H2}>
              Je Verein
            </h2>
            {l.vereine.map((z) => (
              <Verein key={z.abrechnung_verein_id} z={z} heute={berlinTag(new Date())} gespeichert={gespeichert === z.abrechnung_verein_id} />
            ))}
          </section>
        </>
      )}
    </div>
  );
}

async function Inhalt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Suche }) {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  const { id } = await params;
  const q = await searchParams;
  const anfrage = anfrageLesen(q);
  const gespeichert = typeof q.gespeichert === "string" ? q.gespeichert : undefined;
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
      <Bereich l={liste} anfrage={anfrage} gespeichert={gespeichert} />
    </div>
  );
}

type Suche = Promise<Record<string, string | string[] | undefined>>;

export default function BetriebAuszahlungSeite({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Suche }) {
  return (
    <main className="min-w-0">
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
