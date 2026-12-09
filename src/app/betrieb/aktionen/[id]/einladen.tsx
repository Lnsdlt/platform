import { META, Panel } from "@/app/_bausteine/kennzeichen";
import { Textlink } from "@/app/_bausteine/tabelle";
import type { AktionSeite } from "@/lib/betrieb/aktionen";
import { Formular } from "../../vereine/formular";
import { alleEinladenAktion } from "../handlungen";
import { ALLE_EINGELADEN, FELD } from "../texte";

// Vorschau vor dem Einladen (docs/plan-pilot.md, PR 5): wer die Mail bekommt, wer schon zugesagt
// hat, wer keine bekommt und wozu die Mail dient. Geschickt wird genau an die gezeigten Vereine;
// was inzwischen eingeladen wurde, überspringt der Server. Ohne JavaScript bedienbar.

export function EinladenVorschau({ a }: { a: AktionSeite }) {
  const aktiv = a.vereine.filter((v) => !v.zurueckgezogen && !v.eingeladen);
  const empfaenger = aktiv.filter((v) => v.ansprechperson);
  const ohnePerson = aktiv.filter((v) => !v.ansprechperson);
  const zugesagt = empfaenger.filter((v) => v.zugesagt).length;
  // Nichts mehr offen, etwa gleich nach dem Einladen: Das bleibt als Ergebnis stehen.
  if (empfaenger.length === 0 && ohnePerson.length === 0)
    return (
      <Panel label="Einladen">
        <div id="einladen" role="status" className="flex scroll-mt-4 flex-wrap items-center gap-4 text-[14px]">
          <p className="m-0 font-semibold">Alle Vereine mit Ansprechperson sind eingeladen.</p>
          <Textlink href={`/betrieb/aktionen/${a.id}`} leise>
            Schließen
          </Textlink>
        </div>
      </Panel>
    );
  return (
    <Panel label="Einladen">
      <div id="einladen" className="flex scroll-mt-4 flex-col gap-4">
        <h2 className="m-0 text-[16px] leading-snug font-semibold">Einladen: Vorschau</h2>
        <p className="m-0 max-w-[760px] text-[14px]">
          Die Mail nennt die Aktion und enthält einen Link in den Vereinsbereich. Dort sieht der Verein Betrag und Zeitraum
          und sagt zu.
          {zugesagt > 0 &&
            ` ${zugesagt === 1 ? "Ein Verein hat schon zugesagt. Er bekommt" : `${zugesagt} Vereine haben schon zugesagt. Sie bekommen`} die Mail trotzdem, weil sie der Zugang zur Aktion ist.`}
        </p>
        <div className="grid gap-x-8 gap-y-4 lg:grid-cols-2">
          <section aria-labelledby="einladen-mail" className="flex flex-col gap-1">
            <h3 id="einladen-mail" className="m-0 text-[14px] font-semibold">
              Bekommen die Mail ({empfaenger.length})
            </h3>
            {empfaenger.length === 0 ? (
              <p className="m-0 text-[14px]">Keiner.</p>
            ) : (
              <ul className="m-0 list-none p-0 text-[14px]">
                {empfaenger.map((v) => (
                  <li key={v.aktion_je_verein_id} className="grid min-h-11 grid-cols-[1fr_auto] items-center gap-x-4 border-t border-linie-stark py-1 last:border-b">
                    <span className="font-semibold">{v.name}</span>
                    {v.zugesagt && <span className={META}>hat schon zugesagt</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {ohnePerson.length > 0 && (
            <section aria-labelledby="einladen-ohne" className="flex flex-col gap-1">
              <h3 id="einladen-ohne" className="m-0 text-[14px] font-semibold">
                Bekommen keine Mail: ohne Ansprechperson ({ohnePerson.length})
              </h3>
              <ul className="m-0 list-none p-0 text-[14px]">
                {ohnePerson.map((v) => (
                  <li key={v.aktion_je_verein_id} className="grid min-h-11 grid-cols-[1fr_auto] items-center gap-x-4 border-t border-linie-stark py-1 last:border-b">
                    <span className="font-semibold">{v.name}</span>
                    <Textlink href={`/betrieb/vereine/${v.verein_id}#ansprechperson`}>Ansprechperson ergänzen</Textlink>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {empfaenger.length > 0 && (
            <Formular
              aktion={alleEinladenAktion}
              knopf={empfaenger.length === 1 ? "1 Verein einladen" : `${empfaenger.length} Vereine einladen`}
              texte={ALLE_EINGELADEN}
              art="haupt"
            >
              <input type="hidden" name={FELD.aktion} value={a.id} />
              {empfaenger.map((v) => (
                <input key={v.aktion_je_verein_id} type="hidden" name={FELD.aktionJeVerein} value={v.aktion_je_verein_id} />
              ))}
            </Formular>
          )}
          <Textlink href={`/betrieb/aktionen/${a.id}`} leise>
            Abbrechen
          </Textlink>
        </div>
      </div>
    </Panel>
  );
}
