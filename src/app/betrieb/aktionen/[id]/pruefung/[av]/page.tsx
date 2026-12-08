import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import {
  gruppen,
  pruefansichtLesen,
  type GepruefteTeilnahme,
  type Gruppe,
  type Pruefansicht,
} from "@/lib/betrieb/streichen";
import { STREICH_GRUENDE, STREICH_GRUND_TEXT, type StreichGrund } from "@/lib/betrieb/streichgruende";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { zeitpunktGenau as zeitpunkt } from "../../../../texte";
import { AUS_TEXT, LOGIN_TEXT } from "../../../../texte";
import { Formular } from "../../../../vereine/formular";
import { behaltenAktion, streichenAktion, streichungAufhebenAktion } from "../../../handlungen";
import { AUFGEHOBEN, BEHALTEN, FELD, GESTRICHEN } from "../../../texte";

// Prüfansicht je Aktion und Verein (Plan 4b, Abschnitt 4): Gruppen aus den Auffälligkeiten,
// Streichen je Gruppe oder einzeln mit Grund aus der Liste, Aufheben je Teilnahme, offene
// Teilnahmen als geprüft vermerken ("Geprüft, bleibt": zählt weiter). Keine Namen,
// keine Adressen, kein IP-Prüfwert. Jedes Anzeigen ergibt einen Protokolleintrag. Kein "use cache".

const VORSCHLAG: Record<Gruppe["art"], StreichGrund> = { wegwerf: "wegwerf", ip: "haeufung", schnell: "muster" };

function GrundWahl({ vorschlag }: { vorschlag?: StreichGrund }) {
  return (
    <label>
      Grund{" "}
      <select name={FELD.grund} required defaultValue={vorschlag ?? ""}>
        {!vorschlag && <option value="">bitte wählen</option>}
        {STREICH_GRUENDE.map((g) => (
          <option key={g} value={g}>
            {STREICH_GRUND_TEXT[g]}
          </option>
        ))}
      </select>
    </label>
  );
}

function merkmale(t: GepruefteTeilnahme): string {
  const m = [
    t.wegwerf && "Wegwerf-Domain",
    t.ip_haeufung && `IP-Gruppe ${t.ip_gruppe}`,
    t.schnell && "schnell bestätigt",
  ].filter(Boolean);
  return m.length > 0 ? m.join(", ") : "–";
}

function Zellen({ t }: { t: GepruefteTeilnahme }) {
  return (
    <>
      <td>{t.kurznummer}</td>
      <td>{t.domain ?? "–"}</td>
      <td>{zeitpunkt(new Date(t.angemeldet_am))}</td>
      <td>{zeitpunkt(new Date(t.bestaetigt_am))}</td>
    </>
  );
}

const KOPF = (
  <>
    <th>Kurznummer</th>
    <th>Domain</th>
    <th>Angemeldet</th>
    <th>Bestätigt</th>
  </>
);

function gruppenTitel(g: Gruppe): string {
  if (g.art === "wegwerf") return "Wegwerf-Domain";
  if (g.art === "schnell") return "Bestätigung weniger als 10 Sekunden nach der Anmeldung";
  return `IP-Gruppe ${g.nummer}`;
}

function GruppenTeil({ p, g }: { p: Pruefansicht; g: Gruppe }) {
  return (
    <>
      <h3>{gruppenTitel(g)}</h3>
      {g.art === "ip" && (
        <p>
          Derselbe IP-Prüfwert kommt in der ganzen Aktion {g.anzahlInAktion}-mal vor, zwischen{" "}
          {zeitpunkt(new Date(g.erste!))} und {zeitpunkt(new Date(g.letzte!))}. Hier stehen nur die offenen Teilnahmen dieses Vereins.
        </p>
      )}
      <table>
        <thead>
          <tr>{KOPF}</tr>
        </thead>
        <tbody>
          {g.teilnahmen.map((t) => (
            <tr key={t.id}>
              <Zellen t={t} />
            </tr>
          ))}
        </tbody>
      </table>
      {/* Genau die gezeigten Kennungen: Der Server rechnet die Gruppe nicht neu. */}
      <Formular aktion={streichenAktion} knopf={`Diese ${g.teilnahmen.length} streichen`} texte={GESTRICHEN}>
        <input type="hidden" name={FELD.aktionJeVerein} value={p.aktion_je_verein_id} />
        {g.teilnahmen.map((t) => (
          <input key={t.id} type="hidden" name={FELD.teilnahme} value={t.id} />
        ))}
        <p>
          <GrundWahl vorschlag={VORSCHLAG[g.art]} />
        </p>
      </Formular>
      <Formular aktion={behaltenAktion} knopf={`Diese ${g.teilnahmen.length}: geprüft, bleiben`} texte={BEHALTEN}>
        <input type="hidden" name={FELD.aktionJeVerein} value={p.aktion_je_verein_id} />
        {g.teilnahmen.map((t) => (
          <input key={t.id} type="hidden" name={FELD.teilnahme} value={t.id} />
        ))}
      </Formular>
    </>
  );
}

const STAND_TEXT = { behalten: "geprüft, bleibt", aufgehoben: "Streichung aufgehoben" } as const;

/** Stand einer nicht gestrichenen Teilnahme: offen nur, wenn sie auffällig und noch nicht entschieden ist. */
function stand(t: GepruefteTeilnahme): string {
  if (t.streichung === "behalten" || t.streichung === "aufgehoben") return STAND_TEXT[t.streichung];
  return merkmale(t) === "–" ? "–" : "offen";
}

function Bereich({ p }: { p: Pruefansicht }) {
  return (
    <>
      <h1>Prüfung: {p.verein}</h1>
      <p>
        Aktion <Link href={`/betrieb/aktionen/${p.aktion_id}`} prefetch={false}>{p.aktion}</Link>
      </p>
      <p>
        Hier stehen nur zählende Teilnahmen dieses Vereins, ohne Namen und Adressen. Die Merkmale zeigen nur an, sie
        entscheiden nichts. Streichungen wirken erst in der Abrechnung; der sichtbare Zähler bleibt bis zum Stichtag
        gleich.
      </p>
      {p.abgerechnet ? (
        <>
          <p>Die Abrechnung ist eingefroren. Gestrichen wird nichts mehr; die Merkmale zeigt diese Seite nicht mehr.</p>
          <Streichzahlen p={p} />
        </>
      ) : (
        <Pruefung p={p} />
      )}
    </>
  );
}

function Streichzahlen({ p }: { p: Pruefansicht }) {
  const gruende = STREICH_GRUENDE.filter((g) => p.gestrichen_nach_grund[g]);
  if (gruende.length === 0) return <p>Keine Teilnahme gestrichen.</p>;
  return (
    <table>
      <caption>Gestrichen</caption>
      <thead>
        <tr>
          <th>Grund</th>
          <th>Anzahl</th>
        </tr>
      </thead>
      <tbody>
        {gruende.map((g) => (
          <tr key={g}>
            <td>{STREICH_GRUND_TEXT[g]}</td>
            <td>{p.gestrichen_nach_grund[g]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Pruefung({ p }: { p: Pruefansicht }) {
  const g = gruppen(p.teilnahmen);
  const offen = p.teilnahmen.filter((t) => t.streichung !== "gestrichen");
  const gestrichen = p.teilnahmen.filter((t) => t.streichung === "gestrichen");
  return (
    <>
      {(p.status !== "freigeschaltet" || new Date() < new Date(p.beginn)) && (
        <p>Streichen und Vermerken geht erst ab dem Beginn einer freigeschalteten Aktion.</p>
      )}

      <h2>Auffällige Gruppen</h2>
      {g.length === 0 ? <p>Keine offenen Auffälligkeiten.</p> : g.map((x) => <GruppenTeil key={`${x.art}-${x.nummer ?? 0}`} p={p} g={x} />)}

      <h2>Alle zählenden Teilnahmen ({offen.length})</h2>
      {offen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <Formular aktion={streichenAktion} knopf="Ausgewählte streichen" texte={GESTRICHEN}>
          <input type="hidden" name={FELD.aktionJeVerein} value={p.aktion_je_verein_id} />
          <table>
            <thead>
              <tr>
                <th>Auswahl</th>
                {KOPF}
                <th>Merkmale</th>
                <th>Stand</th>
              </tr>
            </thead>
            <tbody>
              {offen.map((t) => (
                <tr key={t.id}>
                  <td>
                    <input type="checkbox" name={FELD.teilnahme} value={t.id} aria-label={`Teilnahme ${t.kurznummer}`} />
                  </td>
                  <Zellen t={t} />
                  <td>{merkmale(t)}</td>
                  <td>{stand(t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            <GrundWahl />
          </p>
        </Formular>
      )}

      <h2>Gestrichen ({gestrichen.length})</h2>
      {gestrichen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              {KOPF}
              <th>Grund</th>
              <th>Handlungen</th>
            </tr>
          </thead>
          <tbody>
            {gestrichen.map((t) => (
              <tr key={t.id}>
                <Zellen t={t} />
                <td>{t.grund ? STREICH_GRUND_TEXT[t.grund] : "–"}</td>
                <td>
                  <Formular aktion={streichungAufhebenAktion} knopf="Streichung aufheben" texte={AUFGEHOBEN}>
                    <input type="hidden" name={FELD.teilnahme} value={t.id} />
                  </Formular>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

async function Inhalt({ params }: { params: Promise<{ id: string; av: string }> }) {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  const { id, av } = await params;
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: Pruefansicht | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    seite = d ? await pruefansichtLesen(d, speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value, av) : "aus";
  } catch (fehler) {
    protokolliereFehler("betrieb_pruefung", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (seite === "aus") return <p>{AUS_TEXT}</p>;
  if (!seite || seite.aktion_id !== id) {
    return (
      <p>
        Diese Prüfansicht gibt es nicht, oder du bist nicht angemeldet. <Link href="/betrieb/aktionen">Zur Liste</Link>
      </p>
    );
  }
  return <Bereich p={seite} />;
}

export default function BetriebPruefungSeite({ params }: { params: Promise<{ id: string; av: string }> }) {
  return (
    <main>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
