// Ohne Laufzeit-Importe über "@/": Das Einladungsskript lädt diese Datei direkt mit Node.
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
}

export function baueEinladungsmail(d: EinladungsDaten): Mail {
  const verein = einzeilig(d.verein);
  const text = [
    "ENTWURF, nicht rechtsgeprüft.",
    "",
    "Hallo,",
    "",
    `du bist als Ansprechperson von ${verein} bei Hometurf eingetragen.`,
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
