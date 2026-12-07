import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { KnopfFormular } from "@/app/_teile/knopf-formular";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { KORREKTUR_GRUND_TEXT, type KorrekturGrund } from "@/lib/betrieb/korrekturgruende";
import { euro } from "@/lib/geld";
import { euroMitVorzeichen } from "@/lib/geld-vorzeichen";
import { streichGruende } from "@/lib/mail/vereinsmail";
import { protokolliereFehler } from "@/lib/server/fehler";
import { kiAnbieter, vereinsAbhaengigkeiten } from "@/lib/server/verein-abhaengigkeiten";
import { wirksameUmgebung } from "@/lib/umgebung";
import type { AnsprechpersonAuskunft } from "@/lib/verein/ansprechperson";
import { sitzungsCookie, vereinsAuskunft, vereinsBereich, type VereinsBereich } from "@/lib/verein/zugang";
import { vereinsAktionen, zeitpunktText, type AktionDesVereins } from "@/lib/verein/zusage";
import { materialLesen, type Materialpaket } from "@/lib/material/paket";
import { KANAL_NAME, TONLAGE_NAME, TONLAGEN } from "@/lib/material/texte";
import { abmeldenAktion, farbeSetzenAktion, kiVorschlagenAktion, textFreigebenAktion, zusagenAktion } from "./aktionen";
import { FarbeFormular } from "./farbe-formular";
import { FreigabeFormular } from "./freigabe-formular";
import { KiFormular } from "./ki-formular";
import { Kopieren } from "./kopieren";
import { WappenFormular } from "./wappen-formular";
import { Teilen } from "@/app/aktion/[kennung]/teilen";
import {
  ABMELDE_TEXT,
  FEHLT_TEXT,
  KI_TEXT,
  LOGIN_TEXT,
  MATERIAL_TEXT,
  NEU_ZUSAGEN_TEXT,
  OBERGRENZE_TEXT,
  VORGEMERKT_TEXT,
  ZUSTAND_TEXT,
} from "./texte";
import { ZusageFormular } from "./zusage-formular";

// Bereich des Vereins (Plan 3, Abschnitte 7 und 8). Er hängt an der Sitzung und wird bei jedem
// Aufruf neu erzeugt. Kein "use cache", damit sich Vereine nie im Zwischenspeicher vermischen.

function zeitpunkt(datum: Date): string {
  return datum.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "long", timeStyle: "short" });
}

function zeit(wert: string | null): string {
  return wert ? zeitpunkt(new Date(wert)) : "–";
}

/** Auskunft über die eigenen Daten (Plan 3, Abschnitt 8, H5). Schlichte Tabellen ohne Gestaltung. */
function Auskunft({ a }: { a: AnsprechpersonAuskunft }) {
  return (
    <section>
      <h2>Was zu dir gespeichert ist</h2>
      <p>
        {a.person.vorname} {a.person.nachname}, {a.person.email}, Ansprechperson von {a.person.verein} seit{" "}
        {zeit(a.person.erstellt_am)}.
      </p>
      <h3>Links zum Anmelden</h3>
      {a.links.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Art</th>
              <th scope="col">Erzeugt</th>
              <th scope="col">Gültig bis</th>
              <th scope="col">Eingelöst</th>
            </tr>
          </thead>
          <tbody>
            {a.links.map((l, i) => (
              <tr key={i}>
                <td>{l.zweck === "einladung" ? "Einladung" : "Login"}</td>
                <td>{zeit(l.erstellt_am)}</td>
                <td>{zeit(l.gueltig_bis)}</td>
                <td>{zeit(l.verbraucht_am)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Sitzungen</h3>
      {a.sitzungen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Begonnen</th>
              <th scope="col">Läuft ab</th>
              <th scope="col">Beendet</th>
            </tr>
          </thead>
          <tbody>
            {a.sitzungen.map((s, i) => (
              <tr key={i}>
                <td>{zeit(s.erstellt_am)}</td>
                <td>{zeit(s.laeuft_ab)}</td>
                <td>{zeit(s.beendet_am)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Zusagen</h3>
      {a.zusagen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Aktion</th>
              <th scope="col">Zeitpunkt</th>
              <th scope="col">Art</th>
              <th scope="col">Zusagetext</th>
              <th scope="col">Werte</th>
            </tr>
          </thead>
          <tbody>
            {a.zusagen.map((z, i) => (
              <tr key={i}>
                <td>{z.aktion}</td>
                <td>{zeit(z.zeitpunkt)}</td>
                <td>{z.art === "erteilt" ? "Selbst zugesagt" : "Übernommen"}</td>
                <td>Version {z.zusagetext_version}</td>
                <td>
                  {z.sponsor}, {zeit(z.beginn)} bis {zeit(z.ende)}, Nachfrist {z.nachfrist_stunden} Stunden
                  {z.betrag_cent !== null && z.obergrenze_cent !== null
                    ? `, ${euro(z.betrag_cent)} je Teilnahme, höchstens ${euro(z.obergrenze_cent)}`
                    : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Hochgeladene Wappen</h3>
      {a.wappen.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Hochgeladen</th>
              <th scope="col">Rechte bestätigt</th>
              <th scope="col">Größe</th>
              <th scope="col">Prüfsumme</th>
            </tr>
          </thead>
          <tbody>
            {a.wappen.map((w, i) => (
              <tr key={i}>
                <td>{zeit(w.hochgeladen_am)}</td>
                <td>{zeit(w.rechte_bestaetigt_am)}</td>
                <td>
                  {w.breite} × {w.hoehe} Pixel
                </td>
                <td>{w.pruefsumme}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Gesetzte Farben</h3>
      {a.farben.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Gesetzt</th>
              <th scope="col">Farbe</th>
              <th scope="col">Schrift</th>
            </tr>
          </thead>
          <tbody>
            {a.farben.map((f, i) => (
              <tr key={i}>
                <td>{zeit(f.gesetzt_am)}</td>
                <td>{f.farbe}</td>
                <td>{f.schriftfarbe === "schwarz" ? "Schwarz" : "Weiß"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Freigegebene Texte</h3>
      {a.freigaben.length === 0 ? (
        <p>Keine.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">Aktion</th>
              <th scope="col">Freigegeben</th>
              <th scope="col">Kanal</th>
              <th scope="col">Text</th>
              <th scope="col">Kennzeichnung</th>
            </tr>
          </thead>
          <tbody>
            {a.freigaben.map((f, i) => (
              <tr key={i}>
                <td>{f.aktion}</td>
                <td>{zeit(f.zeitpunkt)}</td>
                <td>{KANAL_NAME[f.kanal]}</td>
                <td>
                  {f.quelle === "ki" ? "KI-Text" : "Vorlage"} {TONLAGE_NAME[f.tonlage]}
                  {f.vorlage_version !== null ? `, Version ${f.vorlage_version}` : ""}
                </td>
                <td>Version {f.werbekennzeichnung_version}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>
        Abgelaufene Links und Sitzungen werden regelmäßig gelöscht. Ältere Wappen werden einige Zeit nach dem Ersetzen
        gelöscht. Wenn deine Daten gelöscht werden sollen, schreib an Hometurf.
      </p>
    </section>
  );
}

function Absaetze({ text }: { text: string }) {
  return text.split(/\n\s*\n/).map((absatz, i) => <p key={i}>{absatz}</p>);
}

/** Herkunft eines freigegebenen Textes, wie sie der Verein sieht. */
function herkunft(f: NonNullable<Materialpaket["kanaele"][number]["freigabe"]>): string {
  return f.quelle === "ki"
    ? `KI-Text, ${TONLAGE_NAME[f.tonlage]}, Modell ${f.kiModell ?? "unbekannt"}`
    : `Vorlage ${TONLAGE_NAME[f.tonlage]}`;
}

/**
 * Materialpaket einer Aktion (Plan 3, Abschnitt 5). Vor der Freischaltung ist alles als Vorschau
 * gekennzeichnet; Kopieren und Herunterladen gibt es nur für die endgültige Fassung. Texte werden
 * nur als Text gezeigt, nie als HTML. Schlichtes HTML ohne eigene Gestaltung [P4].
 */
function Material({ m, kiAn }: { m: Materialpaket; kiAn: boolean }) {
  const basis = `/verein/material/${m.aktionJeVereinId}`;
  const kiUebrig = Math.max(0, m.ki.grenze - m.ki.verbraucht);
  return (
    <>
      <h4>Material{m.fassung === "vorschau" ? " (Vorschau)" : ""}</h4>
      <p>{m.fassung === "vorschau" ? MATERIAL_TEXT.vorschau : MATERIAL_TEXT.endgueltig}</p>
      {m.kanaele.map((k) => (
        <section key={k.kanal}>
          <h5>{KANAL_NAME[k.kanal]}</h5>
          {k.endgueltig && k.freigabe ? (
            <>
              <p>Endgültige Fassung ({herkunft(k.freigabe)}):</p>
              <Absaetze text={k.freigabe.text} />
              <Kopieren text={k.freigabe.text} />
            </>
          ) : k.neuFreigeben ? (
            <p>{MATERIAL_TEXT.neuFreigeben}</p>
          ) : k.freigabe ? (
            <p>Freigegeben: {herkunft(k.freigabe)}. Kopieren geht ab der Freischaltung der Aktion.</p>
          ) : (
            <p>{MATERIAL_TEXT.keinText}</p>
          )}
          {k.vorschlaege.map((v) => (
            <div key={v.vorlageId}>
              <p>
                Vorschau, Vorlage {TONLAGE_NAME[v.tonlage]}
                {v.freigegeben ? " (freigegeben)" : ""}:
              </p>
              <Absaetze text={v.text} />
              {k.kanal === "aushang" && (
                <p>
                  <a href={`${basis}/aushang?tonlage=${v.tonlage}`}>Aushang mit diesem Text ansehen (Vorschau)</a>
                </p>
              )}
              {!(v.freigegeben && k.freigabe?.kennzeichnungVersionBeiFreigabe === k.kennzeichnung.version) && (
                <FreigabeFormular
                  aktion={textFreigebenAktion}
                  aktionJeVereinId={m.aktionJeVereinId}
                  vorlageId={v.vorlageId}
                  kennzeichnungVersion={k.kennzeichnung.version}
                />
              )}
            </div>
          ))}
          {k.kiVorschlaege.map((v) => (
            <div key={v.id}>
              <p>
                Vorschlag der KI ({TONLAGE_NAME[v.tonlage]}, Modell {v.modell}, {zeitpunktText(v.zeitpunkt)})
                {v.freigegeben ? " (freigegeben)" : ""}:
              </p>
              <Absaetze text={v.text} />
              {!(v.freigegeben && k.freigabe?.kennzeichnungVersionBeiFreigabe === k.kennzeichnung.version) && (
                <FreigabeFormular
                  aktion={textFreigebenAktion}
                  aktionJeVereinId={m.aktionJeVereinId}
                  textvorschlagId={v.id}
                  kennzeichnungVersion={k.kennzeichnung.version}
                />
              )}
            </div>
          ))}
          {kiAn &&
            kiUebrig > 0 &&
            TONLAGEN.map((tonlage) => (
              <KiFormular
                key={tonlage}
                aktion={kiVorschlagenAktion}
                aktionJeVereinId={m.aktionJeVereinId}
                kanal={k.kanal}
                tonlage={tonlage}
                knopf={`KI-Vorschlag holen (${TONLAGE_NAME[tonlage]})`}
              />
            ))}
        </section>
      ))}
      {kiAn && (
        <p>
          {kiUebrig > 0
            ? `KI-Vorschläge für diese Aktion: noch ${kiUebrig} von ${m.ki.grenze}. Fakten wie Betrag, Zeitraum und Link setzt immer Hometurf ein.`
            : KI_TEXT.begrenzt}
        </p>
      )}
      <section>
        <h5>Aushang zum Ausdrucken</h5>
        <p>
          {/* Eigene Route mit Sitzungsprüfung, kein öffentliches Bild: next/image passt hier nicht. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`${basis}/aushang`}
            alt={`Aushang${m.aushang.endgueltig ? "" : " (Vorschau)"}`}
            width={310}
            height={439}
            loading="lazy"
          />
        </p>
        {m.aushang.endgueltig ? (
          <p>
            <a href={`${basis}/aushang`} download={`aushang-${m.kennung}.png`}>
              Aushang herunterladen
            </a>
          </p>
        ) : (
          m.aushang.fehlt.map((f) => <p key={f}>{FEHLT_TEXT[f]}</p>)
        )}
        <h5>Bild für soziale Medien</h5>
        <p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`${basis}/bild`}
            alt={`Bild für soziale Medien${m.bild.endgueltig ? "" : " (Vorschau)"}`}
            width={300}
            height={300}
            loading="lazy"
          />
        </p>
        {m.bild.endgueltig ? (
          <p>
            <a href={`${basis}/bild`} download={`bild-${m.kennung}.png`}>
              Bild herunterladen
            </a>
          </p>
        ) : (
          m.bild.fehlt.map((f) => <p key={f}>{FEHLT_TEXT[f]}</p>)
        )}
      </section>
    </>
  );
}

/** Zahlen der Abrechnung (Plan 4b, Abschnitt 6): Streichungen nur als Zahl je Grund. */
/** "JJJJ-MM-TT" als "TT.MM.JJJJ". */
function datumText(iso: string): string {
  const [j, m, t] = iso.split("-");
  return `${t}.${m}.${j}`;
}

function abrechnungText(r: NonNullable<AktionDesVereins["abrechnung"]>): string {
  const gruende = streichGruende(r.gestrichenNachGrund);
  return (
    `${r.gezaehlt + r.gestrichen} bestätigte Teilnahmen, davon ${r.gezaehlt} gezählt und ` +
    `${r.gestrichen} gestrichen${gruende ? ` (${gruende})` : ""}.`
  );
}

/** Eine Aktion des Vereins mit Zustand und, wenn offen, Zusagetext und Knopf (Plan 3, Abschnitt 3). */
function Aktion({
  a,
  basisUrl,
  m,
  kiAn,
}: {
  a: AktionDesVereins;
  basisUrl: string;
  m: Materialpaket | null;
  kiAn: boolean;
}) {
  return (
    <article>
      <h3>{a.titel}</h3>
      <p>
        Sponsor: {a.sponsor}. Zeitraum: {zeitpunktText(a.beginn)} bis {zeitpunktText(a.ende)}.
        {a.betragCent !== null && a.obergrenzeCent !== null
          ? ` ${euro(a.betragCent)} je bestätigter Teilnahme, höchstens ${euro(a.obergrenzeCent)}.`
          : ""}
      </p>
      {a.bitteNeuZusagen && <p role="alert">{NEU_ZUSAGEN_TEXT}</p>}
      <p>
        {a.vorgemerkt ? VORGEMERKT_TEXT : ZUSTAND_TEXT[a.zustand]}
        {a.zugesagtAm ? ` Zugesagt am ${zeitpunktText(a.zugesagtAm)}.` : ""}
      </p>
      {a.abrechnung ? (
        <>
          <h4>Abrechnung</h4>
          <p>{abrechnungText(a.abrechnung)}</p>
          <p>Betrag: {euro(a.abrechnung.grundbetragCent)}.</p>
          {a.abrechnung.korrekturen.length > 0 && (
            <>
              <p>Korrekturen nach der Abrechnung:</p>
              <ul>
                {a.abrechnung.korrekturen.map((k, i) => (
                  <li key={i}>
                    {euroMitVorzeichen(k.betragCent, true)}, {KORREKTUR_GRUND_TEXT[k.grund as KorrekturGrund]}
                  </li>
                ))}
              </ul>
              <p>Summe: {euro(a.abrechnung.summeCent)}.</p>
            </>
          )}
          {a.abrechnung.letzterVermerk && (
            <p>
              Letzter Vermerk zur Auszahlung am {datumText(a.abrechnung.letzterVermerk.datum)}:{" "}
              {euroMitVorzeichen(a.abrechnung.letzterVermerk.betragCent)}.
            </p>
          )}
          {a.abrechnung.offenCent !== 0 && <p>Offen: {euroMitVorzeichen(a.abrechnung.offenCent)}.</p>}
        </>
      ) : a.stand && (
        <>
          <h4>Stand</h4>
          <p>
            {a.stand.teilnahmen} bestätigte Teilnahmen, {euro(a.stand.erreichtCent)} von höchstens{" "}
            {euro(a.stand.obergrenzeCent)}.
          </p>
          {a.stand.obergrenzeErreicht && <p>{OBERGRENZE_TEXT}</p>}
        </>
      )}
      {a.stand && a.zustand !== "beendet" && a.zustand !== "zurueckgezogen" && (
        <>
          <h4>Link zum Teilen</h4>
          <p>{`${basisUrl}/aktion/${a.kennung}`}</p>
          <Teilen kennung={a.kennung} titel={a.titel} />
        </>
      )}
      {a.zusage && (
        <>
          <h4>Zusagetext (Version {a.zusage.version})</h4>
          {a.zusage.text.split(/\n\s*\n/).map((absatz, i) => (
            <p key={i}>{absatz}</p>
          ))}
          <ZusageFormular aktion={zusagenAktion} aktionJeVereinId={a.aktionJeVereinId} pruefwert={a.zusage.pruefwert} />
        </>
      )}
      {m && <Material m={m} kiAn={kiAn && a.zustand !== "beendet"} />}
    </article>
  );
}

/**
 * Wappen und Farbe des Vereins (Plan 3, Abschnitte 4 und 7), einmal je Verein. Die Vorschau zeigt
 * die Farbe mit der berechneten Schrift; das ist keine Gestaltung der Seite [P4].
 */
function WappenUndFarbe({ b }: { b: VereinsBereich }) {
  return (
    <section>
      <h2>Wappen und Farbe</h2>
      <h3>Wappen</h3>
      {b.wappen ? (
        <p>
          {/* Eigene Route mit Sitzungsprüfung, kein öffentliches Bild: next/image passt hier nicht. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/verein/wappen/${b.wappen.pruefsumme}`}
            alt={`Wappen von ${b.verein}`}
            width={b.wappen.breite}
            height={b.wappen.hoehe}
          />
          <br />
          Hochgeladen am {zeitpunktText(b.wappen.hochgeladenAm)}.
        </p>
      ) : (
        <p>Noch kein Wappen.</p>
      )}
      <WappenFormular />
      <h3>Farbe</h3>
      {b.farbe ? (
        <p
          style={{ backgroundColor: b.farbe.farbe, color: b.farbe.schriftfarbe === "schwarz" ? "#000000" : "#ffffff" }}
        >
          {b.verein}: Hauptfarbe {b.farbe.farbe}, Schrift {b.farbe.schriftfarbe === "schwarz" ? "schwarz" : "weiß"}.
        </p>
      ) : (
        <p>Noch keine Farbe.</p>
      )}
      <FarbeFormular aktion={farbeSetzenAktion} farbe={b.farbe?.farbe ?? null} />
    </section>
  );
}

function Bereich({
  b,
  a,
  aktionen,
  material,
  basisUrl,
  kiAn,
}: {
  b: VereinsBereich;
  basisUrl: string;
  kiAn: boolean;
  a: AnsprechpersonAuskunft | null;
  aktionen: AktionDesVereins[];
  material: Map<string, Materialpaket>;
}) {
  return (
    <>
      <h1>{b.verein}</h1>
      <p>
        Angemeldet als {b.ansprechperson.vorname} {b.ansprechperson.nachname} ({b.ansprechperson.email}). Die Sitzung
        endet am {zeitpunkt(b.sitzungLaeuftAb)}.
      </p>
      <KnopfFormular aktion={abmeldenAktion} knopf="Abmelden" texte={ABMELDE_TEXT} />
      <WappenUndFarbe b={b} />
      <section>
        <h2>Aktionen</h2>
        {aktionen.length === 0 ? (
          <p>Für deinen Verein gibt es noch keine Aktion.</p>
        ) : (
          aktionen.map((x) => (
            <Aktion
              key={x.aktionJeVereinId}
              a={x}
              basisUrl={basisUrl}
              m={material.get(x.aktionJeVereinId) ?? null}
              kiAn={kiAn}
            />
          ))
        )}
      </section>
      {a && <Auskunft a={a} />}
      {b.datenschutzhinweis && (
        <section>
          <h2>Datenschutzhinweis (Version {b.datenschutzhinweis.version})</h2>
          {b.datenschutzhinweis.text.split(/\n\s*\n/).map((absatz, i) => (
            <p key={i}>{absatz}</p>
          ))}
        </section>
      )}
    </>
  );
}

async function Inhalt() {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let bereich: VereinsBereich | null | "ohne_datenbank";
  let auskunft: AnsprechpersonAuskunft | null = null;
  let aktionen: AktionDesVereins[] = [];
  const material = new Map<string, Materialpaket>();
  let basisUrl = "";
  let kiAn = false;
  try {
    const d = vereinsAbhaengigkeiten();
    if (d) {
      basisUrl = d.basisUrl;
      try {
        kiAn = kiAnbieter(d) !== null;
      } catch (fehler) {
        // Falscher Wert in KI_ANBIETER: nur feste Vorlagen, der Bereich bleibt nutzbar.
        protokolliereFehler("ki_anbieter", fehler);
      }
      const token = speicher.get(sitzungsCookie(d.umgebung).name)?.value;
      bereich = await vereinsBereich(d, token);
      if (bereich) {
        auskunft = await vereinsAuskunft(d, token);
        aktionen = (await vereinsAktionen(d, token)) ?? [];
        for (const x of aktionen) {
          // Material nur mit gültiger oder vorgemerkter Zusage (Plan 3, Abschnitt 5).
          if (x.zugesagtAm === null && !x.vorgemerkt) continue;
          const m = await materialLesen(d, token, x.aktionJeVereinId);
          if (m && m !== "keine_zusage") material.set(x.aktionJeVereinId, m);
        }
      }
    } else {
      bereich = "ohne_datenbank";
    }
  } catch (fehler) {
    protokolliereFehler("verein_bereich", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (bereich === "ohne_datenbank") return <p>Die Datenbank ist noch nicht eingerichtet.</p>;
  if (!bereich) {
    return (
      <>
        <h1>Bereich für Vereine</h1>
        <p>Du bist nicht angemeldet, oder deine Sitzung ist abgelaufen.</p>
        <p>
          <Link href="/verein/anmelden">Link zum Anmelden anfordern</Link>
        </p>
      </>
    );
  }
  return <Bereich b={bereich} a={auskunft} aktionen={aktionen} material={material} basisUrl={basisUrl} kiAn={kiAn} />;
}

export default function VereinSeite() {
  return (
    <main>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
