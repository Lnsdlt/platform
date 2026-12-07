import type { Aktionsseite } from "@/lib/aktion/aktionsseite";
import type { FormularAntwort } from "@/lib/anmeldung/antwort";
import { AnmeldeFormular } from "./formular";
import { Stand } from "./stand";
import { einleitung, zeitpunkt } from "./texte";

// Darstellung der laufenden Aktionsseite ohne Datenbankzugriff (Plan 4a, Abschnitt 5). Die Seite
// ruft sie mit echten Daten auf, die Vorschau für den Sponsor mit Musterdaten und ohne aktion.

type Aktion = (vorher: FormularAntwort | null, formData: FormData) => Promise<FormularAntwort>;

/** Ohne aktion ist das Formular nur Ansicht und sendet nichts ab. */
export function Laeuft({
  seite,
  aktion,
  erneuern,
}: {
  seite: Extract<Aktionsseite, { art: "laeuft" }>;
  aktion?: Aktion;
  erneuern?: () => Promise<string | null>;
}) {
  return (
    <>
      <h1>{seite.kopf.titel}</h1>
      <p>
        {einleitung(seite.kopf, seite.stand)} Mach mit bis {zeitpunkt(seite.ende)}.
      </p>
      <Stand stand={seite.stand} verein={seite.kopf.verein} einladen />
      <h2>Mitmachen</h2>
      <AnmeldeFormular formular={seite.formular} aktion={aktion} erneuern={erneuern} />
    </>
  );
}
