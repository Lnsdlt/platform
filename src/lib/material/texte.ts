import { zeitpunktText } from "@/lib/verein/zusage";

// Texte des Materialpakets (Plan 3, Abschnitt 5). Ein Text ist ein Rahmen mit Platzhaltern.
// Erst beim Anzeigen setzt der Code die Werte aus der Aktion ein, nie die KI. Allgemeine
// Platzhalter liefert das Materialpaket, typeigene wie {betrag} der Kampagnentyp.

export const KANAELE = ["whatsapp", "instagram", "aushang"] as const;
export type Kanal = (typeof KANAELE)[number];

export const TONLAGEN = ["locker", "sachlich"] as const;
export type Tonlage = (typeof TONLAGEN)[number];

export const KANAL_NAME: Record<Kanal, string> = { whatsapp: "WhatsApp", instagram: "Instagram", aushang: "Aushang" };
export const TONLAGE_NAME: Record<Tonlage, string> = { locker: "locker", sachlich: "sachlich" };

/** Platzhalter, die das Materialpaket selbst liefert. */
export const ALLGEMEINE_PLATZHALTER = ["verein", "sponsor", "zeitraum", "link"] as const;

const PLATZHALTER = /\{([a-z_]+)\}/g;

/** Platzhalter im Rahmen in ihrer Reihenfolge, mit Wiederholungen. */
export function platzhalterImRahmen(rahmen: string): string[] {
  return [...rahmen.matchAll(PLATZHALTER)].map((m) => m[1]);
}

/**
 * Setzt die Werte in einem Durchlauf ein: Ein Wert, der selbst wie ein Platzhalter aussieht, wird
 * nicht noch einmal ersetzt. Ein unbekannter Platzhalter ist ein Fehler, er bleibt nie stehen.
 */
export function rahmenFuellen(rahmen: string, werte: Readonly<Record<string, string>>): string {
  return rahmen.replace(PLATZHALTER, (_, name: string) => {
    if (!Object.hasOwn(werte, name)) throw new Error(`Unbekannter Platzhalter im Rahmentext: ${name}.`);
    return werte[name];
  });
}

export function aktionsLink(basisUrl: string, kennung: string): string {
  return `${basisUrl.replace(/\/+$/, "")}/aktion/${kennung}`;
}

export function allgemeinePlatzhalter(a: {
  verein: string;
  sponsor: string;
  beginn: Date;
  ende: Date;
  link: string;
}): Record<(typeof ALLGEMEINE_PLATZHALTER)[number], string> {
  return {
    verein: a.verein,
    sponsor: a.sponsor,
    zeitraum: `${zeitpunktText(a.beginn)} bis ${zeitpunktText(a.ende)}`,
    link: a.link,
  };
}

/** Die Werbekennzeichnung steht außerhalb des Rahmens, vor dem Text [P2]. */
export function mitKennzeichnung(kennzeichnung: string, inhalt: string): string {
  return `${kennzeichnung}\n\n${inhalt}`;
}
