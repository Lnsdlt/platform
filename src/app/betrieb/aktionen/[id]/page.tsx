import { Hauptknopf, Nebenknopf } from "@/app/_bausteine/knoepfe";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { aktionLesen, type AktionSeite, fehlendeRegeln, REGELN, regelnVollstaendig } from "@/lib/betrieb/aktionen";
import { freigabenLesen, type AnfrageZustand, type FreigabenDerAktion } from "@/lib/betrieb/freigabe";
import { ablauf } from "@/lib/betrieb/ablauf";
import { NAECHSTER_SCHRITT, type FreigabeZustand } from "@/lib/betrieb/entwuerfe";
import { aktionUeberblick, filterLesen, sortierungLesen, type FristArt } from "@/lib/betrieb/ueberblick";
import { META, Panel } from "@/app/_bausteine/kennzeichen";
import { KOPF, RECHTS, TABELLE, Textlink, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { euro } from "@/lib/geld";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { rahmenLaden } from "../../rahmen-daten";
import { datum, zeitpunkt } from "../../texte";
import { AUS_TEXT, LOGIN_TEXT } from "../../texte";
import { AuskunftKnopf } from "../../vereine/auskunft-knopf";
import { Formular } from "../../vereine/formular";
import { Bestaetigung, MitErgebnis } from "./bestaetigung";
import { EinladenVorschau } from "./einladen";
import { AktionsKopf, Pruefliste, type PruefZeile } from "./kopf";
import { VereineDerAktion, type VereineParameter } from "./vereine-tabelle";
import {
  einfrierenAktion,
  freigabeAnfragenAktion,
  freigabeNameEntfernenAktion,
  freigabeWiderrufenAktion,
  freischaltenAktion,
} from "../handlungen";
import {
  EINFRIEREN_HINWEIS,
  EINFRIEREN_KURZ,
  EINGEFROREN,
  FELD,
  FREIGABE_ANGEFRAGT,
  FREIGABE_WIDERRUFEN,
  FREIGESCHALTET,
  FREISCHALTEN_HINWEIS,
  NAME_ENTFERNT,
} from "../texte";

// Seite einer Aktion (Plan 4a, Abschnitte 4 und 8): Einstellungen, Vereine mit Kennung, Zusage,
// Rückzug und Einladung, Hinzufügen, Freigabe durch den Sponsor. Keine Personendaten. Kein
// "use cache".

const ANFRAGE_TEXT: Record<AnfrageZustand, string> = {
  offen: "offen",
  verbraucht: "freigegeben",
  widerrufen: "widerrufen",
  abgelaufen: "abgelaufen",
};

/** Zustand der Freigabe für Ablaufzeile und nächsten Schritt; im kurzen Entwurf zuerst die Regeln. */
function freigabeZustand(f: FreigabenDerAktion, a: AktionSeite): FreigabeZustand {
  if (a.status === "entwurf" && fehlendeRegeln(a).length > 0) return "regeln";
  if (f.freigaben.some((x) => x.passt)) return "freigegeben";
  if (f.anfragen.some((x) => x.zustand === "offen")) return "angefragt";
  if (f.freigaben.length > 0) return "veraltet";
  return "keine";
}

/** Tabelle der Anfragen und Freigaben, ohne Personendaten. Name und Mail zeigt nur die Auskunft. */
function Anfragen({ f }: { f: FreigabenDerAktion }) {
  if (f.anfragen.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="m-0 text-[13px] leading-snug font-semibold text-grau">Anfragen</h3>
      <div role="region" aria-label="Anfragen" tabIndex={0} className="relative max-w-full overflow-x-auto">
        <table className={TABELLE}>
          <thead>
            <tr>
              <th scope="col" className={KOPF}>
                Angefragt
              </th>
              <th scope="col" className={KOPF}>
                Gültig bis
              </th>
              <th scope="col" className={KOPF}>
                Zustand
              </th>
              <th scope="col" className={KOPF}>
                Freigabe
              </th>
              <th scope="col" className={KOPF}>
                <span className="sr-only">Handlungen</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {f.anfragen.map((x) => {
              const freigabe = f.freigaben.find((y) => y.anfrage_id === x.id);
              return (
                <tr key={x.id}>
                  <td className={`${ZELLE} whitespace-nowrap`}>{zeitpunkt(new Date(x.erstellt_am))}</td>
                  <td className={`${ZELLE} whitespace-nowrap`}>{zeitpunkt(new Date(x.gueltig_bis))}</td>
                  <td className={ZELLE}>{ANFRAGE_TEXT[x.zustand]}</td>
                  <td className={ZELLE}>
                    {freigabe
                      ? `${zeitpunkt(new Date(freigabe.zeitpunkt))}, ${freigabe.passt ? "passt zum Stand" : "veraltet"}${
                          freigabe.name_vorhanden ? "" : ", Name entfernt"
                        }`
                      : "–"}
                  </td>
                  <td className={`${ZELLE} [&_form]:inline-block [&_p]:my-0`}>
                    <span className="flex flex-wrap items-center gap-2">
                      {x.zustand === "offen" && (
                        <Formular aktion={freigabeWiderrufenAktion} knopf="Widerrufen" texte={FREIGABE_WIDERRUFEN} art="neben">
                          <input type="hidden" name={FELD.anfrage} value={x.id} />
                        </Formular>
                      )}
                      {freigabe?.name_vorhanden && (
                        <Formular aktion={freigabeNameEntfernenAktion} knopf="Name sofort entfernen" texte={NAME_ENTFERNT} art="neben">
                          <input type="hidden" name={FELD.freigabe} value={freigabe.id} />
                        </Formular>
                      )}
                      <AuskunftKnopf id={x.id} feld={FELD.anfrage} art="freigabe" />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Satz zum Zustand der Freigabe (wie bisher). */
function freigabeSatz(f: FreigabenDerAktion): string {
  if (f.freigaben.some((x) => x.passt)) return "Es gibt eine Freigabe zum aktuellen Stand.";
  if (f.freigaben.length > 0) return "Die vorhandenen Freigaben passen nicht mehr zum aktuellen Stand. Bitte neu anfragen.";
  return "Noch keine Freigabe.";
}

/**
 * Freigabe durch den Sponsor (Plan 4a, Abschnitt 5). Im Entwurf mit Formular zum Anfragen; die
 * Gültigkeit der Anfrage kommt aus der Betriebseinstellung sponsor_freigabe_gueltig_tage.
 */
function Freigabe({ a, f, gueltigTage, mitAnfrage }: { a: AktionSeite; f: FreigabenDerAktion; gueltigTage: number | null; mitAnfrage: boolean }) {
  const offen = f.anfragen.find((x) => x.zustand === "offen");
  return (
    <section aria-labelledby="freigabe" className="flex min-w-0 flex-col gap-2.5">
      <h2 id="freigabe" className="m-0 text-[16px] leading-snug font-semibold">
        Freigabe durch den Sponsor
      </h2>
      <p className="m-0 text-[14px]">{freigabeSatz(f)}</p>
      {offen && (
        <p className="m-0 text-[14px]">
          Angefragt am {zeitpunkt(new Date(offen.erstellt_am))}, gültig bis {zeitpunkt(new Date(offen.gueltig_bis))}. Wartet auf den Sponsor.
        </p>
      )}
      {a.status === "entwurf" && (
        <p className={`m-0 ${META} text-[14px]`}>
          Vereine, Einladungen und Zusagen ändern die Freigabe nicht. Ob eine andere Änderung sie ungültig macht, zeigt die Zeile
          „Freigabe zum aktuellen Stand“.
        </p>
      )}
      {mitAnfrage && (
        <Formular aktion={freigabeAnfragenAktion} knopf="Freigabe anfragen" texte={FREIGABE_ANGEFRAGT} art="haupt">
          <input type="hidden" name={FELD.aktion} value={a.id} />
          <div className="grid gap-x-5 lg:grid-cols-2">
            <p>
              <label>
                Name der Person beim Sponsor <input type="text" name={FELD.name} required maxLength={200} autoComplete="off" />
              </label>
            </p>
            <p>
              <label>
                Mail <input type="email" name={FELD.email} required maxLength={254} autoComplete="off" />
              </label>
            </p>
          </div>
          <p className={`${META} text-[14px]`}>
            {offen
              ? "Die Person bekommt per Mail einen Link zur Vorschau. Er gilt einmal und bis zum Datum in der Tabelle. Eine offene ältere Anfrage wird widerrufen."
              : `Die Person bekommt per Mail einen Link zur Vorschau. Er gilt einmal und ${gueltigTage ?? "eine begrenzte Zahl von"} Tage; das genaue Datum steht danach unter „Anfragen“.`}
          </p>
        </Formular>
      )}
      <Anfragen f={f} />
    </section>
  );
}

/** Zählung der Vereine für Prüfliste und Stand (BV5). Zusagen ohne zurückgezogene. */
function standDerVereine(a: AktionSeite) {
  const aktiv = a.vereine.filter((v) => !v.zurueckgezogen);
  const offenAuffaellig = a.vereine.reduce((s, v) => s + v.auffaellig, 0);
  return {
    gesamt: aktiv.length,
    eingeladen: aktiv.filter((v) => v.eingeladen).length,
    zusagen: aktiv.filter((v) => v.zugesagt).length,
    zurueckgezogen: a.vereine.filter((v) => v.zurueckgezogen).length,
    ohnePerson: aktiv.filter((v) => !v.ansprechperson).length,
    nichtEingeladen: aktiv.filter((v) => !v.eingeladen && v.ansprechperson).length,
    offenAuffaellig,
    vereineAuffaellig: a.vereine.filter((v) => v.auffaellig > 0).length,
  };
}

function auffaelligText(n: number, vereine: number): string {
  return `${n === 1 ? "1 Teilnahme" : `${n} Teilnahmen`} in ${vereine === 1 ? "1 Verein" : `${vereine} Vereinen`}`;
}

function StandDerVereine({ a, titel = "Stand der Vereine" }: { a: AktionSeite; titel?: string }) {
  const s = standDerVereine(a);
  const zeilen: PruefZeile[] = [
    {
      text: `Eingeladen: ${s.eingeladen} von ${s.gesamt}`,
      stand: s.gesamt > 0 && s.eingeladen === s.gesamt ? "erledigt" : undefined,
      handlung:
        // Erst eine Vorschau, wer die Mail bekommt (docs/plan-pilot.md, PR 5).
        s.nichtEingeladen > 0 ? (
          <Nebenknopf href={`/betrieb/aktionen/${a.id}?einladen=1#einladen`}>{`Einladen vorbereiten (${s.nichtEingeladen})`}</Nebenknopf>
        ) : undefined,
    },
    { text: `Zusagen: ${s.zusagen} von ${s.gesamt}`, stand: s.gesamt > 0 && s.zusagen === s.gesamt ? "erledigt" : undefined },
    ...(s.zurueckgezogen > 0 ? [{ text: `Zurückgezogen: ${s.zurueckgezogen}` }] : []),
    { text: `Ohne Ansprechperson: ${s.ohnePerson}`, stand: s.ohnePerson > 0 ? ("fehlt" as const) : ("erledigt" as const) },
  ];
  if (a.status === "freigeschaltet" && new Date() >= new Date(a.beginn))
    zeilen.push({
      text: `Offen auffällig: ${s.offenAuffaellig === 0 ? "keine" : auffaelligText(s.offenAuffaellig, s.vereineAuffaellig)}`,
      stand: s.offenAuffaellig > 0 ? undefined : "erledigt",
      handlung: s.offenAuffaellig > 0 ? <Textlink href={`/betrieb/aktionen/${a.id}?filter=aufmerksamkeit#vereine`}>Zur Prüfung</Textlink> : undefined,
    });
  return <Pruefliste titel={titel} zeilen={zeilen} />;
}

/** Fläche „Nächster Schritt“ (BV5): genau ein Hauptknopf, nur wo ein Schritt ansteht. */
function NaechsterSchritt({
  a,
  f,
  fz,
  gueltigTage,
  produktion,
}: {
  a: AktionSeite;
  f: FreigabenDerAktion;
  fz: FreigabeZustand;
  gueltigTage: number | null;
  produktion: boolean;
}) {
  const jetzt = new Date();
  const titel = (t: string) => <h2 className="m-0 text-[16px] leading-snug font-semibold">{t}</h2>;
  if (a.status === "entwurf") {
    const vereineOk = a.vereine_gezaehlt >= 1 && a.hoechstzahl_vereine !== null && a.vereine_gezaehlt <= a.hoechstzahl_vereine;
    // Weitere Voraussetzungen von intern.aktion_freischalten (HTF16, HTF03): nur sichtbar, wenn sie fehlen.
    const vorbei = jetzt >= new Date(a.ende);
    const ohneGeld = a.betrag_cent == null || a.obergrenze_cent == null;
    const bereit = vereineOk && fz === "freigegeben" && !vorbei && !ohneGeld;
    const fehlen = fehlendeRegeln(a);
    return (
      <Panel label="Nächster Schritt">
        <div className="flex flex-col gap-4">
          {titel(`Nächster Schritt: ${NAECHSTER_SCHRITT[fz]}`)}
          {fehlen.length > 0 ? (
            <>
              <p className="m-0 max-w-[760px] text-[14px]">
                Vereine hinzufügen und die Freigabe anfragen geht erst mit allen Regeln. Es fehlen:{" "}
                {fehlen.map((k) => REGELN[k]).join(", ")}.
              </p>
              <p className="m-0">
                <Hauptknopf href={`/betrieb/aktionen/${a.id}/einstellungen`}>Regeln ergänzen</Hauptknopf>
              </p>
            </>
          ) : (
            <p className="m-0 text-[14px]">{FREISCHALTEN_HINWEIS}</p>
          )}
          <div className="grid gap-x-8 gap-y-3 lg:grid-cols-2">
            <Pruefliste
              titel="Voraussetzungen zum Freischalten"
              zeilen={[
                ...(fehlen.length > 0
                  ? [{ text: `Regeln vollständig: ${fehlen.length === 1 ? "1 fehlt" : `${fehlen.length} fehlen`}`, stand: "fehlt" as const }]
                  : []),
                { text: `Vereine: ${a.vereine_gezaehlt} von höchstens ${a.hoechstzahl_vereine ?? "–"}`, stand: vereineOk ? "erledigt" : "fehlt" },
                { text: `Freigabe zum aktuellen Stand: ${fz === "freigegeben" ? "ja" : "nein"}`, stand: fz === "freigegeben" ? "erledigt" : "fehlt" },
                { text: "Texte ohne „ENTWURF“ (nur in Produktion geprüft)", stand: produktion ? undefined : "erledigt" },
                ...(ohneGeld ? [{ text: "Betrag und Obergrenze eingetragen: nein", stand: "fehlt" as const }] : []),
                ...(vorbei ? [{ text: `Aktion beendet am ${zeitpunkt(new Date(a.ende))}`, stand: "fehlt" as const }] : []),
              ]}
            />
            <StandDerVereine a={a} />
          </div>
          {bereit && (
            <Bestaetigung
              aktion={freischaltenAktion}
              knopf="Aktion freischalten"
              titel="Aktion freischalten?"
              feldText="Ja, die Aktion freischalten. Danach lässt sie sich nicht mehr ändern."
              texte={FREIGESCHALTET}
              felder={<input type="hidden" name={FELD.aktion} value={a.id} />}
            >
              <p className="m-0">{FREISCHALTEN_HINWEIS}</p>
              <p className="m-0">
                Beginn {zeitpunkt(new Date(a.beginn))}, Ende {zeitpunkt(new Date(a.ende))}.
              </p>
            </Bestaetigung>
          )}
          {/* Der Freigabe-Bereich bleibt im Entwurf immer im Schrittfeld (BV5), mit Anfragen, Widerrufen, Name entfernen und Auskunft. */}
          <div className="border-t border-linie-stark pt-4">
            <Freigabe a={a} f={f} gueltigTage={gueltigTage} mitAnfrage={!vorbei && fehlen.length === 0} />
          </div>
        </div>
      </Panel>
    );
  }
  // Nach der Freischaltung sind alle Regeln gesetzt (CHECK aktion_frei_nur_vollstaendig).
  if (!regelnVollstaendig(a)) return null;
  if (!a.abrechnung) {
    const beendet = jetzt >= new Date(a.ende);
    if (!beendet)
      return (
        <Panel label="Nächster Schritt">
          <div className="flex flex-col gap-3">
            {titel(jetzt >= new Date(a.beginn) ? `Läuft bis ${zeitpunkt(new Date(a.ende))}` : `Beginn ${zeitpunkt(new Date(a.beginn))}`)}
            <p className="m-0 text-[14px]">Abrechnung einfrieren geht ab {zeitpunkt(new Date(a.einfrieren_ab))}.</p>
            <StandDerVereine a={a} />
          </div>
        </Panel>
      );
    const s = standDerVereine(a);
    const moeglich = jetzt >= new Date(a.einfrieren_ab);
    return (
      <Panel label="Nächster Schritt">
        <div className="flex flex-col gap-3">
          {titel("Nächster Schritt: Abrechnung einfrieren")}
          <p className="m-0 text-[14px]">
            {EINFRIEREN_HINWEIS} Möglich ab {zeitpunkt(new Date(a.einfrieren_ab))}, Ende der Prüffrist {zeitpunkt(new Date(a.pruef_ende))}.
          </p>
          <Pruefliste
            titel="Vor dem Einfrieren"
            zeilen={[
              {
                text: `Offen auffällig: ${s.offenAuffaellig === 0 ? "keine" : auffaelligText(s.offenAuffaellig, s.vereineAuffaellig)}`,
                stand: s.offenAuffaellig > 0 ? "fehlt" : "erledigt",
                handlung:
                  s.offenAuffaellig > 0 ? <Textlink href={`/betrieb/aktionen/${a.id}?filter=aufmerksamkeit#vereine`}>Zur Prüfung</Textlink> : undefined,
              },
            ]}
          />
          {/* Der Knopf erst ab einfrieren_ab. */}
          {moeglich && (
            <Bestaetigung
              aktion={einfrierenAktion}
              knopf="Abrechnung einfrieren"
              titel="Abrechnung einfrieren?"
              feldText="Ja, die Abrechnung jetzt einfrieren. Danach lässt sich nichts mehr streichen."
              texte={EINGEFROREN}
              felder={<input type="hidden" name={FELD.aktion} value={a.id} />}
            >
              <p className="m-0">{EINFRIEREN_KURZ}</p>
              {s.offenAuffaellig > 0 && (
                <p className="m-0">
                  {`Noch ${s.offenAuffaellig === 1 ? "1 offene auffällige Teilnahme" : `${s.offenAuffaellig} offene auffällige Teilnahmen`} in ${
                    s.vereineAuffaellig === 1 ? "1 Verein" : `${s.vereineAuffaellig} Vereinen`
                  }.`}{" "}
                  <Link href={`/betrieb/aktionen/${a.id}?filter=aufmerksamkeit#vereine`} prefetch={false} className="font-semibold underline decoration-[1.5px] underline-offset-[3px]">
                    Erst prüfen
                  </Link>
                </p>
              )}
              <p className="m-0">Korrekturen kommen danach als neue Einträge.</p>
            </Bestaetigung>
          )}
        </div>
      </Panel>
    );
  }
  return null;
}

/** Abrechnung nach dem Einfrieren (Plan 4b, Abschnitt 5): Gerechnet hat Postgres beim Einfrieren; nur diese Zahl gilt. */
function Abrechnung({ a, auszahlungOffen, verlosungOffen }: { a: AktionSeite; auszahlungOffen: number; verlosungOffen: number | null }) {
  if (!a.abrechnung) return null;
  const zeilen = a.vereine.filter((v) => v.abrechnung);
  const summe = zeilen.reduce(
    (s, v) => ({ g: s.g + v.abrechnung!.gezaehlt, x: s.x + v.abrechnung!.gestrichen, c: s.c + v.abrechnung!.grundbetrag_cent }),
    { g: 0, x: 0, c: 0 },
  );
  return (
    <section aria-labelledby="abrechnung" className="flex min-w-0 flex-col gap-3">
      <h2 id="abrechnung" className="m-0 text-[16px] leading-snug font-semibold">
        Abrechnung
      </h2>
      <p className="m-0 text-[14px]">
        Eingefroren am {zeitpunkt(new Date(a.abrechnung.zeitpunkt))}
        {a.abrechnung.art === "hand" ? " von Hand" : " durch den täglichen Lauf"}.
      </p>
      {(auszahlungOffen > 0 || (verlosungOffen ?? 0) > 0) && (
        <Pruefliste
          titel="Noch offen"
          zeilen={[
            ...(auszahlungOffen > 0
              ? [
                  {
                    text: `Auszahlung: ${auszahlungOffen === 1 ? "1 Verein" : `${auszahlungOffen} Vereine`} offen`,
                    handlung: <Textlink href={`/betrieb/aktionen/${a.id}/auszahlung`}>Zur Auszahlungsliste</Textlink>,
                  },
                ]
              : []),
            ...((verlosungOffen ?? 0) > 0
              ? [
                  {
                    text: `Verlosung: ${verlosungOffen === 1 ? "1 Gewinner" : `${verlosungOffen} Gewinner`} ohne Übergabe`,
                    handlung: <Textlink href={`/betrieb/aktionen/${a.id}/verlosung`}>Zur Verlosung</Textlink>,
                  },
                ]
              : []),
          ]}
        />
      )}
      {zeilen.length === 0 ? (
        <p className="m-0 text-[14px]">Kein Verein mit Zusage in der Abrechnung.</p>
      ) : (
        <div role="region" aria-label="Abrechnung je Verein" tabIndex={0} className="relative max-w-full overflow-x-auto">
          <table className={TABELLE}>
            <thead>
              <tr>
                <th scope="col" className={KOPF}>
                  Verein
                </th>
                <th scope="col" className={`${KOPF} ${RECHTS}`}>
                  Gezählt
                </th>
                <th scope="col" className={`${KOPF} ${RECHTS}`}>
                  Gestrichen
                </th>
                <th scope="col" className={`${KOPF} ${RECHTS}`}>
                  Grundbetrag
                </th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((v) => (
                <tr key={v.aktion_je_verein_id}>
                  <th scope="row" className={ZEILENKOPF}>
                    {v.name}
                  </th>
                  <td className={`${ZELLE} ${RECHTS}`}>{v.abrechnung!.gezaehlt}</td>
                  <td className={`${ZELLE} ${RECHTS}`}>{v.abrechnung!.gestrichen}</td>
                  <td className={`${ZELLE} ${RECHTS} whitespace-nowrap`}>{euro(v.abrechnung!.grundbetrag_cent)}</td>
                </tr>
              ))}
              <tr>
                <th scope="row" className={`${ZEILENKOPF} border-t-[1.5px] border-t-schwarz`}>
                  Summe
                </th>
                <td className={`${ZELLE} ${RECHTS} font-semibold`}>{summe.g}</td>
                <td className={`${ZELLE} ${RECHTS} font-semibold`}>{summe.x}</td>
                <td className={`${ZELLE} ${RECHTS} font-semibold whitespace-nowrap`}>{euro(summe.c)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Kennzahlen im Kopf nach Zustand (BV5). Vor dem Einfrieren aus den zählenden Teilnahmen (Regel 10), danach aus der eingefrorenen Grundlage (Regel 12). */
function kennzahlen(a: AktionSeite) {
  const jetzt = new Date();
  const vereine = `${a.vereine_gezaehlt} von höchstens ${a.hoechstzahl_vereine ?? "–"}`;
  if (a.status === "entwurf")
    return [
      { name: "Vereine", wert: vereine },
      { name: "Betrag je bestätigter Teilnahme", wert: a.betrag_cent == null ? "–" : euro(a.betrag_cent) },
      { name: "Obergrenze je Verein", wert: a.obergrenze_cent == null ? "–" : euro(a.obergrenze_cent) },
      { name: "Beginn", wert: zeitpunkt(new Date(a.beginn)) },
    ];
  if (a.abrechnung) {
    const z = a.vereine.filter((v) => v.abrechnung).map((v) => v.abrechnung!);
    return [
      { name: "Grundbetrag eingefroren", wert: euro(z.reduce((s, x) => s + x.grundbetrag_cent, 0)), schluessel: true },
      { name: "Gezählt", wert: z.reduce((s, x) => s + x.gezaehlt, 0) },
      { name: "Gestrichen", wert: z.reduce((s, x) => s + x.gestrichen, 0) },
      { name: "Eingefroren am", wert: zeitpunkt(new Date(a.abrechnung.zeitpunkt)) },
    ];
  }
  if (!regelnVollstaendig(a)) return [];
  const u = aktionUeberblick({ ...a, teilnahmen: a.vereine.map((v) => v.teilnahmen) }, jetzt);
  const beendet = jetzt >= new Date(a.ende);
  const frist = u.naechsteFrist ? `${FRIST_TEXT[u.naechsteFrist.art]}: ${zeitpunkt(u.naechsteFrist.zeitpunkt)}` : "–";
  return [
    { name: beendet ? "Betrag vorläufig" : "Betrag bis jetzt", wert: euro(u.betragCent), schluessel: true },
    { name: beendet ? "Teilnahmen vorläufig" : "Teilnahmen", wert: u.teilnahmen },
    { name: "Vereine", wert: vereine },
    { name: "Nächste Frist", wert: frist },
  ];
}

const FRIST_TEXT: Record<FristArt, string> = { ende: "Ende", nachfrist: "Ende der Nachfrist", pruefung: "Ende der Prüffrist" };

function Bereich({
  a,
  f,
  vereineParameter,
  gueltigTage,
  auszahlungOffen,
  verlosungOffen,
  einladen,
}: {
  a: AktionSeite;
  f: FreigabenDerAktion;
  vereineParameter: VereineParameter;
  gueltigTage: number | null;
  auszahlungOffen: number;
  verlosungOffen: number | null;
  einladen: boolean;
}) {
  const fz = freigabeZustand(f, a);
  const passend = f.freigaben.find((x) => x.passt) ?? f.freigaben[0];
  const schritte = ablauf(
    {
      status: a.status,
      vereine: a.vereine_gezaehlt,
      freigabe: a.status === "entwurf" ? fz : "freigegeben",
      freigabeAm: passend ? new Date(passend.zeitpunkt) : null,
      beginn: new Date(a.beginn),
      ende: new Date(a.ende),
      einfrierenAb: a.einfrieren_ab ? new Date(a.einfrieren_ab) : null,
      abgerechnetAm: a.abrechnung ? new Date(a.abrechnung.zeitpunkt) : null,
    },
    new Date(),
    datum,
  );
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <MitErgebnis>
        <AktionsKopf a={a} zahlen={kennzahlen(a)} schritte={schritte} aktiv="uebersicht" />
        <NaechsterSchritt a={a} f={f} fz={fz} gueltigTage={gueltigTage} produktion={wirksameUmgebung(process.env) === "produktion"} />
        {einladen && <EinladenVorschau a={a} />}
        <Abrechnung a={a} auszahlungOffen={auszahlungOffen} verlosungOffen={verlosungOffen} />

        <VereineDerAktion a={a} p={vereineParameter} />

        {a.status === "freigeschaltet" && <Freigabe a={a} f={f} gueltigTage={gueltigTage} mitAnfrage={false} />}
      </MitErgebnis>
    </div>
  );
}

type Suche = Promise<Record<string, string | string[] | undefined>>;

async function Inhalt({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Suche }) {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  const { id } = await params;
  const suche = await searchParams;
  const vereineParameter: VereineParameter = {
    sortierung: sortierungLesen(suche.sortierung),
    filter: filterLesen(suche.filter),
    kennung: typeof suche.kennung === "string" ? suche.kennung : undefined,
    hinzufuegen: suche.hinzufuegen === "1",
  };
  const einladen = suche.einladen === "1";
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: AktionSeite | null | "aus";
  let freigaben: FreigabenDerAktion | null = null;
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      seite = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      seite = await aktionLesen(d, token, id);
      if (seite) freigaben = await freigabenLesen(d, token, id);
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_aktion", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (seite === "aus") return <p>{AUS_TEXT}</p>;
  if (!seite || !freigaben) {
    return (
      <p>
        Diese Aktion gibt es nicht, oder du bist nicht angemeldet. <Link href="/betrieb/aktionen">Zur Liste</Link>
      </p>
    );
  }
  // Gültigkeit der Freigabe-Anfrage und offene Punkte dieser Aktion aus den Daten des Rahmens (einmal je Anfrage).
  const r = await rahmenLaden();
  const daten = r.art === "angemeldet" ? r.daten : null;
  const gueltigTage = daten?.seite.einstellungen.sponsor_freigabe_gueltig_tage ?? null;
  const auszahlungOffen = daten?.seite.offeneAuszahlungen.find((x) => x.id === seite.id)?.vereine ?? 0;
  const verlosung = daten?.seite.verlosungen.find((x) => x.id === seite.id);
  return (
    <Bereich
      a={seite}
      f={freigaben}
      vereineParameter={vereineParameter}
      gueltigTage={gueltigTage}
      auszahlungOffen={auszahlungOffen}
      verlosungOffen={verlosung ? verlosung.offene_plaetze : null}
      einladen={einladen}
    />
  );
}

export default function BetriebAktionSeite({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Suche }) {
  return (
    <main className="min-w-0">
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
