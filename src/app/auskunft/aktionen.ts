"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { auskunft } from "@/lib/fan/auskunft";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { AUSKUNFT_FELD, type AuskunftsAntwort } from "./texte";

function text(formData: FormData, feld: string): string {
  const wert = formData.get(feld);
  return typeof wert === "string" ? wert : "";
}

/** Erste Adresse aus x-forwarded-for (von Vercel gesetzt). */
async function ipDerAnfrage(): Promise<string | null> {
  const liste = (await headers()).get("x-forwarded-for");
  const erste = liste?.split(",")[0]?.trim();
  return erste ? erste : null;
}

/**
 * Server Action der Auskunftsseite (Plan 4.8, P11). Die Antwort verrät nie, ob es Daten gibt.
 * Die Mail geht erst nach der Antwort hinaus.
 */
export async function auskunftAktion(_vorher: AuskunftsAntwort | null, formData: FormData): Promise<AuskunftsAntwort> {
  if (fanVorgaengeGesperrt()) return { art: "gesperrt" };
  let d;
  let ergebnis;
  try {
    d = serverAbhaengigkeiten();
    if (!d) return { art: "fehler" };
    ergebnis = await auskunft(d, {
      email: text(formData, AUSKUNFT_FELD.email),
      falle: text(formData, AUSKUNFT_FELD.falle),
      marke: text(formData, AUSKUNFT_FELD.marke),
      ip: await ipDerAnfrage(),
    });
  } catch (fehler) {
    protokolliereFehler("auskunft", fehler);
    return { art: "fehler" };
  }
  if (ergebnis.art === "angenommen") {
    const mail = ergebnis.mail;
    // Fehler beim Versand können die Adresse enthalten. Ins Log kommt nur der Code (Regel 2).
    if (mail) after(() => d.versand.senden(mail).catch((fehler) => protokolliereFehler("mailversand", fehler)));
    return { art: "angenommen" };
  }
  return { art: ergebnis.art };
}
