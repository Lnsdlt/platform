import { istGesperrt } from "@/lib/anmeldung/sperre";
import { imBetreiberzugang } from "@/lib/db/vereinsvorgang";
import { AKTIONSSEITE_FASSUNG, MATERIAL_FASSUNG } from "@/lib/freigabe/fassungen";
import { baueFreigabeAnfrageMail } from "@/lib/mail/sponsormail";
import type { Mail } from "@/lib/mail/versand";
import { istTokenForm, neuesToken } from "@/lib/sicherheit/pruefwerte";
import { adresseInForm } from "./adressen";
import { huelle, kennung, vorpruefung, type Ablehnung, type Ergebnis, type Grundlage } from "./vereine";
import { betreiberSitzungPruefwert, sponsorLinkPruefwert, type BetriebsAbhaengigkeiten } from "./zugang";

// Freigabe durch den Sponsor im Betreiberbereich (Plan 4a, Abschnitt 5): anfragen, widerrufen,
// Name entfernen, Auskunft. Sperre und Herkunft prüft diese Datei, Sitzung, zweiten Faktor und
// Protokoll die Hülle. Name und Mail der Person beim Sponsor kommen nie in ein Log.

export type AnfrageZustand = "offen" | "verbraucht" | "widerrufen" | "abgelaufen";

/** Anfragen und Freigaben einer Aktion, ohne Personendaten. */
export interface FreigabenDerAktion {
  anfragen: { id: string; erstellt_am: string; gueltig_bis: string; zustand: AnfrageZustand }[];
  freigaben: { id: string; anfrage_id: string; zeitpunkt: string; passt: boolean; name_vorhanden: boolean }[];
}

/** Auskunft an die Person beim Sponsor, nur zu einer Anfrage und ihrer Freigabe. */
export interface FreigabeAuskunft {
  aktion: string;
  sponsor: string;
  anfrage: {
    name: string | null;
    mail: string | null;
    erstellt_am: string;
    gueltig_bis: string;
    verbraucht_am: string | null;
    widerrufen_am: string | null;
    daten_entfernt_am: string | null;
  };
  freigabe: {
    name: string | null;
    name_entfernt_am: string | null;
    zeitpunkt: string;
    stand_pruefwert: string;
    fassung_seite: number;
    fassung_material: number;
    datenschutzhinweis_version: number;
  } | null;
}

interface AnfrageMailDaten {
  anfrage_id: string;
  email: string;
  name: string;
  aktion: string;
  sponsor: string;
  gueltig_bis: string;
  hinweis_version: number;
  hinweis_text: string;
}

/** Name der Person beim Sponsor: 1 bis 200 Zeichen, ohne Steuer- und Formatzeichen. */
export function personenname(wert: unknown): string | null {
  if (typeof wert !== "string") return null;
  const t = wert.normalize("NFC").trim();
  return t.length >= 1 && [...t].length <= 200 && !/[\p{Cc}\p{Cf}]/u.test(t) ? t : null;
}

function freigabeZusatz(code: string): Ablehnung | null {
  return code === "HTF23" ? "nicht_gefunden" : null;
}

/** Anfragen und Freigaben einer Aktion, oder null ohne gültige Sitzung. */
export async function freigabenLesen(
  d: BetriebsAbhaengigkeiten,
  token: string | undefined,
  aktionId: unknown,
): Promise<FreigabenDerAktion | null> {
  const id = kennung(aktionId);
  if (istGesperrt(d.umgebung) || !istTokenForm(token) || !id) return null;
  const pw = betreiberSitzungPruefwert(d.betreiberSchluessel, token);
  return imBetreiberzugang(d.sql, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_freigaben(${pw}, ${d.adressen}, ${id},
        ${AKTIONSSEITE_FASSUNG}, ${MATERIAL_FASSUNG}) as x`;
    return (x as FreigabenDerAktion | null) ?? null;
  });
}

/**
 * Freigabe anfragen: legt die Anfrage an, widerruft offene ältere und liefert die Mail mit dem
 * Link. Gespeichert wird nur der Prüfwert des Tokens.
 */
export async function freigabeAnfragen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { aktionId: unknown; name: unknown; email: unknown },
): Promise<Ergebnis<{ mail: Mail }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.aktionId);
  if (!id) return { art: "nicht_gefunden" };
  const name = personenname(e.name);
  const email = typeof e.email === "string" ? e.email.normalize("NFC").trim() : "";
  if (!name || !adresseInForm(email)) return { art: "eingabe_fehler" };
  const linkToken = neuesToken();
  const r = await huelle(d, async (tx) => {
    const [{ x }] = await tx`
      select intern.betreiber_freigabe_anfragen(${pw}, ${d.adressen}, ${id}, ${name}, ${email},
        ${sponsorLinkPruefwert(d.betreiberSchluessel, linkToken)}) as x`;
    return x as AnfrageMailDaten | null;
  });
  if ("ablehnung" in r) return { art: r.ablehnung! };
  if (!r.wert) return { art: "ungueltig" };
  const m = r.wert;
  return {
    art: "erledigt",
    mail: baueFreigabeAnfrageMail({
      an: m.email,
      name: m.name,
      aktion: m.aktion,
      sponsor: m.sponsor,
      basisUrl: d.basisUrl,
      token: linkToken,
      gueltigBis: new Date(m.gueltig_bis),
      datenschutzhinweis: { version: m.hinweis_version, text: m.hinweis_text },
    }),
  };
}

/** Offene Anfrage widerrufen. Name und Mail werden sofort entfernt. */
export async function freigabeWiderrufen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { anfrageId: unknown },
): Promise<Ergebnis<{ widerrufen: boolean }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.anfrageId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_freigabe_widerrufen(${pw}, ${d.adressen}, ${id}) as x`;
      return x as { widerrufen: boolean } | null;
    },
    freigabeZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", widerrufen: r.wert.widerrufen } : { art: "ungueltig" };
}

/** Eingetippten Namen einer Freigabe sofort entfernen. Die Freigabe bleibt als Nachweis. */
export async function freigabeNameEntfernen(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { freigabeId: unknown },
): Promise<Ergebnis<{ entfernt: boolean }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.freigabeId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_freigabe_name_entfernen(${pw}, ${d.adressen}, ${id}) as x`;
      return x as { entfernt: boolean } | null;
    },
    freigabeZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", entfernt: r.wert.entfernt } : { art: "ungueltig" };
}

/** Auskunft als Daten für die Datei. Nur über POST aufrufen. */
export async function freigabeAuskunft(
  d: BetriebsAbhaengigkeiten,
  e: Grundlage & { anfrageId: unknown },
): Promise<Ergebnis<{ auskunft: FreigabeAuskunft }>> {
  const pw = vorpruefung(d, e);
  if (typeof pw !== "string") return pw;
  const id = kennung(e.anfrageId);
  if (!id) return { art: "nicht_gefunden" };
  const r = await huelle(
    d,
    async (tx) => {
      const [{ x }] = await tx`select intern.betreiber_freigabe_auskunft(${pw}, ${d.adressen}, ${id}) as x`;
      return x as FreigabeAuskunft | null;
    },
    freigabeZusatz,
  );
  if ("ablehnung" in r) return { art: r.ablehnung! };
  return r.wert ? { art: "erledigt", auskunft: r.wert } : { art: "ungueltig" };
}
