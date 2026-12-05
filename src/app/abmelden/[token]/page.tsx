import { Suspense } from "react";
import { KnopfFormular } from "@/app/_teile/knopf-formular";
import { istFanLink } from "@/lib/fan/links";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { abmeldenAktion } from "../aktionen";
import { ABMELDE_TEXT } from "../texte";

// Schlichtes HTML ohne eigene Gestaltung [P4]. Der Aufruf des Links ändert nichts, erst der
// Knopf (POST) [P1].

async function Inhalt({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (fanVorgaengeGesperrt()) return <p>{ABMELDE_TEXT.gesperrt}</p>;
  let stand: "gueltig" | "ungueltig" | "ohne_datenbank" | "fehler";
  try {
    const d = serverAbhaengigkeiten();
    stand = !d ? "ohne_datenbank" : (await istFanLink(d, token, "abmelden")) ? "gueltig" : "ungueltig";
  } catch (fehler) {
    protokolliereFehler("abmeldeseite", fehler);
    stand = "fehler";
  }
  if (stand === "ohne_datenbank") return <p>Die Datenbank ist noch nicht eingerichtet.</p>;
  if (stand === "fehler") return <p>{ABMELDE_TEXT.fehler}</p>;
  if (stand === "ungueltig") return <p>{ABMELDE_TEXT.ungueltig}</p>;
  return (
    <>
      <p>
        Mit dem Knopf widerrufst du deine Einwilligung in Werbung von diesem Verein. Deine Teilnahme an der Aktion
        zählt weiter.
      </p>
      <KnopfFormular aktion={abmeldenAktion.bind(null, token)} knopf="Keine Werbung mehr" texte={ABMELDE_TEXT} />
    </>
  );
}

export default function AbmeldenSeite({ params }: PageProps<"/abmelden/[token]">) {
  return (
    <main>
      <h1>Keine Mails mehr</h1>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
