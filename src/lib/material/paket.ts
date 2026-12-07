import { kampagnentyp } from "@/kampagnentypen";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVereinszugang } from "@/lib/db/vereinsvorgang";
import { istTokenForm, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { herkunftErlaubt, type VereinsAbhaengigkeiten } from "@/lib/verein/zugang";
import {
  aktionsLink,
  allgemeinePlatzhalter,
  KANAELE,
  mitKennzeichnung,
  rahmenFuellen,
  TONLAGEN,
  type Kanal,
  type Tonlage,
} from "./texte";

// Materialpaket einer Aktion des Vereins (Plan 3, Abschnitt 5). Die Datenbank liefert Bausteine,
// Vorlagen, Kennzeichnungen und Freigaben nur für den Verein der Sitzung. Hier entstehen die
// gefüllten Texte und der Zustand: Vorschau oder endgültige Fassung.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MaterialRoh {
  aktion_je_verein_id: string;
  kennung: string;
  verein: string;
  sponsor: string;
  titel: string;
  kampagnentyp: string;
  status: "entwurf" | "freigeschaltet";
  beginn: string;
  ende: string;
  jetzt: string;
  zugesagt: boolean;
  vorgemerkt: boolean;
  /** Rückzug eingetragen: kein Material mehr, auch kein endgültiges (Plan 4a, Abschnitt 7). */
  zurueckgezogen: boolean;
  einstellungen: unknown;
  wappen: { pruefsumme: string; breite: number; hoehe: number } | null;
  farbe: { farbe: string; schriftfarbe: "schwarz" | "weiss" } | null;
  vorlagen: { id: string; kanal: Kanal; tonlage: Tonlage; version: number; rahmentext: string }[];
  kennzeichnungen: { kanal: Kanal; version: number; text: string }[];
  freigaben: {
    kanal: Kanal;
    tonlage: Tonlage;
    quelle: "vorlage" | "ki";
    rahmentext: string;
    textvorschlag_id: string;
    ki_modell: string | null;
    vorlage_id: string | null;
    vorlage_version: number | null;
    werbekennzeichnung_version: number;
    zeitpunkt: string;
    /** Nach der Freischaltung gilt eine Freigabe aus einer Vorlage nur mit eingefrorener Vorlage. */
    gilt: boolean;
  }[];
  ki_vorschlaege: {
    id: string;
    kanal: Kanal;
    tonlage: Tonlage;
    rahmentext: string;
    ki_modell: string;
    ki_zeitpunkt: string;
  }[];
  ki_aufrufe: { verbraucht: number; grenze: number };
}

export type Fassung = "vorschau" | "endgueltig";

export interface Kennzeichnung {
  version: number;
  text: string;
}

export interface Textvorschlag {
  vorlageId: string;
  tonlage: Tonlage;
  version: number;
  /** Gefüllter Rahmentext ohne Kennzeichnung. */
  inhalt: string;
  /** Text mit der geltenden Kennzeichnung, wie er gezeigt wird. */
  text: string;
  /** Dieser Vorschlag ist die jüngste Freigabe des Kanals. */
  freigegeben: boolean;
}

/** Geprüfter Vorschlag der KI. Er erscheint im Material erst nach der Freigabe. */
export interface KiTextvorschlag {
  id: string;
  tonlage: Tonlage;
  /** Modell, mit dem der Text erzeugt wurde. */
  modell: string;
  zeitpunkt: Date;
  inhalt: string;
  text: string;
  freigegeben: boolean;
}

export interface KanalMaterial {
  kanal: Kanal;
  /** Geltende, also höchste Version der Kennzeichnung. Sie steht auf jeder Fassung. */
  kennzeichnung: Kennzeichnung;
  /** Jüngste Freigabe des Kanals, gefüllt und mit der geltenden Kennzeichnung. */
  freigabe: {
    tonlage: Tonlage;
    quelle: "vorlage" | "ki";
    /** Bei einem KI-Text das Modell. */
    kiModell: string | null;
    vorlageVersion: number | null;
    inhalt: string;
    text: string;
    zeitpunkt: Date;
    /** Die bei der Freigabe gezeigte Version der Kennzeichnung. */
    kennzeichnungVersionBeiFreigabe: number;
  } | null;
  vorschlaege: Textvorschlag[];
  kiVorschlaege: KiTextvorschlag[];
  /**
   * Die Freigabe gilt nicht mehr: Ihre Vorlage ist nicht die, die der Sponsor freigegeben hat
   * (Plan 4a, Abschnitt 5, Eingefrorene Vorlagen). Der Verein gibt den Text neu frei.
   */
  neuFreigeben: boolean;
  /** Endgültige Fassung zum Kopieren: freigeschaltet, gültige Zusage und geltende Freigabe. */
  endgueltig: boolean;
}

export type Fehlt = "wappen" | "farbe" | "aushangtext";

export interface Materialpaket {
  aktionJeVereinId: string;
  kennung: string;
  titel: string;
  verein: string;
  sponsor: string;
  link: string;
  /** Endgültig erst bei freigeschalteter Aktion und gültiger Zusage, sonst Vorschau. */
  fassung: Fassung;
  /** Alle Platzhalterwerte: allgemeine und die des Kampagnentyps. */
  werte: Record<string, string>;
  wappen: { pruefsumme: string; breite: number; hoehe: number } | null;
  farbe: { farbe: string; schriftfarbe: "schwarz" | "weiss" } | null;
  kanaele: KanalMaterial[];
  aushang: { endgueltig: boolean; fehlt: Fehlt[] };
  bild: { endgueltig: boolean; fehlt: Fehlt[]; kennzeichnung: Kennzeichnung };
  /** KI-Aufrufe dieser Aktion des Vereins, alle Ergebnisse gezählt [H4]. */
  ki: { verbraucht: number; grenze: number };
}

/** Kanal, dessen Kennzeichnung das Bild für soziale Medien trägt. */
export const BILD_KANAL: Kanal = "instagram";

function kennzeichnungVon(roh: MaterialRoh, kanal: Kanal): Kennzeichnung {
  const k = roh.kennzeichnungen.find((x) => x.kanal === kanal);
  if (!k) throw new Error(`Es gibt keine Werbekennzeichnung für den Kanal ${kanal}.`);
  return { version: k.version, text: k.text };
}

function aushangTextGilt(kanaele: KanalMaterial[]): boolean {
  const k = kanaele.find((x) => x.kanal === "aushang")!;
  return k.freigabe !== null && !k.neuFreigeben;
}

/** Bereitet die Rohdaten auf. Ohne gültige oder vorgemerkte Zusage gibt es kein Material. */
export function materialAufbereiten(roh: MaterialRoh, basisUrl: string): Materialpaket | "keine_zusage" {
  if ((!roh.zugesagt && !roh.vorgemerkt) || roh.zurueckgezogen || roh.einstellungen === null) return "keine_zusage";
  const typ = kampagnentyp(roh.kampagnentyp);
  const link = aktionsLink(basisUrl, roh.kennung);
  const werte: Record<string, string> = {
    ...allgemeinePlatzhalter({
      verein: roh.verein,
      sponsor: roh.sponsor,
      beginn: new Date(roh.beginn),
      ende: new Date(roh.ende),
      link,
    }),
    ...typ.platzhalter(typ.einstellungenPruefen(roh.einstellungen)),
  };
  const fassung: Fassung = roh.status === "freigeschaltet" && roh.zugesagt ? "endgueltig" : "vorschau";

  const kanaele = KANAELE.map((kanal): KanalMaterial => {
    const kennzeichnung = kennzeichnungVon(roh, kanal);
    const f = roh.freigaben.find((x) => x.kanal === kanal);
    const freigabe = f
      ? {
          tonlage: f.tonlage,
          quelle: f.quelle,
          kiModell: f.ki_modell,
          vorlageVersion: f.vorlage_version,
          inhalt: rahmenFuellen(f.rahmentext, werte),
          text: "",
          zeitpunkt: new Date(f.zeitpunkt),
          kennzeichnungVersionBeiFreigabe: f.werbekennzeichnung_version,
        }
      : null;
    if (freigabe) freigabe.text = mitKennzeichnung(kennzeichnung.text, freigabe.inhalt);
    const vorschlaege = TONLAGEN.flatMap((tonlage) =>
      roh.vorlagen
        .filter((v) => v.kanal === kanal && v.tonlage === tonlage)
        .map((v): Textvorschlag => {
          const inhalt = rahmenFuellen(v.rahmentext, werte);
          return {
            vorlageId: v.id,
            tonlage,
            version: v.version,
            inhalt,
            text: mitKennzeichnung(kennzeichnung.text, inhalt),
            freigegeben: f?.vorlage_id === v.id,
          };
        }),
    );
    const kiVorschlaege = roh.ki_vorschlaege
      .filter((k) => k.kanal === kanal)
      .map((k): KiTextvorschlag => {
        const inhalt = rahmenFuellen(k.rahmentext, werte);
        return {
          id: k.id,
          tonlage: k.tonlage,
          modell: k.ki_modell,
          zeitpunkt: new Date(k.ki_zeitpunkt),
          inhalt,
          text: mitKennzeichnung(kennzeichnung.text, inhalt),
          freigegeben: f?.textvorschlag_id === k.id,
        };
      });
    return {
      kanal,
      kennzeichnung,
      freigabe,
      vorschlaege,
      kiVorschlaege,
      neuFreigeben: f !== undefined && !f.gilt,
      endgueltig: fassung === "endgueltig" && f !== undefined && f.gilt,
    };
  });

  const ohneBild: Fehlt[] = [...(roh.wappen ? [] : ["wappen" as const]), ...(roh.farbe ? [] : ["farbe" as const])];
  const aushangFehlt: Fehlt[] = [
    ...ohneBild,
    ...(aushangTextGilt(kanaele) ? [] : ["aushangtext" as const]),
  ];
  return {
    aktionJeVereinId: roh.aktion_je_verein_id,
    kennung: roh.kennung,
    titel: roh.titel,
    verein: roh.verein,
    sponsor: roh.sponsor,
    link,
    fassung,
    werte,
    wappen: roh.wappen,
    farbe: roh.farbe,
    kanaele,
    aushang: { endgueltig: fassung === "endgueltig" && aushangFehlt.length === 0, fehlt: aushangFehlt },
    bild: {
      endgueltig: fassung === "endgueltig" && ohneBild.length === 0,
      fehlt: ohneBild,
      kennzeichnung: kennzeichnungVon(roh, BILD_KANAL),
    },
    ki: { verbraucht: roh.ki_aufrufe.verbraucht, grenze: roh.ki_aufrufe.grenze },
  };
}

export type MaterialErgebnis = Materialpaket | "keine_zusage" | null;

/** Material einer Aktion des eigenen Vereins, oder null ohne gültige Sitzung oder für eine fremde Aktion. */
export async function materialLesen(
  d: VereinsAbhaengigkeiten,
  sitzungToken: string | undefined,
  aktionJeVereinId: string,
): Promise<MaterialErgebnis> {
  if (istGesperrt(d.umgebung) || !istTokenForm(sitzungToken) || !UUID.test(aktionJeVereinId)) return null;
  const sitzung = sitzungPruefwert(d.sitzungSchluessel, sitzungToken);
  const roh = await imVereinszugang(d.sql, async (tx) => {
    const [{ m }] = await tx`select intern.verein_material(${sitzung}, ${aktionJeVereinId}) as m`;
    return m as MaterialRoh | null;
  });
  return roh ? materialAufbereiten(roh, d.basisUrl) : null;
}

export type FreigabeErgebnis =
  | "freigegeben"
  | "unveraendert"
  | "veraltet"
  | "keine_zusage"
  | "beendet"
  | "zurueckgezogen"
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt";

const DB_ERGEBNISSE: readonly FreigabeErgebnis[] = [
  "freigegeben",
  "unveraendert",
  "veraltet",
  "keine_zusage",
  "beendet",
  "zurueckgezogen",
  "ungueltig",
];

/**
 * Gibt einen Text frei: aus einer Vorlage (vorlageId) oder einen KI-Vorschlag (textvorschlagId),
 * genau eines von beiden. Prüft Sperre, Herkunft und Form; Sitzung, Verein, Zusage und geltende
 * Versionen prüfen intern.verein_text_freigeben und intern.verein_ki_text_freigeben unter Sperre.
 */
export async function textFreigeben(
  d: VereinsAbhaengigkeiten,
  e: {
    sitzungToken: string | undefined;
    origin: string | null;
    aktionJeVereinId: unknown;
    vorlageId?: unknown;
    textvorschlagId?: unknown;
    kennzeichnungVersion: unknown;
  },
): Promise<FreigabeErgebnis> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return "abgelehnt";
  if (!istTokenForm(e.sitzungToken)) return "ungueltig";
  const { aktionJeVereinId, vorlageId, textvorschlagId } = e;
  if (typeof aktionJeVereinId !== "string" || !UUID.test(aktionJeVereinId)) return "ungueltig";
  const ki = textvorschlagId !== undefined && textvorschlagId !== null;
  if ((vorlageId !== undefined && vorlageId !== null) === ki) return "ungueltig";
  const id = ki ? textvorschlagId : vorlageId;
  if (typeof id !== "string" || !UUID.test(id)) return "ungueltig";
  const version = typeof e.kennzeichnungVersion === "string" ? e.kennzeichnungVersion : "";
  if (!/^[1-9][0-9]{0,8}$/.test(version)) return "veraltet";
  const sitzung = sitzungPruefwert(d.sitzungSchluessel, e.sitzungToken);
  const ergebnis = await imVereinszugang(d.sql, async (tx) => {
    const [{ e: r }] = ki
      ? await tx`
          select intern.verein_ki_text_freigeben(${sitzung}, ${aktionJeVereinId}, ${id}, ${Number(version)}) as e`
      : await tx`
          select intern.verein_text_freigeben(${sitzung}, ${aktionJeVereinId}, ${id}, ${Number(version)}) as e`;
    return r as string;
  });
  if (!DB_ERGEBNISSE.includes(ergebnis as FreigabeErgebnis)) throw new Error("Unerwartetes Ergebnis der Freigabe.");
  return ergebnis as FreigabeErgebnis;
}
