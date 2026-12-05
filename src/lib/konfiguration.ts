// Ohne Importe: Die Skripte unter scripts/ laden diese Datei direkt mit Node.
/**
 * Fehler in der Einstellung der Anwendung (fehlende oder unzulässige Umgebungsvariable).
 * Die Meldung nennt nur den Namen der Variable, nie ihren Wert. Deshalb darf sie ins Log.
 */
export class KonfigurationsFehler extends Error {
  constructor(meldung: string) {
    super(meldung);
    this.name = "KonfigurationsFehler";
  }
}
