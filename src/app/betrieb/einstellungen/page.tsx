import { Suspense } from "react";
import { Seitentitel } from "@/app/_bausteine/kennzeichen";
import { KOPF, TABELLE, ZEILENKOPF, ZELLE, RECHTS } from "@/app/_bausteine/tabelle";
import { rahmenLaden } from "../rahmen-daten";
import { AUS_TEXT, LOGIN_TEXT } from "../texte";
import Link from "next/link";

// Betriebseinstellungen zum Lesen (Entwurf BV5: eigene Seite, erreichbar über das Kontomenü).
// Geändert werden sie nur im SQL-Editor, siehe docs/umgebungen.md.

async function Inhalt() {
  const r = await rahmenLaden();
  if (r.art === "aus") return <p>{AUS_TEXT}</p>;
  if (r.art === "gesperrt") return <p>{LOGIN_TEXT.gesperrt}</p>;
  if (r.art === "fehler") return <p>{LOGIN_TEXT.fehler}</p>;
  if (r.art === "abgemeldet")
    return (
      <p>
        Du bist nicht angemeldet, oder deine Sitzung ist abgelaufen.{" "}
        <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
      </p>
    );
  return (
    <div className="relative max-w-full overflow-x-auto">
      <table className={TABELLE}>
        <thead>
          <tr>
            <th scope="col" className={KOPF}>
              Name
            </th>
            <th scope="col" className={`${KOPF} ${RECHTS}`}>
              Wert
            </th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(r.daten.seite.einstellungen)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([name, wert]) => (
              <tr key={name}>
                <th scope="row" className={`${ZEILENKOPF} font-normal [overflow-wrap:anywhere]`}>
                  {name}
                </th>
                <td className={`${ZELLE} ${RECHTS}`}>{wert}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

export default function EinstellungenSeite() {
  return (
    <main className="flex flex-col gap-6">
      <Seitentitel>Betriebseinstellungen</Seitentitel>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
