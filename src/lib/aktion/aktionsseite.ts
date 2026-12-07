import type { Sql } from "postgres";
import { verlosungstextFuellen } from "./verlosungstext";
import { geldJeTeilnahme, type GeldJeTeilnahmeStand } from "@/kampagnentypen/geld-je-teilnahme";
import { kampagnentyp } from "@/kampagnentypen";
import { istKennung } from "@/lib/anmeldung/kennung";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVereinsvorgang, imVorgang } from "@/lib/db/vereinsvorgang";
import { KonfigurationsFehler } from "@/lib/konfiguration";
import { formularMarke } from "@/lib/sicherheit/pruefwerte";
import type { Schluessel } from "@/lib/sicherheit/schluessel";
import type { Umgebung } from "@/lib/umgebung";

export interface AktionsseitenAbhaengigkeiten {
  sql: Sql;
  schluessel: Schluessel;
  umgebung: Umgebung;
}

export interface Kopf {
  titel: string;
  sponsor: string;
  verein: string;
}

export interface Formular {
  werbungPflicht: boolean;
  /** Mindestalter, wenn die Aktion nach dem Alter fragt, sonst null. */
  mindestalter: number | null;
  /** Nur bei einer Aktion mit Verlosung. */
  verlosung: { anWerbungGekoppelt: boolean } | null;
  /**
   * Geltende Fassungen der Einwilligungstexte aus der Datenbank (Regel 6). In den Bedingungen der
   * Verlosung sind die Platzhalter mit den gesperrten Werten der Aktion gefüllt (Plan 4b, Abschnitt 12).
   */
  texte: { datenschutz: string; werbung: string; verlosung: string | null };
  /** An die Kennung gebundene Formularmarke [P3]. */
  marke: string;
}

/** Was die Aktionsseite zeigt. Bei "nicht_offen" verrät sie nichts über die Aktion. */
export type Aktionsseite =
  | { art: "unbekannt" }
  | { art: "gesperrt" }
  | { art: "nicht_offen" }
  /** Der Verein ist zurückgezogen, die Aktion läuft noch: neutraler Hinweis ohne Grund (P4). */
  | { art: "zurueckgezogen" }
  | { art: "vor_beginn"; kopf: Kopf; beginn: Date }
  | { art: "laeuft"; kopf: Kopf; stand: GeldJeTeilnahmeStand; ende: Date; formular: Formular }
  | {
      art: "beendet";
      kopf: Kopf;
      stand: GeldJeTeilnahmeStand;
      /** Ende der Nachfrist, solange Bestätigungen noch zählen, sonst null. */
      zaehltNochBis: Date | null;
    }
  /** Nach dem Stichtag (Plan 4b, Abschnitt 6): nur der eingefrorene Grundbetrag des Vereins. */
  | { art: "abgerechnet"; kopf: Kopf; betragCent: number };

interface Zeile {
  titel: string;
  status: string;
  kampagnentyp: string;
  beginn: Date;
  ende: Date;
  zaehlt_bis: Date;
  jetzt: Date;
  zugesagt_am: Date | null;
  werbe_einwilligung: string;
  mindestalter: number | null;
  verlosung: boolean;
  verlosung_an_werbung_gekoppelt: boolean;
  verlosung_preis: string | null;
  verlosung_gewinner: number | null;
  verlosung_antwort_tage: number | null;
  sponsor: string;
  verein: string;
  betrag_cent: number | null;
  obergrenze_cent: number | null;
  text_datenschutz: string;
  text_werbung: string;
  text_verlosung: string | null;
  teilnahmen: number | null;
  abschluss_cent: number | null;
}

function anzahl(roh: number | null): number {
  if (roh === null || !Number.isSafeInteger(roh) || roh < 0) {
    throw new KonfigurationsFehler("Unerwartete Zahl der Teilnahmen.");
  }
  return roh;
}

/**
 * Lädt die Aktionsseite eines Vereins mit Geldzähler. Gelesen wird als fan_vorgang unter RLS.
 * Den Zähler liefert intern.geldzaehler nur als Zahl, immer aus den Teilnahmen berechnet
 * (Regel 10): bestätigt, mit Bestätigung ab Beginn und vor dem Ende der Nachfrist.
 */
export async function ladeAktionsseite(d: AktionsseitenAbhaengigkeiten, kennung: string): Promise<Aktionsseite> {
  if (istGesperrt(d.umgebung)) return { art: "gesperrt" };
  if (!istKennung(kennung)) return { art: "unbekannt" };

  const [treffer] = await imVorgang(d.sql, (tx) => tx`select * from intern.aktionsseite(${kennung})`);
  if (!treffer) return { art: "unbekannt" };

  const z = await imVereinsvorgang(d.sql, treffer.verein_id, async (tx) => {
    const [zeile] = await tx<Zeile[]>`
      select
        a.titel, a.status, a.kampagnentyp, a.beginn, a.ende,
        a.ende + make_interval(hours => a.nachfrist_stunden) as zaehlt_bis,
        now() as jetzt, av.zugesagt_am,
        a.werbe_einwilligung, a.mindestalter, a.verlosung, a.verlosung_an_werbung_gekoppelt,
        a.verlosung_preis, a.verlosung_gewinner, a.verlosung_antwort_tage,
        s.name as sponsor, v.name as verein,
        g.betrag_cent, g.obergrenze_cent,
        td.text as text_datenschutz, tw.text as text_werbung, tv.text as text_verlosung,
        intern.geldzaehler(av.id) as teilnahmen,
        intern.abschluss_verein(av.id) as abschluss_cent
      from aktion_je_verein av
      join aktion a on a.id = av.aktion_id
      join sponsor s on s.id = a.sponsor_id
      join verein v on v.id = av.verein_id
      join einwilligungstext td on td.id = a.text_datenschutz_id
      join einwilligungstext tw on tw.id = a.text_werbung_id
      left join aktion_geld_je_teilnahme g on g.aktion_id = a.id
      left join einwilligungstext tv on tv.id = a.text_verlosung_id
      where av.id = ${treffer.aktion_je_verein_id}`;
    return zeile;
  });
  if (!z) return { art: "unbekannt" };
  // Vor dem Ende zeigt eine zurückgezogene Aktion nur den Text aus P4, auch ohne Zusage (Rückzug im
  // Entwurf). Danach die Abschlussseite mit dem Ergebnis, falls es eine Zusage gab.
  if (treffer.zurueckgezogen && z.jetzt < z.ende) return { art: "zurueckgezogen" };
  if (z.status !== "freigeschaltet" || z.zugesagt_am === null) return { art: "nicht_offen" };

  const kopf: Kopf = { titel: z.titel, sponsor: z.sponsor, verein: z.verein };
  if (z.jetzt < z.beginn) return { art: "vor_beginn", kopf, beginn: z.beginn };

  // Bisher gibt es nur diesen Typ. Ein zweiter bringt eigene Einstellungen und eine eigene Abfrage.
  const typ = kampagnentyp(z.kampagnentyp);
  if (typ !== geldJeTeilnahme) throw new KonfigurationsFehler("Kampagnentyp ohne Aktionsseite.");
  const einstellungen = typ.einstellungenPruefen({ betragCent: z.betrag_cent, obergrenzeCent: z.obergrenze_cent });
  const stand = typ.stand(einstellungen, anzahl(z.teilnahmen));

  // Eine Abrechnung gibt es erst nach dem Ende plus Nachfrist.
  if (z.abschluss_cent !== null) {
    if (!Number.isSafeInteger(z.abschluss_cent) || z.abschluss_cent < 0) {
      throw new KonfigurationsFehler("Unerwarteter Betrag der Abrechnung.");
    }
    return { art: "abgerechnet", kopf, betragCent: z.abschluss_cent };
  }
  if (z.jetzt >= z.ende) {
    // Nach einem Rückzug zählt keine Bestätigung mehr, also kein Hinweis auf die Nachfrist.
    const zaehltNochBis = z.jetzt < z.zaehlt_bis && !treffer.zurueckgezogen ? z.zaehlt_bis : null;
    return { art: "beendet", kopf, stand, zaehltNochBis };
  }

  return {
    art: "laeuft",
    kopf,
    stand,
    ende: z.ende,
    formular: {
      werbungPflicht: z.werbe_einwilligung === "pflicht",
      mindestalter: z.mindestalter,
      verlosung: z.verlosung ? { anWerbungGekoppelt: z.verlosung_an_werbung_gekoppelt } : null,
      texte: {
        datenschutz: z.text_datenschutz,
        werbung: z.text_werbung,
        verlosung:
          z.verlosung && z.text_verlosung !== null
            ? verlosungstextFuellen(z.text_verlosung, {
                sponsor: z.sponsor,
                preis: z.verlosung_preis!,
                gewinner: z.verlosung_gewinner!,
                antwortTage: z.verlosung_antwort_tage!,
                beginn: z.beginn,
                ende: z.ende,
                bestaetigtBis: z.zaehlt_bis,
              })
            : null,
      },
      marke: formularMarke(d.schluessel, kennung, new Date()),
    },
  };
}
