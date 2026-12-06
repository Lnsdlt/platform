import type { NextRequest } from "next/server";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import type { Erzeugtes } from "@/lib/material/bilder";
import { materialLesen, type Materialpaket } from "@/lib/material/paket";
import { SchriftzeichenFehler } from "@/lib/material/zeichen";
import { protokolliereFehler } from "@/lib/server/fehler";
import { vereinsAbhaengigkeiten } from "@/lib/server/verein-abhaengigkeiten";
import { wirksameUmgebung } from "@/lib/umgebung";
import { wappenLesen } from "@/lib/verein/wappen";
import { sitzungsCookie } from "@/lib/verein/zugang";

// Gemeinsamer Ablauf der Material-Routen (Plan 3, Abschnitt 5): gültige Sitzung, Aktion des
// eigenen Vereins (die Funktion filtert nach dem Verein der Sitzung), Wappen aus der Datenbank,
// Zustand in der Kopfzeile x-material-fassung. Ohne Zugang immer 404, ohne Hinweis auf den Grund.

const OHNE_SPEICHER = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

function text(status: number, inhalt: string): Response {
  return new Response(inhalt, { status, headers: { "content-type": "text/plain; charset=utf-8", ...OHNE_SPEICHER } });
}

export const NICHT_GEFUNDEN = () => text(404, "Nicht gefunden.");

export async function materialBild(
  anfrage: NextRequest,
  aktionJeVereinId: string,
  art: "aushang" | "bild",
  erzeugen: (p: Materialpaket, wappen: Uint8Array | null) => Promise<Erzeugtes | null>,
): Promise<Response> {
  if (istGesperrt(wirksameUmgebung(process.env))) return NICHT_GEFUNDEN();
  try {
    const d = vereinsAbhaengigkeiten();
    if (!d) return NICHT_GEFUNDEN();
    const token = anfrage.cookies.get(sitzungsCookie(d.umgebung).name)?.value;
    const paket = await materialLesen(d, token, aktionJeVereinId);
    if (paket === null || paket === "keine_zusage") return NICHT_GEFUNDEN();
    const wappen = paket.wappen ? await wappenLesen(d, token, paket.wappen.pruefsumme) : null;
    const e = await erzeugen(paket, wappen);
    if (!e) return NICHT_GEFUNDEN();
    return new Response(e.png, {
      headers: {
        "content-type": "image/png",
        "content-security-policy": "default-src 'none'",
        "x-material-fassung": e.endgueltig ? "endgueltig" : "vorschau",
        ...OHNE_SPEICHER,
      },
    });
  } catch (fehler) {
    if (fehler instanceof SchriftzeichenFehler) {
      // Nur Codepunkte, keine Namen im Log (Regel 2).
      protokolliereFehler(`verein_material_${art}_zeichen`, fehler);
      return text(
        422,
        "Ein Name enthält Zeichen, die im Material nicht darstellbar sind. Bitte wende dich an Hometurf.",
      );
    }
    protokolliereFehler(`verein_material_${art}`, fehler);
    return text(500, "Das Bild konnte gerade nicht erzeugt werden.");
  }
}
