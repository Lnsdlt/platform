import type { NextRequest } from "next/server";
import { aushangErzeugen } from "@/lib/material/bilder";
import { TONLAGEN, type Tonlage } from "@/lib/material/texte";
import { materialBild } from "../antwort";

// Aushang als PNG (Plan 3, Abschnitt 5). Ohne ?tonlage der freigegebene Aushangtext, mit
// ?tonlage=locker oder ?tonlage=sachlich die Vorschau dieser Vorlage.

export async function GET(anfrage: NextRequest, ctx: RouteContext<"/verein/material/[aktion]/aushang">) {
  const { aktion } = await ctx.params;
  const roh = anfrage.nextUrl.searchParams.get("tonlage");
  const tonlage = roh === null ? null : (TONLAGEN as readonly string[]).includes(roh) ? (roh as Tonlage) : undefined;
  return materialBild(anfrage, aktion, "aushang", async (p, wappen) =>
    tonlage === undefined ? null : aushangErzeugen(p, wappen, { tonlage }),
  );
}
