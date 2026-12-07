import type { NextRequest } from "next/server";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { ansprechpersonAuskunft, type Ablehnung } from "@/lib/betrieb/vereine";
import { betriebsCookie, herkunftErlaubt } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { ABLEHNUNG_TEXT, FELD } from "../vereine/texte";

// Auskunft einer Ansprechperson als Datei (Plan 4a, Abschnitt 3, P1): nur per POST, mit no-store
// und Protokolleintrag. Hometurf schickt sie selbst an die Person. Es gibt kein GET.

const STATUS: Partial<Record<Ablehnung | "fehler", number>> = {
  gesperrt: 403,
  abgelehnt: 403,
  ungueltig: 401,
  nicht_gefunden: 404,
  fehler: 500,
};

const KOPF = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

function ablehnung(art: Ablehnung | "fehler"): Response {
  return new Response(ABLEHNUNG_TEXT[art], {
    status: STATUS[art] ?? 400,
    headers: { ...KOPF, "content-type": "text/plain; charset=utf-8" },
  });
}

export async function POST(anfrage: NextRequest): Promise<Response> {
  if (istGesperrt(wirksameUmgebung(process.env))) return ablehnung("gesperrt");
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) return ablehnung("fehler");
    // Herkunft vor dem Lesen des Bodys. Die Bibliothek prüft sie noch einmal.
    const origin = anfrage.headers.get("origin");
    if (!herkunftErlaubt(origin, d.basisUrl)) return ablehnung("abgelehnt");
    const form = await anfrage.formData().catch(() => null);
    const id = form?.get(FELD.ansprechperson);
    const r = await ansprechpersonAuskunft(d, {
      token: anfrage.cookies.get(betriebsCookie(d.umgebung, "sitzung").name)?.value,
      origin,
      ansprechpersonId: id,
    });
    if (r.art !== "erledigt") return ablehnung(r.art);
    return new Response(JSON.stringify(r.auskunft, null, 2), {
      headers: {
        ...KOPF,
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="auskunft-ansprechperson-${String(id)}.json"`,
      },
    });
  } catch (fehler) {
    protokolliereFehler("betrieb_auskunft", fehler);
    return ablehnung("fehler");
  }
}
