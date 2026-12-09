import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { Seitentitel } from "@/app/_bausteine/kennzeichen";
import { Brotkrume } from "@/app/_bausteine/navigation";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { aktionenLesen, aktionLesen, type AktionSeite } from "@/lib/betrieb/aktionen";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { AUS_TEXT, LOGIN_TEXT } from "../../texte";
import { Formular } from "../../vereine/formular";
import { AktionFelder } from "../felder";
import { aktionAnlegenAktion } from "../handlungen";
import { AKTION_ANGELEGT } from "../texte";
import { VorlageWahl } from "../vorlage";

// Aktion im Entwurf anlegen (Entwurf BV5: Knopf „Aktion anlegen“ auf der Aktionsliste führt
// hierher). Formular und Handlung wie bisher. Hängt an der Sitzung, kein "use cache".

async function Inhalt({ vorlageId }: { vorlageId: Promise<string | undefined> }) {
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: Awaited<ReturnType<typeof aktionenLesen>> | "aus";
  let vorlage: AktionSeite | null = null;
  let id: string | undefined;
  try {
    const d = betriebsAbhaengigkeiten();
    const token = d ? speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value : undefined;
    seite = d ? await aktionenLesen(d, token) : "aus";
    id = await vorlageId;
    // Eine Vorlage, die nicht lädt, lässt das Formular leer, statt die Seite zu sperren.
    if (d && seite && seite !== "aus" && id)
      vorlage = await aktionLesen(d, token, id).catch((fehler) => {
        protokolliereFehler("betrieb_aktion_vorlage", fehler);
        return null;
      });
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
      <VorlageWahl aktionen={seite.aktionen} gewaehlt={vorlage} gesucht={!!id} />
      <Formular aktion={aktionAnlegenAktion} knopf="Aktion im Entwurf anlegen" texte={AKTION_ANGELEGT} behalten art="haupt">
        <AktionFelder auswahl={seite} vorlage={vorlage ?? undefined} />
      </Formular>
    </>
  );
}

export default function AktionAnlegenSeite({ searchParams }: { searchParams: Promise<{ vorlage?: string | string[] }> }) {
  // aktionLesen prüft die Kennung selbst; eine ungültige ergibt null.
  const vorlageId = searchParams.then((q) => (Array.isArray(q.vorlage) ? q.vorlage[0] : q.vorlage) || undefined);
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
