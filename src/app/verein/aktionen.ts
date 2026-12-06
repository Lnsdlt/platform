"use server";

import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { protokolliereFehler } from "@/lib/server/fehler";
import { kiAbhaengigkeiten, vereinsAbhaengigkeiten } from "@/lib/server/verein-abhaengigkeiten";
import { kiVorschlagen } from "@/lib/ki/vorschlag";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { wirksameUmgebung } from "@/lib/umgebung";
import { abmelden, linkEinloesen, loginAnfordern, loginLinkAnlegen, sitzungsCookie } from "@/lib/verein/zugang";
import { farbeSetzen } from "@/lib/verein/farbe";
import { textFreigeben } from "@/lib/material/paket";
import { zusagen } from "@/lib/verein/zusage";
import {
  EINLOESE_FELD,
  FARB_FELD,
  FREIGABE_FELD,
  KI_FELD,
  LOGIN_FELD,
  ZUSAGE_FELD,
  type AbmeldeAntwort,
  type EinloeseAntwort,
  type FarbAntwort,
  type FreigabeAntwort,
  type KiAntwort,
  type LoginAntwort,
  type ZusageAntwort,
} from "./texte";

// Server Actions des Vereinsbereichs (Plan 3, Abschnitt 1). Jede prüft selbst Herkunft und,
// wo nötig, die Sitzung. Keine verlässt sich auf eine Weiterleitung.

function feld(formData: FormData, name: string): unknown {
  return formData.get(name);
}

async function anfrage() {
  const h = await headers();
  const erste = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return { origin: h.get("origin"), ip: erste ? erste : null };
}

function gesperrt(): boolean {
  return istGesperrt(wirksameUmgebung(process.env));
}

/** Login anfordern. Die Antwort ist immer gleich, Link und Mail entstehen erst danach. */
export async function loginAnfordernAktion(_vorher: LoginAntwort | null, formData: FormData): Promise<LoginAntwort> {
  if (gesperrt()) return { art: "gesperrt" };
  let d;
  let ergebnis;
  try {
    d = vereinsAbhaengigkeiten();
    if (!d) return { art: "fehler" };
    ergebnis = await loginAnfordern(d, {
      email: feld(formData, LOGIN_FELD.email),
      falle: feld(formData, LOGIN_FELD.falle),
      marke: feld(formData, LOGIN_FELD.marke),
      ...(await anfrage()),
    });
  } catch (fehler) {
    protokolliereFehler("verein_login_anfordern", fehler);
    return { art: "fehler" };
  }
  if (ergebnis.art !== "angenommen") return { art: ergebnis.art };
  const adresse = ergebnis.adresse;
  if (adresse) {
    // Fehler können die Adresse enthalten. Ins Log kommt nur der Code (Regel 2).
    after(async () => {
      try {
        const mail = await loginLinkAnlegen(d, adresse);
        if (mail) await d.versand.senden(mail);
      } catch (fehler) {
        protokolliereFehler("verein_login_link", fehler);
      }
    });
  }
  return { art: "angenommen" };
}

/** Link einlösen per Knopf (POST). Bei Erfolg Cookie setzen und weiter zu /verein. */
export async function einloesenAktion(_vorher: EinloeseAntwort | null, formData: FormData): Promise<EinloeseAntwort> {
  if (gesperrt()) return { art: "gesperrt" };
  let d;
  let ergebnis;
  try {
    d = vereinsAbhaengigkeiten();
    if (!d) return { art: "fehler" };
    ergebnis = await linkEinloesen(d, { token: feld(formData, EINLOESE_FELD.token), origin: (await anfrage()).origin });
  } catch (fehler) {
    protokolliereFehler("verein_link_einloesen", fehler);
    return { art: "fehler" };
  }
  if (ergebnis.art !== "angemeldet") return { art: ergebnis.art };
  const cookie = sitzungsCookie(d.umgebung, ergebnis.laeuftAb);
  (await cookies()).set(cookie.name, ergebnis.sitzungToken, cookie.optionen);
  redirect("/verein");
}

/** Abmelden: beendet die Sitzung sofort und löscht den Cookie. */
export async function abmeldenAktion(): Promise<AbmeldeAntwort> {
  try {
    const d = vereinsAbhaengigkeiten();
    if (!d) return "fehler";
    const cookie = sitzungsCookie(d.umgebung);
    const speicher = await cookies();
    const ergebnis = await abmelden(d, {
      sitzungToken: speicher.get(cookie.name)?.value,
      origin: (await anfrage()).origin,
    });
    if (ergebnis === "abgemeldet") speicher.delete({ name: cookie.name, ...cookie.optionen });
    return ergebnis;
  } catch (fehler) {
    protokolliereFehler("verein_abmelden", fehler);
    return "fehler";
  }
}

/**
 * Zusagen (Plan 3, Abschnitt 3): nur mit gültiger Sitzung, eigener Herkunft und dem Prüfwert
 * der gezeigten Werte. Danach die Seite neu laden, damit sie den neuen Stand zeigt.
 */
export async function zusagenAktion(_vorher: ZusageAntwort | null, formData: FormData): Promise<ZusageAntwort> {
  if (gesperrt()) return "gesperrt";
  let ergebnis: ZusageAntwort;
  try {
    const d = vereinsAbhaengigkeiten();
    if (!d) return "fehler";
    ergebnis = await zusagen(d, {
      sitzungToken: (await cookies()).get(sitzungsCookie(d.umgebung).name)?.value,
      aktionJeVereinId: feld(formData, ZUSAGE_FELD.aktionJeVerein),
      pruefwert: feld(formData, ZUSAGE_FELD.pruefwert),
      origin: (await anfrage()).origin,
    });
  } catch (fehler) {
    protokolliereFehler("verein_zusagen", fehler);
    return "fehler";
  }
  if (ergebnis !== "abgelehnt" && ergebnis !== "gesperrt") refresh();
  return ergebnis;
}

/** Hauptfarbe setzen (Plan 3, Abschnitt 4, Q5): Sitzung, Herkunft, Form. Die Schrift berechnet der Server. */
export async function farbeSetzenAktion(_vorher: FarbAntwort | null, formData: FormData): Promise<FarbAntwort> {
  if (gesperrt()) return "gesperrt";
  let ergebnis: FarbAntwort;
  try {
    const d = vereinsAbhaengigkeiten();
    if (!d) return "fehler";
    ergebnis = await farbeSetzen(d, {
      sitzungToken: (await cookies()).get(sitzungsCookie(d.umgebung).name)?.value,
      origin: (await anfrage()).origin,
      farbe: feld(formData, FARB_FELD.farbe),
    });
  } catch (fehler) {
    protokolliereFehler("verein_farbe_setzen", fehler);
    return "fehler";
  }
  if (ergebnis === "gespeichert") refresh();
  return ergebnis;
}

/**
 * Text freigeben (Plan 3, Abschnitt 5): Sitzung, Herkunft, Form. Zusage, Verein und geltende
 * Versionen prüft die Datenbank unter Sperre. Danach die Seite neu laden.
 */
export async function textFreigebenAktion(
  _vorher: FreigabeAntwort | null,
  formData: FormData,
): Promise<FreigabeAntwort> {
  if (gesperrt()) return "gesperrt";
  let ergebnis: FreigabeAntwort;
  try {
    const d = vereinsAbhaengigkeiten();
    if (!d) return "fehler";
    ergebnis = await textFreigeben(d, {
      sitzungToken: (await cookies()).get(sitzungsCookie(d.umgebung).name)?.value,
      origin: (await anfrage()).origin,
      aktionJeVereinId: feld(formData, FREIGABE_FELD.aktionJeVerein),
      vorlageId: feld(formData, FREIGABE_FELD.vorlage),
      textvorschlagId: feld(formData, FREIGABE_FELD.textvorschlag),
      kennzeichnungVersion: feld(formData, FREIGABE_FELD.kennzeichnung),
    });
  } catch (fehler) {
    protokolliereFehler("verein_text_freigeben", fehler);
    return "fehler";
  }
  if (ergebnis === "freigegeben" || ergebnis === "veraltet") refresh();
  return ergebnis;
}

/**
 * KI-Vorschlag für einen Kanal und eine Tonlage holen (Plan 3, Abschnitt 6). Der Vorschlag gilt
 * erst nach der Freigabe. Zählt gegen die Höchstzahl je Verein und Aktion.
 */
export async function kiVorschlagenAktion(_vorher: KiAntwort | null, formData: FormData): Promise<KiAntwort> {
  if (gesperrt()) return "gesperrt";
  let ergebnis: KiAntwort;
  try {
    const d = kiAbhaengigkeiten();
    if (!d) return "fehler";
    ergebnis = await kiVorschlagen(d, {
      sitzungToken: (await cookies()).get(sitzungsCookie(d.umgebung).name)?.value,
      origin: (await anfrage()).origin,
      aktionJeVereinId: feld(formData, KI_FELD.aktionJeVerein),
      kanal: feld(formData, KI_FELD.kanal),
      tonlage: feld(formData, KI_FELD.tonlage),
    });
  } catch (fehler) {
    protokolliereFehler("ki_vorschlag", fehler);
    return "fehler";
  }
  if (ergebnis === "vorgeschlagen" || ergebnis === "rueckfall" || ergebnis === "begrenzt") refresh();
  return ergebnis;
}
