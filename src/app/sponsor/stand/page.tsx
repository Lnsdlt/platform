import { standAktion } from "./aktionen";
import { Stand } from "./stand";

// Ziel des Sponsor-Links: /sponsor/stand#<token> (Plan 4b, Abschnitt 10). Die Seite selbst kennt das
// Token nicht. Kopfzeilen (no-store, kein Einbetten, kein Referrer) setzt next.config.ts, noindex
// das Layout. Kein "use cache".
export default function SponsorStandSeite() {
  return (
    <main>
      <h1>Bericht zur Aktion</h1>
      <Stand laden={standAktion} />
    </main>
  );
}
