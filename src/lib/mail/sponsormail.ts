// Ohne Laufzeit-Importe über "@/": Die Skripte laden diese Datei direkt mit Node.
import { einzeilig, pruefeBasisUrl } from "./bestaetigungsmail.ts";
import type { Mail } from "./versand.ts";
import { ENTWURF_ZEILE } from "./entwurf.ts";

// Mail an die Person beim Sponsor (Plan 4a, Abschnitt 5). Ohne KI erstellt (Regel 3). Das Token
// steht nur im Fragment des Links (#), so schickt der Browser es nie an den Server.

/** Link zur Freigabeseite für den Sponsor. Das Token steht im Fragment. */
export function sponsorFreigabeLink(basisUrl: string, token: string): string {
  return `${pruefeBasisUrl(basisUrl)}/sponsor/freigabe#${token}`;
}

export interface FreigabeAnfrageDaten {
  an: string;
  name: string;
  aktion: string;
  sponsor: string;
  basisUrl: string;
  token: string;
  gueltigBis: Date;
  datenschutzhinweis: { version: number; text: string };
}

const DATUM = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function baueFreigabeAnfrageMail(d: FreigabeAnfrageDaten): Mail {
  const aktion = einzeilig(d.aktion);
  const text = [
    ENTWURF_ZEILE,
    "",
    `Hallo ${einzeilig(d.name)},`,
    "",
    `Hometurf bittet dich, die Aktion „${aktion}“ für ${einzeilig(d.sponsor)} freizugeben.`,
    "Unter diesem Link siehst du Seite und Texte der Aktion so, wie Fans und Vereine sie sehen werden.",
    "Wenn alles stimmt, tippst du deinen Namen ein und gibst frei.",
    `Der Link gilt einmal und bis zum ${DATUM.format(d.gueltigBis)} Uhr:`,
    sponsorFreigabeLink(d.basisUrl, d.token),
    "",
    "Wenn du nicht die richtige Person dafür bist, antworte uns bitte kurz.",
    "",
    `--- Datenschutzhinweis, Version ${d.datenschutzhinweis.version} ---`,
    "",
    d.datenschutzhinweis.text,
  ].join("\n");
  return { an: d.an, absenderName: "Hometurf", betreff: `Bitte um Freigabe: ${aktion}`, text };
}
