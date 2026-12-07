"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import type { EinloeseAntwort } from "@/app/verein/texte";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { abmelden, betriebsCookie, codePruefen, linkEinloesen, loginAnfordern, loginLinkAnlegen } from "@/lib/betrieb/zugang";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { CODE_FELD, LOGIN_FELD, type AbmeldeAntwort, type CodeAntwort, type LoginAntwort } from "./texte";

// Server Actions des Betreiberbereichs (Plan 4a, Abschnitt 1). Jede prüft selbst Sperre,
// Herkunft und, wo nötig, Vorsitzung oder Sitzung. Keine verlässt sich auf eine Weiterleitung.
// Code, Token und Schlüssel kommen nie in ein Log; protokolliereFehler schreibt nur den Code.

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

/** Login anfordern. Die Antwort ist immer gleich, Abgleich, Link und Mail entstehen erst danach. */
export async function loginAnfordernAktion(_vorher: LoginAntwort | null, formData: FormData): Promise<LoginAntwort> {
  if (gesperrt()) return { art: "gesperrt" };
  let d;
  let ergebnis;
  try {
    d = betriebsAbhaengigkeiten();
    if (!d) return { art: "fehler" };
    ergebnis = await loginAnfordern(d, {
      email: feld(formData, LOGIN_FELD.email),
      falle: feld(formData, LOGIN_FELD.falle),
      marke: feld(formData, LOGIN_FELD.marke),
      ...(await anfrage()),
    });
  } catch (fehler) {
    protokolliereFehler("betrieb_login_anfordern", fehler);
    return { art: "fehler" };
  }
  if (ergebnis.art !== "angenommen") return { art: ergebnis.art };
  const adresse = ergebnis.adresse;
  if (adresse) {
    after(async () => {
      try {
        const mail = await loginLinkAnlegen(d, adresse);
        if (mail) await d.versand.senden(mail);
      } catch (fehler) {
        protokolliereFehler("betrieb_login_link", fehler);
      }
    });
  }
  return { art: "angenommen" };
}

/** Link einlösen per Knopf (POST). Bei Erfolg Cookie der Vorsitzung setzen und weiter zum Code. */
export async function einloesenAktion(_vorher: EinloeseAntwort | null, formData: FormData): Promise<EinloeseAntwort> {
  if (gesperrt()) return { art: "gesperrt" };
  let d;
  let ergebnis;
  try {
    d = betriebsAbhaengigkeiten();
    if (!d) return { art: "fehler" };
    ergebnis = await linkEinloesen(d, { token: feld(formData, "token"), origin: (await anfrage()).origin });
  } catch (fehler) {
    protokolliereFehler("betrieb_link_einloesen", fehler);
    return { art: "fehler" };
  }
  if (ergebnis.art !== "vorsitzung") return { art: ergebnis.art };
  const cookie = betriebsCookie(d.umgebung, "vorsitzung", ergebnis.laeuftAb);
  (await cookies()).set(cookie.name, ergebnis.vorsitzungToken, cookie.optionen);
  redirect("/betrieb/code");
}

/**
 * Code prüfen oder Einrichtung bestätigen. Bei Erfolg Vorsitzung durch Sitzung ersetzen. Kein
 * redirect: Die neu gerenderte Code-Seite lädt /betrieb mit location.replace (weiter.tsx). Sonst
 * behielte Next.js die Code-Seite samt Geheimnis der Einrichtung versteckt im DOM und im Verlauf.
 */
export async function codeAktion(_vorher: CodeAntwort | null, formData: FormData): Promise<CodeAntwort> {
  if (gesperrt()) return { art: "gesperrt" };
  let d;
  let ergebnis;
  const speicher = await cookies();
  try {
    d = betriebsAbhaengigkeiten();
    if (!d) return { art: "fehler" };
    ergebnis = await codePruefen(d, {
      vorsitzungToken: speicher.get(betriebsCookie(d.umgebung, "vorsitzung").name)?.value,
      code: feld(formData, CODE_FELD.code),
      origin: (await anfrage()).origin,
    });
  } catch (fehler) {
    protokolliereFehler("betrieb_code", fehler);
    return { art: "fehler" };
  }
  if (ergebnis.art !== "angemeldet") return { art: ergebnis.art };
  const vor = betriebsCookie(d.umgebung, "vorsitzung");
  speicher.delete({ name: vor.name, ...vor.optionen });
  const cookie = betriebsCookie(d.umgebung, "sitzung", ergebnis.laeuftAb);
  speicher.set(cookie.name, ergebnis.sitzungToken, cookie.optionen);
  return { art: "angemeldet" };
}

/** Abmelden: beendet Sitzung und Vorsitzung sofort und löscht beide Cookies. */
export async function abmeldenAktion(): Promise<AbmeldeAntwort> {
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) return "fehler";
    const speicher = await cookies();
    const namen = [betriebsCookie(d.umgebung, "sitzung"), betriebsCookie(d.umgebung, "vorsitzung")];
    const ergebnis = await abmelden(d, {
      tokens: namen.map((c) => speicher.get(c.name)?.value),
      origin: (await anfrage()).origin,
    });
    if (ergebnis === "abgemeldet") for (const c of namen) speicher.delete({ name: c.name, ...c.optionen });
    return ergebnis;
  } catch (fehler) {
    protokolliereFehler("betrieb_abmelden", fehler);
    return "fehler";
  }
}
