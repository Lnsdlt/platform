"use server";

import { headers } from "next/headers";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { sponsorAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { standLaden, type StandAntwort } from "@/lib/sponsor/stand";
import { wirksameUmgebung } from "@/lib/umgebung";
import { FELD } from "./texte";

// Server Action der Seite für den Sponsor (Plan 4b, Abschnitt 10). Das Token kommt per POST aus dem
// Fragment des Links. Sperre, Herkunft und Ratenbegrenzung prüft die Bibliothek. Ins Log kommt nur
// der Fehlercode, nie das Token.

export type StandSeitenAntwort = StandAntwort | { art: "fehler" };

export async function standAktion(formData: FormData): Promise<StandSeitenAntwort> {
  if (istGesperrt(wirksameUmgebung(process.env))) return { art: "gesperrt" };
  try {
    const d = sponsorAbhaengigkeiten();
    if (!d) return { art: "fehler" };
    const h = await headers();
    const erste = h.get("x-forwarded-for")?.split(",")[0]?.trim();
    return await standLaden(d, { token: formData.get(FELD.token), origin: h.get("origin"), ip: erste ? erste : null });
  } catch (fehler) {
    protokolliereFehler("sponsor_stand", fehler);
    return { art: "fehler" };
  }
}
