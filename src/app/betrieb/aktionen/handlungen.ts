"use server";

import { redirect } from "next/navigation";
import {
  aktionAnlegen,
  aktionSpeichern,
  alleEinladen,
  kennungAendern,
  sponsorSpeichern,
  vereinEntfernen,
  vereinHinzufuegen,
  type AktionsFelder,
} from "@/lib/betrieb/aktionen";
import { freigabeAnfragen, freigabeNameEntfernen, freigabeWiderrufen } from "@/lib/betrieb/freigabe";
import { abrechnungEinfrieren } from "@/lib/betrieb/abrechnung";
import { sponsorLinkErzeugen, sponsorLinkWiderrufen } from "@/lib/betrieb/bericht";
import { buchen } from "@/lib/betrieb/auszahlung";
import { aktionFreischalten } from "@/lib/betrieb/freischalten";
import { behalten, streichen, streichungAufheben } from "@/lib/betrieb/streichen";
import { auslosen, gewinnerBenachrichtigen, losVerfallen, preisUebergeben } from "@/lib/betrieb/verlosung";
import { einladen, vorpruefung } from "@/lib/betrieb/vereine";
import { handlung } from "../handlung";
import { AKTIONSFELDER, FELD, type AktionsAntwort } from "./texte";

// Server Actions der Aktionen (Plan 4a, Abschnitte 4 und 10). Den Ablauf mit Sperre, Herkunft,
// Sitzung, Mail und refresh() beschreibt ../handlung.ts.

type Antwort = Promise<AktionsAntwort>;

function felder(f: FormData): AktionsFelder {
  return Object.fromEntries(AKTIONSFELDER.map((k) => [k, f.get(k)])) as unknown as AktionsFelder;
}

export async function sponsorSpeichernAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_sponsor", (d, g) =>
    sponsorSpeichern(d, { ...g, sponsorId: f.get(FELD.sponsorId) ?? "", name: f.get(FELD.name) }),
  );
}

/** Legt den kurzen Entwurf an und führt danach auf die Seite der Aktion, wo „Regeln ergänzen“ steht. */
export async function aktionAnlegenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  let neu: string | undefined;
  const antwort = await handlung("betrieb_aktion_anlegen", async (d, g) => {
    const r = await aktionAnlegen(d, { ...g, ...felder(f) });
    if (r.art === "erledigt") neu = r.aktionId;
    return r;
  });
  // redirect wirft absichtlich; deshalb außerhalb der Fehlerbehandlung von handlung.
  if (antwort === "erledigt" && neu) redirect(`/betrieb/aktionen/${neu}`);
  return antwort;
}

export async function aktionSpeichernAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_aktion_speichern", (d, g) =>
    aktionSpeichern(d, { ...g, ...felder(f), aktionId: f.get(FELD.aktion) }),
  );
}

/** Mehrere Vereine per Häkchen. Bricht beim ersten abgelehnten ab; die davor bleiben hinzugefügt. */
export async function vereineHinzufuegenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  const vereine = f.getAll(FELD.verein);
  return handlung("betrieb_verein_hinzufuegen", async (d, g) => {
    // Erst Sperre und Herkunft wie bei jeder Handlung, dann die leere Auswahl.
    const vor = vorpruefung(d, g);
    if (typeof vor !== "string") return vor;
    if (vereine.length === 0) return { art: "eingabe_fehler" as const };
    for (const verein of vereine) {
      const r = await vereinHinzufuegen(d, { ...g, aktionId: f.get(FELD.aktion), vereinId: verein });
      if (r.art !== "erledigt") return r;
    }
    return { art: "erledigt" };
  });
}

export async function vereinEntfernenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_verein_entfernen", (d, g) =>
    vereinEntfernen(d, { ...g, aktionJeVereinId: f.get(FELD.aktionJeVerein) }),
  );
}

export async function kennungAendernAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_kennung", (d, g) =>
    kennungAendern(d, { ...g, aktionJeVereinId: f.get(FELD.aktionJeVerein), kennung: f.get(FELD.kennung) }),
  );
}

export async function einladenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung(
    "betrieb_einladen_aktion",
    (d, g) => einladen(d, { ...g, vereinId: f.get(FELD.verein), aktionJeVereinId: f.get(FELD.aktionJeVerein) ?? "" }),
    (r) => r.mail,
  );
}

export async function alleEinladenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung(
    "betrieb_alle_einladen",
    (d, g) => alleEinladen(d, { ...g, aktionId: f.get(FELD.aktion), auswahl: f.getAll(FELD.aktionJeVerein) }),
    (r) => r.mails,
    (r) => (r.unvollstaendig ? "unvollstaendig" : undefined),
  );
}

export async function freigabeAnfragenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung(
    "betrieb_freigabe_anfragen",
    (d, g) => freigabeAnfragen(d, { ...g, aktionId: f.get(FELD.aktion), name: f.get(FELD.name), email: f.get(FELD.email) }),
    (r) => r.mail,
  );
}

export async function freigabeWiderrufenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_freigabe_widerrufen", (d, g) => freigabeWiderrufen(d, { ...g, anfrageId: f.get(FELD.anfrage) }));
}

export async function freigabeNameEntfernenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_freigabe_name_entfernen", (d, g) =>
    freigabeNameEntfernen(d, { ...g, freigabeId: f.get(FELD.freigabe) }),
  );
}

/** Freischalten und danach alle offenen Benachrichtigungen verschicken (Plan 4a, Abschnitt 6). */
export async function freischaltenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  // Unumkehrbar: nur mit Bestätigung aus Dialog oder Bestätigungsfeld (BV5).
  if (f.get(FELD.bestaetigt) !== "ja") return "unbestaetigt";
  return handlung(
    "betrieb_freischalten",
    (d, g) => aktionFreischalten(d, { ...g, aktionId: f.get(FELD.aktion) }, (m) => d.versand.senden(m)),
    undefined,
    (r) => (r.gescheitert > 0 ? "teilweise" : undefined),
  );
}

/** Streichen je Teilnahme oder Gruppe: Das Formular schickt die gezeigten Kennungen (Plan 4b, Abschnitt 4). */
export async function streichenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_streichen", (d, g) =>
    streichen(d, {
      ...g,
      aktionJeVereinId: f.get(FELD.aktionJeVerein),
      teilnahmen: f.getAll(FELD.teilnahme),
      grund: f.get(FELD.grund),
    }),
  );
}

/** Prüfvermerk "Geprüft, bleibt": die Teilnahmen zählen weiter, sind keine offene Auffälligkeit mehr. */
export async function behaltenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_behalten", (d, g) =>
    behalten(d, { ...g, aktionJeVereinId: f.get(FELD.aktionJeVerein), teilnahmen: f.getAll(FELD.teilnahme) }),
  );
}

export async function streichungAufhebenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_streichung_aufheben", (d, g) => streichungAufheben(d, { ...g, teilnahme: f.get(FELD.teilnahme) }));
}

export async function einfrierenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  // Unumkehrbar (Regel 12): nur mit Bestätigung aus Dialog oder Bestätigungsfeld (BV5).
  if (f.get(FELD.bestaetigt) !== "ja") return "unbestaetigt";
  return handlung("betrieb_einfrieren", (d, g) => abrechnungEinfrieren(d, { ...g, aktionId: f.get(FELD.aktion) }));
}

/** Buchung ohne Vorzeichen nach der Vorschau; danach zurück zum Verein (docs/plan-pilot.md, PR 6). */
export async function buchenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  let ziel: string | undefined;
  const verein = f.get(FELD.abrechnungVerein);
  const antwort = await handlung("betrieb_buchen", async (d, g) => {
    const r = await buchen(d, {
      ...g,
      abrechnungVereinId: verein,
      art: f.get(FELD.art),
      betrag: f.get(FELD.betrag),
      grund: f.get(FELD.grund),
      datum: f.get(FELD.datum),
      stand: f.get(FELD.stand),
    });
    // Die Aktion liefert die gespeicherte Zeile, nicht das Formular.
    if (r.art === "erledigt") ziel = `/betrieb/aktionen/${r.aktionId}/auszahlung?gespeichert=${encodeURIComponent(String(verein))}#verein-${encodeURIComponent(String(verein))}`;
    return r;
  });
  if (antwort === "erledigt" && ziel) redirect(ziel);
  return antwort;
}

// ---- Verlosung (Plan 4b, Abschnitt 9) ----

export async function auslosenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_auslosen", (d, g) => auslosen(d, { ...g, aktionId: f.get(FELD.aktion) }));
}

/** Die Mail geht in der Bibliothek hinaus: Der Eintrag "benachrichtigt" entsteht erst danach. */
export async function gewinnerBenachrichtigenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_gewinner", (d, g) =>
    gewinnerBenachrichtigen(d, { ...g, losId: f.get(FELD.los) }, (m) => d.versand.senden(m)),
  );
}

export async function losVerfallenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_los_verfallen", (d, g) => losVerfallen(d, { ...g, losId: f.get(FELD.los) }));
}

export async function preisUebergebenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_preis_uebergeben", (d, g) => preisUebergeben(d, { ...g, losId: f.get(FELD.los) }));
}

// ---- Sponsor-Link (Plan 4b, Abschnitt 10) ----

/** Der Link steht nur in dieser Antwort, nie in einem Log; gespeichert ist nur sein Prüfwert. */
export async function sponsorLinkErzeugenAktion(
  _v: { art: AktionsAntwort; link?: string } | null,
  f: FormData,
): Promise<{ art: AktionsAntwort; link?: string }> {
  let link: string | undefined;
  const art = await handlung("betrieb_sponsor_link", async (d, g) => {
    const r = await sponsorLinkErzeugen(d, { ...g, aktionId: f.get(FELD.aktion) });
    if (r.art === "erledigt") link = r.link;
    return r;
  });
  return art === "erledigt" ? { art, link } : { art };
}

export async function sponsorLinkWiderrufenAktion(_v: AktionsAntwort | null, f: FormData): Antwort {
  return handlung("betrieb_sponsor_link_widerrufen", (d, g) => sponsorLinkWiderrufen(d, { ...g, aktionId: f.get(FELD.aktion) }));
}
