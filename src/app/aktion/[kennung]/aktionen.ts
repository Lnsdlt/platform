"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { anmelden } from "@/lib/anmeldung/anmelden";
import { bestaetigungsmailVersenden } from "@/lib/anmeldung/mail-offen";
import { istKennung } from "@/lib/anmeldung/kennung";
import { FELD, JA } from "@/lib/anmeldung/felder";
import { antwortFuerFormular, type FormularAntwort } from "@/lib/anmeldung/antwort";
import { fanVorgaengeGesperrt, serverAbhaengigkeiten } from "@/lib/server/abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";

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
 * Server Action der Aktionsseite. Die Kennung bindet die Seite auf dem Server. Die Antwort ist
 * immer eine FormularAntwort, die Mail geht erst nach der Antwort hinaus.
 */
export async function anmeldenAktion(
  kennung: string,
  _vorher: FormularAntwort | null,
  formData: FormData,
): Promise<FormularAntwort> {
  if (fanVorgaengeGesperrt()) return { art: "gesperrt" };
  let d;
  let ergebnis;
  try {
    d = serverAbhaengigkeiten();
    if (!d) return { art: "nicht_offen" };
    ergebnis = await anmelden(d, {
      kennung,
      vorname: text(formData, FELD.vorname),
      nachname: text(formData, FELD.nachname),
      email: text(formData, FELD.email),
      werbung: formData.get(FELD.werbung) === JA,
      alter: formData.get(FELD.alter) === JA,
      falle: text(formData, FELD.falle),
      marke: text(formData, FELD.marke),
      ip: await ipDerAnfrage(),
    });
  } catch (fehler) {
    protokolliereFehler("anmelden", fehler);
    return { art: "fehler" };
  }
  if (ergebnis.art === "angenommen" && ergebnis.mail && ergebnis.kennung) {
    const { mail, kennung } = ergebnis;
    // Fehler beim Versand können die Adresse enthalten. Ins Log kommt nur der Code (Regel 2).
    // Scheitert der Versand, bleibt der Eintrag "Mail offen" für das Nachholen (5-D2).
    after(() =>
      bestaetigungsmailVersenden(d, mail, kennung).catch((fehler) => protokolliereFehler("mailversand", fehler)),
    );
  }
  return antwortFuerFormular(ergebnis);
}

/**
 * Neue Formularmarke für eine offene Aktionsseite (Plan Bauschritt 5, 5-C). Das Formular holt sie
 * still, damit eine lange offene Seite nicht abläuft. Sie gibt nicht mehr preis als ein neuer
 * Aufruf der Seite. null, wenn es nichts zu erneuern gibt.
 */
export async function markeErneuernAktion(kennung: unknown): Promise<string | null> {
  if (fanVorgaengeGesperrt() || !istKennung(kennung)) return null;
  try {
    const d = serverAbhaengigkeiten();
    return d ? formularMarke(d.schluessel, kennung, new Date()) : null;
  } catch (fehler) {
    protokolliereFehler("marke_erneuern", fehler);
    return null;
  }
}
