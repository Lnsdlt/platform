import Link from "next/link";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { Chip, META, Seitentitel } from "@/app/_bausteine/kennzeichen";
import { Nebenknopf } from "@/app/_bausteine/knoepfe";
import { KOPF, NamensLink, RECHTS, TABELLE, Textlink, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import { NAECHSTER_SCHRITT, type Entwurf } from "@/lib/betrieb/entwuerfe";
import { istDringend, type Faelligkeit, type OffenerPunkt } from "@/lib/betrieb/offen";
import { aktionUeberblick, pruefEndeVon, type FristArt, type StartAktion } from "@/lib/betrieb/ueberblick";
import { auslosenWarnung } from "@/lib/betrieb/verlosung";
import { euro } from "@/lib/geld";
import { benachrichtigungenVersendenAktion } from "./benachrichtigungen/handlungen";
import { ART_TEXT, VERSAND_TEXT } from "./benachrichtigungen/texte";
import { mailsNachholenAktion } from "./mails-offen/handlungen";
import { NACHHOL_TEXT } from "./mails-offen/texte";
import { ProtokollTabelle } from "./protokoll-tabelle";
import { entwuerfeLaden, rahmenLaden, type RahmenDaten } from "./rahmen-daten";
import { AUS_TEXT, betriebZustand, datum, FRISTEN_TEXT, LOGIN_TEXT, pruefWarnungText, VERLOSUNG_WARNUNG, zeitpunkt } from "./texte";
import { Formular } from "./vereine/formular";

// Startseite des Betreibers nach Entwurf BV5: Posteingang „Offen“ mit je Punkt einem Grund und
// genau einer Handlung, darunter die Aktionen (Entwürfe zuerst) und die letzten Ereignisse.
// Hängt an der Sitzung mit zweitem Faktor und wird bei jedem Aufruf neu erzeugt. Kein "use cache".

const FRIST_TEXT: Record<FristArt, string> = {
  ende: "Ende",
  nachfrist: "Ende der Nachfrist",
  pruefung: "Ende der Prüffrist",
};

function Faellig({ f, dringend }: { f: Faelligkeit; dringend: boolean }) {
  const text =
    f.art === "seit"
        ? `seit ${datum(f.zeitpunkt)}`
        : f.art === "bis"
          ? `bis ${datum(f.zeitpunkt)}`
          : f.art === "minuten"
            ? "seit über 10 Min."
            : "ohne Frist";
  return dringend ? <Chip art="achtung">{text}</Chip> : <span className="text-[14px] text-grau">{text}</span>;
}

/** Eine Zeile des Posteingangs: Art, Grund, Fälligkeit, Handlung. Am Handy untereinander. */
function Zeile({
  titel,
  faellig,
  handlung,
  children,
}: {
  titel: string;
  faellig: ReactNode;
  handlung?: ReactNode;
  children: ReactNode;
}) {
  return (
    // Am Laptop teilen alle Zeilen ein Raster (subgrid), damit Fälligkeit und Knopf in jeder Zeile
    // auf derselben Linie stehen.
    <li className="flex flex-col gap-2 border-t border-linie py-3 last:border-b lg:col-span-4 lg:grid lg:grid-cols-subgrid lg:items-center lg:gap-y-2">
      <span className="text-[13px] text-grau lg:text-[15px] lg:font-semibold lg:text-schwarz">{titel}</span>
      <span className="flex min-w-0 flex-col gap-0.5">{children}</span>
      <span>{faellig}</span>
      <span className="flex lg:justify-end">{handlung}</span>
    </li>
  );
}

/** Was hängt, als Satz; darunter optional ein Nebensatz in Grau. */
function Was({ children, nebensatz }: { children: ReactNode; nebensatz?: ReactNode }) {
  return (
    <>
      <span className="font-semibold [overflow-wrap:anywhere]">{children}</span>
      {nebensatz && <span className="text-[14px] text-grau">{nebensatz}</span>}
    </>
  );
}

const anzahl = (n: number, eins: string, viele: string) => (n === 1 ? `1 ${eins}` : `${n} ${viele}`);

// Je Punkt: was hängt (als Satz, mit Namen), und genau eine Handlung, die es löst. Der Knopf nennt
// die Lösung, nicht das Ziel („Ansprechperson ergänzen“ statt „Zum Verein“).
function Punkt({ p }: { p: OffenerPunkt }) {
  const dringend = istDringend(p);
  switch (p.art) {
    case "fristen":
      return (
        <Zeile
          titel="Fristen"
          faellig={<Chip art="achtung">{p.letzterLauf ? `Letzter Lauf ${zeitpunkt(p.letzterLauf)}` : "Noch kein Lauf"}</Chip>}
        >
          <Was nebensatz={FRISTEN_TEXT.folgen}>Der tägliche Lauf der Fristen fehlt</Was>
          <details className="text-[14px]">
            <summary className="w-fit cursor-pointer py-1 font-semibold underline decoration-[1.5px] underline-offset-[3px]">
              Was tun?
            </summary>
            <span className="block pt-1">{FRISTEN_TEXT.technik}</span>
          </details>
        </Zeile>
      );
    case "benachrichtigungen":
      return (
        <Zeile
          titel="Nachrichten an Vereine"
          faellig={<Faellig f={p.faellig} dringend={dringend} />}
          handlung={
            <Formular aktion={benachrichtigungenVersendenAktion} knopf="Jetzt verschicken" texte={VERSAND_TEXT} art="neben" knopfZusatz="die Nachrichten an Vereine" />
          }
        >
          <Was>{anzahl(p.anzahl, "Nachricht wartet", "Nachrichten warten")} auf den Versand</Was>
          {p.zeilen.map((b) => (
            <span key={b.id} className="text-[14px] text-grau [overflow-wrap:anywhere]">
              „{ART_TEXT[b.art]}“ an {b.verein} · <NamensLink href={`/betrieb/aktionen/${b.aktion_id}`}>{b.aktion}</NamensLink>
            </span>
          ))}
        </Zeile>
      );
    case "wartet_auf_person":
      return (
        <Zeile
          titel="Nachrichten an Vereine"
          faellig={<Faellig f={p.faellig} dringend={dringend} />}
          handlung={<Nebenknopf href={`/betrieb/vereine/${p.zeile.verein_id}#ansprechperson`}>Ansprechperson ergänzen</Nebenknopf>}
        >
          <Was
            nebensatz={
              <>
                Die Nachricht „{ART_TEXT[p.zeile.art]}“ zu{" "}
                <NamensLink href={`/betrieb/aktionen/${p.zeile.aktion_id}`}>{p.zeile.aktion}</NamensLink> geht erst danach hinaus.
              </>
            }
          >
            <NamensLink href={`/betrieb/vereine/${p.zeile.verein_id}`}>{p.zeile.verein}</NamensLink> fehlt eine Ansprechperson
          </Was>
        </Zeile>
      );
    case "mails":
      return (
        <Zeile
          titel="Mails an Fans"
          faellig={<Faellig f={p.faellig} dringend={dringend} />}
          handlung={<Formular aktion={mailsNachholenAktion} knopf="Jetzt nachholen" texte={NACHHOL_TEXT} art="neben" knopfZusatz="die Bestätigungsmails" />}
        >
          <Was nebensatz="Ohne die Mail können Fans ihre Teilnahme nicht bestätigen. Nachholen schickt neue Links, die alten gelten dann nicht mehr.">
            {anzahl(p.anzahl, "Bestätigungsmail hängt", "Bestätigungsmails hängen")} seit über 10 Minuten
          </Was>
        </Zeile>
      );
    case "prueffrist":
      return (
        <Zeile
          titel="Prüffrist"
          faellig={<Faellig f={p.faellig} dringend={dringend} />}
          handlung={
            <Nebenknopf href={`/betrieb/aktionen/${p.aktion.id}`}>
              {p.warnung === "vorbei" ? "Abrechnung einfrieren" : "Teilnahmen prüfen"}
              <span className="sr-only"> in {p.aktion.titel}</span>
            </Nebenknopf>
          }
        >
          <Was nebensatz={pruefWarnungText(p.warnung, pruefEndeVon(p.aktion))}>
            <NamensLink href={`/betrieb/aktionen/${p.aktion.id}`}>{p.aktion.titel}</NamensLink>:{" "}
            {p.warnung === "bald" ? "Prüffrist endet bald" : p.warnung === "faellig" ? "Prüffrist vorbei" : "Abrechnung nicht eingefroren"}
          </Was>
        </Zeile>
      );
    case "verlosung": {
      const v = p.aktion;
      const warnung = auslosenWarnung(v, new Date());
      return (
        <Zeile
          titel="Verlosung"
          faellig={<Faellig f={p.faellig} dringend={dringend} />}
          handlung={
            // Ist die Frist vorbei, verspricht der Knopf nichts Unmögliches, sondern führt zur Verlosung.
            <Nebenknopf href={`/betrieb/aktionen/${v.id}/verlosung`}>
              {p.vorbei ? "Zur Verlosung" : v.ausgelost ? "Preise übergeben" : "Jetzt auslosen"}
              <span className="sr-only"> für {v.titel}</span>
            </Nebenknopf>
          }
        >
          <Was
            nebensatz={
              <>
                {v.ausgelost
                  ? p.vorbei
                    ? `Die Nachrückfrist ist seit ${zeitpunkt(new Date(v.frist_bis!))} vorbei.`
                    : `Nachrücken möglich bis ${zeitpunkt(new Date(v.frist_bis!))}.`
                  : p.vorbei
                    ? `Auslosen war möglich bis ${zeitpunkt(new Date(v.auslosen_bis))}.`
                    : `Auslosen möglich bis ${zeitpunkt(new Date(v.auslosen_bis))}.`}
                {warnung && ` ${VERLOSUNG_WARNUNG[warnung]}`}
              </>
            }
          >
            <NamensLink href={`/betrieb/aktionen/${v.id}/verlosung`}>{v.titel}</NamensLink>:{" "}
            {v.ausgelost ? `${anzahl(v.offene_plaetze, "Preis", "Preise")} noch nicht übergeben` : "noch nicht ausgelost"}
          </Was>
        </Zeile>
      );
    }
    case "auszahlung":
      return (
        <Zeile
          titel="Auszahlung"
          faellig={<Faellig f={p.faellig} dringend={dringend} />}
          handlung={
            <Nebenknopf href={`/betrieb/aktionen/${p.aktion.id}/auszahlung`}>
              Auszahlung vermerken<span className="sr-only"> für {p.aktion.titel}</span>
            </Nebenknopf>
          }
        >
          <Was>
            <NamensLink href={`/betrieb/aktionen/${p.aktion.id}/auszahlung`}>{p.aktion.titel}</NamensLink>:{" "}
            {anzahl(p.aktion.vereine, "Verein wartet", "Vereine warten")} auf das Geld
          </Was>
        </Zeile>
      );
  }
}

function Posteingang({ punkte }: { punkte: OffenerPunkt[] }) {
  if (punkte.length === 0)
    return (
      <div className="border-y border-linie py-6">
        <p className="m-0 font-semibold">Nichts offen</p>
        <p className={`m-0 ${META} text-[14px]`}>Neue Punkte erscheinen hier, sobald etwas fällig wird.</p>
      </div>
    );
  return (
    <ul
      aria-label="Offene Punkte"
      className="m-0 list-none p-0 lg:grid lg:grid-cols-[200px_minmax(0,1fr)_max-content_max-content] lg:gap-x-5"
    >
      {punkte.map((p, i) => (
        <Punkt key={i} p={p} />
      ))}
    </ul>
  );
}

type AktionsZeile =
  | { art: "entwurf"; e: Entwurf }
  | { art: "frei"; a: StartAktion; u: ReturnType<typeof aktionUeberblick>; zustand: "freigeschaltet" | "laeuft" | "beendet" };

/** Reihenfolge wie in BV5: Entwürfe, laufende, Abrechnung offen, geplante; je nach Ende. */
const RANG = { laeuft: 0, beendet: 1, freigeschaltet: 2 } as const;

function aktionsZeilen(entwuerfe: Entwurf[], aktionen: StartAktion[], jetzt: Date): AktionsZeile[] {
  const t = jetzt.getTime();
  const frei = aktionen.map((a) => {
    const zustand: "freigeschaltet" | "laeuft" | "beendet" =
      t < new Date(a.beginn).getTime() ? "freigeschaltet" : t < new Date(a.ende).getTime() ? "laeuft" : "beendet";
    return { art: "frei" as const, a, u: aktionUeberblick(a, jetzt), zustand };
  });
  frei.sort((x, y) => RANG[x.zustand] - RANG[y.zustand]);
  return [...entwuerfe.map((e) => ({ art: "entwurf" as const, e })), ...frei];
}

function NaechstesFeld({ z }: { z: AktionsZeile }) {
  if (z.art === "entwurf")
    return (
      <>
        Nächster Schritt: <NamensLink href={`/betrieb/aktionen/${z.e.id}`}>{NAECHSTER_SCHRITT[z.e.freigabe]}</NamensLink>
      </>
    );
  const f = z.u.naechsteFrist;
  return <>{f ? `${FRIST_TEXT[f.art]}: ${zeitpunkt(f.zeitpunkt)}` : "–"}</>;
}

function Aktionen({ zeilen }: { zeilen: AktionsZeile[] }) {
  return (
    <section aria-labelledby="start-aktionen" className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="start-aktionen" className="m-0 text-[16px] leading-snug font-semibold">
          Aktionen
        </h2>
        <Textlink href="/betrieb/aktionen">Alle Aktionen</Textlink>
      </div>
      {zeilen.length === 0 ? (
        <p className="m-0 text-[14px] text-grau">Keine.</p>
      ) : (
        <>
          <table className={`${TABELLE} hidden lg:table`}>
            <thead>
              <tr>
                <th scope="col" className={KOPF}>
                  Aktion
                </th>
                <th scope="col" className={KOPF}>
                  Zustand
                </th>
                <th scope="col" className={`${KOPF} ${RECHTS}`}>
                  Teilnahmen
                </th>
                <th scope="col" className={`${KOPF} ${RECHTS}`}>
                  Betrag bis jetzt
                </th>
                <th scope="col" className={KOPF}>
                  Nächste Frist
                </th>
              </tr>
            </thead>
            <tbody>
              {zeilen.map((z) => {
                const id = z.art === "entwurf" ? z.e.id : z.a.id;
                return (
                  <tr key={id}>
                    <th scope="row" className={ZEILENKOPF}>
                      <NamensLink href={`/betrieb/aktionen/${id}`}>{z.art === "entwurf" ? z.e.titel : z.a.titel}</NamensLink>
                    </th>
                    <td className={ZELLE}>
                      <Chip>{z.art === "entwurf" ? "Entwurf" : betriebZustand(z.zustand, new Date(z.a.beginn), false)}</Chip>
                    </td>
                    <td className={`${ZELLE} ${RECHTS}`}>{z.art === "entwurf" ? "–" : z.u.teilnahmen}</td>
                    <td className={`${ZELLE} ${RECHTS} whitespace-nowrap`}>
                      {z.art === "entwurf" ? (
                        "–"
                      ) : (
                        <>
                          {euro(z.u.betragCent)}
                          {z.zustand === "beendet" && <span className={`block ${META}`}>vorläufig</span>}
                        </>
                      )}
                    </td>
                    <td className={ZELLE}>
                      <NaechstesFeld z={z} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ul className="m-0 list-none p-0 lg:hidden">
            {zeilen.map((z) => {
              const id = z.art === "entwurf" ? z.e.id : z.a.id;
              return (
                <li key={id} className="flex flex-col gap-1 border-t border-linie py-3 last:border-b">
                  <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-semibold">
                      <NamensLink href={`/betrieb/aktionen/${id}`}>{z.art === "entwurf" ? z.e.titel : z.a.titel}</NamensLink>
                    </span>
                    <Chip>{z.art === "entwurf" ? "Entwurf" : betriebZustand(z.zustand, new Date(z.a.beginn), false)}</Chip>
                  </span>
                  {z.art === "frei" && (
                    <span className="text-[14px] tabular-nums">
                      {z.u.teilnahmen} Teilnahmen · {euro(z.u.betragCent)}
                      {z.zustand === "beendet" && " vorläufig"}
                    </span>
                  )}
                  <span className="text-[14px] text-grau">
                    <NaechstesFeld z={z} />
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

function Ereignisse({ daten }: { daten: RahmenDaten }) {
  return (
    <section aria-labelledby="start-ereignisse" className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="start-ereignisse" className="m-0 text-[16px] leading-snug font-semibold">
          Letzte Ereignisse
        </h2>
        <Textlink href="/betrieb/protokoll">Ganzes Protokoll</Textlink>
      </div>
      <ProtokollTabelle eintraege={daten.seite.ereignisse} />
    </section>
  );
}

async function Inhalt() {
  // Beide parallel; ohne Sitzung liefert entwuerfeLaden eine leere Liste.
  const [r, entwuerfe] = await Promise.all([rahmenLaden(), entwuerfeLaden()]);
  const hinweis = r.art === "aus" ? AUS_TEXT : r.art === "gesperrt" ? LOGIN_TEXT.gesperrt : r.art === "fehler" ? LOGIN_TEXT.fehler : null;
  if (hinweis)
    return (
      <>
        <Seitentitel>Offen</Seitentitel>
        <p>{hinweis}</p>
      </>
    );
  if (r.art !== "angemeldet")
    return (
      <>
        <Seitentitel>Offen</Seitentitel>
        <p>Du bist nicht angemeldet, oder deine Sitzung ist abgelaufen.</p>
        <p>
          <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
        </p>
      </>
    );
  const { punkte } = r.daten;
  const anzahl = punkte.length === 1 ? "1 Punkt" : `${punkte.length} Punkte`;
  const zusatz = punkte[0]?.art === "fristen" ? ", Systemwarnung oben" : "";
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Seitentitel>Offen</Seitentitel>
        {punkte.length > 0 && <span className="text-[14px] text-grau">{`${anzahl}, nach Frist sortiert${zusatz}`}</span>}
      </div>
      <Posteingang punkte={punkte} />
      <Aktionen zeilen={aktionsZeilen(entwuerfe, r.daten.seite.aktionen, new Date())} />
      <Ereignisse daten={r.daten} />
    </>
  );
}

export default function BetriebSeite() {
  return (
    <main className="flex min-w-0 flex-col gap-7">
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
