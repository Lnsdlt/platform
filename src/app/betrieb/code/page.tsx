import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { betriebsCookie, codeSeite, type CodeSeite } from "@/lib/betrieb/zugang";
import { qrDatenUrl } from "@/lib/material/qr";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { codeAktion } from "../aktionen";
import { AUS_TEXT, CODE_TEXT, LOGIN_TEXT } from "../texte";
import { Seitentitel } from "@/app/_bausteine/kennzeichen";
import { CodeFormular } from "./formular";
import { Weiter } from "./weiter";

// Zweiter Faktor (Plan 4a, Abschnitt 1). Beim ersten Mal zeigt die Seite den QR-Code und das
// Geheimnis zum Einrichten. Sie hängt an der Vorsitzung und wird bei jedem Aufruf neu erzeugt,
// next.config.ts liefert sie mit no-store aus. Kein "use cache".

/** Name des Kontos in der Authenticator-App. Ohne Mail-Adresse, damit sie nicht im Gerät steht. */
const KONTO = "Betrieb";

async function Inhalt() {
  // Zuerst auf die Anfrage warten, damit nichts davor schon beim Bauen feststeht.
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return <p>{LOGIN_TEXT.gesperrt}</p>;
  let seite: CodeSeite | null | "aus";
  let mitSitzung = false;
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) {
      seite = "aus";
    } else {
      const token = speicher.get(betriebsCookie(d.umgebung, "vorsitzung").name)?.value;
      seite = await codeSeite(d, token, KONTO);
      mitSitzung = speicher.has(betriebsCookie(d.umgebung, "sitzung").name);
    }
  } catch (fehler) {
    protokolliereFehler("betrieb_code_seite", fehler);
    return <p>{LOGIN_TEXT.fehler}</p>;
  }
  if (seite === "aus") return <p>{AUS_TEXT}</p>;
  // Direkt nach dem richtigen Code rendert Next.js diese Seite neu, weil die Aktion Cookies
  // gesetzt hat. Ob die Sitzung gilt, prüft /betrieb selbst.
  if (!seite && mitSitzung) return <Weiter />;
  if (!seite) {
    return (
      <>
        <p>Diese Anmeldung gilt nicht mehr, oder du hast den Link noch nicht eingelöst.</p>
        <p>
          <Link href="/betrieb/anmelden">Link zum Anmelden anfordern</Link>
        </p>
      </>
    );
  }
  if (seite.art === "nicht_entschluesselbar") return <p>{CODE_TEXT.nicht_entschluesselbar}</p>;
  if (seite.art === "code") {
    return (
      <>
        <p>Gib den aktuellen Code aus deiner Authenticator-App ein.</p>
        <CodeFormular aktion={codeAktion} knopf="Anmelden" />
      </>
    );
  }
  return (
    <>
      <h2 className="m-0 text-[16px] font-semibold">Zweiten Faktor einrichten</h2>
      <p>
        Scanne den QR-Code mit deiner Authenticator-App oder gib den Schlüssel von Hand ein. Danach gib den Code ein,
        den die App zeigt.
      </p>
      {/* eslint-disable-next-line @next/next/no-img-element -- data-URL, kein Bild aus dem Netz */}
      <img
        src={qrDatenUrl(seite.otpauth).datenUrl}
        alt="QR-Code zum Einrichten des zweiten Faktors"
        width={240}
        height={240}
        className="rounded-xl bg-weiss p-3"
      />
      <p>
        Schlüssel: <code className="break-all">{seite.geheimnis}</code>
      </p>
      <CodeFormular aktion={codeAktion} knopf="Einrichten und anmelden" />
    </>
  );
}

export default function BetriebCodeSeite() {
  return (
    <main className="flex w-full max-w-[440px] min-w-0 flex-col gap-5">
      <Seitentitel>Anmelden für Betreiber</Seitentitel>
      <Suspense fallback={<p>Einen Moment …</p>}>
        <Inhalt />
      </Suspense>
    </main>
  );
}
