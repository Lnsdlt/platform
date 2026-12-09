import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Chip, Seitentitel, type ChipArt } from "@/app/_bausteine/kennzeichen";
import { Brotkrume } from "@/app/_bausteine/navigation";
import { KOPF, NamensLink, RECHTS, TABELLE, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import { aktionLesen, type AktionSeite } from "@/lib/betrieb/aktionen";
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
import { zeitpunkt as zeitpunktKurz, zeitpunktGenau as zeitpunkt } from "../../../../texte";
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
    <label className="flex flex-col gap-1">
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
      <th scope="row" className={`${ZEILENKOPF} tabular-nums`}>
        {t.kurznummer}
      </th>
      <td className={`${ZELLE} whitespace-nowrap`}>{t.domain ?? "–"}</td>
      <td className={`${ZELLE} whitespace-nowrap`}>{zeitpunkt(new Date(t.angemeldet_am))}</td>
      <td className={`${ZELLE} whitespace-nowrap`}>{zeitpunkt(new Date(t.bestaetigt_am))}</td>
    </>
  );
}

const SPALTEN = ["Kurznummer", "Domain", "Angemeldet", "Bestätigt"];
const KOPFZEILE = (
  <>
    {SPALTEN.map((x) => (
      <th key={x} scope="col" className={KOPF}>
        {x}
      </th>
    ))}
  </>
);

/** Tabelle im waagerecht scrollbaren Bereich (am Handy), per Tastatur erreichbar. */
function Bereichstabelle({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="relative max-w-full overflow-x-auto">
      <table className={TABELLE}>{children}</table>
    </div>
  );
}

function gruppenTitel(g: Gruppe): string {
  if (g.art === "wegwerf") return "Wegwerf-Domain";
  if (g.art === "schnell") return "Bestätigung weniger als 10 Sekunden nach der Anmeldung";
  return `IP-Gruppe ${g.nummer}`;
}

function GruppenTeil({ p, g }: { p: Pruefansicht; g: Gruppe }) {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-xl bg-creme p-5">
      <h3 className="m-0 text-[15px] leading-snug font-semibold">{gruppenTitel(g)}</h3>
      {g.art === "ip" && (
        <p className="m-0 text-[14px]">
          Derselbe IP-Prüfwert kommt in der ganzen Aktion {g.anzahlInAktion}-mal vor, zwischen{" "}
          {zeitpunkt(new Date(g.erste!))} und {zeitpunkt(new Date(g.letzte!))}. Hier stehen nur die offenen Teilnahmen dieses Vereins.
        </p>
      )}
      <Bereichstabelle label={`Teilnahmen der Gruppe, Tabelle`}>
        <thead>
          <tr>{KOPFZEILE}</tr>
        </thead>
        <tbody>
          {g.teilnahmen.map((t) => (
            <tr key={t.id}>
              <Zellen t={t} />
            </tr>
          ))}
        </tbody>
      </Bereichstabelle>
      {/* Genau die gezeigten Kennungen: Der Server rechnet die Gruppe nicht neu. */}
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2 [&>form]:flex [&>form]:flex-wrap [&>form]:items-end [&>form]:gap-3 [&_p]:my-0!">
        <Formular aktion={streichenAktion} knopf={`Diese ${g.teilnahmen.length} streichen`} texte={GESTRICHEN} art="neben" knopfZusatz={gruppenTitel(g)}>
          <input type="hidden" name={FELD.aktionJeVerein} value={p.aktion_je_verein_id} />
          {g.teilnahmen.map((t) => (
            <input key={t.id} type="hidden" name={FELD.teilnahme} value={t.id} />
          ))}
          <p>
            <GrundWahl vorschlag={VORSCHLAG[g.art]} />
          </p>
        </Formular>
        <Formular aktion={behaltenAktion} knopf={`Diese ${g.teilnahmen.length}: geprüft, bleiben`} texte={BEHALTEN} art="neben" knopfZusatz={gruppenTitel(g)}>
          <input type="hidden" name={FELD.aktionJeVerein} value={p.aktion_je_verein_id} />
          {g.teilnahmen.map((t) => (
            <input key={t.id} type="hidden" name={FELD.teilnahme} value={t.id} />
          ))}
        </Formular>
      </div>
    </section>
  );
}

const STAND_TEXT = { behalten: "geprüft, bleibt", aufgehoben: "Streichung aufgehoben" } as const;

/** Stand einer nicht gestrichenen Teilnahme: offen nur, wenn sie auffällig und noch nicht entschieden ist. */
function stand(t: GepruefteTeilnahme): string {
  if (t.streichung === "behalten" || t.streichung === "aufgehoben") return STAND_TEXT[t.streichung];
  return merkmale(t) === "–" ? "–" : "offen";
}

/** Zähler-Chips über der Prüfung (BV5): offen auffällig, gestrichen, geprüft, aufgehoben. */
function Zaehler({ p }: { p: Pruefansicht }) {
  const anzahl = (x: GepruefteTeilnahme["streichung"]) => p.teilnahmen.filter((t) => t.streichung === x).length;
  const z: [number, string, ChipArt][] = [
    // Offen auffällig: mit Merkmal und ohne Eintrag (nicht gestrichen, nicht aufgehoben, nicht als geprüft vermerkt).
    [new Set(gruppen(p.teilnahmen).flatMap((g) => g.teilnahmen.map((t) => t.id))).size, "offen auffällig", "achtung"],
    [anzahl("gestrichen"), "gestrichen", "neutral"],
    [anzahl("behalten"), "geprüft, bleibt", "neutral"],
    [anzahl("aufgehoben"), "Streichung aufgehoben", "neutral"],
  ];
  const sichtbar = z.filter(([n]) => n > 0);
  if (sichtbar.length === 0) return null;
  return (
    <p className="m-0 flex flex-wrap gap-1.5">
      {sichtbar.map(([n, text, art]) => (
        <Chip key={text} art={art}>{`${n} ${text}`}</Chip>
      ))}
    </p>
  );
}

function Bereich({ p, a }: { p: Pruefansicht; a: AktionSeite | null }) {
  const jetzt = new Date();
  const zeile =
    a && jetzt < new Date(a.ende) ? `Läuft bis ${zeitpunktKurz(new Date(a.ende))}` : a?.pruef_ende ? `Ende der Prüffrist ${zeitpunktKurz(new Date(a.pruef_ende))}` : null;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-col gap-3">
        <Brotkrume
          ziele={[
            { href: "/betrieb/aktionen", text: "Aktionen" },
            { href: `/betrieb/aktionen/${p.aktion_id}`, text: p.aktion },
            { href: `/betrieb/aktionen/${p.aktion_id}/pruefung/${p.aktion_je_verein_id}`, text: "Prüfung" },
          ]}
        />
        <Seitentitel>{`Prüfung: ${p.verein}`}</Seitentitel>
        <p className="m-0 text-[14px] text-grau">
          Aktion <NamensLink href={`/betrieb/aktionen/${p.aktion_id}`}>{p.aktion}</NamensLink>
          {zeile && ` · ${zeile}`}
        </p>
        <Zaehler p={p} />
        <p className="m-0 max-w-[760px] text-[14px]">
          Hier stehen nur zählende Teilnahmen dieses Vereins, ohne Namen und Adressen. Die Merkmale zeigen nur an, sie
          entscheiden nichts. Streichungen wirken erst in der Abrechnung; der sichtbare Zähler bleibt bis zum Stichtag
          gleich.
        </p>
      </div>
      {p.abgerechnet ? (
        <>
          <p className="m-0 text-[14px]">Die Abrechnung ist eingefroren. Gestrichen wird nichts mehr; die Merkmale zeigt diese Seite nicht mehr.</p>
          <Streichzahlen p={p} />
        </>
      ) : (
        <Pruefung p={p} />
      )}
    </div>
  );
}

function Streichzahlen({ p }: { p: Pruefansicht }) {
  const gruende = STREICH_GRUENDE.filter((g) => p.gestrichen_nach_grund[g]);
  if (gruende.length === 0) return <p className="m-0 text-[14px]">Keine Teilnahme gestrichen.</p>;
  return (
    <table className={`${TABELLE} max-w-[480px]`}>
      <caption className="mb-1 text-left text-[16px] font-semibold">Gestrichen</caption>
      <thead>
        <tr>
          <th scope="col" className={KOPF}>
            Grund
          </th>
          <th scope="col" className={`${KOPF} ${RECHTS}`}>
            Anzahl
          </th>
        </tr>
      </thead>
      <tbody>
        {gruende.map((g) => (
          <tr key={g}>
            <th scope="row" className={ZEILENKOPF}>
              {STREICH_GRUND_TEXT[g]}
            </th>
            <td className={`${ZELLE} ${RECHTS}`}>{p.gestrichen_nach_grund[g]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const H2 = "m-0 text-[16px] leading-snug font-semibold";

function Pruefung({ p }: { p: Pruefansicht }) {
  const g = gruppen(p.teilnahmen);
  const offen = p.teilnahmen.filter((t) => t.streichung !== "gestrichen");
  const gestrichen = p.teilnahmen.filter((t) => t.streichung === "gestrichen");
  return (
    <>
      {(p.status !== "freigeschaltet" || new Date() < new Date(p.beginn)) && (
        <p className="m-0 text-[14px]">Streichen und Vermerken geht erst ab dem Beginn einer freigeschalteten Aktion.</p>
      )}

      <section aria-labelledby="gruppen" className="flex min-w-0 flex-col gap-3">
        <h2 id="gruppen" className={H2}>
          Auffällige Gruppen
        </h2>
        {g.length === 0 ? (
          <p className="m-0 text-[14px] text-grau">Keine offenen Auffälligkeiten.</p>
        ) : (
          g.map((x) => <GruppenTeil key={`${x.art}-${x.nummer ?? 0}`} p={p} g={x} />)
        )}
      </section>

      <section aria-labelledby="gestrichen" className="flex min-w-0 flex-col gap-3">
        <h2 id="gestrichen" className={H2}>
          Gestrichen ({gestrichen.length})
        </h2>
        {gestrichen.length === 0 ? (
          <p className="m-0 text-[14px] text-grau">Keine.</p>
        ) : (
          <Bereichstabelle label="Gestrichene Teilnahmen, Tabelle">
            <thead>
              <tr>
                {KOPFZEILE}
                <th scope="col" className={KOPF}>
                  Grund
                </th>
                <th scope="col" className={KOPF}>
                  <span className="sr-only">Handlungen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {gestrichen.map((t) => (
                <tr key={t.id}>
                  <Zellen t={t} />
                  <td className={ZELLE}>{t.grund ? STREICH_GRUND_TEXT[t.grund] : "–"}</td>
                  <td className={`${ZELLE} [&_p]:my-0`}>
                    <Formular aktion={streichungAufhebenAktion} knopf="Streichung aufheben" texte={AUFGEHOBEN} art="neben" knopfZusatz={t.kurznummer}>
                      <input type="hidden" name={FELD.teilnahme} value={t.id} />
                    </Formular>
                  </td>
                </tr>
              ))}
            </tbody>
          </Bereichstabelle>
        )}
      </section>

      <section aria-labelledby="alle" className="flex min-w-0 flex-col gap-3">
        <h2 id="alle" className={H2}>
          Alle zählenden Teilnahmen ({offen.length})
        </h2>
        {offen.length === 0 ? (
          <p className="m-0 text-[14px] text-grau">Keine.</p>
        ) : (
          <Formular aktion={streichenAktion} knopf="Ausgewählte streichen" texte={GESTRICHEN} art="neben">
            <input type="hidden" name={FELD.aktionJeVerein} value={p.aktion_je_verein_id} />
            <Bereichstabelle label="Auswahl der Teilnahmen, Tabelle">
              <thead>
                <tr>
                  <th scope="col" className={KOPF}>
                    Auswahl
                  </th>
                  {KOPFZEILE}
                  <th scope="col" className={KOPF}>
                    Merkmale
                  </th>
                  <th scope="col" className={KOPF}>
                    Stand
                  </th>
                </tr>
              </thead>
              <tbody>
                {offen.map((t) => (
                  <tr key={t.id}>
                    <td className={`${ZELLE} py-0`}>
                      <label className="inline-flex min-h-11 min-w-11 items-center">
                        <input type="checkbox" name={FELD.teilnahme} value={t.id} aria-label={`${t.kurznummer} auswählen`} />
                      </label>
                    </td>
                    <Zellen t={t} />
                    <td className={ZELLE}>{merkmale(t)}</td>
                    <td className={ZELLE}>{stand(t)}</td>
                  </tr>
                ))}
              </tbody>
            </Bereichstabelle>
            <p className="max-w-[360px]">
              <GrundWahl />
            </p>
          </Formular>
        )}
      </section>
    </>
  );
}

async function Inhalt({ params }: { params: Promise<{ id: string; av: string }> }) {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  const { id, av } = await params;
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: Pruefansicht | null | "aus";
  let aktion: AktionSeite | null = null;
  try {
    const d = betriebsAbhaengigkeiten();
    const token = d ? speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value : undefined;
    seite = d ? await pruefansichtLesen(d, token, av) : "aus";
    // Für die Zeile „Läuft bis …“ / „Ende der Prüffrist …“ (BV5).
    // Nur eine Zusatzzeile: ein Fehler hier darf die Prüfung nicht verhindern.
    if (d && seite && seite !== "aus") aktion = await aktionLesen(d, token, seite.aktion_id).catch(() => null);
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
  return <Bereich p={seite} a={aktion} />;
}

export default function BetriebPruefungSeite({ params }: { params: Promise<{ id: string; av: string }> }) {
  return (
    <main className="min-w-0">
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
