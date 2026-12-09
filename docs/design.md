# Designsystem C·c

Freigegeben vom Inhaber am 08.12.2026. Dieses Dokument ist verbindlich für jede Gestaltung im Code. Was hier nicht steht, wird nicht frei erfunden, sondern beim Inhaber erfragt.

## Geltung

- Tokens, Schriften und Bausteine gelten für die ganze App.
- Umgebaut nach den Entwürfen wird zuerst nur der Betreiberbereich (`/betrieb`) nach Entwurf **BV5**. Fan-, Vereins- und Sponsorseiten bleiben, wie sie sind, bis der Inhaber ihren Umbau beauftragt.
- Noch nicht Teil dieses Systems: Vereinsfarbe auf Fan-Seiten (mit Kontrastberechnung) und statische TTF-Schriften für Satori. Beides kommt mit dem Umbau der Fan- und Vereinsseiten.

## Quellen

- Leinwand „Hometurf: Designentwürfe“ (https://claude.ai/artifact/YZyoyYKbDEztL3yJpPjqt3), Boards „Betreiberbereich · BV5 · Handy und Notizen“, „… · Laptop“, „… · Zustände“ sowie „C·c Farbe im Balken“.
- `docs/design/bv5-referenz.css`: das Stylesheet der BV5-Boards, unverändert übernommen. Es ist Nachschlagewerk für Maße und Farben, kein Code der App.
- Die Notizen auf dem Board „BV5 · Handy und Notizen“ sind die fachliche Vorgabe für Wortlaut und Bauhinweise.

## Grundsätze

- Nur heller Modus. Es gibt keinen Dunkelmodus.
- Flach: keine Schatten, keine Verläufe, keine farbigen Kanten an Karten.
- Genau ein orangefarbener Hauptknopf je Ansicht, und nur dort, wo wirklich ein Schritt ansteht.
- Orange als Signal nur für Blockierendes und Fälliges, nie als Schmuck.
- Pliant nur für Seitentitel, die eine Schlüsselzahl einer Ansicht und die Wortmarke „Hometurf“ in der Leiste (wie im Board BV5). Alles andere in Reddit Sans.
- Waagerecht scrollbare Bereiche (Tabellen am Handy, Reiter, Filter) sind `relative`, sonst ragen absolut positionierte Texte für Bildschirmleser (`sr-only`) aus der Seite und machen sie am Handy breiter.
- Zeilenlisten mit Spalten (etwa der Posteingang) teilen ein Raster über alle Zeilen (`grid-cols-subgrid`), damit Chips und Knöpfe auf einer Linie stehen.

## Farben

Als CSS-Variablen in `src/app/globals.css`, im Tailwind-Theme als `--color-*`. In Klassen also `bg-grund`, `text-grau`, `border-linie`, `bg-orange` und so weiter.

| Token | Wert | Verwendung |
|---|---|---|
| `schwarz` | `#141414` | Text, dunkle Leiste, erledigte Marken |
| `orange` | `#FF4D1F` | Hauptknopf, Achtung-Chip, Achtung-Marke |
| `creme` | `#ECE6D8` | Flächen (Panel, neutraler Chip), Text auf Schwarz |
| `grund` | `#F6F3EC` | Seitengrund im Betriebsbereich (setzt dessen Rahmen; der `body` bleibt weiß, solange die Fan-Seiten nicht umgebaut sind) |
| `weiss` | `#FFFFFF` | Eingabefelder, Menüs, Erfolgs-Banner |
| `grau` | `#5C5A55` | Nebentext, Linien „später“ |
| `grau-hell` | `#A7A194` | Nebentext auf Schwarz |
| `linie` | `#DCD5C5` | Zeilenlinien |
| `linie-stark` | `#CFC8B8` | Linie unter Reitern, Menürand |
| `chip-rand` | `#D3CCBC` | Rand des neutralen Chips |
| `flaeche-dunkel` | `#2A2927` | Zähler und Chips auf Schwarz |
| `linie-dunkel` | `#3A3936` | Linie über der Handy-Leiste |
| `fehler` | `#B3261E` | Zerstörende Handlungen im Menü („Entfernen“) |

Geprüfte Kontraste (WCAG 2.2 AA verlangt 4,5:1 für Text): Grau auf Grund 6,2:1, Grau auf Creme 5,5:1, Grau-hell auf Schwarz 7,2:1, Schwarz auf Orange 5,6:1, Creme auf Schwarz 14,8:1, Fehler auf Weiß 6,5:1. Text auf Orange ist immer Schwarz.

## Schriften

| Schrift | Datei | Verwendung |
|---|---|---|
| Pliant (variabel, Breite 100–125 %, Stärke 100–900) | `src/app/schriften/pliant-latin.woff2` | Seitentitel (Großbuchstaben, Breite 125 %, Stärke 800) und Schlüsselzahl |
| Reddit Sans (variabel, Stärke 200–900) | `src/app/schriften/reddit-sans-latin.woff2` | alles andere |

- Ausgeliefert über `next/font/local` aus dem Repository. Kein Abruf bei Google oder anderen Diensten zur Laufzeit.
- Beide Schriften stehen unter der SIL Open Font License 1.1. Die Lizenztexte liegen neben den Dateien. Quelle: Fontsource-Pakete `@fontsource-variable/pliant` und `@fontsource-variable/reddit-sans` 5.3.1, Untermenge „latin“ (deckt Umlaute, ß und € ab).

## Größen

| Element | Laptop | Handy |
|---|---|---|
| Seitentitel (Pliant) | 30 px | höchstens 24 px, schrumpft mit der Breite |
| Schlüsselzahl (Pliant) | 44 px | höchstens 40 px |
| Fließtext | 15 px, Zeilenhöhe 1,45 | 15 px |
| Zwischenüberschrift | 16 px, Stärke 600 | 16 px |
| Nebentext | 13 px, Grau | 13 px |
| Tabellenkopf | 12 px, Stärke 600, Grau | – |
| Tabelleninhalt | 14 px, Ziffern gleich breit | – |
| Zahl in Kennzahlen | 17 px, Stärke 700 | 17 px |

Hilfsklassen in `globals.css`: `schrift-titel` (Pliant, Breite 125 %, Stärke 800, Großbuchstaben) und `schrift-zahl` (Pliant, Ziffern gleich breit, ohne Großschreibung). Auf schwarzem Grund bekommt der umgebende Block die Klasse `auf-dunkel`, dann ist der Fokusring creme.

Handy und Laptop: Unterhalb von `lg` (1024 px) gilt die Handy-Ansicht, ab `lg` die Laptop-Ansicht. Abstände im Raster von 4 px (Tailwind-Standard).

Hinweis zu `globals.css` und dem Wurzel-Layout: Beide zählen zur Fassung der Aktionsseite (`src/lib/freigabe/fassungen.ts`). Jede Änderung dort erhöht die Fassung und macht Freigaben im Entwurf ungültig. Gestaltung des Betriebsbereichs gehört deshalb in `src/app/_bausteine/` und die Seiten unter `src/app/betrieb/`, nicht in diese Dateien. Schriftdateien selbst zählen nicht zur Prüfsumme.

Radien: Knöpfe, Chips und Reiter voll gerundet; Panel und Banner 12 px; Dialog 18 px; Eingabefeld oben 6 px.

## Bausteine

Selbst gebaut, ohne UI-Bibliothek. Native HTML-Elemente vor JavaScript. Maße und Farben wie in `docs/design/bv5-referenz.css` (Klassen `v5-*`).

| Baustein | Vorbild | Hinweise |
|---|---|---|
| Hauptknopf | `v5-btn` | Orange mit schwarzer Marke, mindestens 44 px hoch |
| Nebenknopf | `v5-btn2` | Rand 1,5 px Schwarz |
| Symbolknopf | `v5-ib` | 44 × 44 px, immer mit `aria-label` |
| Chip | `v5-chip--n/--w/--ok` | neutral (Creme), Achtung (Orange mit „!“), erledigt (Rand mit „✓“) |
| Banner | `v5-banner--ok/--w` | Erfolg `role="status"`, Teilerfolg und Fehler `role="alert"`, Fokus auf das Banner |
| Panel | `v5-panel` | Creme-Fläche, 12 px Radius |
| Tabelle | `v5-tbl` | Sortierköpfe als Links mit `aria-sort` |
| Zeile am Handy | `v5-vz` | mindestens 64 px, ⋯-Menü rechts |
| ⋯-Menü | `v5-pop` | über `<details>`/`<summary>`, Einträge 44 px |
| Reiter | `v5-tabs` | eigene Seiten, Links mit `aria-current="page"`, kein `role="tab"` |
| Filter | `v5-seg` | Links mit Parametern in der URL |
| Brotkrume | `v5-crumb` | `<nav aria-label="Brotkrume">` mit Liste |
| Ablaufzeile | `v5-step`, am Handy `v5-seg5` | fünf Schritte, Zustand auch als Text für Bildschirmleser |
| Prüfliste | `v5-pl`, `v5-st` | Präfix „Erledigt:“ / „Fehlt:“ für Bildschirmleser |
| Bestätigung | `v5-dlg` | `<dialog>` mit `showModal()`, Fokus zuerst auf „Abbrechen“; ohne JavaScript bleibt das Formular mit Bestätigungsfeld |
| Navigation | `v5-top`, `v5-nav`, `v5-tabbar` | Laptop oben, Handy feste Leiste unten (`scroll-padding-bottom: 80px`) |

## Zugänglichkeit

- WCAG 2.2 AA: Kontrast, sichtbarer Fokus, Beschriftungen, Reihenfolge.
- Fokus: 3 px Ring in Schwarz, auf Schwarz in Creme, Abstand 2 px.
- Klickziele mindestens 44 px (eigene Vorgabe, strenger als AA). Namens- und Titellinks in Tabellen bekommen 13 px Polsterung oben und unten, ohne die Zeile zu verschieben.
- Jede Handlung funktioniert ohne JavaScript als Formular mit Server Action.

## Prüfung

- Jeder Gestaltungs-PR enthält Bildschirmfotos bei 390 px und 1440 px Breite und einen axe-Lauf ohne Verstöße (`npm run pruefen:design -- /betrieb …`).
- Voraussetzungen: App läuft lokal (`npm run dev` oder `npm run build && npm start`), `.env.local` mit `BETREIBER_ADRESSEN` und `MAIL_VERSAND=datei`, Betriebseinstellung angelegt (einmal `npm run verein:einladen`), Browser einmal installiert (`npx playwright install chromium`) oder ein vorhandenes Chrome über `CHROME_PFAD`.
- Eine unabhängige Prüfung vergleicht die Fotos mit den BV5-Boards.
