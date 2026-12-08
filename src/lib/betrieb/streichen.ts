import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { istTokenForm } from "@/lib/sicherheit/pruefwerte";
import { abrechnungZusatz } from "./abrechnung";
import { STREICH_GRUENDE, type StreichGrund } from "./streichgruende";
import { huelle, kennung, vorpruefung, type Ablehnung, type Ergebnis, type Grundlage } from "./vereine";
import { betreiberSitzungPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Prüfen und Streichen (Plan 4b, Abschnitt 4). Die Prüfansicht zeigt nur Kurznummer, Domain,
// Zeitpunkte und Auffälligkeiten, nie Namen oder Adressen. Gestrichen wird nur, was die Ansicht
// gezeigt hat: Das Formular schickt die Kennungen, der Server rechnet die Gruppe nicht neu.
// Die Schwellen der Auffälligkeiten stehen in intern.auffaelligkeiten [H3].


/** Höchstzahl der Kennungen in einem Formular. Mehr zeigt keine Gruppe einer Fassung. */
const HOECHSTENS = 2000;

export interface GepruefteTeilnahme {
  id: string;
  kurznummer: string;
  domain: string | null;
  angemeldet_am: string;
  bestaetigt_am: string;
  wegwerf: boolean;
  ip_haeufung: boolean;
  ip_gruppe: number | null;
  ip_anzahl: number | null;
  ip_erste: string | null;
  ip_letzte: string | null;
  schnell: boolean;
  /** Stand nach dem Eintrag mit der höchsten nr, oder null ohne Eintrag (offen). "behalten": geprüft, bleibt. */
  streichung: "gestrichen" | "aufgehoben" | "behalten" | null;
  grund: StreichGrund | null;
}

export interface Pruefansicht {
  aktion_id: string;
  aktion: string;
  aktion_je_verein_id: string;
  verein: string;
  status: "entwurf" | "freigeschaltet";
  beginn: string;
  /** Nach dem Einfrieren: keine Teilnahmen mehr, nur noch die Zahlen der Streichungen. */
  abgerechnet: boolean;
  gestrichen_nach_grund: Partial<Record<StreichGrund, number>>;
  teilnahmen: GepruefteTeilnahme[];
}

export type GruppenArt = "wegwerf" | "ip" | "schnell";

export interface Gruppe {
  art: GruppenArt;
  /** Nummer der IP-Gruppe innerhalb der Aktion, nur bei art "ip". */
  nummer?: number;
  /** Zählende Teilnahmen dieses IP-Prüfwerts in der ganzen Aktion, nur bei art "ip". */
  anzahlInAktion?: number;
  erste?: string;
  letzte?: string;
  /** Noch nicht gestrichene Teilnahmen dieses Vereins in der Gruppe. */
  teilnahmen: GepruefteTeilnahme[];
}

/**
 * Gruppen aus den offenen Auffälligkeiten: nur Teilnahmen ohne Eintrag. Gestrichene, aufgehobene
 * und als geprüft vermerkte sind entschieden, wie in der Zahl "auffällig" der Aktion. Leere
 * Gruppen fallen weg.
 */
export function gruppen(teilnahmen: GepruefteTeilnahme[]): Gruppe[] {
  const offen = teilnahmen.filter((t) => t.streichung === null);
  const ergebnis: Gruppe[] = [];
  const wegwerf = offen.filter((t) => t.wegwerf);
  if (wegwerf.length > 0) ergebnis.push({ art: "wegwerf", teilnahmen: wegwerf });
  const nummern = [...new Set(offen.filter((t) => t.ip_haeufung && t.ip_gruppe != null).map((t) => t.ip_gruppe!))].sort(
    (x, y) => x - y,
  );
  for (const n of nummern) {
    const teil = offen.filter((t) => t.ip_gruppe === n);
    ergebnis.push({
      art: "ip",
      nummer: n,
      anzahlInAktion: teil[0].ip_anzahl ?? teil.length,
      erste: teil[0].ip_erste ?? undefined,
      letzte: teil[0].ip_letzte ?? undefined,
      teilnahmen: teil,
    });
  }
  const schnell = offen.filter((t) => t.schnell);
  if (schnell.length > 0) ergebnis.push({ art: "schnell", teilnahmen: schnell });
  return ergebnis;
}

/** Prüfansicht einer Fassung, oder null ohne gültige Sitzung oder für eine unbekannte Fassung. */
export async function pruefansichtLesen(
  d: BetriebsAbhaengigkeiten,
  token: string | undefined,
  aktionJeVereinId: unknown,
): Promise<Pruefansicht | null> {
  const id = kennung(aktionJeVereinId);
  if (istGesperrt(d.umgebung) || !istTokenForm(token) || !id) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ x }] = await tx`select intern.betreiber_pruefansicht(${pw}, ${d.adressen}, ${id}) as x`;
    return (x as Pruefansicht | null) ?? null;
  });
}

function streichZusatz(code: string): Ablehnung | null {
  if (code === "HTF27") return "zu_frueh";
  if (code === "HTF28") return "passt_nicht";
  return abrechnungZusatz(code);
}

/** Kennungen aus dem Formular: nur UUIDs, ohne Doppelte, mindestens eine, höchstens HOECHSTENS. */
function kennungen(roh: unknown): string[] | null {
  const liste = Array.isArray(roh) ? roh : [roh];
  if (liste.length === 0 || liste.length > HOECHSTENS) return null;
  const ids = liste.map(kennung);
  if (ids.some((x) => x === null)) return null;
  return [...new Set(ids as string[])];
}

/** Streicht die gezeigten Teilnahmen einer Fassung mit einem Grund aus der Liste. */
export async function streichen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionJeVereinId: unknown; teilnahmen: unknown; grund: unknown },
): Promise<Ergebnis<{ gestrichen: number }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const av = kennung(e.aktionJeVereinId);
  if (!av) return { art: "nicht_gefunden" };
  const ids = kennungen(e.teilnahmen);
  const grund = STREICH_GRUENDE.find((g) => g === e.grund);
  if (!ids || !grund) return { art: "eingabe_fehler" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_streichen(${pw}, ${d.adressen}, ${av}, ${ids}::uuid[], ${grund}) as x`;
      return x as { gestrichen: number } | null;
    },
    streichZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", gestrichen: r.wert.gestrichen } : { art: "ungueltig" };
}

/** Hebt die Streichung einer Teilnahme auf. */
export async function streichungAufheben(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { teilnahme: unknown },
): Promise<Ergebnis<{ aktionJeVereinId: string }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.teilnahme);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_streichung_aufheben(${pw}, ${d.adressen}, ${id}) as x`;
      return x as { aktion_je_verein_id: string } | null;
    },
    streichZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", aktionJeVereinId: r.wert.aktion_je_verein_id } : { art: "ungueltig" };
}

/**
 * Vermerkt offene Teilnahmen einer Fassung als geprüft: Sie bleiben und zählen weiter, sind aber
 * keine offene Auffälligkeit mehr. Ein neuer Eintrag, nichts wird geändert (Regel 12).
 */
export async function behalten(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionJeVereinId: unknown; teilnahmen: unknown },
): Promise<Ergebnis<{ behalten: number }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const av = kennung(e.aktionJeVereinId);
  if (!av) return { art: "nicht_gefunden" };
  const ids = kennungen(e.teilnahmen);
  if (!ids) return { art: "eingabe_fehler" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`
        select intern.betreiber_behalten(${pw}, ${d.adressen}, ${av}, ${ids}::uuid[]) as x`;
      return x as { behalten: number } | null;
    },
    streichZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", behalten: r.wert.behalten } : { art: "ungueltig" };
}
