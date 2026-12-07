import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { istGesperrt } from "@/lib/anmeldung/sperre";
import { betriebsCookie } from "@/lib/betrieb/zugang";
import type { Mail } from "@/lib/mail/versand";
import { betriebsAbhaengigkeiten, type ServerBetriebsAbhaengigkeiten } from "@/lib/server/betrieb-abhaengigkeiten";
import { protokolliereFehler } from "@/lib/server/fehler";
import { wirksameUmgebung } from "@/lib/umgebung";

// Gemeinsamer Ablauf der Server Actions im Betreiberbereich (Plan 4a, Abschnitte 3 und 10):
// Sperre, Herkunft, Sitzung, dann refresh(). Herkunft prüft die Bibliothek, Sitzung und zweiten
// Faktor die Hülle in der Datenbank. Mails gehen vor der Antwort hinaus: Scheitert eine, sagt
// die Oberfläche das, und der Betreiber lädt mit dem Einzelknopf nach (Abschnitt 3). Token und
// Personendaten kommen nie in ein Log. Keine "use server"-Datei: Ihre Funktionen wären sonst
// selbst von außen aufrufbar.

export type Grundlage = { token: string | undefined; origin: string | null };

/** Antworten, die jede Handlung kennt, über die Ablehnungen der Bibliothek hinaus. */
export type Rahmenantwort = "erledigt" | "gesperrt" | "fehler" | "nicht_versandt";

async function grundlage(d: ServerBetriebsAbhaengigkeiten): Promise<Grundlage> {
  return {
    token: (await cookies()).get(betriebsCookie(d.umgebung, "sitzung").name)?.value,
    origin: (await headers()).get("origin"),
  };
}

export async function handlung<T, A extends string>(
  ort: string,
  arbeit: (d: ServerBetriebsAbhaengigkeiten, g: Grundlage) => Promise<({ art: "erledigt" } & T) | { art: A }>,
  mail?: (r: T) => Mail | Mail[],
  antwortNachErfolg?: (r: T) => A | undefined,
): Promise<A | Rahmenantwort> {
  if (istGesperrt(wirksameUmgebung(process.env))) return "gesperrt";
  let antwort: A | Rahmenantwort = "erledigt";
  try {
    const d = betriebsAbhaengigkeiten();
    if (!d) return "fehler";
    const r = await arbeit(d, await grundlage(d));
    if (r.art !== "erledigt") {
      // Nach einer fachlichen Ablehnung neu laden: Mehrere Schritte (etwa beim Hinzufügen per
      // Häkchen) können schon vorher etwas eingetragen haben. Nicht ohne Herkunft oder Sitzung.
      if (!["abgelehnt", "gesperrt", "ungueltig"].includes(r.art)) refresh();
      return r.art as A;
    }
    antwort = antwortNachErfolg?.(r as T) ?? antwort;
    const mails = mail ? [mail(r as T)].flat() : [];
    for (const m of mails) {
      try {
        await d.versand.senden(m);
      } catch (fehler) {
        protokolliereFehler(`${ort}_mail`, fehler);
        antwort = "nicht_versandt";
      }
    }
  } catch (fehler) {
    protokolliereFehler(ort, fehler);
    return "fehler";
  }
  refresh();
  return antwort;
}
