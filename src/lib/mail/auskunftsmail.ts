import { einzeilig, pruefeBasisUrl } from "./bestaetigungsmail";
import { STREICH_GRUND_TEXT, type StreichGrund } from "../betrieb/streichgruende";
import type { Mail } from "./versand";
import { ENTWURF_ZEILE } from "./entwurf";

// Auskunftsmail an die betroffene Person (Plan 4.8, P11). Ohne KI erstellt (Regel 3). Der Text
// ist ein ungeprüfter Entwurf, bis der Anwalt ihn freigibt.

/** Stand eines gezogenen Loses für die betroffene Person. */
const LOS_TEXT = {
  aktiv: "Gewinner",
  abgelaufen: "Gewinner, Frist für Gewinner abgelaufen",
  wartend: "Ersatzgewinner",
  verfallen: "verfallen",
  uebergeben: "Preis übergeben",
} as const;

export interface AuskunftEinwilligung {
  aktion: string | null;
  text: string;
  fassung: number;
  ereignis: string;
  zeitpunkt: string;
  alter_bestaetigt: boolean | null;
}

export interface AuskunftDaten {
  /** Ob für diese Auskunft ein Löschlink angelegt wurde. */
  loeschen: boolean;
  fans: {
    /** Nummer des Abmeldelinks dieses Fans (ab 1), null ohne Link. */
    nr: number | null;
    verein: string;
    vorname: string;
    nachname: string;
    email: string;
    erstellt_am: string;
    teilnahmen: {
      aktion: string;
      angemeldet_am: string;
      bestaetigt_am: string | null;
      pruef_domain: string | null;
      pruef_wegwerf: boolean | null;
      pruef_ip: boolean;
      /** Streichungen dieser Teilnahme vor der Abrechnung (Plan 4b, Abschnitt 11). */
      streichungen: { art: "gestrichen" | "aufgehoben" | "behalten"; grund: StreichGrund | null; zeitpunkt: string }[];
      /** Gezogenes Los dieser Teilnahme in der Verlosung (Plan 4b, Abschnitt 9), sonst null. */
      los: { rang: number; zustand: keyof typeof LOS_TEXT } | null;
    }[];
    einwilligungen: AuskunftEinwilligung[];
    offene_namen: { aktion: string; vorname: string; nachname: string; am: string }[];
  }[];
  anmeldungen: {
    verein: string;
    aktion: string;
    /** Nur, wenn bei dieser Anmeldung ein eigener Name gespeichert ist. */
    vorname: string | null;
    nachname: string | null;
    email: string;
    am: string;
    einwilligungen: AuskunftEinwilligung[];
  }[];
}

const FORMAT = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function zeit(wert: string): string {
  return `${FORMAT.format(new Date(wert))} Uhr`;
}

const TEXT: Record<string, string> = { datenschutz: "Datenschutz", werbung: "Werbung", verlosung: "Verlosung" };
const EREIGNIS: Record<string, string> = { erteilt: "erteilt", bestaetigt: "bestätigt", widerrufen: "widerrufen" };

function einwilligung(e: AuskunftEinwilligung): string {
  const teile = [
    `${TEXT[e.text] ?? einzeilig(e.text)}, Fassung ${e.fassung}: ${EREIGNIS[e.ereignis] ?? einzeilig(e.ereignis)} am ${zeit(e.zeitpunkt)}`,
    e.aktion ? `Aktion "${einzeilig(e.aktion)}"` : null,
    e.alter_bestaetigt ? "Mindestalter bestätigt" : null,
  ];
  return `  - ${teile.filter(Boolean).join(", ")}`;
}

function janein(wert: boolean | null): string {
  return wert === null ? "nicht gespeichert" : wert ? "ja" : "nein";
}

export interface AuskunftLinks {
  /** Tokens der Abmeldelinks in der Reihenfolge von nr. */
  abmelden: string[];
  loeschen: string;
}

export function baueAuskunftsmail(an: string, d: AuskunftDaten, basisUrl: string, links: AuskunftLinks): Mail {
  const basis = pruefeBasisUrl(basisUrl);
  const zeilen = [
    ENTWURF_ZEILE,
    "",
    "Hallo,",
    "",
    "du hast eine Auskunft über deine Daten angefordert. Hier steht alles, was Hometurf zu",
    "dieser E-Mail-Adresse gespeichert hat.",
  ];
  for (const f of d.fans) {
    zeilen.push(
      "",
      `Verein: ${einzeilig(f.verein)}`,
      `- Name: ${einzeilig(f.vorname)} ${einzeilig(f.nachname)}`,
      `- E-Mail-Adresse: ${einzeilig(f.email)}`,
      `- Gespeichert seit: ${zeit(f.erstellt_am)}`,
    );
    for (const t of f.teilnahmen) {
      const stand = t.bestaetigt_am ? `bestätigt am ${zeit(t.bestaetigt_am)}` : "nicht bestätigt";
      zeilen.push(`- Teilnahme an "${einzeilig(t.aktion)}": angemeldet am ${zeit(t.angemeldet_am)}, ${stand}`);
      zeilen.push(
        `  Prüfmerkmale: Domain ${t.pruef_domain ? einzeilig(t.pruef_domain) : "nicht gespeichert"}, ` +
          `Wegwerf-Adresse ${janein(t.pruef_wegwerf)}, grober Prüfwert der IP-Adresse ${t.pruef_ip ? "gespeichert" : "nicht gespeichert"}`,
      );
      for (const st of t.streichungen) {
        zeilen.push(
          st.art === "gestrichen"
            ? `  Gestrichen am ${zeit(st.zeitpunkt)}, Grund: ${st.grund ? STREICH_GRUND_TEXT[st.grund] : "nicht angegeben"}`
            : st.art === "behalten"
              ? `  Geprüft und weiter gezählt am ${zeit(st.zeitpunkt)}`
              : `  Streichung aufgehoben am ${zeit(st.zeitpunkt)}`,
        );
      }
      if (t.los) zeilen.push(`  Bei der Verlosung gezogen, Rang ${t.los.rang}: ${LOS_TEXT[t.los.zustand]}`);
    }
    if (f.einwilligungen.length > 0) {
      zeilen.push("- Einwilligungen:", ...f.einwilligungen.map(einwilligung));
    }
    const abmelden = f.nr ? links.abmelden[f.nr - 1] : undefined;
    if (abmelden) zeilen.push(`- Keine Mails mehr von ${einzeilig(f.verein)}: ${basis}/abmelden#${abmelden}`);
    for (const n of f.offene_namen) {
      zeilen.push(
        `- Noch nicht bestätigter Name aus einer erneuten Anmeldung bei "${einzeilig(n.aktion)}": ` +
          `${einzeilig(n.vorname)} ${einzeilig(n.nachname)}, am ${zeit(n.am)}`,
      );
    }
  }
  if (d.anmeldungen.length > 0) {
    zeilen.push("", "Noch nicht bestätigte Anmeldungen mit genau dieser Schreibweise der Adresse:");
    for (const a of d.anmeldungen) {
      zeilen.push(
        `- Verein ${einzeilig(a.verein)}, Aktion "${einzeilig(a.aktion)}": ` +
          (a.vorname && a.nachname ? `${einzeilig(a.vorname)} ${einzeilig(a.nachname)}, ` : "") +
          `${einzeilig(a.email)}, am ${zeit(a.am)}`,
      );
      if (a.einwilligungen.length > 0) zeilen.push(...a.einwilligungen.map(einwilligung));
    }
  }
  zeilen.push(
    "",
    "Die Daten dienen der Teilnahme an der Aktion für deinen Verein. Sponsoren und Vereine",
    "bekommen keine Namen und Adressen, nur Zahlen.",
    ...(d.loeschen ? [`Deine Daten bei allen Vereinen löschen: ${basis}/loeschen#${links.loeschen}`] : []),
    "",
    "Wenn du diese Auskunft nicht angefordert hast, musst du nichts tun.",
  );
  return {
    an,
    absenderName: "Hometurf",
    betreff: "Auskunft über deine Daten",
    text: zeilen.join("\n"),
  };
}
