import { connection } from "next/server";
import { Suspense } from "react";
import { RechtstextAbschnitte, RechtstextKopf } from "@/app/_teile/rechtstext";
import { ladeDatenschutzhinweise, type Datenschutzhinweis, type HinweisArt } from "@/lib/rechtstexte/hinweise";
import { DATENSCHUTZERKLAERUNG } from "@/lib/rechtstexte/texte";
import { serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { absaetze } from "@/app/aktion/[kennung]/texte";

// Datenschutzerklärung (Plan Bauschritt 5, 5-E): der allgemeine Teil aus
// src/lib/rechtstexte/texte.ts, darunter die vorhandenen Hinweise für Fans, Vereine und Sponsoren
// aus der Datenbank, je die neueste Version. Sie werden nicht doppelt geschrieben.

const UEBERSCHRIFT: Record<HinweisArt, string> = {
  fan: "Für Fans, die bei einer Aktion mitmachen",
  verein: "Für Ansprechpersonen der Vereine",
  sponsor: "Für Personen beim Sponsor",
};

const ZUSATZ: Record<HinweisArt, string> = {
  fan: "Maßgeblich ist die Fassung, die bei deiner Anmeldung galt. Sie steht auf der Aktionsseite.",
  verein: "Diesen Hinweis bekommst du auch mit der Einladung deines Vereins.",
  sponsor: "Diesen Hinweis bekommst du auch mit der Bitte um Freigabe.",
};

async function lade(): Promise<Datenschutzhinweis[] | "ohne_datenbank" | "fehler"> {
  try {
    const d = serverAbhaengigkeiten();
    return d ? await ladeDatenschutzhinweise(d.sql) : "ohne_datenbank";
  } catch (fehler) {
    protokolliereFehler("datenschutzhinweise", fehler);
    return "fehler";
  }
}

async function Hinweise() {
  await connection();
  const hinweise = await lade();
  if (hinweise === "ohne_datenbank") return <p>Die Datenbank ist noch nicht eingerichtet.</p>;
  if (hinweise === "fehler") {
    return <p role="alert">Die Hinweise lassen sich gerade nicht laden. Bitte versuch es später noch einmal.</p>;
  }
  return hinweise.map((h) => (
    <section key={h.art}>
      <h2>{UEBERSCHRIFT[h.art]}</h2>
      <p>
        Hinweis in Version {h.version}. {ZUSATZ[h.art]}
      </p>
      {absaetze(h.text).map((absatz, i) => (
        <p key={i}>{absatz}</p>
      ))}
    </section>
  ));
}

export default function DatenschutzSeite() {
  return (
    <main>
      <RechtstextKopf text={DATENSCHUTZERKLAERUNG} />
      <RechtstextAbschnitte text={DATENSCHUTZERKLAERUNG} />
      <noscript>
        <p>Die Hinweise für Fans, Vereine und Sponsoren werden nachgeladen und brauchen JavaScript.</p>
      </noscript>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Hinweise />
      </Suspense>
    </main>
  );
}
