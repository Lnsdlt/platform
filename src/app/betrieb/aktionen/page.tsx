import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { Chip, META, Seitentitel } from "@/app/_bausteine/kennzeichen";
import { Hauptknopf, Nebenknopf } from "@/app/_bausteine/knoepfe";
import { KOPF, NamensLink, RECHTS, TABELLE, Textlink, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { aktionenLesen, type AktionInListe } from "@/lib/betrieb/aktionen";
import { entwuerfeLesen, type FreigabeZustand } from "@/lib/betrieb/entwuerfe";
import { naechsterSchritt } from "@/lib/betrieb/naechster-schritt";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { AUS_TEXT, betriebZustand, datum, LOGIN_TEXT, zeitpunkt } from "../texte";
import { Formular } from "../vereine/formular";
import { sponsorSpeichernAktion } from "./handlungen";
import { FELD, SPONSOR_ANGELEGT, SPONSOR_GEAENDERT } from "./texte";

// Aktionen und Sponsoren nach Entwurf BV5. „Aktion anlegen“ führt auf eine eigene Seite,
// Sponsor anlegen und Umbenennen öffnen ihr Formular über einen Parameter in der URL, damit
// alles ohne JavaScript geht. Hängt an der Sitzung, kein "use cache".

type Suche = Promise<{ sponsor?: string | string[] }>;

/** Ziel des nächsten Schritts: die Auszahlungsliste oder die Aktion. */
function schrittZiel(a: AktionInListe, schritt: string): string {
  return schritt.startsWith("Auszahlung") ? `/betrieb/aktionen/${a.id}/auszahlung` : `/betrieb/aktionen/${a.id}`;
}

function Schritt({ a, freigabe, jetzt }: { a: AktionInListe; freigabe?: FreigabeZustand; jetzt: Date }) {
  const s = naechsterSchritt(a, freigabe, jetzt);
  return s ? <NamensLink href={schrittZiel(a, s)}>{s}</NamensLink> : <>–</>;
}

function Liste({ aktionen, freigaben }: { aktionen: AktionInListe[]; freigaben: Map<string, FreigabeZustand> }) {
  const jetzt = new Date();
  // Entwürfe zuerst, danach wie geliefert (neuester Beginn zuerst).
  const sortiert = [...aktionen].sort((x, y) => Number(y.zustand === "entwurf") - Number(x.zustand === "entwurf"));
  if (sortiert.length === 0) return <p className="m-0 text-[14px] text-grau">Noch keine Aktionen.</p>;
  const zustand = (a: AktionInListe) => betriebZustand(a.zustand, new Date(a.beginn), a.abgerechnet);
  return (
    <>
      <div className="hidden lg:block">
        <table className={TABELLE}>
          <thead>
            <tr>
              <th scope="col" className={KOPF}>
                Titel
              </th>
              <th scope="col" className={KOPF}>
                Zustand
              </th>
              <th scope="col" className={KOPF}>
                Nächster Schritt
              </th>
              <th scope="col" className={KOPF}>
                Sponsor
              </th>
              <th scope="col" className={KOPF}>
                Region
              </th>
              <th scope="col" className={KOPF}>
                Beginn
              </th>
              <th scope="col" className={KOPF}>
                Ende
              </th>
              <th scope="col" className={`${KOPF} ${RECHTS}`}>
                Vereine
              </th>
            </tr>
          </thead>
          <tbody>
            {sortiert.map((a) => (
              <tr key={a.id}>
                <th scope="row" className={ZEILENKOPF}>
                  <NamensLink href={`/betrieb/aktionen/${a.id}`}>{a.titel}</NamensLink>
                </th>
                <td className={ZELLE}>
                  <Chip>{zustand(a)}</Chip>
                </td>
                <td className={ZELLE}>
                  <Schritt a={a} freigabe={freigaben.get(a.id)} jetzt={jetzt} />
                </td>
                <td className={ZELLE}>{a.sponsor}</td>
                <td className={ZELLE}>{a.region ?? "–"}</td>
                <td className={`${ZELLE} whitespace-nowrap`}>{zeitpunkt(new Date(a.beginn))}</td>
                <td className={`${ZELLE} whitespace-nowrap`}>{zeitpunkt(new Date(a.ende))}</td>
                <td className={`${ZELLE} ${RECHTS}`}>{a.vereine}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="m-0 list-none p-0 lg:hidden">
        {sortiert.map((a) => {
          const s = naechsterSchritt(a, freigaben.get(a.id), jetzt);
          return (
            <li key={a.id} className="flex flex-col gap-1 border-t border-linie py-3 last:border-b">
              <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="font-semibold">
                  <NamensLink href={`/betrieb/aktionen/${a.id}`}>{a.titel}</NamensLink>
                </span>
                <Chip>{zustand(a)}</Chip>
              </span>
              <span className="text-[14px] [overflow-wrap:anywhere]">
                {[a.sponsor, a.region].filter(Boolean).join(" · ")}
              </span>
              <span className={`${META} text-[14px]`}>
                {datum(new Date(a.beginn)).slice(0, 6)}–{datum(new Date(a.ende))} · {a.vereine === 1 ? "1 Verein" : `${a.vereine} Vereine`}
              </span>
              {s && (
                <span className="text-[14px]">
                  Nächster Schritt: <NamensLink href={schrittZiel(a, s)}>{s}</NamensLink>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Sponsoren({
  sponsoren,
  offen,
}: {
  sponsoren: { id: string; name: string; gesperrt: boolean }[];
  offen: string | undefined;
}) {
  return (
    <section aria-labelledby="sponsoren" className="flex min-w-0 flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="sponsoren" className="m-0 text-[16px] leading-snug font-semibold">
          Sponsoren
        </h2>
        {offen !== "neu" && <Nebenknopf href="/betrieb/aktionen?sponsor=neu#sponsoren">Sponsor anlegen</Nebenknopf>}
      </div>
      {offen === "neu" && (
        <div className="rounded-xl bg-creme p-5">
          <Formular aktion={sponsorSpeichernAktion} knopf="Sponsor anlegen" texte={SPONSOR_ANGELEGT} art="neben">
            <p>
              <label>
                Name <input type="text" name={FELD.name} required maxLength={200} autoComplete="off" />
              </label>
            </p>
          </Formular>
        </div>
      )}
      {sponsoren.length > 0 && (
        <p className={`m-0 ${META} text-[14px]`}>
          Umbenennen: Gesperrt, solange eine freigeschaltete Aktion an ihm hängt. Setzt Zusagen im Entwurf zurück.
        </p>
      )}
      <ul className="m-0 list-none p-0">
        {sponsoren.map((s) => (
          <li key={s.id} className="border-t border-linie py-1.5 last:border-b">
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
              <span className="font-semibold [overflow-wrap:anywhere]">{s.name}</span>
              {s.gesperrt ? (
                <span className="text-[14px] text-grau">gesperrt</span>
              ) : (
                offen !== s.id && (
                  <Textlink href={`/betrieb/aktionen?sponsor=${s.id}#sponsoren`} leise>
                    Umbenennen
                  </Textlink>
                )
              )}
            </div>
            {offen === s.id && !s.gesperrt && (
              <div className="mb-2 rounded-xl bg-creme p-5">
                <Formular aktion={sponsorSpeichernAktion} knopf="Umbenennen" texte={SPONSOR_GEAENDERT} art="neben">
                  <input type="hidden" name={FELD.sponsorId} value={s.id} />
                  <p>
                    <label>
                      Neuer Name{" "}
                      <input type="text" name={FELD.name} required maxLength={200} autoComplete="off" defaultValue={s.name} />
                    </label>
                  </p>
                </Formular>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Inhalt({ searchParams }: { searchParams: Suche }) {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  const sponsorParam = (await searchParams).sponsor;
  const offen = typeof sponsorParam === "string" ? sponsorParam : undefined;
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: Awaited<ReturnType<typeof aktionenLesen>> | "aus";
  let freigaben = new Map<string, FreigabeZustand>();
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      seite = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      const [s, e] = await Promise.all([aktionenLesen(d, token), entwuerfeLesen(d, token)]);
      seite = s;
      freigaben = new Map((e ?? []).map((x) => [x.id, x.freigabe]));
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_aktionen", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (seite === "aus") return <p>{AUS_TEXT}</p>;
  if (!seite) {
    return (
      <p>
        Du bist nicht angemeldet. <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
      </p>
    );
  }
  return (
    <>
      <Liste aktionen={seite.aktionen} freigaben={freigaben} />
      <Sponsoren sponsoren={seite.sponsoren} offen={offen} />
    </>
  );
}

export default function BetriebAktionenSeite({ searchParams }: { searchParams: Suche }) {
  return (
    <main className="flex min-w-0 flex-col gap-7">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Seitentitel>Aktionen</Seitentitel>
        <Hauptknopf href="/betrieb/aktionen/neu">Aktion anlegen</Hauptknopf>
      </div>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
