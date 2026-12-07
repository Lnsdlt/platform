import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { BerichtAnsicht } from "@/app/sponsor/stand/bericht";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { berichtLesen, type BerichtSeite } from "@/lib/betrieb/bericht";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { AUS_TEXT, LOGIN_TEXT, zeitpunkt } from "../../../texte";
import { Formular } from "../../../vereine/formular";
import { sponsorLinkErzeugenAktion, sponsorLinkWiderrufenAktion } from "../../handlungen";
import { LinkErzeugen } from "./link";
import { FELD, SPONSOR_LINK_ERZEUGT, SPONSOR_LINK_HINWEIS, SPONSOR_LINK_WIDERRUFEN } from "../../texte";

// Bericht einer Aktion im Betreiberbereich (Plan 4b, Abschnitte 6 und 10): dieselbe Darstellung wie
// für den Sponsor, auch ohne Sponsor-Link, druckbar. Dazu Erzeugen und Widerrufen des Links. Kein
// "use cache".

function SponsorLink({ s }: { s: BerichtSeite }) {
  const vorbei = s.gueltig_bis !== null && new Date(s.jetzt) >= new Date(s.gueltig_bis);
  return (
    <section aria-label="Sponsor-Link">
      <h2>Link für den Sponsor</h2>
      <p>{SPONSOR_LINK_HINWEIS}</p>
      <p>
        {s.link ? `Ein Link gilt, erzeugt am ${zeitpunkt(new Date(s.link.erstellt_am))}.` : "Zurzeit gilt kein Link."}
        {s.gueltig_bis &&
          (vorbei
            ? " Der Bericht ist für den Sponsor nicht mehr abrufbar."
            : ` Ein Link gilt bis ${zeitpunkt(new Date(s.gueltig_bis))}.`)}
      </p>
      {!vorbei && (
        <LinkErzeugen
          aktion={sponsorLinkErzeugenAktion}
          aktionId={s.aktion_id}
          feld={FELD.aktion}
          texte={SPONSOR_LINK_ERZEUGT}
          knopf={s.link ? "Neuen Link erzeugen" : "Link erzeugen"}
        />
      )}
      {/* Bleibt nach dem Widerrufen stehen, damit die Meldung sichtbar bleibt. */}
      <Formular aktion={sponsorLinkWiderrufenAktion} knopf="Link widerrufen" texte={SPONSOR_LINK_WIDERRUFEN} ohneKnopf={!s.link}>
        <input type="hidden" name={FELD.aktion} value={s.aktion_id} />
      </Formular>
    </section>
  );
}

async function Inhalt({ params }: { params: Promise<{ id: string }> }) {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  const { id } = await params;
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let s: BerichtSeite | null | "aus";
  try {
    const d = betriebsAbhaengigkeiten();
    s = d ? await berichtLesen(d, speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value, id) : "aus";
  } catch (fehler) {
    protokolliereFehler("betrieb_bericht", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (s === "aus") return <p>{AUS_TEXT}</p>;
  if (!s) {
    return (
      <p>
        Diese Aktion gibt es nicht, oder du bist nicht angemeldet. <Link href="/betrieb/aktionen">Zur Liste</Link>
      </p>
    );
  }
  return (
    <>
      <h1>Bericht: {s.bericht.kopf.titel}</h1>
      <p>
        <Link href={`/betrieb/aktionen/${s.aktion_id}`} prefetch={false}>
          Zurück zur Aktion
        </Link>
      </p>
      {s.freigeschaltet ? (
        <>
          <SponsorLink s={s} />
          <BerichtAnsicht b={s.bericht} />
        </>
      ) : (
        <p>Einen Bericht und einen Sponsor-Link gibt es erst nach der Freischaltung.</p>
      )}
    </>
  );
}

export default function BetriebBerichtSeite({ params }: { params: Promise<{ id: string }> }) {
  return (
    <main>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt params={params} />
      </Suspense>
    </main>
  );
}
