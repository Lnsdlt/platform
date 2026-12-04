# Hometurf Plattform

Sponsoring-Plattform für kleine Sportvereine, erste Ausbaustufe. Ein Sponsor bucht eine fertige Aktion über viele Vereine einer Region. Fans machen für ihren Verein mit und geben dabei eine Einwilligung. Der Sponsor erhält Zahlen und einen Abschlussbericht, keine Kontakte.

Regeln für Next.js stehen in @AGENTS.md und gelten zusätzlich.

## Regeln ohne Ausnahme

1. Keine Geheimnisse im Repository. Schlüssel liegen nur in GitHub Secrets und in Vercel. `.env.example` enthält nur Namen und unkritische Beispielwerte.
2. Keine echten Personendaten in Tests, Logs, Fehlermeldungen, Issues oder Pull Requests. Tests nutzen erfundene Daten.
3. Keine Fan-Daten in KI-Aufrufen. KI wird im Produkt nur für Textvorschläge an Vereine genutzt.
4. Jede Tabelle mit Personen- oder Mandantenbezug hat Row Level Security. Eine Tabelle ohne RLS-Regel und ohne Test dafür wird nicht zusammengeführt.
5. Personendaten liegen nur bei Diensten in der EU mit Auftragsverarbeitungsvertrag.
6. Einwilligungstexte sind versioniert und unveränderlich. Eine Änderung ist immer eine neue Version.
7. Der Sponsor bekommt keine Kontaktdaten und keinen Kontaktexport. Vereine sehen in Stufe 1 nur Zahlen.
8. Agenten arbeiten nur gegen lokal und Test, nie gegen Produktion.
9. Zusammenführen und Freigeben für Produktion macht nur der Inhaber des Repositorys.

## Arbeitsweise

- Kleine Pull Requests, ein Thema je Pull Request, Beschreibung auf Deutsch.
- Tests zuerst für Einwilligung, Double-Opt-in, Widerruf, Löschen, Export und Mandantentrennung.
- Vor jedem Pull Request lokal: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- Neue Abhängigkeiten nur mit Begründung im Pull Request. Fremde Pakete mit Skripten vor der Übernahme durchsehen.
- Bei Unklarheit im Plan nachfragen statt annehmen. Nichts bauen, was im Bauplan geparkt ist.

## Technik

- Next.js mit App Router und TypeScript, Code unter `src/`, Importe über `@/`.
- Tailwind CSS. Das Designsystem folgt in Schritt 3b, bis dahin keine Gestaltungsentscheidungen im Code.
- Tests mit Vitest, Dateien `*.test.ts` neben dem Code.
- Hosting auf Vercel, Region `fra1` in `vercel.json`. Nicht ändern.
- Umgebungen: lokal, test, produktion. Siehe `docs/umgebungen.md`.
- Geplant, noch nicht eingerichtet: Supabase (Frankfurt), Brevo, Satori, Claude über AWS Bedrock mit EU-Profil, Plausible.

## Fachbegriffe im Code

Deutsch und einheitlich: Sponsor, Verein, Aktion, AktionJeVerein, Mechanik, Teilnahme, Fan, Einwilligungstext, Einwilligung, Beitrag, Vorlage, Leistung. Mechaniken sind austauschbare Bausteine mit fester Schnittstelle, die erste ist "Vereinsziel".

## Bauschritte

1 Grundgerüst · 2 Datenmodell, Anmeldung, Mandantentrennung · 3 Mechanik Vereinsziel · 3b Designgrundlage · 4 Aktionsseite und Double-Opt-in · 5 Widerruf, Löschen, Export · 6 Vereinsmaterial · 7 Textvorschläge mit KI · 8 Sponsor-Auswertung und Web-Analyse · 9 Abnahme und Start.
