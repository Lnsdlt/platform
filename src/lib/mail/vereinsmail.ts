// Ohne Laufzeit-Importe über "@/": Die Skripte laden diese Datei direkt mit Node.
import { euro } from "../geld.ts";
import { einzeilig, pruefeBasisUrl } from "./bestaetigungsmail.ts";
import type { Mail } from "./versand.ts";

// Mails an die Ansprechperson eines Vereins (Plan 3, Abschnitt 1). Ohne KI erstellt (Regel 3).
// Das Token steht nur im Fragment des Links (#), so schickt der Browser es nie an den Server.

const ABSENDER = "Hometurf";

/** Link zum Anmelden im Vereinsbereich. Das Token steht im Fragment. */
export function vereinsLoginLink(basisUrl: string, token: string): string {
  return `${pruefeBasisUrl(basisUrl)}/verein/login#${token}`;
}

export function baueLoginMail(an: string, basisUrl: string, token: string, gueltigMinuten: number): Mail {
  const text = [
    "ENTWURF, nicht rechtsgeprüft.",
    "",
    "Hallo,",
    "",
    "mit diesem Link meldest du dich im Bereich deines Vereins bei Hometurf an.",
    `Er gilt einmal und ${gueltigMinuten} Minuten lang:`,
    vereinsLoginLink(basisUrl, token),
    "",
    "Wenn du keinen Link angefordert hast, musst du nichts tun.",
  ].join("\n");
  return { an, absenderName: ABSENDER, betreff: "Dein Link zum Anmelden bei Hometurf", text };
}

export interface EinladungsDaten {
  an: string;
  verein: string;
  basisUrl: string;
  token: string;
  gueltigStunden: number;
  datenschutzhinweis: { version: number; text: string };
  /** Aktion, zu der eingeladen wird. Ohne sie lautet die Mail wie bisher. */
  aktion?: { titel: string; sponsor: string };
}

export function baueEinladungsmail(d: EinladungsDaten): Mail {
  const verein = einzeilig(d.verein);
  const text = [
    "ENTWURF, nicht rechtsgeprüft.",
    "",
    "Hallo,",
    "",
    `du bist als Ansprechperson von ${verein} bei Hometurf eingetragen.`,
    ...(d.aktion
      ? [
          `${verein} ist zur Aktion „${einzeilig(d.aktion.titel)}“ von ${einzeilig(d.aktion.sponsor)} eingeladen.`,
          "Ob ihr mitmacht, entscheidest du im Bereich deines Vereins.",
        ]
      : []),
    `Mit diesem Link meldest du dich an. Er gilt einmal und ${d.gueltigStunden} Stunden lang:`,
    vereinsLoginLink(d.basisUrl, d.token),
    "",
    "Später forderst du einen neuen Link auf der Seite zum Anmelden an.",
    "",
    `--- Datenschutzhinweis, Version ${d.datenschutzhinweis.version} ---`,
    "",
    d.datenschutzhinweis.text,
  ].join("\n");
  return { an: d.an, absenderName: ABSENDER, betreff: `Einladung für ${verein} zu Hometurf`, text };
}

const DATUM = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function zeitpunkt(d: Date): string {
  return `${DATUM.format(d)} Uhr`;
}

export interface UebernahmeDaten {
  an: string;
  verein: string;
  aktion: string;
  sponsor: string;
  /** Aktion, aus deren Zusage übernommen wurde. */
  quelleAktion: string;
  betragCent: number;
  obergrenzeCent: number;
  beginn: Date;
  ende: Date;
  nachfristStunden: number;
  basisUrl: string;
}

/**
 * Mail bei einer übernommenen Zusage (Plan 3, Abschnitt 3, P5): die endgültigen Werte und der
 * Hinweis, dass ein Rückzug per Mail an Hometurf geht (P1). Ohne KI erstellt (Regel 3).
 */
export function baueUebernahmeMail(d: UebernahmeDaten): Mail {
  const verein = einzeilig(d.verein);
  const aktion = einzeilig(d.aktion);
  const text = [
    "ENTWURF, nicht rechtsgeprüft.",
    "",
    "Hallo,",
    "",
    `Hometurf hat die Aktion „${aktion}“ von ${einzeilig(d.sponsor)} freigeschaltet.`,
    `Die Zusage von ${verein} zur Aktion „${einzeilig(d.quelleAktion)}“ gilt auch für diese Aktion,`,
    "mit diesen endgültigen Werten:",
    "",
    `- ${euro(d.betragCent)} je bestätigter Teilnahme, insgesamt höchstens ${euro(d.obergrenzeCent)}`,
    `- Es zählen Anmeldungen vom ${zeitpunkt(d.beginn)} bis zum ${zeitpunkt(d.ende)},`,
    `  die spätestens ${d.nachfristStunden} Stunden nach dem Ende bestätigt sind.`,
    "",
    "Wenn euer Verein bei dieser Aktion nicht mitmachen möchte, schreib eine Mail an Hometurf.",
    "Wir tragen den Rückzug dann ein.",
    "",
    `Den Stand siehst du im Bereich deines Vereins: ${pruefeBasisUrl(d.basisUrl)}/verein/anmelden`,
  ].join("\n");
  return { an: d.an, absenderName: ABSENDER, betreff: `${verein} macht bei „${aktion}“ mit`, text };
}

export interface HinweisDaten {
  an: string;
  verein: string;
  aktion: string;
  sponsor: string;
  basisUrl: string;
}

/**
 * Mail "bitte neu zusagen" (Plan 4a, Abschnitt 4): Seit der Zusage haben sich Werte der Aktion
 * oder der Zusagetext geändert. Die Werte selbst stehen im Bereich des Vereins.
 */
export function baueNeuZusagenMail(d: HinweisDaten): Mail {
  const verein = einzeilig(d.verein);
  const aktion = einzeilig(d.aktion);
  const text = [
    "ENTWURF, nicht rechtsgeprüft.",
    "",
    "Hallo,",
    "",
    `bei der Aktion „${aktion}“ von ${einzeilig(d.sponsor)} haben sich seit der Zusage von ${verein}`,
    "Werte der Aktion oder der Zusagetext geändert. Die bisherige Zusage gilt deshalb nicht mehr.",
    "",
    "Wenn euer Verein weiter mitmachen möchte, sag bitte im Bereich deines Vereins neu zu:",
    `${pruefeBasisUrl(d.basisUrl)}/verein/anmelden`,
  ].join("\n");
  return { an: d.an, absenderName: ABSENDER, betreff: `Bitte neu zusagen: „${aktion}“`, text };
}

/**
 * Mail zum Start (Plan 4a, Abschnitt 6): Die Aktion ist freigeschaltet, das Material steht im
 * Bereich des Vereins bereit.
 */
export function baueStartMail(d: HinweisDaten): Mail {
  const aktion = einzeilig(d.aktion);
  const text = [
    "ENTWURF, nicht rechtsgeprüft.",
    "",
    "Hallo,",
    "",
    `Hometurf hat die Aktion „${aktion}“ von ${einzeilig(d.sponsor)} freigeschaltet.`,
    `Das Material für ${einzeilig(d.verein)} steht im Bereich deines Vereins bereit:`,
    `${pruefeBasisUrl(d.basisUrl)}/verein/anmelden`,
  ].join("\n");
  return { an: d.an, absenderName: ABSENDER, betreff: `„${aktion}“ ist freigeschaltet`, text };
}

/** Gründe einer Streichung, wie der Verein sie sieht: nur als Kategorie (Plan 4b, Abschnitt 6). */
export const STREICH_GRUND_VEREIN: Record<string, string> = {
  wegwerf: "Wegwerf-Adresse",
  haeufung: "Häufung derselben IP",
  muster: "Auffälliges Muster",
  hinweis: "Hinweis von außen",
};

/** Reihenfolge der Gründe in Mail und Vereinsbereich. */
export const STREICH_GRUENDE_REIHE = ["wegwerf", "haeufung", "muster", "hinweis"] as const;

/** Gestrichene je Grund als Text, etwa "Wegwerf-Adresse: 1, Häufung derselben IP: 1". */
export function streichGruende(nachGrund: Record<string, number>): string {
  return STREICH_GRUENDE_REIHE.filter((g) => nachGrund[g])
    .map((g) => `${STREICH_GRUND_VEREIN[g]}: ${nachGrund[g]}`)
    .join(", ");
}

export interface AbrechnungsDaten extends HinweisDaten {
  gezaehlt: number;
  gestrichen: number;
  gestrichenNachGrund: Record<string, number>;
  grundbetragCent: number;
}

/**
 * Mail am Stichtag (Plan 4b, Abschnitte 5 und 12, B10): Zahlen und Betrag der Abrechnung. Die Bitte
 * um die Bankverbindung nur bei einem Betrag über 0 €; gespeichert wird sie nicht (Regel 13).
 */
export function baueAbrechnungsMail(d: AbrechnungsDaten): Mail {
  const aktion = einzeilig(d.aktion);
  const gruende = streichGruende(d.gestrichenNachGrund);
  const text = [
    "ENTWURF, nicht rechtsgeprüft.",
    "",
    "Hallo,",
    "",
    `die Aktion „${aktion}“ von ${einzeilig(d.sponsor)} ist abgerechnet. Für ${einzeilig(d.verein)}:`,
    "",
    `- Bestätigte Teilnahmen: ${d.gezaehlt + d.gestrichen}`,
    `- Davon gezählt: ${d.gezaehlt}`,
    `- Davon gestrichen: ${d.gestrichen}${gruende ? ` (${gruende})` : ""}`,
    `- Betrag: ${euro(d.grundbetragCent)}`,
    "",
    ...(d.grundbetragCent > 0
      ? [
          "Hometurf überweist den Betrag in den nächsten Wochen. Falls du uns die Bankverbindung",
          "deines Vereins noch nicht geschickt hast, schick sie uns bitte per Mail.",
          "",
        ]
      : []),
    "Die Zahlen stehen auch im Bereich deines Vereins:",
    `${pruefeBasisUrl(d.basisUrl)}/verein/anmelden`,
  ].join("\n");
  return { an: d.an, absenderName: ABSENDER, betreff: `„${aktion}“ ist abgerechnet`, text };
}
