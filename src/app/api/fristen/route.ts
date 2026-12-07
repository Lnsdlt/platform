import { connection } from "next/server";
import { fristenAnfrage } from "@/lib/fristen/lauf";
import { serverDatenbank } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";

// Täglicher Lauf der Fristen (Plan 4a, Abschnitt 9). Vercel ruft die Route nach dem Zeitplan in
// vercel.json auf, nur bei Produktions-Deployments. Antwort nur mit Zahlen, nie zwischengespeichert.

const KOPF = { "cache-control": "no-store" };

export async function GET(anfrage: Request): Promise<Response> {
  // Zuerst auf die Anfrage warten: Unter cacheComponents entsteht die Route so nie beim Build.
  await connection();
  try {
    const r = await fristenAnfrage({
      kopf: anfrage.headers.get("authorization"),
      umgebung: process.env,
      sql: serverDatenbank,
    });
    if (r.status !== 200) return new Response(null, { status: r.status, headers: KOPF });
    return Response.json(r.daten, { headers: KOPF });
  } catch (fehler) {
    protokolliereFehler("fristen", fehler);
    return new Response(null, { status: 500, headers: KOPF });
  }
}
