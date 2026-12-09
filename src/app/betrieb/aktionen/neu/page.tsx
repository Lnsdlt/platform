import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { META, Seitentitel } from "@/app/_bausteine/kennzeichen";
import { Brotkrume } from "@/app/_bausteine/navigation";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { aktionenLesen } from "@/lib/betrieb/aktionen";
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
// hierher). Nur der kurze Einstieg; die Regeln folgen unter „Einstellungen“ (docs/plan-pilot.md).
// Hängt an der Sitzung, kein "use cache".

async function Inhalt() {
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: Awaited<ReturnType<typeof aktionenLesen>> | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    seite = d ? await aktionenLesen(d, speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value) : "aus";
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
      <p className={`m-0 max-w-[720px] ${META} text-[14px]`}>
        Erst das Wichtigste: Sponsor, Angebot, Vergütung und Zeitraum. Die Regeln (Fristen, Einwilligung, Verlosung)
        ergänzt du danach, auf Wunsch aus einer früheren Aktion.
      </p>
      <Formular aktion={aktionAnlegenAktion} knopf="Entwurf anlegen" texte={AKTION_ANGELEGT} behalten art="haupt">
        <AktionFelder auswahl={seite} teil="einstieg" />
      </Formular>
    </>
  );
}

export default function AktionAnlegenSeite() {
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
        <Inhalt />
      </Suspense>
    </main>
  );
}
