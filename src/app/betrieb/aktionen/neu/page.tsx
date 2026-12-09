import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { Seitentitel } from "@/app/_bausteine/kennzeichen";
import { Brotkrume } from "@/app/_bausteine/navigation";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { aktionenLesen, aktionLesen, type AktionInListe, type AktionSeite } from "@/lib/betrieb/aktionen";
import { kennung } from "@/lib/betrieb/vereine";
import { KNOPF_NEBEN } from "@/app/_bausteine/knoepfe";
import { META } from "@/app/_bausteine/kennzeichen";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { AUS_TEXT, LOGIN_TEXT } from "../../texte";
import { Formular } from "../../vereine/formular";
import { AktionFelder } from "../felder";
import { aktionAnlegenAktion } from "../handlungen";
import { AKTION_ANGELEGT } from "../texte";

// Aktion im Entwurf anlegen (Entwurf BV5: Knopf „Aktion anlegen“ auf der Aktionsliste führt
// hierher). Formular und Handlung wie bisher. Hängt an der Sitzung, kein "use cache".

/**
 * Wahl der Vorlage (docs/plan-pilot.md, Entscheidung 2): ein gewöhnliches Formular mit GET, ohne
 * JavaScript. Ohne Wahl bleibt das Formular leer.
 */
function VorlageWahl({ aktionen, gewaehlt }: { aktionen: AktionInListe[]; gewaehlt: AktionSeite | null }) {
  if (aktionen.length === 0) return null;
  return (
    <form method="get" className="flex flex-col gap-2 rounded-xl bg-creme p-5">
      <p className="m-0! text-[16px] font-semibold">Regeln aus einer früheren Aktion übernehmen</p>
      <p className={`m-0! ${META} text-[14px]`}>
        Übernimmt Fristen, Einwilligung, Texte, Altersabfrage und Verlosung. Sponsor, Titel, Region, Geld, Zeitraum und
        Höchstzahl trägst du immer neu ein. Prüf die Regeln vor der Freigabe.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <p className="m-0! min-w-[240px] flex-1">
          <label>
            Vorlage
            <select name="vorlage" defaultValue={gewaehlt?.id ?? ""}>
              <option value="">Keine, alles leer</option>
              {aktionen.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.titel}
                </option>
              ))}
            </select>
          </label>
        </p>
        <button type="submit" className={KNOPF_NEBEN}>
          Übernehmen
        </button>
      </div>
      {gewaehlt && (
        <p className="m-0! text-[14px]" role="status">
          Regeln aus „{gewaehlt.titel}“ sind unten eingetragen.
        </p>
      )}
    </form>
  );
}

async function Inhalt({ vorlageId }: { vorlageId: Promise<string | null> }) {
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: Awaited<ReturnType<typeof aktionenLesen>> | "aus";
  let vorlage: AktionSeite | null = null;
  try {
    const d = betriebsAbhaengigkeiten();
    const token = d ? speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value : undefined;
    seite = d ? await aktionenLesen(d, token) : "aus";
    const id = await vorlageId;
    if (d && seite && seite !== "aus" && id) vorlage = await aktionLesen(d, token, id);
  } catch (fehler) {
    protokolliereFehler("betrieb_aktion_neu", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (seite === "aus") return <p>{AUS_TEXT}</p>;
  if (!seite)
    return (
      <p>
        Du bist nicht angemeldet. <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
      </p>
    );
  if (seite.sponsoren.length === 0)
    return (
      <p>
        Lege zuerst einen Sponsor an: <Link href="/betrieb/aktionen?sponsor=neu#sponsoren">Sponsor anlegen</Link>
      </p>
    );
  return (
    <>
      <VorlageWahl aktionen={seite.aktionen} gewaehlt={vorlage} />
      <Formular aktion={aktionAnlegenAktion} knopf="Aktion im Entwurf anlegen" texte={AKTION_ANGELEGT} behalten art="haupt">
        <AktionFelder auswahl={seite} vorlage={vorlage ?? undefined} />
      </Formular>
    </>
  );
}

export default function AktionAnlegenSeite({ searchParams }: { searchParams: Promise<{ vorlage?: string | string[] }> }) {
  const vorlageId = searchParams.then((q) => kennung(Array.isArray(q.vorlage) ? q.vorlage[0] : q.vorlage));
  return (
    <main className="flex min-w-0 max-w-[720px] flex-col gap-6">
      <Brotkrume
        ziele={[
          { href: "/betrieb/aktionen", text: "Aktionen" },
          { href: "/betrieb/aktionen/neu", text: "Aktion anlegen" },
        ]}
      />
      <Seitentitel>Aktion anlegen</Seitentitel>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt vorlageId={vorlageId} />
      </Suspense>
    </main>
  );
}
