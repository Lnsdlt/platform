import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVereinszugang } from "@/lib/db/vereinsvorgang";
import { geldJeTeilnahme, type GeldJeTeilnahmeStand } from "@/kampagnentypen/geld-je-teilnahme";
import { euro } from "@/lib/geld";
import { istTokenForm, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { herkunftErlaubt, type VereinsAbhaengigkeiten } from "@/lib/verein/zugang";
import type { KorrekturGrund } from "@/lib/betrieb/korrekturgruende";

// Zusage des Vereins (Plan 3, Abschnitt 3). Die Seite bekommt Rohwerte und Prüfwert aus
// intern.verein_aktionen und schickt nur den Prüfwert zurück. Die Momentaufnahme schreibt
// intern.zusagen aus der Datenbank, nie aus dem Formular.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRUEFWERT = /^[0-9a-f]{64}$/;

/** Rohdaten einer Aktion des eigenen Vereins, wie intern.verein_aktionen sie liefert. */
interface AktionRoh {
  aktion_je_verein_id: string;
  kennung: string;
  titel: string;
  sponsor: string;
  status: "entwurf" | "freigeschaltet";
  beginn: string;
  ende: string;
  nachfrist_stunden: number;
  betrag_cent: number | null;
  obergrenze_cent: number | null;
  jetzt: string;
  zugesagt_am: string | null;
  fruehere_zusage: boolean;
  /** Entwurf mit gültiger Zusage zu einer anderen Aktion: wird bei Freischaltung übernommen. */
  vorgemerkt: boolean;
  /** Rückzug eingetragen (Plan 4a, Abschnitt 7). Zahlen und Zugang bleiben. */
  zurueckgezogen: boolean;
  /** Zählende Teilnahmen, berechnet aus den Teilnahme-Datensätzen (Regel 10). */
  teilnahmen: number;
  /** Nach dem Stichtag die Abrechnung des eigenen Vereins (Plan 4b, Abschnitt 6), sonst null. */
  abrechnung: {
    gezaehlt: number;
    gestrichen: number;
    grundbetrag_cent: number;
    gestrichen_nach_grund: Record<string, number>;
    korrekturen: { betrag_cent: number; grund: KorrekturGrund; zeitpunkt: string }[];
    summe_cent: number;
    offen_cent: number;
    letzter_vermerk: { datum: string; betrag_cent: number } | null;
  } | null;
  zusagetext: { version: number; text: string; pruefsumme: string } | null;
  pruefwert: string | null;
}

export type Zustand =
  /** Zusage möglich: Zusagetext und Prüfwert liegen vor. */
  | "zusage_offen"
  /** Ohne Betrag und Obergrenze gibt es keine Zusage. */
  | "einstellungen_fehlen"
  | "wartet_auf_freischaltung"
  | "vor_beginn"
  | "laeuft"
  | "beendet"
  /** Der Verein ist zurückgezogen und die Aktion läuft noch (Plan 4a, Abschnitt 7). */
  | "zurueckgezogen"
  | "beendet_ohne_zusage";

export interface AktionDesVereins {
  aktionJeVereinId: string;
  kennung: string;
  titel: string;
  sponsor: string;
  beginn: Date;
  ende: Date;
  nachfristStunden: number;
  betragCent: number | null;
  obergrenzeCent: number | null;
  zugesagtAm: Date | null;
  zustand: Zustand;
  /** Die Zusage wird bei Freischaltung übernommen (Plan 3, Abschnitt 3). */
  vorgemerkt: boolean;
  /** Stand in Zahlen, nur bei freigeschalteter Aktion mit Zusage und Einstellungen. */
  stand: GeldJeTeilnahmeStand | null;
  /**
   * Nach dem Stichtag: gezählt, gestrichen je Grund (nur als Zahl), Grundbetrag, Korrekturen mit
   * Grund, Summe, offen und der letzte Vermerk zur Auszahlung (Plan 4b, Abschnitt 6).
   */
  abrechnung: {
    gezaehlt: number;
    gestrichen: number;
    grundbetragCent: number;
    gestrichenNachGrund: Record<string, number>;
    korrekturen: { betragCent: number; grund: KorrekturGrund; zeitpunkt: Date }[];
    summeCent: number;
    offenCent: number;
    letzterVermerk: { datum: string; betragCent: number } | null;
  } | null;
  /** Eine frühere Zusage wurde zurückgesetzt, weil sich Werte oder der Zusagetext geändert haben. */
  bitteNeuZusagen: boolean;
  /** Nur bei offener Zusage: Version, gefüllter Text und der Prüfwert für das Formular. */
  zusage: { version: number; text: string; pruefwert: string } | null;
}

/** Zustand einer Aktion aus Sicht des Vereins (Plan 3, Abschnitt 3). */
export function zustand(a: {
  status: "entwurf" | "freigeschaltet";
  beginn: Date;
  ende: Date;
  jetzt: Date;
  zugesagt: boolean;
  zusageMoeglich: boolean;
  vorgemerkt?: boolean;
  zurueckgezogen?: boolean;
}): Zustand {
  if (a.jetzt >= a.ende) return a.zugesagt ? "beendet" : "beendet_ohne_zusage";
  if (a.zurueckgezogen) return "zurueckgezogen";
  if (!a.zugesagt && a.vorgemerkt && a.status === "entwurf") return "wartet_auf_freischaltung";
  if (!a.zugesagt) return a.zusageMoeglich ? "zusage_offen" : "einstellungen_fehlen";
  if (a.status === "entwurf") return "wartet_auf_freischaltung";
  return a.jetzt < a.beginn ? "vor_beginn" : "laeuft";
}

const DATUM = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function zeitpunktText(d: Date): string {
  return `${DATUM.format(d)} Uhr`;
}

export interface ZusageWerte {
  sponsor: string;
  betragCent: number;
  obergrenzeCent: number;
  beginn: Date;
  ende: Date;
  nachfristStunden: number;
}

/**
 * Füllt die Platzhalter des Zusagetextes mit den Werten der Aktion. Ein einziger Durchlauf:
 * Ein Wert, der selbst wie ein Platzhalter aussieht, wird nicht noch einmal ersetzt.
 */
export function zusagetextFuellen(text: string, w: ZusageWerte): string {
  const werte: Record<string, string> = {
    sponsor: w.sponsor,
    betrag: euro(w.betragCent),
    obergrenze: euro(w.obergrenzeCent),
    beginn: zeitpunktText(w.beginn),
    ende: zeitpunktText(w.ende),
    nachfrist: String(w.nachfristStunden),
  };
  return text.replace(/\{(sponsor|betrag|obergrenze|beginn|ende|nachfrist)\}/g, (_, name: string) => werte[name]);
}

function aufbereiten(r: AktionRoh): AktionDesVereins {
  const beginn = new Date(r.beginn);
  const ende = new Date(r.ende);
  const zugesagtAm = r.zugesagt_am ? new Date(r.zugesagt_am) : null;
  const offen = r.zusagetext !== null && r.pruefwert !== null && r.betrag_cent !== null && r.obergrenze_cent !== null;
  const z = zustand({
    status: r.status,
    beginn,
    ende,
    jetzt: new Date(r.jetzt),
    zugesagt: zugesagtAm !== null,
    zusageMoeglich: offen,
    vorgemerkt: r.vorgemerkt,
    zurueckgezogen: r.zurueckgezogen,
  });
  const stand =
    r.status === "freigeschaltet" && zugesagtAm !== null && r.betrag_cent !== null && r.obergrenze_cent !== null
      ? geldJeTeilnahme.stand({ betragCent: r.betrag_cent, obergrenzeCent: r.obergrenze_cent }, r.teilnahmen)
      : null;
  return {
    aktionJeVereinId: r.aktion_je_verein_id,
    kennung: r.kennung,
    titel: r.titel,
    sponsor: r.sponsor,
    beginn,
    ende,
    nachfristStunden: r.nachfrist_stunden,
    betragCent: r.betrag_cent,
    obergrenzeCent: r.obergrenze_cent,
    zugesagtAm,
    zustand: z,
    vorgemerkt: r.vorgemerkt && zugesagtAm === null,
    stand,
    abrechnung: r.abrechnung
      ? {
          gezaehlt: r.abrechnung.gezaehlt,
          gestrichen: r.abrechnung.gestrichen,
          grundbetragCent: r.abrechnung.grundbetrag_cent,
          gestrichenNachGrund: r.abrechnung.gestrichen_nach_grund,
          korrekturen: r.abrechnung.korrekturen.map((k) => ({
            betragCent: k.betrag_cent,
            grund: k.grund,
            zeitpunkt: new Date(k.zeitpunkt),
          })),
          summeCent: r.abrechnung.summe_cent,
          offenCent: r.abrechnung.offen_cent,
          letzterVermerk: r.abrechnung.letzter_vermerk
            ? { datum: r.abrechnung.letzter_vermerk.datum, betragCent: r.abrechnung.letzter_vermerk.betrag_cent }
            : null,
        }
      : null,
    bitteNeuZusagen: r.fruehere_zusage && z === "zusage_offen",
    zusage:
      z === "zusage_offen" && offen
        ? {
            version: r.zusagetext!.version,
            pruefwert: r.pruefwert!,
            text: zusagetextFuellen(r.zusagetext!.text, {
              sponsor: r.sponsor,
              betragCent: r.betrag_cent!,
              obergrenzeCent: r.obergrenze_cent!,
              beginn,
              ende,
              nachfristStunden: r.nachfrist_stunden,
            }),
          }
        : null,
  };
}

/** Aktionen des angemeldeten Vereins, oder null ohne gültige Sitzung. */
export async function vereinsAktionen(
  d: VereinsAbhaengigkeiten,
  sitzungToken: string | undefined,
): Promise<AktionDesVereins[] | null> {
  if (istGesperrt(d.umgebung) || !istTokenForm(sitzungToken)) return null;
  const roh = await imVereinszugang(d.sql, async (tx) => {
    const [{ a }] = await tx`
      select intern.verein_aktionen(${sitzungPruefwert(d.sitzungSchluessel, sitzungToken)}) as a`;
    return a as AktionRoh[];
  });
  return roh.map(aufbereiten);
}

export type ZusageErgebnis =
  | "zugesagt"
  | "schon_zugesagt"
  | "geaendert"
  | "beendet"
  | "zurueckgezogen"
  | "keine_einstellungen"
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt";

const DB_ERGEBNISSE: readonly ZusageErgebnis[] = [
  "zugesagt",
  "schon_zugesagt",
  "geaendert",
  "beendet",
  "zurueckgezogen",
  "keine_einstellungen",
  "ungueltig",
];

/**
 * Zusagen für eine Aktion des eigenen Vereins. Prüft Sperre, Herkunft und Form der Eingaben;
 * Sitzung, Verein und Werte prüft intern.zusagen unter Sperre.
 */
export async function zusagen(
  d: VereinsAbhaengigkeiten,
  e: { sitzungToken: string | undefined; aktionJeVereinId: unknown; pruefwert: unknown; origin: string | null },
): Promise<ZusageErgebnis> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return "abgelehnt";
  if (!istTokenForm(e.sitzungToken)) return "ungueltig";
  if (typeof e.aktionJeVereinId !== "string" || !UUID.test(e.aktionJeVereinId)) return "ungueltig";
  if (typeof e.pruefwert !== "string" || !PRUEFWERT.test(e.pruefwert)) return "geaendert";
  const sitzung = sitzungPruefwert(d.sitzungSchluessel, e.sitzungToken);
  const aktionJeVereinId = e.aktionJeVereinId;
  const pruefwert = e.pruefwert;
  const ergebnis = await imVereinszugang(d.sql, async (tx) => {
    const [{ e: r }] = await tx`select intern.zusagen(${sitzung}, ${aktionJeVereinId}, ${pruefwert}) as e`;
    return r as string;
  });
  if (!DB_ERGEBNISSE.includes(ergebnis as ZusageErgebnis)) {
    throw new Error("Unerwartetes Ergebnis der Zusage.");
  }
  return ergebnis as ZusageErgebnis;
}
