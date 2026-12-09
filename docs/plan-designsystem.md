# Plan Designsystem C·c und Betreiberbereich BV5

Freigegeben vom Inhaber am 08.12.2026. Verbindlich für die Gestaltung ist `docs/design.md`.

## Entscheidungen aus dem Interview

1. Umfang: Tokens, Schriften und Bausteine gelten app-weit. Umgebaut wird nur der Betreiberbereich nach BV5. Vereinsfarbe und Satori-Schriften kommen später mit den Fan- und Vereinsseiten.
2. Der Prüfvermerk „Geprüft, bleibt“ (Art „behalten“ im Streichungsprotokoll) gehört in diesen Plan, als eigener PR mit Tests und Einzelprüfung.
3. Alle Wortvorschläge aus den BV5-Notizen werden übernommen, gebündelt in einem Text-PR.
4. Playwright und axe-core kommen nur als devDependencies dazu.
5. Nach Rahmen und Startseite (PR 8) wird angehalten; der Inhaber prüft auf Handy und Laptop, erst dann geht es weiter.

Ohne Rückfrage entschieden: nur heller Modus, keine UI-Bibliothek, Schriften aus dem Repository, jede Handlung bleibt ohne JavaScript bedienbar, Datenergänzungen als eigene PRs vor der Seite, die sie braucht.

## Pull Requests

1. Freigabe festhalten: `docs/design.md`, Verweis in CLAUDE.md
2. Grundlagen: Tokens, Schriften über `next/font/local`, Dunkelmodus raus
3. Prüfwerkzeug: playwright und @axe-core/playwright (devDependencies), Fotos 390/1440 px und axe-Lauf
4. Bausteine
5. Texte nach den BV5-Notizen
6. Daten für die Startseite „Offen“
7. Rahmen: Leiste, Navigation mit Zähler, Kontomenü, Fußzeile, Seite Betriebseinstellungen
8. Startseite „Offen“ — **Halt zur Sichtprüfung**
9. Daten für die Aktionsliste („Nächster Schritt“)
10. Aktionsliste und Sponsoren
11. ~~Prüfvermerk „Geprüft, bleibt“~~ entfallen: war schon im Code und in `streichen.test.ts` getestet
12. Aktionsdetail Teil 1: Kopf, Ablaufzeile, Nächster Schritt, Prüfliste, Freigabe, Reiter
13. Aktionsdetail Teil 2: Vereinstabelle, Filter, Handy-Zeilen mit Menü
14. Bestätigungsdialoge und Ergebnis-Banner (Einzelprüfung)
15. Prüfansicht (Einzelprüfung)
16. Reiterseiten Bericht, Auszahlung, Verlosung, Abrechnung
17. Vereine, Protokoll, Anmeldeseiten des Betreibers
18. Abnahme: Abgleich aller Betreiberseiten mit BV5, axe über alle Seiten

Prüfungen: einzeln bei 11, 14, 15; sonst gebündelt 1–3, 4–5, 6–8, 9–10, 12–13, 16–17.

## Abnahme (PR 18)

Stand 08.12.2026, lokal mit erfundenen Beispieldaten (`npm run betrieb:beispiel`).

- `npm run pruefen:design` über alle 20 Betreiberseiten:
  - Start, Aktionsliste, Sponsoren, Neue Aktion
  - Aktionsdetail als Entwurf, laufend (zwei Aktionen) und abgerechnet
  - Einstellungen der Aktion, Prüfansicht, Bericht vor und nach dem Einfrieren, Auszahlung, Verlosung
  - Vereinsliste, Vereinsseite, Protokoll, Betriebseinstellungen, Anmelden, Code
- axe (WCAG 2.2 AA) bei voller Seitenhöhe: keine Verstöße.
- Unabhängige Prüfungen: alle Bündel und Einzelprüfungen erledigt, Befunde eingearbeitet. Kein Befund der Stufe „muss“ in 14–17.
- Keine Seite ist bei 390 px breiter als der Bildschirm.
- Mit BV5 abgeglichen: Start, Aktionsliste, Aktionsdetail und Prüfansicht. Für Vereine, Protokoll, Anmeldung, Bericht, Auszahlung und Verlosung gibt es kein eigenes Board. Diese Seiten folgen `docs/design.md`.

Nicht im Foto geprüft:
- Die Code-Seite leitet mit gültiger Sitzung weiter. Gesehen wurde sie nur beim Login des Prüfskripts.
- Eine Verlosung mit gezogenen Losen gibt es in den Beispieldaten nicht.

### Offene Entscheidungen für den Inhaber

1. Die Wortmarke „HOMETURF“ steht in Pliant, als Ausnahme von der Schriftregel.
2. Ohne JavaScript bleibt der gestreamte Inhalt verborgen. Das war schon vor diesem Plan so (cacheComponents). Die Handlungen selbst funktionieren ohne JS.
3. „Korrekturen: keine“ im Aktionskopf fehlt, weil die Daten dafür fehlen.
4. In der Prüfansicht ist der Zeitpunkt des letzten Eintrags nicht gebaut.
5. Der Zähler in der Navigation kostet je Seite zusätzliche Abfragen.
6. Den Text „nicht versandt“ mit dem Hinweis „Erneut einladen im Menü“ muss der Inhaber noch bestätigen.
7. Im Protokoll steht unter „Betroffen“ nur die Kennung, kein aufgelöster Name.
8. „Impressum · Datenschutz“ aus dem Wurzel-Layout steht ungestaltet unter dem Betreiberbereich. Das Wurzel-Layout zählt zur Fassung der Aktionsseite.
