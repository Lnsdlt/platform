import { META } from "@/app/_bausteine/kennzeichen";
import { KNOPF_NEBEN } from "@/app/_bausteine/knoepfe";
import { fehlendeRegeln, type AktionInListe, type AktionSeite } from "@/lib/betrieb/aktionen";

// Wahl der Vorlage (docs/plan-pilot.md, Entscheidung 2): ein gewöhnliches Formular mit GET, ohne
// JavaScript. Erst die Wahl füllt die Regeln vor; ohne Wahl bleibt alles, wie es ist.

export function VorlageWahl({
  aktionen,
  gewaehlt,
  gesucht,
}: {
  aktionen: Pick<AktionInListe, "id" | "titel">[];
  /** Die geladene Vorlage, oder null. */
  gewaehlt: AktionSeite | null;
  /** Ob eine Vorlage angefragt war (auch wenn sie nicht gefunden wurde). */
  gesucht: boolean;
}) {
  if (aktionen.length === 0) return null;
  const ohneRegeln = gewaehlt && fehlendeRegeln(gewaehlt).length > 0;
  return (
    <form method="get" className="flex flex-col gap-2 rounded-xl bg-creme p-5">
      <p className="m-0! text-[16px] font-semibold">Regeln aus einer früheren Aktion übernehmen</p>
      <p id="vorlage-hinweis" className={`m-0! ${META} text-[14px]`}>
        Erst die Vorlage wählen, dann den Rest ausfüllen. Übernommen werden Fristen, Einwilligung, Texte und Verlosung.
        Textversion und Kopplung vor der Freigabe prüfen.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <p className="m-0! min-w-[240px] flex-1">
          <label>
            Vorlage
            <select name="vorlage" defaultValue={gewaehlt?.id ?? ""} aria-describedby="vorlage-hinweis">
              <option value="">Keine</option>
              {aktionen.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.titel}
                </option>
              ))}
            </select>
          </label>
        </p>
        <button type="submit" className={KNOPF_NEBEN}>
          Regeln übernehmen
        </button>
      </div>
      {/* Kein role="status": Die Zeile steht schon beim Laden da und würde nicht angesagt. */}
      {gewaehlt && !ohneRegeln && <p className="m-0! text-[14px] font-semibold">Regeln aus „{gewaehlt.titel}“ sind unten eingetragen.</p>}
      {gewaehlt && ohneRegeln && (
        <p className="m-0! text-[14px] font-semibold">
          „{gewaehlt.titel}“ hat selbst noch nicht alle Regeln. Eingetragen ist nur, was dort steht.
        </p>
      )}
      {gesucht && !gewaehlt && <p className="m-0! text-[14px] font-semibold">Diese Vorlage gibt es nicht. Das Formular ist unverändert.</p>}
    </form>
  );
}
