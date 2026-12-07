import type { AnmeldeErgebnis, Feld } from "./anmelden";

/** Was das Formular erfährt. Nie die Mail, nie Links, nie, ob die Adresse schon bekannt ist. */
export type FormularAntwort =
  | { art: "angenommen" }
  | { art: "eingabe_fehler"; felder: Feld[] }
  | { art: "nicht_offen" }
  | { art: "gesperrt" }
  | { art: "zu_schnell" }
  | { art: "abgelaufen" }
  /** Unerwarteter Fehler. Ins Log kommt nur der Code (Regel 2). */
  | { art: "fehler" };

export function antwortFuerFormular(ergebnis: AnmeldeErgebnis): FormularAntwort {
  switch (ergebnis.art) {
    case "angenommen":
      return { art: "angenommen" };
    case "eingabe_fehler":
      return { art: "eingabe_fehler", felder: ergebnis.felder };
    default:
      return { art: ergebnis.art };
  }
}
