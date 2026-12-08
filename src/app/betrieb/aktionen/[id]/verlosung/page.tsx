import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { verlosungLesen, type Los, type LosZustand, type Verlosung } from "@/lib/betrieb/verlosung";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { AUS_TEXT, LOGIN_TEXT, zeitpunkt } from "../../../texte";
import { Formular } from "../../../vereine/formular";
import { ReiterKopf } from "../reiter-kopf";
import {
  auslosenAktion,
  gewinnerBenachrichtigenAktion,
  losVerfallenAktion,
  preisUebergebenAktion,
} from "../../handlungen";
import {
  AUSGELOST,
  FELD,
  GEWINNER_BENACHRICHTIGT,
  GEWINNER_HINWEIS,
  LOS_VERFALLEN,
  PREIS_UEBERGEBEN,
  VERLOSUNG_HINWEIS,
} from "../../texte";

// Verlosung einer Aktion (Plan 4b, Abschnitt 9): Auslosen, Gewinner benachrichtigen, Verfallen
// und Übergeben. Je Los nur Rang und Kurznummer, nie Name oder Adresse. Kein "use cache".

const ZUSTAND: Record<LosZustand, string> = {
  aktiv: "Gewinner",
  abgelaufen: "Kein Gewinner mehr, Frist für Gewinner abgelaufen",
  wartend: "Ersatz, wartet",
  verfallen: "verfallen",
  uebergeben: "Preis übergeben",
};

function Zeile({ l, v }: { l: Los; v: Verlosung }) {
  const antwortVorbei = l.antwort_bis !== null && new Date(v.jetzt) >= new Date(l.antwort_bis);
  const los = <input type="hidden" name={FELD.los} value={l.id} />;
  const aktiv = l.zustand === "aktiv";
  return (
    <tr>
      <td>{l.rang}</td>
      <td>{l.kurznummer}</td>
      <td>
        {ZUSTAND[l.zustand]}
        {l.daten_geloescht ? ", Daten gelöscht" : ""}
        {l.erledigt_am ? `, am ${zeitpunkt(new Date(l.erledigt_am))}` : ""}
      </td>
      <td>{l.benachrichtigt_am ? zeitpunkt(new Date(l.benachrichtigt_am)) : "–"}</td>
      <td>{l.antwort_bis ? zeitpunkt(new Date(l.antwort_bis)) : "–"}</td>
      <td>
        {/* Nur bis zur ersten erfolgreichen Mail: Die Antwortfrist läuft ab dieser, eine neue Mail nennte eine falsche Frist. */}
        {/* Ohne Knopf bleibt nach dem Versand nur die Meldung stehen. */}
        {aktiv && !l.daten_geloescht && (
          <Formular
            aktion={gewinnerBenachrichtigenAktion}
            knopf="Gewinnermail schicken" art="neben" knopfZusatz={`Rang ${l.rang}`}
            texte={GEWINNER_BENACHRICHTIGT}
            ohneKnopf={!!l.benachrichtigt_am}
          >
            {los}
          </Formular>
        )}
        {aktiv && (l.daten_geloescht || !l.benachrichtigt_am || antwortVorbei) && (
          <Formular aktion={losVerfallenAktion} knopf="Verfallen" art="neben" knopfZusatz={`Rang ${l.rang}`} texte={LOS_VERFALLEN}>
            {los}
          </Formular>
        )}
        {(aktiv || l.zustand === "abgelaufen") && (
          <Formular aktion={preisUebergebenAktion} knopf="Preis übergeben" art="neben" knopfZusatz={`Rang ${l.rang}`} texte={PREIS_UEBERGEBEN}>
            {los}
          </Formular>
        )}
      </td>
    </tr>
  );
}

function Ziehung({ v }: { v: Verlosung }) {
  const z = v.ziehung!;
  const ohne = z.ohne_gewinner;
  const fristOffen = new Date(v.jetzt) < new Date(z.frist_bis);
  return (
    <>
      <p>
        Ausgelost am {zeitpunkt(new Date(z.zeitpunkt))} unter {z.lose} {z.lose === 1 ? "Los" : "Losen"}. Frist für
        Gewinner bis {zeitpunkt(new Date(z.frist_bis))}
        {fristOffen ? "." : ": abgelaufen. Es rückt niemand mehr nach und es geht keine Mail mehr hinaus."}
      </p>
      <p>{GEWINNER_HINWEIS}</p>
      {z.gezogen.length > 0 && (
        <div role="region" aria-label="Gezogene Lose, Tabelle" tabIndex={0} className="relative max-w-full overflow-x-auto">
        <table>
          <thead>
            <tr>
              <th scope="col">Rang</th>
              <th scope="col">Kurznummer</th>
              <th scope="col">Stand</th>
              <th scope="col">Erste Mail</th>
              <th scope="col">Antwort bis</th>
              <th scope="col">Handlung</th>
            </tr>
          </thead>
          <tbody>
            {z.gezogen.map((l) => (
              <Zeile key={l.id} l={l} v={v} />
            ))}
          </tbody>
        </table>
        </div>
      )}
      {ohne > 0 && (
        <p>
          {ohne === 1 ? "Ein Platz" : `${ohne} Plätze`}: Kein Gewinner mehr.
        </p>
      )}
    </>
  );
}

function Bereich({ v }: { v: Verlosung }) {
  const vorbei = new Date(v.jetzt) >= new Date(v.auslosen_bis);
  return (
    <>
      {!v.verlosung ? (
        <p>Diese Aktion hat keine Verlosung.</p>
      ) : (
        <>
          <p>
            Preis: {v.preis}. Gewinner: {v.gewinner}. Antwortfrist: {v.antwort_tage} Tage ab der ersten Mail.
          </p>
          {v.ziehung ? (
            <Ziehung v={v} />
          ) : (
            <>
              <p>{VERLOSUNG_HINWEIS}</p>
              <p>
                {!v.eingefroren
                  ? "Ausgelost wird erst nach dem Einfrieren der Abrechnung."
                  : vorbei
                    ? "Die Löschfrist ist vorbei, Auslosen geht nicht mehr."
                    : `Auslosen geht bis ${zeitpunkt(new Date(v.auslosen_bis))}.`}
              </p>
            </>
          )}
          {/* Bleibt nach dem Auslosen stehen, damit die Meldung sichtbar bleibt. */}
          <Formular
            aktion={auslosenAktion}
            knopf="Auslosen"
            texte={AUSGELOST}
            ohneKnopf={!!v.ziehung || !v.eingefroren || vorbei}
            art="haupt"
          >
            <input type="hidden" name={FELD.aktion} value={v.aktion_id} />
          </Formular>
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
  let v: Verlosung | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    v = d ? await verlosungLesen(d, speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value, id) : "aus";
  } catch (fehler) {
    protokolliereFehler("betrieb_verlosung", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (v === "aus") return <p>{AUS_TEXT}</p>;
  if (!v) {
    return (
      <p>
        Diese Aktion gibt es nicht, oder du bist nicht angemeldet. <Link href="/betrieb/aktionen">Zur Liste</Link>
      </p>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <ReiterKopf id={id} aktiv="verlosung" />
      <Bereich v={v} />
    </div>
  );
}

export default function BetriebVerlosungSeite({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main className="min-w-0">
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
