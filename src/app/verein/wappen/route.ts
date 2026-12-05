import type { NextRequest } from "next/server";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { protokolliereFehler } from "@/lib/server/fehler";
import { vereinsAbhaengigkeiten } from "@/lib/server/verein-abhaengigkeiten";
import { wirksameUmgebung } from "@/lib/umgebung";
import { wappenHochladen, type WappenErgebnis } from "@/lib/verein/wappen";
import { sitzungsCookie } from "@/lib/verein/zugang";

// Upload des Wappens (Plan 3, Abschnitt 4) über einen eigenen Route Handler statt einer Server
// Action. So bleibt die Grenze aller Server Actions bei 1 MB, auch für die Formulare der Fans.
// Sperre, Herkunft und Sitzung prüft wappenHochladen wie die Aktionen des Vereins.

type Antwort = WappenErgebnis | "fehler";

const STATUS: Record<Antwort, number> = {
  gespeichert: 200,
  unveraendert: 200,
  zu_gross: 413,
  format: 415,
  rechte_fehlen: 400,
  eingabe_fehler: 400,
  begrenzt: 429,
  ungueltig: 401,
  abgelehnt: 403,
  gesperrt: 403,
  fehler: 500,
};

function antwort(art: Antwort): Response {
  return Response.json({ art }, { status: STATUS[art], headers: { "cache-control": "no-store" } });
}

export async function POST(anfrage: NextRequest): Promise<Response> {
  if (istGesperrt(wirksameUmgebung(process.env))) return antwort("gesperrt");
  try {
    const d = vereinsAbhaengigkeiten();
    if (!d) return antwort("fehler");
    const sitzungToken = anfrage.cookies.get(sitzungsCookie(d.umgebung).name)?.value;
    return antwort(await wappenHochladen(d, { sitzungToken, anfrage }));
  } catch (fehler) {
    protokolliereFehler("verein_wappen_hochladen", fehler);
    return antwort("fehler");
  }
}
