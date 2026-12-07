"use server";

import { headers } from "next/headers";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { sponsorAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { standFreigeben, vorschauLaden, type FreigabeAntwort, type SponsorVorschau } from "@/lib/sponsor/freigabe";
import { wirksameUmgebung } from "@/lib/umgebung";
import { FELD, type VorschauFehler } from "./texte";

// Server Actions der Freigabeseite (Plan 4a, Abschnitt 5). Das Token kommt per POST aus dem
// Fragment des Links. Sperre, Herkunft und Ratenbegrenzung prüft die Bibliothek bei jedem Aufruf.
// Ins Log kommt nur der Fehlercode, nie Token oder Name.

async function anfrage() {
  const h = await headers();
  const erste = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return { origin: h.get("origin"), ip: erste ? erste : null };
}

export type VorschauAntwort = { art: "vorschau"; vorschau: SponsorVorschau } | { art: VorschauFehler };

export async function vorschauAktion(formData: FormData): Promise<VorschauAntwort> {
  if (istGesperrt(wirksameUmgebung(process.env))) return { art: "gesperrt" };
  try {
    const d = sponsorAbhaengigkeiten();
    if (!d) return { art: "fehler" };
    return await vorschauLaden(d, { ...(await anfrage()), token: formData.get(FELD.token) });
  } catch (fehler) {
    protokolliereFehler("sponsor_vorschau", fehler);
    return { art: "fehler" };
  }
}

export async function freigebenAktion(
  _vorher: FreigabeAntwort | "fehler" | null,
  formData: FormData,
): Promise<FreigabeAntwort | "fehler"> {
  if (istGesperrt(wirksameUmgebung(process.env))) return "gesperrt";
  try {
    const d = sponsorAbhaengigkeiten();
    if (!d) return "fehler";
    return await standFreigeben(d, {
      ...(await anfrage()),
      token: formData.get(FELD.token),
      name: formData.get(FELD.name),
      stand: formData.get(FELD.stand),
    });
  } catch (fehler) {
    protokolliereFehler("sponsor_freigeben", fehler);
    return "fehler";
  }
}
