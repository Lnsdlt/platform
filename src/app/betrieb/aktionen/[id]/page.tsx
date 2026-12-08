import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istKampagnentyp } from "@/kampagnentypen";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { aktionLesen, type AktionSeite, type VereinDerAktion } from "@/lib/betrieb/aktionen";
import { freigabenLesen, type AnfrageZustand, type FreigabenDerAktion } from "@/lib/betrieb/freigabe";
import { sortierungLesen, vereinsZeilen, type Sortierung, type VereinsZeile } from "@/lib/betrieb/ueberblick";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { euro } from "@/lib/geld";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { betriebZustand, zeitpunkt } from "../../texte";
import { AUS_TEXT, LOGIN_TEXT } from "../../texte";
import { AuskunftKnopf } from "../../vereine/auskunft-knopf";
import { Formular } from "../../vereine/formular";
import { AktionFelder } from "../felder";
import {
  aktionSpeichernAktion,
  alleEinladenAktion,
  einfrierenAktion,
  einladenAktion,
  freigabeAnfragenAktion,
  freigabeNameEntfernenAktion,
  freigabeWiderrufenAktion,
  freischaltenAktion,
  kennungAendernAktion,
  vereinEntfernenAktion,
  vereineHinzufuegenAktion,
} from "../handlungen";
import {
  AKTION_GESPEICHERT,
  ALLE_EINGELADEN,
  EINFRIEREN_HINWEIS,
  EINGEFROREN,
  EINGELADEN,
  ENTFERNT,
  FELD,
  FREIGABE_ANGEFRAGT,
  FREIGABE_WIDERRUFEN,
  FREIGESCHALTET,
  FREISCHALTEN_HINWEIS,
  HINZUGEFUEGT,
  KAMPAGNENTYP_TEXT,
  KENNUNG_GEAENDERT,
  NAME_ENTFERNT,
} from "../texte";

// Seite einer Aktion (Plan 4a, Abschnitte 4 und 8): Einstellungen, Vereine mit Kennung, Zusage,
// Rückzug und Einladung, Hinzufügen, Freigabe durch den Sponsor. Keine Personendaten. Kein
// "use cache".

function janein(wert: boolean): string {
  return wert ? "ja" : "nein";
}

function Einstellungen({ a }: { a: AktionSeite }) {
  const zeilen: [string, string][] = [
    ["Sponsor", a.sponsor],
    ["Region", a.region],
    ["Kampagnentyp", istKampagnentyp(a.kampagnentyp) ? KAMPAGNENTYP_TEXT[a.kampagnentyp] : a.kampagnentyp],
    ["Betrag je bestätigter Teilnahme", a.betrag_cent == null ? "–" : euro(a.betrag_cent)],
    ["Obergrenze je Verein", a.obergrenze_cent == null ? "–" : euro(a.obergrenze_cent)],
    ["Höchstzahl der Vereine", String(a.hoechstzahl_vereine)],
    ["Beginn", zeitpunkt(new Date(a.beginn))],
    ["Ende", zeitpunkt(new Date(a.ende))],
    ["Nachfrist in Stunden", String(a.nachfrist_stunden)],
    ["Löschfrist unbestätigter Anmeldungen in Tagen", String(a.frist_unbestaetigt_tage)],
    ["Prüffrist in Tagen", String(a.pruef_frist_tage)],
    ["Löschfrist ohne Werbe-Einwilligung in Tagen", String(a.loeschfrist_ohne_werbung_tage)],
    ["Frist für den Namen in der Freigabe in Tagen", String(a.frist_freigabe_name_tage)],
    ["Werbe-Einwilligung", a.werbe_einwilligung === "pflicht" ? "Pflicht" : "Kür"],
    ["Altersabfrage", a.altersabfrage ? `ja, ab ${a.mindestalter}` : "nein"],
    ["Verlosung", a.verlosung ? `ja, ${a.verlosung_an_werbung_gekoppelt ? "" : "nicht "}an die Werbe-Einwilligung gekoppelt` : "nein"],
    ...(a.verlosung
      ? ([
          ["Preis der Verlosung", String(a.verlosung_preis)],
          ["Zahl der Gewinner", String(a.verlosung_gewinner)],
          ["Antwortfrist der Gewinner in Tagen", String(a.verlosung_antwort_tage)],
          ["Löschfrist für gezogene Lose in Tagen", String(a.frist_gewinner_tage)],
        ] as [string, string][])
      : []),
  ];
  return (
    <table>
      <tbody>
        {zeilen.map(([name, wert]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{wert}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function VereinZeile({ a, z }: { a: AktionSeite; z: VereinsZeile }) {
  const v: VereinDerAktion = z.v;
  const entwurf = a.status === "entwurf";
  const av = <input type="hidden" name={FELD.aktionJeVerein} value={v.aktion_je_verein_id} />;
  return (
    <tr>
      <td>
        <Link href={`/betrieb/vereine/${v.verein_id}`} prefetch={false}>
          {v.name}
        </Link>
      </td>
      <td>
        {v.kennung}
        {entwurf && (
          <Formular aktion={kennungAendernAktion} knopf="Kennung ändern" texte={KENNUNG_GEAENDERT}>
            {av}
            <label>
              Neue Kennung{" "}
              <input type="text" name={FELD.kennung} required maxLength={60} pattern="[a-z0-9][a-z0-9\-]{1,58}[a-z0-9]" />
            </label>
          </Formular>
        )}
      </td>
      <td>{janein(v.zugesagt)}</td>
      <td>{janein(v.zurueckgezogen)}</td>
      <td>{janein(v.ansprechperson)}</td>
      <td>{janein(v.eingeladen)}</td>
      <td>{v.teilnahmen}</td>
      <td>{v.teilnahmen_7_tage}</td>
      <td>{z.tageSeitLetzter == null ? "–" : z.tageSeitLetzter}</td>
      <td>{janein(z.obergrenzeErreicht)}</td>
      <td>
        {entwurf ? (
          "–"
        ) : (
          <Link href={`/betrieb/aktionen/${a.id}/pruefung/${v.aktion_je_verein_id}`} prefetch={false}>
            {v.auffaellig} prüfen
          </Link>
        )}
      </td>
      <td>
        {!v.zurueckgezogen && v.ansprechperson && (
          <Formular aktion={einladenAktion} knopf={v.eingeladen ? "Erneut einladen" : "Einladen"} texte={EINGELADEN}>
            <input type="hidden" name={FELD.verein} value={v.verein_id} />
            {av}
          </Formular>
        )}
        {entwurf && (
          <Formular aktion={vereinEntfernenAktion} knopf="Entfernen" texte={ENTFERNT}>
            {av}
          </Formular>
        )}
      </td>
    </tr>
  );
}

const ANFRAGE_TEXT: Record<AnfrageZustand, string> = {
  offen: "offen",
  verbraucht: "freigegeben",
  widerrufen: "widerrufen",
  abgelaufen: "abgelaufen",
};

/**
 * Freigabe durch den Sponsor (Plan 4a, Abschnitt 5): anfragen im Entwurf, Anfragen und
 * Freigaben ohne Personendaten. Name und Mail zeigt nur die Auskunft.
 */
function Freigabe({ a, f }: { a: AktionSeite; f: FreigabenDerAktion }) {
  const passend = f.freigaben.some((x) => x.passt);
  return (
    <>
      <h2>Freigabe durch den Sponsor</h2>
      <p>
        {passend
          ? "Es gibt eine Freigabe zum aktuellen Stand."
          : f.freigaben.length > 0
            ? "Die vorhandenen Freigaben passen nicht mehr zum aktuellen Stand. Bitte neu anfragen."
            : "Noch keine Freigabe."}
      </p>
      {a.status === "entwurf" && a.zustand !== "beendet" && (
        <Formular aktion={freigabeAnfragenAktion} knopf="Freigabe anfragen" texte={FREIGABE_ANGEFRAGT}>
          <input type="hidden" name={FELD.aktion} value={a.id} />
          <p>
            <label>
              Name der Person beim Sponsor <input type="text" name={FELD.name} required maxLength={200} autoComplete="off" />
            </label>
          </p>
          <p>
            <label>
              Mail <input type="email" name={FELD.email} required maxLength={254} autoComplete="off" />
            </label>
          </p>
          <p>Die Person bekommt per Mail einen Link zur Vorschau. Er gilt einmal und bis zum Datum in der Tabelle. Eine offene ältere Anfrage wird widerrufen.</p>
        </Formular>
      )}
      {f.anfragen.length > 0 && (
        <table>
          <caption>Anfragen</caption>
          <thead>
            <tr>
              <th>Angefragt</th>
              <th>Gültig bis</th>
              <th>Zustand</th>
              <th>Freigabe</th>
              <th>Handlungen</th>
            </tr>
          </thead>
          <tbody>
            {f.anfragen.map((x) => {
              const freigabe = f.freigaben.find((y) => y.anfrage_id === x.id);
              return (
                <tr key={x.id}>
                  <td>{zeitpunkt(new Date(x.erstellt_am))}</td>
                  <td>{zeitpunkt(new Date(x.gueltig_bis))}</td>
                  <td>{ANFRAGE_TEXT[x.zustand]}</td>
                  <td>
                    {freigabe
                      ? `${zeitpunkt(new Date(freigabe.zeitpunkt))}, ${freigabe.passt ? "passt zum Stand" : "veraltet"}${
                          freigabe.name_vorhanden ? "" : ", Name entfernt"
                        }`
                      : "–"}
                  </td>
                  <td>
                    {x.zustand === "offen" && (
                      <Formular aktion={freigabeWiderrufenAktion} knopf="Widerrufen" texte={FREIGABE_WIDERRUFEN}>
                        <input type="hidden" name={FELD.anfrage} value={x.id} />
                      </Formular>
                    )}
                    {freigabe?.name_vorhanden && (
                      <Formular aktion={freigabeNameEntfernenAktion} knopf="Name sofort entfernen" texte={NAME_ENTFERNT}>
                        <input type="hidden" name={FELD.freigabe} value={freigabe.id} />
                      </Formular>
                    )}
                    <AuskunftKnopf id={x.id} feld={FELD.anfrage} art="freigabe" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

/**
 * Abrechnung (Plan 4b, Abschnitt 5): Knopf zum Einfrieren ab Ende plus Nachfrist plus 1 Stunde,
 * danach die eingefrorenen Zahlen je Verein. Gerechnet hat Postgres beim Einfrieren; nur diese Zahl gilt.
 */
function Abrechnung({ a }: { a: AktionSeite }) {
  if (a.status !== "freigeschaltet") return null;
  const zeilen = a.vereine.filter((v) => v.abrechnung);
  return (
    <>
      <h2>Abrechnung</h2>
      {a.abrechnung ? (
        <>
          <p>
            Eingefroren am {zeitpunkt(new Date(a.abrechnung.zeitpunkt))}
            {a.abrechnung.art === "hand" ? " von Hand" : " durch den täglichen Lauf"}.
          </p>
          <p>
            <Link href={`/betrieb/aktionen/${a.id}/auszahlung`} prefetch={false}>
              Auszahlungsliste mit Korrekturen und Vermerken
            </Link>
          </p>
        </>
      ) : (
        <p>
          {EINFRIEREN_HINWEIS} Möglich ab {zeitpunkt(new Date(a.einfrieren_ab))}, Ende der Prüffrist{" "}
          {zeitpunkt(new Date(a.pruef_ende))}.
        </p>
      )}
      <p>
        <Link href={`/betrieb/aktionen/${a.id}/bericht`} prefetch={false}>
          {a.abrechnung ? "Abschlussbericht" : "Zwischenstand"} und Link für den Sponsor
        </Link>
      </p>
      {a.verlosung && (
        <p>
          <Link href={`/betrieb/aktionen/${a.id}/verlosung`} prefetch={false}>
            Verlosung
          </Link>
        </p>
      )}
      {/* Bleibt nach dem Einfrieren stehen, damit die Meldung sichtbar bleibt. Der Knopf erst ab einfrieren_ab. */}
      <Formular
        aktion={einfrierenAktion}
        knopf="Abrechnung einfrieren"
        texte={EINGEFROREN}
        ohneKnopf={!!a.abrechnung || new Date() < new Date(a.einfrieren_ab)}
      >
        <input type="hidden" name={FELD.aktion} value={a.id} />
      </Formular>
      {a.abrechnung &&
        (zeilen.length === 0 ? (
          <p>Kein Verein mit Zusage in der Abrechnung.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Verein</th>
                <th>Gezählt</th>
                <th>Gestrichen</th>
                <th>Grundbetrag</th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((v) => (
                <tr key={v.aktion_je_verein_id}>
                  <td>{v.name}</td>
                  <td>{v.abrechnung!.gezaehlt}</td>
                  <td>{v.abrechnung!.gestrichen}</td>
                  <td>{euro(v.abrechnung!.grundbetrag_cent)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
    </>
  );
}

/** Spaltenkopf als Link zum Sortieren, ohne JavaScript (Plan 4b, Abschnitt 3). */
function Sortierkopf({ a, s, aktiv, children }: { a: AktionSeite; s: Sortierung; aktiv: Sortierung; children: string }) {
  if (s === aktiv) return <th aria-sort={s === "name" ? "ascending" : "descending"}>{children}</th>;
  return (
    <th>
      <Link href={`/betrieb/aktionen/${a.id}?sortierung=${s}#vereine`} prefetch={false}>
        {children}
      </Link>
    </th>
  );
}

function Bereich({ a, f, sortierung }: { a: AktionSeite; f: FreigabenDerAktion; sortierung: Sortierung }) {
  const aktion = <input type="hidden" name={FELD.aktion} value={a.id} />;
  const offen = a.vereine.filter((v) => !v.eingeladen && !v.zurueckgezogen && v.ansprechperson).length;
  return (
    <>
      <h1>{a.titel}</h1>
      <p>
        <Link href="/betrieb/aktionen">Zurück zur Liste</Link>
      </p>
      <p>{betriebZustand(a.zustand, new Date(a.beginn), a.abrechnung !== null)}</p>

      <h2>Einstellungen</h2>
      {a.status === "entwurf" ? (
        <>
          <p>Bis zur Freischaltung änderbar. Geänderte Werte, denen ein Verein zugesagt hat, setzen seine Zusage zurück.</p>
          <Formular aktion={aktionSpeichernAktion} knopf="Speichern" texte={AKTION_GESPEICHERT} behalten>
            {aktion}
            <AktionFelder auswahl={a} a={a} />
          </Formular>
        </>
      ) : (
        <>
          <p>Freigeschaltet. Die Einstellungen sind gesperrt.</p>
          <Einstellungen a={a} />
        </>
      )}

      <Freigabe a={a} f={f} />
      {(a.status === "freigeschaltet" || a.zustand !== "beendet") && (
        <>
          <h2>Freischalten</h2>
          <p>{a.status === "entwurf" ? FREISCHALTEN_HINWEIS : "Die Aktion ist freigeschaltet."}</p>
          {/* Bleibt nach dem Freischalten stehen, damit die Meldung sichtbar bleibt. */}
          <Formular
            aktion={freischaltenAktion}
            knopf="Aktion freischalten"
            texte={FREIGESCHALTET}
            ohneKnopf={a.status !== "entwurf"}
          >
            <input type="hidden" name={FELD.aktion} value={a.id} />
          </Formular>
        </>
      )}

      <Abrechnung a={a} />

      <h2 id="vereine">Vereine</h2>
      <p>
        {a.vereine_gezaehlt} von höchstens {a.hoechstzahl_vereine}. Im Entwurf zurückgezogene Vereine zählen nicht mit.
      </p>
      {a.vereine.length === 0 ? (
        <p>Noch keine Vereine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <Sortierkopf a={a} s="name" aktiv={sortierung}>
                Verein
              </Sortierkopf>
              <th>Kennung</th>
              <th>Zugesagt</th>
              <th>Zurückgezogen</th>
              <th>Ansprechperson</th>
              <th>Eingeladen</th>
              <Sortierkopf a={a} s="teilnahmen" aktiv={sortierung}>
                Teilnahmen
              </Sortierkopf>
              <Sortierkopf a={a} s="sieben_tage" aktiv={sortierung}>
                Letzte 7 Tage
              </Sortierkopf>
              <Sortierkopf a={a} s="letzte" aktiv={sortierung}>
                Letzte Teilnahme vor Tagen
              </Sortierkopf>
              <th>Obergrenze erreicht</th>
              <th>Auffälligkeiten</th>
              <th>Handlungen</th>
            </tr>
          </thead>
          <tbody>
            {vereinsZeilen(a, sortierung, new Date()).map((z) => (
              <VereinZeile key={z.v.aktion_je_verein_id} a={a} z={z} />
            ))}
          </tbody>
        </table>
      )}
      {offen > 0 && (
        <Formular aktion={alleEinladenAktion} knopf={`Alle noch nicht eingeladenen einladen (${offen})`} texte={ALLE_EINGELADEN}>
          {aktion}
        </Formular>
      )}

      {a.zustand !== "beendet" && (
        <>
          <h2>Vereine hinzufügen</h2>
          {a.verfuegbar.length === 0 ? (
            <p>Alle bekannten Vereine sind schon in dieser Aktion.</p>
          ) : (
            <Formular aktion={vereineHinzufuegenAktion} knopf="Hinzufügen" texte={HINZUGEFUEGT}>
              {aktion}
              {a.verfuegbar.map((v) => (
                <p key={v.id}>
                  <label>
                    <input type="checkbox" name={FELD.verein} value={v.id} /> {v.name}
                  </label>
                </p>
              ))}
            </Formular>
          )}
        </>
      )}
    </>
  );
}

type Suche = Promise<Record<string, string | string[] | undefined>>;

async function Inhalt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Suche }) {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  const { id } = await params;
  const sortierung = sortierungLesen((await searchParams).sortierung);
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: AktionSeite | null | "aus";
  let freigaben: FreigabenDerAktion | null = null;
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      seite = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      seite = await aktionLesen(d, token, id);
      if (seite) freigaben = await freigabenLesen(d, token, id);
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_aktion", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (seite === "aus") return <p>{AUS_TEXT}</p>;
  if (!seite || !freigaben) {
    return (
      <p>
        Diese Aktion gibt es nicht, oder du bist nicht angemeldet. <Link href="/betrieb/aktionen">Zur Liste</Link>
      </p>
    );
  }
  return <Bereich a={seite} f={freigaben} sortierung={sortierung} />;
}

export default function BetriebAktionSeite({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Suche }) {
  return (
    <main>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
