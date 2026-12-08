# Plan Designsystem C·c und Betreiberbereich BV5 (Blindspot-Pass, noch nicht freigegeben)

Ausgangslage: Die App ist heute fast ungestaltet (Next.js-Grundgerüst, Tailwind 4 ohne eigene Tokens, Arial). CLAUDE.md sagt noch „Ein Designsystem gibt es noch nicht. Bis der Inhaber eines freigibt, keine eigenen Gestaltungsentscheidungen im Code.“

| # | Was ist es | Warum würde es dich erwischen | Satz für den Auftrag |
|---|---|---|---|
| 1 | **Freigabe festhalten** | Solange CLAUDE.md „kein Designsystem“ sagt, darf jeder Agent keine Gestaltung bauen oder baut sie gegen die Regel. | „C·c und BV5 sind freigegeben; docs/design.md ist ab jetzt verbindlich, CLAUDE.md verweist darauf.“ |
| 2 | **Schriften selbst ausliefern** | Google Fonts zur Laufzeit überträgt IP-Adressen an Google (DSGVO-Abmahnfälle). Pliant und Reddit Sans (die Schriften von C·c) stehen unter der SIL Open Font License 1.1, geprüft an den Lizenzdateien der Fontsource-Pakete; die OFL erlaubt Mitliefern mit Lizenzhinweis. | „Schriften liegen im Repository und werden über next/font/local ausgeliefert, mit OFL-Lizenzdatei, kein Abruf bei Google.“ |
| 3 | **Satori braucht statische TTF** | Die Bilder für Vereine (Satori) können keine variablen woff2-Dateien lesen; Aushang und Bild sehen sonst anders aus als die Seite. | „Für Satori je Schnitt eine statische TTF, getrennt von den Web-Schriften.“ |
| 4 | **Dunkelmodus** | Das Grundgerüst schaltet bei dunklem System auf Schwarz um; C·c ist nur hell entworfen. Halbe Umsetzung sieht kaputt aus. | „Nur heller Modus; der Dunkelmodus des Grundgerüsts fliegt raus.“ |
| 5 | **Vereinsfarbe ist dynamisch** | Tailwind erzeugt keine Klassen für Farben aus der Datenbank. Jede Vereinsfarbe braucht eine Kontrastprüfung, sonst ist Text im Balken unlesbar. | „Vereinsfarbe als CSS-Variable je Seite, Schriftfarbe nach Kontrast berechnet, mit Test.“ |
| 6 | **Keine Bauteil-Bibliothek** | shadcn/Radix bringen viele Abhängigkeiten; CLAUDE.md verlangt Begründung. Native `<dialog>`, `<details>` und Formulare reichen für BV5. | „Bausteine selbst bauen, ohne neue UI-Abhängigkeiten; native HTML-Elemente vor JavaScript.“ |
| 7 | **Funktioniert ohne JavaScript** | Heute laufen alle Handlungen als Formulare mit Server Actions. Reiter, ⋯-Menü und Dialoge können das brechen, wenn man sie nur mit Client-JS baut. | „Jede Handlung bleibt ein Formular, das auch ohne JavaScript geht.“ |
| 8 | **Daten fehlen für BV5** | Der Entwurf braucht Dinge, die der Code noch nicht liefert (Eingang „Offen“ über alle Aktionen, Zeitpunkt des letzten Prüfeintrags, Stand der Vereine je Aktion). Das ist Backend-Arbeit, versteckt in einem „UI“-Auftrag. | „Datenergänzungen sind eigene kleine PRs mit Tests, vor der Seite, die sie braucht.“ |
| 9 | **Wortlaut ändert sich** | Der Entwurf schlägt neue Texte vor; Tests prüfen Texte. Text und Gestaltung im selben PR machen die Prüfung schwer. | „Textänderungen in einem eigenen PR, getrennt von Gestaltung.“ |
| 10 | **Barrierefreiheit** | Seit Juni 2025 gilt das Barrierefreiheitsstärkungsgesetz für bestimmte Dienste an Verbraucher. Ob die Fan-Seiten darunter fallen, ist eine Rechtsfrage für die Anwaltsprüfung in Bauschritt 5. Gute Zugänglichkeit lohnt sich ohnehin, und dieselben Bausteine werden überall verwendet. | „Bausteine erfüllen WCAG 2.2 AA (Kontrast, Fokus, Beschriftungen); zusätzlich gilt die eigene Vorgabe aus den Entwürfen: Klickziele mindestens 44 px. Geprüft mit Playwright und axe.“ |
| 11 | **Sichtprüfung** | Es gibt keine Bildvergleiche; ein Gestaltungsfehler fällt in keinem Test auf. | „Jeder Gestaltungs-PR enthält Bildschirmfotos Handy und Laptop, eine unabhängige Prüfung vergleicht sie mit BV5.“ |
| 12 | **Reihenfolge** | Wer alle Seiten auf einmal umbaut, bekommt einen riesigen PR, den niemand prüfen kann. | „Erst Tokens und Schriften, dann Rahmen und Navigation, dann Seite für Seite.“ |

## Verbesserter Auftrag (Entwurf, wird nach dem Interview angepasst)

Setze das freigegebene Designsystem C·c und den Betreiberbereich nach BV5 im Code um.
1. docs/design.md mit Tokens, Schriften, Bausteinen, Quellen und Lizenzhinweisen; CLAUDE.md verweist darauf.
2. Tokens als CSS-Variablen im Tailwind-Theme, Schriften über next/font/local, nur heller Modus.
3. Bausteine ohne neue Abhängigkeiten, WCAG 2.2 AA und 44-px-Ziele, alles bleibt ohne JavaScript bedienbar.
4. Datenergänzungen für BV5 je als eigener PR mit Tests.
5. Betreiberbereich Seite für Seite, je PR mit Fotos und unabhängiger Prüfung gegen BV5.
6. Textvorschläge des Entwurfs als eigener PR.
**Stopp:** Nach Schritt 1 zeige ich dir den Plan mit PR-Liste, bevor Code entsteht.
