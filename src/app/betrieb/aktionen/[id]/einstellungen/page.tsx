import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { META } from "@/app/_bausteine/kennzeichen";
import { TABELLE, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import { istKampagnentyp } from "@/kampagnentypen";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { aktionLesen, type AktionSeite } from "@/lib/betrieb/aktionen";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { euro } from "@/lib/geld";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { AUS_TEXT, LOGIN_TEXT, zeitpunkt } from "../../../texte";
import { Formular } from "../../../vereine/formular";
import { AktionFelder } from "../../felder";
import { aktionSpeichernAktion } from "../../handlungen";
import { AKTION_GESPEICHERT, FELD, KAMPAGNENTYP_TEXT } from "../../texte";
import { AktionsKopf } from "../kopf";

// Reiter „Einstellungen“ einer Aktion (Entwurf BV5): im Entwurf das Formular, danach die
// gesperrten Werte zum Lesen. Hängt an der Sitzung, kein "use cache".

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
    <table className={TABELLE}>
      <tbody>
        {zeilen.map(([name, wert]) => (
          <tr key={name}>
            <th scope="row" className={`${ZEILENKOPF} w-1/2 font-normal`}>
              {name}
            </th>
            <td className={`${ZELLE} font-semibold`}>{wert}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}


async function Inhalt({ params }: { params: Promise<{ id: string }> }) {
  const speicher = await cookies();
  const { id } = await params;
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let a: AktionSeite | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    a = d ? await aktionLesen(d, speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value, id) : "aus";
  } catch (fehler) {
    protokolliereFehler("betrieb_aktion_einstellungen", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (a === "aus") return <p>{AUS_TEXT}</p>;
  if (!a)
    return (
      <p>
        Diese Aktion gibt es nicht, oder du bist nicht angemeldet. <Link href="/betrieb/aktionen">Zur Liste</Link>
      </p>
    );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <AktionsKopf a={a} zahlen={[]} aktiv="einstellungen" />
      {a.status === "entwurf" ? (
        <section className="flex max-w-[720px] flex-col gap-2">
          <p className={`m-0 ${META} text-[14px]`}>
            Bis zur Freischaltung änderbar. Geänderte Werte, denen ein Verein zugesagt hat, setzen seine Zusage zurück.
          </p>
          <Formular aktion={aktionSpeichernAktion} knopf="Speichern" texte={AKTION_GESPEICHERT} behalten art="neben">
            <input type="hidden" name={FELD.aktion} value={a.id} />
            <AktionFelder auswahl={a} a={a} />
          </Formular>
        </section>
      ) : (
        <section className="flex max-w-[720px] flex-col gap-2">
          <p className={`m-0 ${META} text-[14px]`}>Freigeschaltet. Die Einstellungen sind gesperrt.</p>
          <Einstellungen a={a} />
        </section>
      )}
    </div>
  );
}

export default function AktionEinstellungenSeite({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="min-w-0">
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
