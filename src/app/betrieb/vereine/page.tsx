import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { vereineLesen, type VereinInListe } from "@/lib/betrieb/vereine";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { Chip, META, Seitentitel } from "@/app/_bausteine/kennzeichen";
import { KOPF, NamensLink, RECHTS, TABELLE, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import { H2 } from "../aktionen/[id]/reiter-kopf";
import { AUS_TEXT, LOGIN_TEXT } from "../texte";
import { vereinAnlegenAktion } from "./aktionen";
import { PersonFelder, VereinFelder } from "./felder";
import { Formular } from "./formular";
import { ANGELEGT } from "./texte";

// Liste bekannter Vereine (Plan 4a, Abschnitte 3 und 8): ohne Name und Mail der Ansprechperson.
// Für diese Seite gibt es kein BV5-Board; gestaltet nach docs/design.md wie die Aktionsliste.
// Hängt an der Sitzung, kein "use cache". Links auf die Seite eines Vereins laden nicht vorab,
// weil diese Seite beim Aufruf den Eintrag „angezeigt“ schreibt.

function janein(wert: boolean): string {
  return wert ? "ja" : "nein";
}

async function Inhalt() {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let liste: VereinInListe[] | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      liste = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
      liste = await vereineLesen(d, token);
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_vereine", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (liste === "aus") return <p>{AUS_TEXT}</p>;
  if (!liste) {
    return (
      <p>
        Du bist nicht angemeldet. <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
      </p>
    );
  }
  return (
    <>
      {liste.length === 0 ? (
        <p className="m-0 text-[14px]">Noch keine Vereine.</p>
      ) : (
        <>
        {/* Am Handy als Liste wie die Aktionsliste, ab Laptop als Tabelle. */}
        <ul className="m-0 list-none p-0 lg:hidden">
          {liste.map((v) => (
            <li key={v.id} className="flex flex-col gap-0.5 border-t border-linie py-2 last:border-b">
              <span className="flex flex-wrap items-center gap-2">
                <NamensLink href={`/betrieb/vereine/${v.id}`}>{v.name}</NamensLink>
                {!v.ansprechperson && <Chip art="achtung">keine Ansprechperson</Chip>}
              </span>
              <span className={META}>
                {v.kurzname} · Wappen {janein(v.wappen)} · Farbe {janein(v.farbe)} · {v.aktionen}{" "}
                {v.aktionen === 1 ? "Aktion" : "Aktionen"}
              </span>
            </li>
          ))}
        </ul>
        <div className="hidden max-w-full lg:block">
          <table className={TABELLE}>
            <thead>
              <tr>
                {["Name", "Kurzname", "Ansprechperson", "Wappen", "Farbe"].map((t) => (
                  <th key={t} scope="col" className={KOPF}>
                    {t}
                  </th>
                ))}
                <th scope="col" className={`${KOPF} ${RECHTS}`}>
                  Aktionen
                </th>
              </tr>
            </thead>
            <tbody>
              {liste.map((v) => (
                <tr key={v.id}>
                  <th scope="row" className={ZEILENKOPF}>
                    <NamensLink href={`/betrieb/vereine/${v.id}`}>{v.name}</NamensLink>
                  </th>
                  <td className={ZELLE}>{v.kurzname}</td>
                  <td className={ZELLE}>{v.ansprechperson ? "ja" : <Chip art="achtung">nein</Chip>}</td>
                  <td className={ZELLE}>{janein(v.wappen)}</td>
                  <td className={ZELLE}>{janein(v.farbe)}</td>
                  <td className={`${ZELLE} ${RECHTS}`}>{v.aktionen}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
      <section aria-labelledby="anlegen" className="flex min-w-0 flex-col gap-2 rounded-xl bg-creme p-5">
        <h2 id="anlegen" className={H2}>
          Verein anlegen
        </h2>
        <Formular aktion={vereinAnlegenAktion} knopf="Verein anlegen" texte={ANGELEGT} art="haupt">
          <VereinFelder />
          <h3 className="mt-3 mb-0 text-[15px] font-semibold">Ansprechperson</h3>
          <PersonFelder />
        </Formular>
      </section>
    </>
  );
}

export default function BetriebVereineSeite() {
  return (
    <main className="flex min-w-0 flex-col gap-7">
      <Seitentitel>Vereine</Seitentitel>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
