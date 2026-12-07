import { freigebenAktion, vorschauAktion } from "./aktionen";
import { Freigabe } from "./freigabe";

// Ziel des Links aus der Mail: /sponsor/freigabe#<token> (Plan 4a, Abschnitt 5). Die Seite selbst
// kennt das Token nicht. Kopfzeilen (no-store, kein Einbetten, kein Referrer) setzt
// next.config.ts. Kein "use cache".
export default function SponsorFreigabeSeite() {
  return (
    <main>
      <h1>Freigabe einer Aktion</h1>
      <Freigabe vorschauLaden={vorschauAktion} freigeben={freigebenAktion} />
    </main>
  );
}
