import type { NextRequest } from "next/server";
import { bildErzeugen } from "@/lib/material/bilder";
import { materialBild } from "../antwort";

// Bild für soziale Medien als PNG (Plan 3, Abschnitt 5).

export async function GET(anfrage: NextRequest, ctx: RouteContext<"/verein/material/[aktion]/bild">) {
  const { aktion } = await ctx.params;
  return materialBild(anfrage, aktion, "bild", bildErzeugen);
}
