import type { NextRequest } from "next/server";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { protokolliereFehler } from "@/lib/server/fehler";
import { vereinsAbhaengigkeiten } from "@/lib/server/verein-abhaengigkeiten";
import { wirksameUmgebung } from "@/lib/umgebung";
import { wappenLesen } from "@/lib/verein/wappen";
import { sitzungsCookie } from "@/lib/verein/zugang";

// Auslieferung des Wappens (Plan 3, Abschnitt 4): nur mit gültiger Sitzung des eigenen Vereins.
// Die Prüfsumme im Pfad ist kein Zugriffsschutz, sie unterscheidet nur die Fassungen.

const NICHT_GEFUNDEN = () =>
  new Response("Nicht gefunden.", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });

export async function GET(anfrage: NextRequest, ctx: RouteContext<"/verein/wappen/[pruefsumme]">): Promise<Response> {
  if (istGesperrt(wirksameUmgebung(process.env))) return NICHT_GEFUNDEN();
  try {
    const d = vereinsAbhaengigkeiten();
    if (!d) return NICHT_GEFUNDEN();
    const { pruefsumme } = await ctx.params;
    const png = await wappenLesen(d, anfrage.cookies.get(sitzungsCookie(d.umgebung).name)?.value, pruefsumme);
    if (!png) return NICHT_GEFUNDEN();
    return new Response(new Uint8Array(png), {
      headers: {
        "content-type": "image/png",
        "x-content-type-options": "nosniff",
        "cache-control": "no-store",
        "content-security-policy": "default-src 'none'",
      },
    });
  } catch (fehler) {
    protokolliereFehler("verein_wappen_lesen", fehler);
    return NICHT_GEFUNDEN();
  }
}
