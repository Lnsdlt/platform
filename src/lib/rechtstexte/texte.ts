// Impressum und Datenschutzerklärung (Plan Bauschritt 5, 5-E). Versioniert: Jede Änderung am
// Wortlaut ist eine neue Fassung mit neuem Stand, texte.test.ts erzwingt das über eine Prüfsumme
// je Fassung. Frühere Fassungen stehen in der Git-Historie. Platzhalter stehen als
// "[PLATZHALTER: …]" im Text und werden auf der Seite markiert. Den Wortlaut liefert der Anwalt.

export const PLATZHALTER = /\[PLATZHALTER: [^\]]+\]/g;

export type Abschnitt = { ueberschrift: string; absaetze: string[] };

export type Rechtstext = {
  titel: string;
  fassung: number;
  /** Datum der Fassung, JJJJ-MM-TT. */
  stand: string;
  /** true, bis der Anwalt den Wortlaut freigegeben hat. Dann ohne Platzhalter. */
  entwurf: boolean;
  abschnitte: Abschnitt[];
};

export const IMPRESSUM: Rechtstext = {
  titel: "Impressum",
  fassung: 1,
  stand: "2026-12-07",
  entwurf: true,
  abschnitte: [
    {
      ueberschrift: "Angaben nach § 5 DDG",
      absaetze: [
        "[PLATZHALTER: Name oder Firma mit Rechtsform]",
        "[PLATZHALTER: Anschrift mit Straße, Postleitzahl und Ort]",
        "Vertreten durch: [PLATZHALTER: vertretungsberechtigte Person]",
      ],
    },
    {
      ueberschrift: "Kontakt",
      absaetze: [
        "E-Mail: [PLATZHALTER: Adresse]",
        "Telefon oder ein anderer schneller Weg: [PLATZHALTER: Angabe]",
      ],
    },
    {
      ueberschrift: "Register und Steuern",
      absaetze: [
        "[PLATZHALTER: Registergericht und Registernummer, falls vorhanden]",
        "[PLATZHALTER: Umsatzsteuer-Identifikationsnummer, falls vorhanden]",
      ],
    },
    {
      ueberschrift: "Verantwortlich für den Inhalt",
      absaetze: ["[PLATZHALTER: Name und Anschrift nach § 18 Abs. 2 MStV, falls nötig]"],
    },
    {
      ueberschrift: "Streitbeilegung",
      absaetze: ["[PLATZHALTER: Hinweis zur Verbraucherstreitbeilegung, vom Anwalt]"],
    },
  ],
};

export const DATENSCHUTZERKLAERUNG: Rechtstext = {
  titel: "Datenschutzerklärung",
  fassung: 1,
  stand: "2026-12-07",
  entwurf: true,
  abschnitte: [
    {
      ueberschrift: "Verantwortlich",
      absaetze: [
        "[PLATZHALTER: Name und Anschrift wie im Impressum]",
        "Kontakt für Fragen zum Datenschutz: [PLATZHALTER: Adresse]",
        "[PLATZHALTER: Datenschutzbeauftragte Person, falls benannt]",
      ],
    },
    {
      ueberschrift: "Worum es geht",
      absaetze: [
        "Über Hometurf unterstützt ein Sponsor Sportvereine einer Region mit einer Aktion. Für jede bestätigte Teilnahme eines Fans bekommt der Verein einen festen Betrag. Der Sponsor erhält nur Zahlen und einen Abschlussbericht, nie Namen oder Adressen. Vereine sehen ebenfalls nur Zahlen.",
        "Daten von Fans gibt Hometurf an keine KI. KI nutzt Hometurf nur für Textvorschläge an Vereine.",
      ],
    },
    {
      ueberschrift: "Aufruf der Seiten",
      absaetze: [
        "[PLATZHALTER: Hosting, Protokolle beim Aufruf, Zweck, Rechtsgrundlage und Speicherdauer]",
        "Beim Mitmachen setzt Hometurf keine Cookies. Im Bereich für Vereine und im Betreiberbereich setzt Hometurf nach der Anmeldung ein Cookie für die Sitzung.",
      ],
    },
    {
      ueberschrift: "Dienstleister",
      absaetze: ["[PLATZHALTER: Auftragsverarbeiter mit Sitz, Zweck und Vertrag, etwa Hosting, Datenbank und Mailversand]"],
    },
    {
      ueberschrift: "Deine Rechte",
      absaetze: [
        "Du kannst Auskunft über deine gespeicherten Daten verlangen, auf der Seite „Auskunft“ (/auskunft). Mit dem Link aus deiner Mail meldest du dich von Werbung ab oder löschst deine Daten. Eine Einwilligung kannst du jederzeit für die Zukunft widerrufen.",
        "[PLATZHALTER: weitere Rechte nach Art. 15 bis 21 DSGVO und zuständige Aufsichtsbehörde für eine Beschwerde]",
      ],
    },
  ],
};

/** true, solange Impressum oder Datenschutzerklärung im Entwurf sind (Sperre beim Freischalten). */
export const RECHTSTEXTE_IM_ENTWURF = [IMPRESSUM, DATENSCHUTZERKLAERUNG].some((t) => t.entwurf);
