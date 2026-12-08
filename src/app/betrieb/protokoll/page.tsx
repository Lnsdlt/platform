import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { betriebsCookie, protokollLesen, type ProtokollEintrag } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { Seitentitel } from "@/app/_bausteine/kennzeichen";
import { ProtokollTabelle } from "../protokoll-tabelle";
import { AUS_TEXT, LOGIN_TEXT } from "../texte";

// Betriebsprotokoll zum Lesen (Plan 4a, Abschnitt 1). Nur mit Sitzung, kein "use cache".

async function Inhalt() {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let eintraege: ProtokollEintrag[] | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      eintraege = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      eintraege = await protokollLesen(d, token);
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_protokoll", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (eintraege === "aus") return <p>{AUS_TEXT}</p>;
  if (!eintraege) {
    return (
      <p>
        Du bist nicht angemeldet. <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
      </p>
    );
  }
  return <ProtokollTabelle eintraege={eintraege} />;
}

export default function BetriebProtokollSeite() {
  return (
    <main className="flex min-w-0 flex-col gap-7">
      <Seitentitel>Protokoll</Seitentitel>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
