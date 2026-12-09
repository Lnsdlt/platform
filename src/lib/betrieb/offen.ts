import type { OffeneBenachrichtigung } from "./benachrichtigungen";
import { pruefEndeVon, pruefWarnung, type PruefWarnung, type StartAktion } from "./ueberblick";
import { auslosenWarnung } from "./verlosung";
import { fristenWarnung } from "@/lib/fristen/warnung";
import type { BetriebsStartseite } from "./zugang";

// Posteingang „Offen“ der Startseite (Entwurf BV5): je Punkt ein Grund und genau eine Handlung,
// nach Frist sortiert, die Systemwarnung zu den Fristen oben angeheftet. Leere Punkte entfallen.
// Reine Rechnung über Daten, die die Startseite schon lädt. Keine Personendaten.

/** Fälligkeit eines Punkts: seit wann, bis wann, seit über 10 Minuten, ohne Frist. */
export type Faelligkeit =
  | { art: "seit"; zeitpunkt: Date }
  | { art: "bis"; zeitpunkt: Date }
  | { art: "minuten" }
  | { art: "ohne" };

export type OffenerPunkt =
  | { art: "fristen"; letzterLauf: Date | null }
  | { art: "benachrichtigungen"; anzahl: number; zeilen: OffeneBenachrichtigung[]; faellig: Faelligkeit }
  | { art: "wartet_auf_person"; zeile: OffeneBenachrichtigung; faellig: Faelligkeit }
  | { art: "mails"; anzahl: number; faellig: Faelligkeit }
  | { art: "prueffrist"; aktion: StartAktion; warnung: PruefWarnung; faellig: Faelligkeit }
  | {
      art: "verlosung";
      aktion: BetriebsStartseite["verlosungen"][number];
      vorbei: boolean;
      faellig: Faelligkeit;
    }
  | { art: "auszahlung"; aktion: BetriebsStartseite["offeneAuszahlungen"][number]; faellig: Faelligkeit };

/**
 * Achtung-Farbe nur für Fälliges (docs/design.md, BV5): die Systemwarnung und jeder Punkt, dessen
 * Frist verstrichen ist („seit …“, „seit über 10 Min.“). Kommendes („bis …“) und „ohne Frist“
 * bleiben neutral, auch die Prüffrist in der Warnstufe „bald“.
 */
export function istDringend(p: OffenerPunkt): boolean {
  if (p.art === "fristen") return true;
  return p.faellig.art === "seit" || p.faellig.art === "minuten";
}

/**
 * Rang für die Sortierung nach Frist (BV5): Verstrichenes („seit …“, ältestes zuerst) vor
 * Kommendem („bis …“, nächstes zuerst), „ohne Frist“ zuletzt. Eine verstrichene Frist steht
 * deshalb als „seit“ da. Die offenen Bestätigungsmails haben kein eigenes Datum; „seit über
 * 10 Min.“ steht als jüngster verstrichener Punkt.
 */
function rang(f: Faelligkeit): [number, number] {
  if (f.art === "seit") return [0, f.zeitpunkt.getTime()];
  if (f.art === "minuten") return [0, Number.MAX_SAFE_INTEGER];
  if (f.art === "bis") return [1, f.zeitpunkt.getTime()];
  return [2, 0];
}

export function offenePunkte(e: {
  seite: Pick<BetriebsStartseite, "letzterFristenlauf" | "aktionen" | "verlosungen" | "offeneAuszahlungen">;
  benachrichtigungen: OffeneBenachrichtigung[];
  mailsOffen: number;
  jetzt: Date;
}): OffenerPunkt[] {
  const { seite, jetzt } = e;
  const punkte: Exclude<OffenerPunkt, { art: "fristen" }>[] = [];

  // Benachrichtigungen mit Ansprechperson gehen gesammelt mit einem Knopf hinaus; jede, die auf
  // eine Ansprechperson wartet, ist ein eigener Punkt mit dem Weg zum Verein.
  const versendbar = e.benachrichtigungen.filter((b) => !b.wartet_auf_person);
  if (versendbar.length > 0) {
    // Die Datenbank liefert sie nach faellig_seit sortiert, der erste ist der älteste.
    const aeltester = versendbar[0];
    punkte.push({
      art: "benachrichtigungen",
      anzahl: versendbar.length,
      zeilen: versendbar,
      faellig: { art: "seit", zeitpunkt: new Date(aeltester.faellig_seit) },
    });
  }
  for (const b of e.benachrichtigungen.filter((x) => x.wartet_auf_person)) {
    punkte.push({ art: "wartet_auf_person", zeile: b, faellig: { art: "seit", zeitpunkt: new Date(b.faellig_seit) } });
  }

  if (e.mailsOffen > 0) punkte.push({ art: "mails", anzahl: e.mailsOffen, faellig: { art: "minuten" } });

  for (const a of seite.aktionen) {
    const warnung = pruefWarnung(a, jetzt, seite.letzterFristenlauf);
    if (!warnung) continue;
    const ende = pruefEndeVon(a);
    punkte.push({ art: "prueffrist", aktion: a, warnung, faellig: { art: warnung === "bald" ? "bis" : "seit", zeitpunkt: ende } });
  }

  for (const v of seite.verlosungen) {
    const bis = v.ausgelost ? v.frist_bis : v.auslosen_bis;
    const vorbei = v.ausgelost ? bis !== null && jetzt.getTime() >= new Date(bis).getTime() : auslosenWarnung(v, jetzt) === "vorbei";
    punkte.push({
      art: "verlosung",
      aktion: v,
      vorbei,
      faellig: bis ? { art: vorbei ? "seit" : "bis", zeitpunkt: new Date(bis) } : { art: "ohne" },
    });
  }

  for (const a of seite.offeneAuszahlungen) punkte.push({ art: "auszahlung", aktion: a, faellig: { art: "ohne" } });

  punkte.sort((x, y) => {
    const [a1, a2] = rang(x.faellig);
    const [b1, b2] = rang(y.faellig);
    return a1 - b1 || a2 - b2;
  });
  const oben: OffenerPunkt[] = fristenWarnung(seite.letzterFristenlauf, jetzt)
    ? [{ art: "fristen", letzterLauf: seite.letzterFristenlauf }]
    : [];
  return [...oben, ...punkte];
}
