import { Suspense } from "react";
import { KnopfFormular } from "@/app/_teile/knopf-formular";
import { istFanLink } from "@/lib/fan/links";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { loeschenAktion } from "../aktionen";
import { LOESCH_TEXT } from "../texte";

// Schlichtes HTML ohne eigene Gestaltung [P4]. Der Aufruf des Links löscht nichts, erst der
// Knopf (POST) [P1].

async function Inhalt({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (fanVorgaengeGesperrt()) return <p>{LOESCH_TEXT.gesperrt}</p>;
  let stand: "gueltig" | "ungueltig" | "ohne_datenbank" | "fehler";
  try {
    const d = serverAbhaengigkeiten();
    stand = !d ? "ohne_datenbank" : (await istFanLink(d, token, "loeschen")) ? "gueltig" : "ungueltig";
  } catch (fehler) {
    protokolliereFehler("loeschseite", fehler);
    stand = "fehler";
  }
  if (stand === "ohne_datenbank") return <p>Die Datenbank ist noch nicht eingerichtet.</p>;
  if (stand === "fehler") return <p>{LOESCH_TEXT.fehler}</p>;
  if (stand === "ungueltig") return <p>{LOESCH_TEXT.ungueltig}</p>;
  return (
    <>
      <p>
        Mit dem Knopf löschst du deinen Namen und deine E-Mail-Adresse bei allen Vereinen, bei denen du mit dieser
        Adresse angemeldet bist. Bestätigte Teilnahmen zählen weiter für den Verein, als Zahl ohne Namen und Adresse.
        Nicht bestätigte Anmeldungen werden ganz gelöscht. Das lässt sich nicht rückgängig machen.
      </p>
      <KnopfFormular aktion={loeschenAktion.bind(null, token)} knopf="Meine Daten löschen" texte={LOESCH_TEXT} />
    </>
  );
}

export default function LoeschenSeite({ params }: PageProps<"/loeschen/[token]">) {
  return (
    <main>
      <h1>Deine Daten löschen</h1>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
