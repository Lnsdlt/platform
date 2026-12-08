# Hometurf Plattform

Zielbild: ein Werkzeug, mit dem kleine Sportvereine digitales Sponsoring anbieten können. Gebaut wird nur Stufe 1, die gebündelte Startaktion: Ein regionaler Sponsor bezahlt eine Aktion über rund 30 Vereine einer Region. Jeder Verein bekommt einen festen Geldbetrag je bestätigter Teilnahme, bis zu einer Obergrenze. Fans machen für ihren Verein mit und können dabei eine Einwilligung geben. Der Sponsor erhält Zahlen und einen Abschlussbericht, keine Kontakte.

Maßgeblich ist die Produktdefinition (https://claude.ai/artifact/DVM7quuL2MXZJRi24j32Aa). Wo sie dem älteren Bauplan widerspricht, gilt die Definition. Stufe 2 (Vereine verschicken eigene Kampagnen) wird nicht gebaut, bevor der Inhaber es ausdrücklich beauftragt.

Regeln für Next.js stehen in @AGENTS.md und gelten zusätzlich.

## Regeln ohne Ausnahme

1. Keine Geheimnisse im Repository. Schlüssel liegen nur in GitHub Secrets und in Vercel. `.env.example` enthält nur Namen und unkritische Beispielwerte.
2. Keine echten Personendaten in Tests, Logs, Fehlermeldungen, Issues oder Pull Requests. Tests nutzen erfundene Daten.
3. Keine Fan-Daten in KI-Aufrufen. KI wird im Produkt nur für Textvorschläge an Vereine genutzt.
4. Jede Tabelle mit Personen- oder Mandantenbezug hat Row Level Security. Eine Tabelle ohne RLS-Regel und ohne Test dafür wird nicht zusammengeführt.
5. Personendaten liegen nur bei Diensten in der EU mit Auftragsverarbeitungsvertrag.
6. Einwilligungstexte sind versioniert und unveränderlich. Eine Änderung ist immer eine neue Version.
7. Kein Sponsor bekommt Kontaktdaten oder einen Kontaktexport. Vereine sehen in Stufe 1 nur Zahlen. Bestehende Mitgliederlisten der Vereine werden nicht importiert, jeder Kontakt meldet sich selbst an und bestätigt per Mail.
8. Agenten arbeiten nur gegen lokal und Test, nie gegen Produktion.
9. Zusammenführen und Freigeben für Produktion macht nur der Inhaber des Repositorys.

## Regeln zum Geld

10. Der Geldzähler wird immer aus den Teilnahme-Datensätzen berechnet und nie als eigenes Feld hochgezählt.
11. Ein Bestätigungslink zählt auch bei mehrfachem Klick genau einmal.
12. Die Auszahlungsgrundlage wird am Stichtag eingefroren. Korrekturen sind neue Einträge mit Grund, bestehende Einträge werden nicht verändert.
13. Bankverbindungen werden in Stufe 1 nicht in der Plattform gespeichert. Hometurf sammelt sie außerhalb und zahlt von Hand anhand der Auszahlungsliste aus. Kein Feld, keine Tabelle, kein Formular dafür.
14. Geldbeträge werden in ganzen Cent als Ganzzahl gespeichert und gerechnet.
15. Die Prüfung auf doppelte Teilnahme läuft je Aktion über einen Prüfwert der Adresse. Kein Verein erhält dabei Einblick in Daten eines anderen.

## Arbeitsweise

- Kleine Pull Requests, ein Thema je Pull Request, Beschreibung auf Deutsch.
- Gebaut wird der Grundstein des Endprodukts, kein Wegwerf-Prototyp, aber auch kein goldener Wasserhahn: die einfachste Lösung, die die Regeln erfüllt und später erweiterbar bleibt. Aufwendige Absicherungen gegen seltene Fälle nur, wo es um Geld, Zählung oder Personendaten geht. Unabhängige Prüfungen melden auch Überaufwand und schlagen Vereinfachungen vor, nicht nur Ergänzungen.
- Tests zuerst für Einwilligung, Double-Opt-in, Widerruf, Löschen, Auskunft an die betroffene Person, Zählung und Mandantentrennung.
- Vor jedem Pull Request lokal: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- Neue Abhängigkeiten nur mit Begründung im Pull Request. Fremde Pakete mit Skripten vor der Übernahme durchsehen.
- Bei Unklarheit nachfragen statt annehmen. Nichts bauen, was in der Produktdefinition unter Stufe 2 oder "bewusst nie" steht.
- Offene Produktwerte sind Einstellungen je Aktion und nie fest im Code: Betrag je Teilnahme, Obergrenze je Verein, Zeitraum, Pflicht oder Kür der Werbe-Einwilligung, Altersabfrage, Löschfristen, Verlosung unter den Teilnehmern an oder aus.
- Sparsam mit Rechenaufwand: Unabhängige Prüfungen laufen bei Geld, Zählung, Personendaten (Einwilligung, Widerruf, Löschen, Auskunft), Berechtigungen und Mandantentrennung bei jedem Pull Request, sonst gebündelt je zwei bis drei Pull Requests. Fleißarbeit (Fotos, Messen, Textabgleich, Suchen) übernehmen kleinere Modelle. Agenten bekommen enge Aufträge mit den nötigen Dateien statt der ganzen Vorgeschichte.
- Geld hängt an jeder Teilnahme. Gezählt wird nur eine bestätigte Teilnahme im Zeitraum, je E-Mail-Adresse und Aktion einmal. Schutz gegen erfundene Teilnahmen gehört zu jedem Schritt, der zählt oder auszahlt.

## Technik

- Next.js mit App Router und TypeScript, Code unter `src/`, Importe über `@/`.
- Tailwind CSS. Das Designsystem C·c ist freigegeben und in `docs/design.md` verbindlich beschrieben. Gestaltet wird nur danach; was dort fehlt, wird beim Inhaber erfragt, nicht erfunden.
- Tests mit Vitest, Dateien `*.test.ts` neben dem Code.
- Hosting auf Vercel, Region `fra1` in `vercel.json`, nicht ändern. Zeitpläne (`crons`) nur mit Freigabe des Inhabers.
- Umgebungen: lokal, test, produktion. Siehe `docs/umgebungen.md`.
- Geplant, noch nicht eingerichtet: Supabase (Frankfurt), Brevo, Satori, Claude über AWS Bedrock mit EU-Profil, Plausible.

## Fachbegriffe im Code

Deutsch und einheitlich: Betreiber, Sponsor, Verein, Aktion, AktionJeVerein, Kampagnentyp, Teilnahme, Fan, Einwilligungstext, Einwilligung, Vorlage, Auszahlung, Verlosung. Kampagnentypen sind austauschbare Bausteine mit fester Schnittstelle. Der erste ist "Geld je Teilnahme": ein fester Betrag je bestätigter Teilnahme für den Verein, mit Obergrenze und ohne Schwelle.

## Bauschritte

1 Grundgerüst · 2 Durchstich Fan: Datenmodell mit Mandantentrennung, Aktionsseite speichert echt, Bestätigungs-Mail, Geldzähler, Abmelden und Löschen · 3 Durchstich Verein: Zusage, Wappen und Farbe, Materialpaket mit KI-Textvorschlägen und fester Vorlage als Rückfall · 4 Durchstich Betreiber und Sponsor: Aktion einmal anlegen und je Verein erzeugen, Überblick, Abschlussbericht, Auszahlungsliste, Verlosung auslosen (Hometurf benachrichtigt den Gewinner, der Sponsor bekommt keine Adresse) · 5 Abnahme: unabhängige Sicherheitsprüfung und Anwaltsfreigabe, erst danach echte Daten.
