"use server";

import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import {
  ansprechpersonEinsetzen,
  ansprechpersonErsetzen,
  ansprechpersonLoeschen,
  einladen,
  rueckzugEintragen,
  vereinAendern,
  vereinAnlegen,
  type Ergebnis,
} from "@/lib/betrieb/vereine";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import type { Mail } from "@/lib/mail/versand";
import { betriebsAbhaengigkeiten, type ServerBetriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";
import { FELD, type HandlungsAntwort } from "./texte";

// Server Actions der Vereinsverwaltung (Plan 4a, Abschnitte 3 und 10): Sperre, Herkunft,
// Sitzung, dann refresh(). Herkunft prüft src/lib/betrieb/vereine.ts, Sitzung und zweiten Faktor
// die Hülle in der Datenbank. Die Mail geht vor der Antwort hinaus: Scheitert der Versand, sagt die
// Oberfläche das, und der Betreiber lädt mit dem Einzelknopf nach (Abschnitt 3). Token und
// Personendaten kommen nie in ein Log.

type Grundlage = { token: string | undefined; origin: string | null };

async function grundlage(d: ServerBetriebsAbhaengigkeiten): Promise<Grundlage> {
  return {
    token: (await cookies()).get(betriebsCookie(d.umgebung, "sitzung").name)?.value,
    origin: (await headers()).get("origin"),
  };
}

function feld(formData: FormData, name: string): unknown {
  return formData.get(name);
}

async function handlung<T>(
  ort: string,
  arbeit: (d: ServerBetriebsAbhaengigkeiten, g: Grundlage) => Promise<Ergebnis<T>>,
  mail?: (r: T) => Mail,
): Promise<HandlungsAntwort> {
  if (istGesperrt(wirksameUmgebung(process.env))) return "gesperrt";
  let antwort: HandlungsAntwort = "erledigt";
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) return "fehler";
    const r = await arbeit(d, await grundlage(d));
    if (r.art !== "erledigt") return r.art;
    if (mail) {
      try {
        await d.versand.senden(mail(r as T));
      } catch (fehler) {
        protokolliereFehler(`${ort}_mail`, fehler);
        antwort = "nicht_versandt";
      }
    }
  } catch (fehler) {
    protokolliereFehler(ort, fehler);
    return "fehler";
  }
  refresh();
  return antwort;
}

export async function vereinAnlegenAktion(_v: HandlungsAntwort | null, f: FormData): Promise<HandlungsAntwort> {
  return handlung("betrieb_verein_anlegen", (d, g) =>
    vereinAnlegen(d, {
      ...g,
      name: feld(f, FELD.name),
      kurzname: feld(f, FELD.kurzname),
      vorname: feld(f, FELD.vorname),
      nachname: feld(f, FELD.nachname),
      email: feld(f, FELD.email),
    }),
  );
}

export async function vereinAendernAktion(_v: HandlungsAntwort | null, f: FormData): Promise<HandlungsAntwort> {
  return handlung("betrieb_verein_aendern", (d, g) =>
    vereinAendern(d, { ...g, vereinId: feld(f, FELD.verein), name: feld(f, FELD.name), kurzname: feld(f, FELD.kurzname) }),
  );
}

export async function einladenAktion(_v: HandlungsAntwort | null, f: FormData): Promise<HandlungsAntwort> {
  return handlung(
    "betrieb_einladen",
    (d, g) => einladen(d, { ...g, vereinId: feld(f, FELD.verein) }),
    (r) => r.mail,
  );
}

export async function einsetzenAktion(_v: HandlungsAntwort | null, f: FormData): Promise<HandlungsAntwort> {
  return handlung(
    "betrieb_einsetzen",
    (d, g) =>
      ansprechpersonEinsetzen(d, {
        ...g,
        vereinId: feld(f, FELD.verein),
        vorname: feld(f, FELD.vorname),
        nachname: feld(f, FELD.nachname),
        email: feld(f, FELD.email),
      }),
    (r) => r.mail,
  );
}

export async function ersetzenAktion(_v: HandlungsAntwort | null, f: FormData): Promise<HandlungsAntwort> {
  return handlung(
    "betrieb_ersetzen",
    (d, g) =>
      ansprechpersonErsetzen(d, {
        ...g,
        ansprechpersonId: feld(f, FELD.ansprechperson),
        vorname: feld(f, FELD.vorname),
        nachname: feld(f, FELD.nachname),
        email: feld(f, FELD.email),
        datenEntfernen: feld(f, FELD.datenEntfernen) === "ja",
      }),
    (r) => r.mail,
  );
}

export async function loeschenAktion(_v: HandlungsAntwort | null, f: FormData): Promise<HandlungsAntwort> {
  // Das Häkchen prüft auch der Server: Löschen ist unumkehrbar.
  if (feld(f, FELD.bestaetigt) !== "on") return "eingabe_fehler";
  return handlung("betrieb_loeschen", (d, g) =>
    ansprechpersonLoeschen(d, { ...g, ansprechpersonId: feld(f, FELD.ansprechperson) }),
  );
}

export async function rueckzugAktion(_v: HandlungsAntwort | null, f: FormData): Promise<HandlungsAntwort> {
  // Wie beim Löschen prüft auch der Server das Häkchen: Ein Rückzug ist unumkehrbar.
  if (feld(f, FELD.bestaetigt) !== "on") return "eingabe_fehler";
  return handlung("betrieb_rueckzug", (d, g) =>
    rueckzugEintragen(d, { ...g, aktionJeVereinId: feld(f, FELD.aktionJeVerein), grund: feld(f, FELD.grund) }),
  );
}
