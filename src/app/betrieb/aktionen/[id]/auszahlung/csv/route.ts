import type { NextRequest } from "next/server";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { auszahlungsCsv, auszahlungslisteLesen, csvDateiname } from "@/lib/betrieb/auszahlung";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";

// Auszahlungsliste als CSV (Plan 4b, Abschnitt 8): nur Zahlen und Namen der Vereine, mit
// no-store. Nur lesen, deshalb GET; Sitzung und zweiten Faktor prüft die Hülle in Postgres.

const KOPF = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

function text(status: number, inhalt: string): Response {
  return new Response(inhalt, { status, headers: { ...KOPF, "content-type": "text/plain; charset=utf-8" } });
}

export async function GET(anfrage: NextRequest, ctx: RouteContext<"/betrieb/aktionen/[id]/auszahlung/csv">) {
  if (istGesperrt(wirksameUmgebung(process.env))) return text(403, "Das ist hier noch nicht möglich.");
  try {
    const { id } = await ctx.params;
    const d = betriebsAbhaengigkeiten();
    if (!d) return text(500, "Das ging gerade nicht.");
    const liste = await auszahlungslisteLesen(d, anfrage.cookies.get(betriebsCookie(d.umgebung, "sitzung").name)?.value, id);
    if (!liste) return text(404, "Diese Aktion gibt es nicht, oder du bist nicht angemeldet.");
    if (!liste.vereine) return text(409, "Die Abrechnung dieser Aktion ist noch nicht eingefroren.");
    return new Response(auszahlungsCsv(liste), {
      headers: {
        ...KOPF,
        "content-type": "text/csv; charset=utf-8",
        // Nur Kennung und Datum im Namen: Die Bibliothek hat die Kennung als UUID geprüft.
        "content-disposition": `attachment; filename="${csvDateiname(liste)}"`,
      },
    });
  } catch (fehler) {
    protokolliereFehler("betrieb_auszahlung_csv", fehler);
    return text(500, "Das ging gerade nicht.");
  }
}
