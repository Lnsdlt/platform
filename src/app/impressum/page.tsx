import { RechtstextAbschnitte, RechtstextKopf } from "@/app/_teile/rechtstext";
import { IMPRESSUM } from "@/lib/rechtstexte/texte";

// Impressum (Plan Bauschritt 5, 5-E). Statisch, versioniert in src/lib/rechtstexte/texte.ts.
export default function ImpressumSeite() {
  return (
    <main>
      <RechtstextKopf text={IMPRESSUM} />
      <RechtstextAbschnitte text={IMPRESSUM} />
    </main>
  );
}
