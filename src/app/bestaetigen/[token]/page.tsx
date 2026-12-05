import { Suspense } from "react";
import { istBestaetigungslink } from "@/lib/anmeldung/bestaetigen";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { bestaetigenAktion } from "../aktionen";
import { ERGEBNIS_TEXT } from "../texte";
import { BestaetigenFormular } from "./formular";

// Schlichtes HTML ohne eigene Gestaltung [P4]. Der Aufruf des Links bestätigt noch nichts,
// erst der Knopf (POST) [P1]. So lösen Sicherheitsfilter in Mailprogrammen nichts aus.

async function Inhalt({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (fanVorgaengeGesperrt()) return <p>{ERGEBNIS_TEXT.gesperrt}</p>;
  let stand: "gueltig" | "ungueltig" | "ohne_datenbank" | "fehler";
  try {
    const d = serverAbhaengigkeiten();
    stand = !d ? "ohne_datenbank" : (await istBestaetigungslink(d, token)) ? "gueltig" : "ungueltig";
  } catch (fehler) {
    protokolliereFehler("bestaetigungsseite", fehler);
    stand = "fehler";
  }
  if (stand === "ohne_datenbank") return <p>Die Datenbank ist noch nicht eingerichtet.</p>;
  if (stand === "fehler") return <p>{ERGEBNIS_TEXT.fehler}</p>;
  if (stand === "ungueltig") return <p>{ERGEBNIS_TEXT.ungueltig}</p>;
  return <BestaetigenFormular aktion={bestaetigenAktion.bind(null, token)} />;
}

export default function BestaetigenSeite({ params }: PageProps<"/bestaetigen/[token]">) {
  return (
    <main>
      <h1>Teilnahme bestätigen</h1>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
