"use server";

import {
  ansprechpersonEinsetzen,
  ansprechpersonErsetzen,
  ansprechpersonLoeschen,
  einladen,
  rueckzugEintragen,
  vereinAendern,
  vereinAnlegen,
} from "@/lib/betrieb/vereine";
import { handlung } from "../handlung";
import { FELD, type HandlungsAntwort } from "./texte";

// Server Actions der Vereinsverwaltung (Plan 4a, Abschnitte 3 und 10). Den Ablauf mit Sperre,
// Herkunft, Sitzung, Mail und refresh() beschreibt ../handlung.ts.

function feld(formData: FormData, name: string): unknown {
  return formData.get(name);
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
