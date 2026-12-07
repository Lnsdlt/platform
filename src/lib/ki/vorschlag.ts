import { kampagnentyp } from "@/kampagnentypen";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imVereinszugang } from "@/lib/db/vereinsvorgang";
import { ALLGEMEINE_PLATZHALTER, KANAELE, TONLAGEN, type Kanal, type Tonlage } from "@/lib/material/texte";
import { istTokenForm, sitzungPruefwert } from "@/lib/sicherheit/pruefwerte";
import { protokolliereFehler } from "@/lib/server/fehler";
import { herkunftErlaubt, type VereinsAbhaengigkeiten } from "@/lib/verein/zugang";
import { pruefeVorschlag } from "./pruefung";
import { kiEingabe, type KiAnbieter } from "./schnittstelle";

// Ablauf eines KI-Vorschlags (Plan 3, Abschnitt 6):
// 1. In einer kurzen Transaktion zählen und einen Platz in ki_aufruf reservieren (Datenbank).
// 2. Außerhalb jeder Transaktion die KI aufrufen, höchstens bis zur Höchstdauer.
// 3. Die Antwort prüfen und das Ergebnis eintragen. Nur ein geprüfter Rahmen wird gespeichert.
// Prompt und Antwort kommen nie ins Log.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface KiAbhaengigkeiten extends VereinsAbhaengigkeiten {
  /** Null: KI ist aus, es gibt nur feste Vorlagen. */
  ki: KiAnbieter | null;
}

export type KiErgebnis =
  /** Geprüfter Vorschlag gespeichert. Er gilt erst nach der Freigabe. */
  | "vorgeschlagen"
  /** Die KI hat nicht oder nicht brauchbar geantwortet: Es gelten die Vorlagen. */
  | "rueckfall"
  /** Höchstzahl der Aufrufe erreicht: nur noch Vorlagen. */
  | "begrenzt"
  /** KI ist ausgeschaltet. */
  | "nicht_verfuegbar"
  | "keine_zusage"
  | "beendet"
  | "zurueckgezogen"
  | "ungueltig"
  | "abgelehnt"
  | "gesperrt";

export interface KiEingabeFormular {
  sitzungToken: string | undefined;
  origin: string | null;
  aktionJeVereinId: unknown;
  kanal: unknown;
  tonlage: unknown;
}

class Zeitueberschreitung extends Error {
  constructor() {
    super("Die KI hat nicht innerhalb der Höchstdauer geantwortet.");
    this.name = "Zeitueberschreitung";
  }
}

/** Ruft die KI auf und bricht nach `ms` ab, auch wenn der Anbieter das Signal nicht beachtet. */
async function mitHoechstdauer(ki: KiAnbieter, eingabe: ReturnType<typeof kiEingabe>, ms: number): Promise<unknown> {
  const abbruch = new AbortController();
  let uhr: ReturnType<typeof setTimeout> | undefined;
  const ablauf = new Promise<never>((_, ablehnen) => {
    uhr = setTimeout(() => {
      abbruch.abort();
      ablehnen(new Zeitueberschreitung());
    }, ms);
  });
  try {
    return await Promise.race([ki.textvorschlagen(eingabe, abbruch.signal), ablauf]);
  } finally {
    clearTimeout(uhr);
  }
}

type Reservierung =
  | { ergebnis: "reserviert"; aufruf: string; kampagnentyp: string; hoechstdauer_sekunden: number }
  | { ergebnis: "begrenzt" | "keine_zusage" | "beendet" | "zurueckgezogen" | "ungueltig" };

const RESERVIERUNG_ERGEBNISSE = ["reserviert", "begrenzt", "keine_zusage", "beendet", "zurueckgezogen", "ungueltig"];
const ABSCHLUSS_ERGEBNISSE = ["gespeichert", "eingetragen", "abgelaufen", "zurueckgezogen", "ungueltig"];

async function abschliessen(
  d: KiAbhaengigkeiten,
  sitzung: string,
  aufruf: string,
  ergebnis: "ok" | "abgelehnt" | "fehler",
  rahmentext: string | null,
): Promise<string> {
  const modell = ergebnis === "ok" ? d.ki!.modell : null;
  const r = await imVereinszugang(d.sql, async (tx) => {
    const [{ e }] = await tx`
      select intern.verein_ki_abschliessen(${sitzung}, ${aufruf}, ${ergebnis}, ${rahmentext}, ${modell}) as e`;
    return e as string;
  });
  if (!ABSCHLUSS_ERGEBNISSE.includes(r)) throw new Error("Unerwartetes Ergebnis beim Abschluss des KI-Aufrufs.");
  return r;
}

/** Holt einen KI-Vorschlag für einen Kanal und eine Tonlage einer Aktion des eigenen Vereins. */
export async function kiVorschlagen(d: KiAbhaengigkeiten, e: KiEingabeFormular): Promise<KiErgebnis> {
  if (istGesperrt(d.umgebung)) return "gesperrt";
  if (!herkunftErlaubt(e.origin, d.basisUrl)) return "abgelehnt";
  if (!istTokenForm(e.sitzungToken)) return "ungueltig";
  const { aktionJeVereinId, kanal, tonlage } = e;
  if (typeof aktionJeVereinId !== "string" || !UUID.test(aktionJeVereinId)) return "ungueltig";
  if (!KANAELE.includes(kanal as Kanal) || !TONLAGEN.includes(tonlage as Tonlage)) return "ungueltig";
  if (!d.ki) return "nicht_verfuegbar";
  const sitzung = sitzungPruefwert(d.sitzungSchluessel, e.sitzungToken);

  // 1. Kurze Transaktion: zählen und reservieren.
  const r = await imVereinszugang(d.sql, async (tx) => {
    const [{ r: wert }] = await tx`
      select intern.verein_ki_reservieren(${sitzung}, ${aktionJeVereinId}, ${kanal as string}, ${tonlage as string}) as r`;
    return wert as Reservierung;
  });
  if (!RESERVIERUNG_ERGEBNISSE.includes(r.ergebnis)) throw new Error("Unerwartetes Ergebnis der Reservierung.");
  if (r.ergebnis !== "reserviert") return r.ergebnis;

  // 2. Aufruf außerhalb jeder Transaktion. Auch ein Fehler beim Bauen der Eingabe schließt den
  // reservierten Aufruf als "fehler" ab.
  let pflicht: string[] = [];
  let antwort: unknown;
  try {
    pflicht = [...ALLGEMEINE_PLATZHALTER, ...kampagnentyp(r.kampagnentyp).platzhalterNamen];
    const eingabe = kiEingabe(kanal as Kanal, tonlage as Tonlage, pflicht);
    antwort = await mitHoechstdauer(d.ki, eingabe, r.hoechstdauer_sekunden * 1000);
  } catch (fehler) {
    protokolliereFehler("ki_vorschlag", fehler);
    const a = await abschliessen(d, sitzung, r.aufruf, "fehler", null);
    return a === "ungueltig" || a === "zurueckgezogen" ? a : "rueckfall";
  }

  // 3. Prüfen und eintragen.
  const p = pruefeVorschlag(antwort, { kanal: kanal as Kanal, pflicht });
  if (!p.ok) {
    console.error(`KI-Vorschlag abgelehnt: ${p.grund}`);
    const a = await abschliessen(d, sitzung, r.aufruf, "abgelehnt", null);
    return a === "ungueltig" || a === "zurueckgezogen" ? a : "rueckfall";
  }
  const a = await abschliessen(d, sitzung, r.aufruf, "ok", p.rahmentext);
  if (a === "gespeichert") return "vorgeschlagen";
  return a === "ungueltig" || a === "zurueckgezogen" ? a : "rueckfall";
}
