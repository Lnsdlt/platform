// Ablaufzeile einer Aktion (Entwurf BV5): Entwurf → Freigabe → Freischalten → läuft → Abrechnung.
// Nur aus vorhandenen Daten: Zahl der Vereine, Freigabe-Zustand und -Zeitpunkt, Beginn und Ende,
// einfrieren_ab und Zeitpunkt der Abrechnung. Kein Anlage- oder Freischaltdatum. Die Unterzeilen
// sind Text; das Format der Daten übergibt die Seite.

export type SchrittName = "Entwurf" | "Freigabe" | "Freischalten" | "läuft" | "Abrechnung";
export type SchrittZustand = "erledigt" | "jetzt" | "später";

export interface Schritt {
  name: SchrittName;
  zustand: SchrittZustand;
  unterzeile: string;
}

export interface AblaufDaten {
  status: "entwurf" | "freigeschaltet";
  vereine: number;
  /** Freigabe zum aktuellen Stand, offene Anfrage, nur ältere Freigaben, nichts. */
  freigabe: "freigegeben" | "angefragt" | "veraltet" | "keine" | "regeln";
  /** Zeitpunkt der passenden Freigabe, falls es eine gibt. */
  freigabeAm: Date | null;
  beginn: Date;
  ende: Date;
  /** Null nur im kurzen Entwurf; nach der Freischaltung immer gesetzt. */
  einfrierenAb: Date | null;
  abgerechnetAm: Date | null;
}

export function ablauf(d: AblaufDaten, jetzt: Date, datum: (d: Date) => string): Schritt[] {
  const t = jetzt.getTime();
  const vereine = d.vereine === 1 ? "1 Verein" : `${d.vereine} Vereine`;
  const entwurf: Schritt = { name: "Entwurf", zustand: "erledigt", unterzeile: vereine };

  if (d.status === "entwurf") {
    const frei = d.freigabe === "freigegeben";
    const freigabeText =
      d.freigabe === "freigegeben"
        ? d.freigabeAm
          ? datum(d.freigabeAm)
          : "erteilt"
        : d.freigabe === "angefragt"
          ? "angefragt, wartet"
          : d.freigabe === "veraltet"
            ? "veraltet"
            : d.freigabe === "regeln"
              ? "erst nach den Regeln"
              : "noch nicht angefragt";
    return [
      entwurf,
      { name: "Freigabe", zustand: frei ? "erledigt" : "jetzt", unterzeile: freigabeText },
      { name: "Freischalten", zustand: frei ? "jetzt" : "später", unterzeile: frei ? "möglich" : "" },
      { name: "läuft", zustand: "später", unterzeile: `ab ${datum(d.beginn)}` },
      { name: "Abrechnung", zustand: "später", unterzeile: "" },
    ];
  }

  const freigabe: Schritt = { name: "Freigabe", zustand: "erledigt", unterzeile: d.freigabeAm ? datum(d.freigabeAm) : "erteilt" };
  const freischalten: Schritt = { name: "Freischalten", zustand: "erledigt", unterzeile: "" };
  const begonnen = t >= d.beginn.getTime();
  const beendet = t >= d.ende.getTime();
  const laeuft: Schritt = {
    name: "läuft",
    zustand: beendet ? "erledigt" : begonnen ? "jetzt" : "später",
    unterzeile: begonnen ? `bis ${datum(d.ende)}` : `ab ${datum(d.beginn)}`,
  };
  let abrechnung: Schritt;
  if (d.abgerechnetAm) abrechnung = { name: "Abrechnung", zustand: "erledigt", unterzeile: `eingefroren ${datum(d.abgerechnetAm)}` };
  else if (!d.einfrierenAb) abrechnung = { name: "Abrechnung", zustand: "später", unterzeile: "" };
  else if (!beendet) abrechnung = { name: "Abrechnung", zustand: "später", unterzeile: `ab ${datum(d.einfrierenAb)}` };
  else if (t >= d.einfrierenAb.getTime())
    abrechnung = { name: "Abrechnung", zustand: "jetzt", unterzeile: `möglich seit ${datum(d.einfrierenAb)}` };
  else abrechnung = { name: "Abrechnung", zustand: "jetzt", unterzeile: `ab ${datum(d.einfrierenAb)}` };
  return [entwurf, freigabe, freischalten, laeuft, abrechnung];
}

/** Nummer des aktuellen Schritts (1 bis 5) für „Schritt n von 5“ am Handy; alle erledigt: 5. */
export function aktuellerSchritt(schritte: Schritt[]): { nummer: number; erledigt: boolean } {
  const i = schritte.findIndex((s) => s.zustand === "jetzt");
  if (i >= 0) return { nummer: i + 1, erledigt: false };
  const offen = schritte.findIndex((s) => s.zustand === "später");
  if (offen > 0) return { nummer: offen, erledigt: true };
  return { nummer: schritte.length, erledigt: true };
}
