import { cookies } from "next/headers";
import { cache } from "react";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { benachrichtigungenLesen } from "@/lib/betrieb/benachrichtigungen";
import { mailsOffenLesen } from "@/lib/betrieb/mails-offen";
import { entwuerfeLesen, type Entwurf } from "@/lib/betrieb/entwuerfe";
import { offenePunkte, type OffenerPunkt } from "@/lib/betrieb/offen";
import { betriebsCookie, betriebsStartseite, type BetriebsStartseite } from "@/lib/betrieb/zugang";
import type { OffeneBenachrichtigung } from "@/lib/betrieb/benachrichtigungen";
import { betriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";

// Daten für Rahmen und Startseite des Betriebs (Entwurf BV5): Sitzung, Posteingang „Offen“ mit
// Zähler für die Navigation und letzter Lauf der Fristen. Einmal je Anfrage geladen (cache),
// auch wenn Kopf, Fuß und Startseite sie brauchen. Kein "use cache": hängt an der Sitzung.

export interface RahmenDaten {
  seite: BetriebsStartseite;
  benachrichtigungen: OffeneBenachrichtigung[];
  mailsOffen: number;
  punkte: OffenerPunkt[];
}

export type RahmenErgebnis =
  | { art: "angemeldet"; daten: RahmenDaten }
  | { art: "abgemeldet" }
  | { art: "aus" }
  | { art: "gesperrt" }
  | { art: "fehler" };

export const rahmenLaden = cache(async (): Promise<RahmenErgebnis> => {
  const speicher = await cookies();
  if (istGesperrt(wirksameUmgebung(process.env))) return { art: "gesperrt" };
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) return { art: "aus" };
    const token = speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value;
    const seite = await betriebsStartseite(d, token);
    if (!seite) return { art: "abgemeldet" };
    const [benachrichtigungen, mailsOffen] = await Promise.all([benachrichtigungenLesen(d, token), mailsOffenLesen(d, token)]);
    const daten = { seite, benachrichtigungen: benachrichtigungen ?? [], mailsOffen: mailsOffen ?? 0 };
    return { art: "angemeldet", daten: { ...daten, punkte: offenePunkte({ ...daten, jetzt: new Date() }) } };
  } catch (fehler) {
    protokolliereFehler("betrieb_rahmen", fehler);
    return { art: "fehler" };
  }
});

/** Entwürfe mit Freigabe-Zustand, nur für die Startseite. Leer ohne Sitzung oder bei Fehler. */
export const entwuerfeLaden = cache(async (): Promise<Entwurf[]> => {
  const speicher = await cookies();
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) return [];
    return (await entwuerfeLesen(d, speicher.get(betriebsCookie(d.umgebung, "sitzung").name)?.value)) ?? [];
  } catch (fehler) {
    protokolliereFehler("betrieb_entwuerfe", fehler);
    return [];
  }
});
