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
  einstellungen: unknown;
  wappen: { pruefsumme: string; breite: number; hoehe: number } | null;
  farbe: { farbe: string; schriftfarbe: "schwarz" | "weiss" } | null;
  vorlagen: { id: string; kanal: Kanal; tonlage: Tonlage; version: number; rahmentext: string }[];
  kennzeichnungen: { kanal: Kanal; version: number; text: string }[];
  freigaben: {
    kanal: Kanal;
    tonlage: Tonlage;
    quelle: "vorlage";
    rahmentext: string;
    vorlage_id: string | null;
    vorlage_version: number | null;
    werbekennzeichnung_version: number;
    zeitpunkt: string;
  }[];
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

export interface KanalMaterial {
  kanal: Kanal;
  /** Geltende, also höchste Version der Kennzeichnung. Sie steht auf jeder Fassung. */
  kennzeichnung: Kennzeichnung;
  /** Jüngste Freigabe des Kanals, gefüllt und mit der geltenden Kennzeichnung. */
  freigabe: {
    tonlage: Tonlage;
    vorlageVersion: number | null;
    inhalt: string;
    text: string;
    zeitpunkt: Date;
    /** Die bei der Freigabe gezeigte Version der Kennzeichnung. */
    kennzeichnungVersionBeiFreigabe: number;
  } | null;
  vorschlaege: Textvorschlag[];
  /** Endgültige Fassung zum Kopieren: freigeschaltet, gültige Zusage und Freigabe. */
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
}

/** Kanal, dessen Kennzeichnung das Bild für soziale Medien trägt. */
export const BILD_KANAL: Kanal = "instagram";

function kennzeichnungVon(roh: MaterialRoh, kanal: Kanal): Kennzeichnung {
  const k = roh.kennzeichnungen.find((x) => x.kanal === kanal);
  if (!k) throw new Error(`Es gibt keine Werbekennzeichnung für den Kanal ${kanal}.`);
  return { version: k.version, text: k.text };
}

/** Bereitet die Rohdaten auf. Ohne gültige oder vorgemerkte Zusage gibt es kein Material. */
export function materialAufbereiten(roh: MaterialRoh, basisUrl: string): Materialpaket | "keine_zusage" {
  if ((!roh.zugesagt && !roh.vorgemerkt) || roh.einstellungen === null) return "keine_zusage";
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
    return { kanal, kennzeichnung, freigabe, vorschlaege, endgueltig: fassung === "endgueltig" && freigabe !== null };
  });

  const ohneBild: Fehlt[] = [...(roh.wappen ? [] : ["wappen" as const]), ...(roh.farbe ? [] : ["farbe" as const])];
  const aushangFehlt: Fehlt[] = [
    ...ohneBild,
    ...(kanaele.find((k) => k.kanal === "aushang")!.freigabe ? [] : ["aushangtext" as const]),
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
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt";

const DB_ERGEBNISSE: readonly FreigabeErgebnis[] = [
  "freigegeben",
  "unveraendert",
  "veraltet",
  "keine_zusage",
  "beendet",
  "ungueltig",
];

/**
 * Gibt einen Text aus einer Vorlage frei. Prüft Sperre, Herkunft und Form; Sitzung, Verein,
 * Zusage und geltende Versionen prüft intern.verein_text_freigeben unter Sperre.
 */
export async function textFreigeben(
  d: VereinsAbhaengigkeiten,
  e: {
    sitzungToken: string | undefined;
    origin: string | null;
    aktionJeVereinId: unknown;
    vorlageId: unknown;
    kennzeichnungVersion: unknown;
  },
): Promise<FreigabeErgebnis> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return "abgelehnt";
  if (!istTokenForm(e.sitzungToken)) return "ungueltig";
  const { aktionJeVereinId, vorlageId } = e;
  if (typeof aktionJeVereinId !== "string" || !UUID.test(aktionJeVereinId)) return "ungueltig";
  if (typeof vorlageId !== "string" || !UUID.test(vorlageId)) return "ungueltig";
  const version = typeof e.kennzeichnungVersion === "string" ? e.kennzeichnungVersion : "";
  if (!/^[1-9][0-9]{0,8}$/.test(version)) return "veraltet";
  const sitzung = sitzungPruefwert(d.sitzungSchluessel, e.sitzungToken);
  const ergebnis = await imVereinszugang(d.sql, async (tx) => {
    const [{ e: r }] = await tx`
      select intern.verein_text_freigeben(${sitzung}, ${aktionJeVereinId}, ${vorlageId}, ${Number(version)}) as e`;
    return r as string;
  });
  if (!DB_ERGEBNISSE.includes(ergebnis as FreigabeErgebnis)) throw new Error("Unerwartetes Ergebnis der Freigabe.");
  return ergebnis as FreigabeErgebnis;
}
