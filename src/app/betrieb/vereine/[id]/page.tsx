import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { RUECKZUG_GRUENDE, vereinLesen, type AktionDesVereins, type VereinSeite } from "@/lib/betrieb/vereine";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { zeitpunkt } from "../../texte";
import { AUS_TEXT, LOGIN_TEXT } from "../../texte";
import {
  einladenAktion,
  einsetzenAktion,
  ersetzenAktion,
  loeschenAktion,
  rueckzugAktion,
  vereinAendernAktion,
} from "../aktionen";
import { Chip, META, Seitentitel } from "@/app/_bausteine/kennzeichen";
import { Brotkrume } from "@/app/_bausteine/navigation";
import { KOPF, RECHTS, TABELLE, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import { H2 } from "../../aktionen/[id]/reiter-kopf";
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

const ABSCHNITT = "flex min-w-0 flex-col gap-3";
const UNTERTITEL = "m-0 text-[15px] leading-snug font-semibold";

function Kopfzeile({ titel, rechts = [] }: { titel: string[]; rechts?: string[] }) {
  return (
    <thead>
      <tr>
        {titel.map((t) => (
          <th key={t} scope="col" className={`${KOPF} ${rechts.includes(t) ? RECHTS : ""}`}>
            {t}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** Aktionen des Vereins mit Zusage-Zustand und Rückzug (Abschnitte 7 und 8). */
function Aktionen({ aktionen }: { aktionen: AktionDesVereins[] }) {
  if (aktionen.length === 0) return <p className="m-0 text-[14px]">Keine.</p>;
  return (
    <div role="region" aria-label="Aktionen des Vereins, Tabelle" tabIndex={0} className="relative max-w-full overflow-x-auto">
      <table className={TABELLE}>
        <Kopfzeile titel={["Aktion", "Kennung", "Status", "Zusage", "Rückzug"]} />
        <tbody>
          {aktionen.map((a) => (
            <tr key={a.aktion_je_verein_id}>
              <th scope="row" className={`${ZEILENKOPF} min-w-[160px]`}>
                {a.titel}
              </th>
              <td className={`${ZELLE} whitespace-nowrap`}>{a.kennung}</td>
              <td className={ZELLE}>
                <Chip art={a.status === "freigeschaltet" ? "erledigt" : "neutral"}>
                  {a.status === "freigeschaltet" ? "freigeschaltet" : "Entwurf"}
                </Chip>
              </td>
              <td className={ZELLE}>
                <Zusage a={a} />
              </td>
              <td className={`${ZELLE} min-w-[240px]`}>
                {a.rueckzug_moeglich ? (
                  <Formular aktion={rueckzugAktion} knopf="Rückzug eintragen" texte={ZURUECKGEZOGEN} art="neben" knopfZusatz={a.titel}>
                    <input type="hidden" name={FELD.aktionJeVerein} value={a.aktion_je_verein_id} />
                    <div className="flex flex-col gap-2 py-1 [&>label:first-child]:flex [&>label:first-child]:flex-col [&>label:first-child]:gap-1">
                      <label>
                        Grund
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
                      </label>
                      <label>
                        <input type="checkbox" name={FELD.bestaetigt} required /> Ja, endgültig zurückziehen
                      </label>
                    </div>
                  </Formular>
                ) : (
                  "–"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Kennung gekürzt auf 8 Zeichen, die volle im title (wie im Protokoll). */
function Kennung({ id }: { id: string }) {
  return (
    <span title={id} className="tabular-nums">
      {id.slice(0, 8)}
    </span>
  );
}

function Bereich({ v }: { v: VereinSeite }) {
  const hidden = <input type="hidden" name={FELD.verein} value={v.id} />;
  const p = v.ansprechperson;
  return (
    <>
      <div className="flex flex-col gap-3">
        <Brotkrume ziele={[{ href: "/betrieb/vereine", text: "Vereine" }, { href: `/betrieb/vereine/${v.id}`, text: v.name }]} />
        <Seitentitel>{v.name}</Seitentitel>
        <p className={`m-0 ${META} text-[14px]`}>Kurzname: {v.kurzname}</p>
      </div>

      <section aria-labelledby="ansprechperson" className={`${ABSCHNITT} rounded-xl bg-creme p-5`}>
        <h2 id="ansprechperson" className={H2}>
          Ansprechperson
        </h2>
        {p ? (
          <>
            <p className="m-0 text-[14px]">
              <span className="font-semibold">
                {p.vorname} {p.nachname}
              </span>
              , <span className="break-all">{p.email}</span>, seit {zeitpunkt(new Date(p.erstellt_am))}.
            </p>
            <div className="flex flex-wrap items-start gap-3">
              <Formular aktion={einladenAktion} knopf="Einladen" texte={EINGELADEN} art="neben">
                {hidden}
              </Formular>
              <AuskunftKnopf id={p.id} />
            </div>
            <details className="group border-t border-linie-stark pt-3">
              <summary className="cursor-pointer py-1.5 text-[14px] font-semibold">Ersetzen</summary>
              <div className="pt-2">
                <Formular aktion={ersetzenAktion} knopf="Ersetzen und neue Person einladen" texte={ERSETZT} art="neben">
                  <input type="hidden" name={FELD.ansprechperson} value={p.id} />
                  <PersonFelder />
                  <p className="my-2">
                    <label>
                      <input type="checkbox" name={FELD.datenEntfernen} value="ja" /> Name und Mail der bisherigen Person
                      sofort löschen
                    </label>
                  </p>
                </Formular>
              </div>
            </details>
            <details className="border-t border-linie-stark pt-3">
              <summary className="cursor-pointer py-1.5 text-[14px] font-semibold">Löschen</summary>
              <div className="flex flex-col gap-2 pt-2">
                <p className="m-0 text-[14px]">
                  Entfernt Name und Mail sofort und beendet Sitzungen und Links. Zusagen bleiben ohne Personendaten.
                </p>
                <Formular aktion={loeschenAktion} knopf="Ansprechperson löschen" texte={GELOESCHT} art="neben">
                  <input type="hidden" name={FELD.ansprechperson} value={p.id} />
                  <p className="mt-0 mb-2">
                    <label>
                      <input type="checkbox" name={FELD.bestaetigt} required /> Ja, Name und Mail endgültig löschen
                    </label>
                  </p>
                </Formular>
              </div>
            </details>
          </>
        ) : (
          <>
            <p className="m-0 text-[14px]">
              <Chip art="achtung">Keine aktive Ansprechperson</Chip>
            </p>
            <h3 className={UNTERTITEL}>Einsetzen</h3>
            <Formular aktion={einsetzenAktion} knopf="Einsetzen und einladen" texte={EINGESETZT} art="haupt">
              {hidden}
              <PersonFelder />
            </Formular>
          </>
        )}
      </section>

      <section aria-labelledby="aktionen" className={ABSCHNITT}>
        <h2 id="aktionen" className={H2}>
          Aktionen
        </h2>
        <p className={`m-0 max-w-[760px] ${META} text-[14px]`}>
          Einen Rückzug meldet der Verein per Mail. Danach nimmt seine Aktionsseite keine Anmeldungen mehr an; bis
          dahin bestätigte Teilnahmen bleiben gezählt. Eine Wiederaufnahme in derselben Aktion gibt es nicht.
        </p>
        <Aktionen aktionen={v.aktionen} />
      </section>

      <section aria-labelledby="name-aendern" className={ABSCHNITT}>
        <h2 id="name-aendern" className={H2}>
          Name ändern
        </h2>
        <Formular aktion={vereinAendernAktion} knopf="Speichern" texte={GEAENDERT} art="neben">
          {hidden}
          <VereinFelder name={v.name} kurzname={v.kurzname} />
        </Formular>
      </section>

      <section aria-labelledby="fruehere" className={ABSCHNITT}>
        <h2 id="fruehere" className={H2}>
          Frühere Ansprechpersonen
        </h2>
        {v.fruehere.length === 0 ? (
          <p className="m-0 text-[14px]">Keine.</p>
        ) : (
          <div role="region" aria-label="Frühere Ansprechpersonen, Tabelle" tabIndex={0} className="relative max-w-full overflow-x-auto">
            <table className={TABELLE}>
              <Kopfzeile titel={["Kennung", "Seit", "Ersetzt", "Daten gelöscht", "Auskunft"]} />
              <tbody>
                {v.fruehere.map((f) => (
                  <tr key={f.id}>
                    <th scope="row" className={ZEILENKOPF}>
                      <Kennung id={f.id} />
                    </th>
                    <td className={`${ZELLE} whitespace-nowrap`}>{zeitpunkt(new Date(f.erstellt_am))}</td>
                    <td className={`${ZELLE} whitespace-nowrap`}>{zeitpunkt(new Date(f.ersetzt_am))}</td>
                    <td className={`${ZELLE} whitespace-nowrap`}>
                      {f.daten_entfernt_am ? zeitpunkt(new Date(f.daten_entfernt_am)) : "–"}
                    </td>
                    <td className={ZELLE}>
                      <AuskunftKnopf id={f.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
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
    <main className="flex min-w-0 flex-col gap-7">
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
