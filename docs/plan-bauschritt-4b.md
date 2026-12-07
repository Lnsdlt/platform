# Plan: Bauschritt 4b, Durchstich Betreiber und Sponsor: Laufzeit und Abschluss

Stand: 7. Dezember 2026. Fassung 1. Grundsatz wie in 4a: Grundstein des Endprodukts, die einfachste Lösung, die die Regeln erfüllt und erweiterbar bleibt; aufwendige Absicherungen nur bei Geld, Zählung und Personendaten. Entwurf zur Freigabe durch den Inhaber.

## Ziel

Produktdefinition, Abschnitte 3 und 4, Phasen 4 und 5 der Journey:
- Während der Laufzeit überwacht der Betreiber die Aktion und erinnert schwache Vereine von Hand. Der Sponsor sieht einen Zwischenstand über einen Link.
- Der Betreiber prüft auffällige Teilnahmen und streicht ungültige (G6).
- Am Stichtag wird die Auszahlungsgrundlage eingefroren (Regel 12). Korrekturen sind danach nur neue Einträge mit Grund.
- Der Betreiber bekommt eine Auszahlungsliste und zahlt von Hand aus (Regel 13, G7).
- Der Sponsor bekommt einen Abschlussbericht mit Zahlen je Verein (S6).
- Ist die Verlosung an, lost der Betreiber aus. Hometurf benachrichtigt den Gewinner, der Sponsor bekommt keine Adresse (Z7).

## Nicht in diesem Schritt

- **Einladung bestehender Kontakte zu einer weiteren Aktion (K4, P6 aus 4a):** eigener Plan, wenn eine zweite Aktion in einer Region ansteht (B1).
- **Belege:** keine Rechnung und keine Gutschrift aus der Plattform. Die Plattform liefert die eingefrorenen Zahlen, der Beleg entsteht in der Buchhaltung (Abschnitt 13).
- **Bankverbindungen und Zahlungen:** nichts davon in der Plattform (Regel 13). Der Vermerk „ausgezahlt am“ ist nur ein Datum.
- **PDF-Erzeugung:** Der Abschlussbericht ist eine druckbare Seite, kein neues Paket.
- **Erinnerungsmails an schwache Vereine:** weiter von Hand.
- **Diagramme und Gestaltung:** schlichtes, semantisches HTML wie bisher.
- **Neue Fassungen von Rechtstexten:** weiter nur per Pull Request (E4 aus 4a). Die Texte, die 4b braucht, stehen in Abschnitt 12.
- **Stufe 2 und „bewusst nie“:** kein Kontaktexport, kein Konto für Fans, keine Kampagnen der Vereine.

## Verweise

- E1 bis E10, H1 bis H8 und P1 bis P6 meinen Plan 4a, Abschnitt 14.
- B1 bis B10 sind die Entscheidungen des Inhabers aus dem Interview vom 7. Dezember 2026 (Abschnitt 15).
- **[H Nr.]** sind Vorschläge, die erst nach Bestätigung gelten.
- F, S, V, G, W, Z, K und R meinen die Checkliste der Produktdefinition.

Vor dem Code lese ich die passenden Teile der Next.js-Doku in `node_modules/next/dist/docs/` (AGENTS.md), vor allem Route Handler für die CSV-Datei.

## 1. Zeitlicher Ablauf einer Aktion

Die Reihenfolge ist fest. Die Plattform setzt sie durch, weil der nächtliche Lauf sonst Grundlagen löscht, bevor sie gebraucht werden.

| Phase | Beginnt | Was geht | Was nicht geht |
|---|---|---|---|
| Laufzeit | `beginn` | Teilnahmen, Zwischenstand, Streichen | Einfrieren, Auslosen |
| Nachfrist | `ende` | Bestätigungen zählen noch (Z2), Streichen | Einfrieren, Auslosen |
| Prüfung | `ende + nachfrist_stunden` | Streichen und Aufheben, Einfrieren | Auslosen |
| Abgerechnet | Einfrieren (Stichtag) | Korrekturen, Vermerk „ausgezahlt“, Auslosen, Bericht | Streichen |

- **Einfrieren von Hand (B3):** Knopf „Abrechnung einfrieren“ in der Aktion. Möglich ab `ende + nachfrist_stunden`, solange die Prüffrist läuft (`ende + pruef_frist_tage`). Genau einmal je Aktion.
- **Netz (B3):** Hat der Betreiber bis zum Ablauf der Prüffrist nicht eingefroren, friert der nächtliche Lauf die Aktion ein, im selben Lauf **vor** dem Teil `pruefung`. Art `automatisch`, ohne Betreiber.
- **Warnung:** Die Startseite warnt 7 Tage vor Ablauf der Prüffrist jeder nicht eingefrorenen Aktion **[H1]**.
- **Verlosung nach dem Einfrieren:** Ausgelost wird unter den endgültigen Teilnahmen. Die Startseite warnt, wenn bei Aktionen mit Verlosung die Löschfrist der Fans ohne Werbe-Einwilligung (`ende + loeschfrist_ohne_werbung_tage`) in weniger als 7 Tagen abläuft und noch nicht ausgelost ist. Danach wären diese Fans gelöscht und nicht mehr im Lostopf.
- **Prüfung beim Anlegen:** Ist die Verlosung an, muss `loeschfrist_ohne_werbung_tage` mindestens `pruef_frist_tage` sein. Sonst bleibt zwischen Einfrieren und Löschen keine Zeit zum Auslosen **[H2]**.
- Alle Zeitpunkte gelten in Europe/Berlin, wie Beginn und Ende.

## 2. Datenmodell und Rechte

Neue Tabellen. Alle haben RLS mit `enable` und `force`, Revoke für `public`, `anon`, `authenticated` und `service_role`, und sind nur über SECURITY-DEFINER-Hüllen `intern.betreiber_*` mit Protokoll erreichbar, wie in 4a (Regel 4). Alle mit „nur anfügen“ haben Trigger gegen Ändern, Löschen und Leeren (Regel 12).

| Tabelle | Inhalt | Nur anfügen |
|---|---|---|
| `teilnahme_streichung` | `teilnahme_id`, `art` (`gestrichen`/`aufgehoben`), `grund` (feste Liste), `betreiber_id`, `zeitpunkt` | ja |
| `abrechnung` | `aktion_id` (unique), `zeitpunkt`, `art` (`hand`/`automatisch`), `betreiber_id` (null bei automatisch) | ja |
| `abrechnung_verein` | `abrechnung_id`, `verein_id`, `teilnahmen`, `gestrichen`, `betrag_je_teilnahme_cent`, `obergrenze_cent`, `grundbetrag_cent`, `zurueckgezogen` | ja |
| `abrechnung_korrektur` | `abrechnung_id`, `verein_id`, `betrag_cent` (≠ 0, plus oder minus), `grund` (feste Liste), `notiz` (höchstens 200 Zeichen), `betreiber_id`, `zeitpunkt` | ja |
| `auszahlung_vermerk` | `abrechnung_id`, `verein_id`, `art` (`ausgezahlt`/`aufgehoben`), `datum`, `betreiber_id`, `zeitpunkt` | ja |
| `verlosung_ziehung` | `aktion_id` (unique), `zeitpunkt`, `lose` (Anzahl), `lostopf_pruefwert`, `betreiber_id` | ja |
| `verlosung_los` | `ziehung_id`, `rang` (1 bis Gewinner plus 3), `teilnahme_id`, `kurznummer` | ja |
| `verlosung_ereignis` | `los_id`, `art` (`benachrichtigt`/`verfallen`/`uebergeben`), `betreiber_id`, `zeitpunkt` | ja |
| `sponsor_stand_link` | `aktion_id`, `pruefwert`, `erstellt_am`, `widerrufen_am`, `betreiber_id` | nein, nur `widerrufen_am` wird gesetzt |

- **Keine Fan-Daten in der Abrechnung:** `abrechnung_verein` und `abrechnung_korrektur` enthalten nur Zahlen je Verein. Sie fallen unter keine Löschfrist der Fans und bleiben für die Aufbewahrung erhalten (Abschnitt 13).
- **Streichung je Teilnahme:** `teilnahme_streichung` verweist auf die Teilnahme, nicht auf den Fan. Damit geht Streichen auch, wenn der Fan seine Daten schon gelöscht hat (G4). Es gilt der jüngste Eintrag je Teilnahme. Die Frist `pruefung` löscht keine Streichungen. Einträge zu Teilnahmen, die die Frist `unbestaetigt` löscht, gibt es nicht, weil nur bestätigte Teilnahmen gestrichen werden können.
- **Gründe als feste Listen:** Streichung: `wegwerf`, `haeufung`, `muster`, `hinweis`. Korrektur: `nachzahlung`, `rueckforderung`, `fehler_abrechnung`, `sonstiges`. Die Notiz ist kurz und ohne Personendaten. Die Oberfläche sagt das dazu (Regel 2).
- **Neue Werte je Aktion (offene Produktwerte):** `verlosung_gewinner` (Anzahl, Testwert 1) und `frist_gewinner_tage` (Löschfrist für gezogene Lose, Testwert 90). Beide sind Pflicht, wenn die Verlosung an ist. `verlosung_gewinner` gehört zum freigegebenen Stand (H4 aus 4a), `frist_gewinner_tage` nicht, weil Löschfristen außerhalb des Stands liegen.
- **Neue Betriebseinstellungen [H3]:** `warnung_pruef_frist_tage` (7), `verlosung_antwort_tage` (14), `sponsor_link_tage_nach_stichtag` (90).
- **Rollen:** `betreiber_zugang` bekommt die neuen Hüllen, `fristen_zugang` den Teil `abrechnung` (Abschnitt 11), `sponsor_zugang` die Funktion für den Sponsor-Link. Die Rollentests aus 4a werden je Pull Request ergänzt.
- Das Protokoll des Betreibers bekommt neue Handlungen: `teilnahme_gestrichen`, `streichung_aufgehoben`, `abrechnung_eingefroren`, `korrektur_eingetragen`, `auszahlung_vermerkt`, `auszahlung_aufgehoben`, `ausgelost`, `los_verfallen`, `preis_uebergeben`, `sponsor_link_erzeugt`, `sponsor_link_widerrufen`.

## 3. Überblick während der Laufzeit (B9)

- **Aktion im Betreiberbereich:** Die Tabelle je Verein bekommt die Spalten letzte Teilnahme vor … Tagen, Teilnahmen der letzten 7 Tage, Obergrenze erreicht (ja/nein) und Zahl der Auffälligkeiten (Abschnitt 4). Sortieren per Link mit Parameter in der Adresse, ohne JavaScript.
- **Startseite:** je Aktion, die läuft oder noch nicht abgerechnet ist: Summe der Teilnahmen, Betrag bis jetzt und die nächste Frist (Ende, Nachfrist, Prüffrist oder Löschfrist für die Verlosung), dazu die Warnungen aus Abschnitt 1.
- Alle Zahlen kommen aus `intern.zaehlende_teilnahmen` (Regel 10). Kein eigenes Zählfeld.

## 4. Prüfen und Streichen (B4)

- **Prüfansicht je Aktion und Verein**, ohne Namen und ohne Adressen. Sie zeigt Gruppen aus den Merkmalen, die es schon gibt (`pruef_domain`, `pruef_wegwerf`, `pruef_ip_wert`, `angemeldet_am`, `bestaetigt_am`):
  - Teilnahmen mit Wegwerf-Domain,
  - Teilnahmen mit gleichem IP-Prüfwert innerhalb von 10 Minuten (ab 3),
  - Teilnahmen, deren Bestätigung weniger als 10 Sekunden nach der Anmeldung kam,
  - Domains mit auffällig großem Anteil an einem Verein (ab 30 % und mindestens 10 Teilnahmen), ausgenommen eine kurze Liste großer Anbieter.
  - Die Schwellen sind Konstanten im Code mit Test **[H4]**. Sie entscheiden nichts, sie zeigen nur an.
- **Einzelne Teilnahme:** Kurznummer (die ersten 6 Zeichen der Kennung), Domain, Uhrzeit von Anmeldung und Bestätigung. Nie Vorname, Nachname oder Adresse.
- **Streichen** je Teilnahme oder je Gruppe, immer mit Grund aus der Liste. **Aufheben** nur je Teilnahme. Beides nur bis zum Einfrieren und nur für bestätigte Teilnahmen einer Aktion, die der Betreiber gerade ansieht.
- Die Prüfansicht geht nur, solange die Prüfmerkmale da sind, also bis zum Einfrieren. Danach zeigt sie nur noch die Zahlen der Streichungen.
- **Der sichtbare Zähler sinkt bis zum Stichtag nicht** (B2, Z2). Streichungen wirken erst in der Abrechnung.
- **Der Verein** sieht bis zum Stichtag nichts von Streichungen. Ab dem Stichtag sieht er die Zahl der Streichungen und die Gründe als Kategorie (Abschnitt 6).

## 5. Einfrieren am Stichtag (B3)

- `intern.abrechnung_einfrieren(aktion, art, betreiber)` rechnet je Verein der Aktion, auch für zurückgezogene Vereine (E6 aus 4a):
  - `teilnahmen` = zählende Teilnahmen nach `intern.zaehlende_teilnahmen`, ohne gestrichene,
  - `gestrichen` = zählende Teilnahmen mit jüngstem Eintrag `gestrichen`,
  - `grundbetrag_cent` = `least(teilnahmen × betrag_cent, obergrenze_cent)`, in ganzen Cent als Ganzzahl (Regel 14), mit `bigint` für das Produkt.
- **Eine Rechnung, nicht zwei (Regel 10):** Heute rechnet nur TypeScript Betrag und Obergrenze (`src/kampagnentypen/geld-je-teilnahme.ts`). Für das Geld rechnet ab jetzt die Datenbank beim Einfrieren. Ein Test prüft für viele Fälle, dass beide dasselbe ergeben. Der Kampagnentyp bekommt dafür die SQL-Funktion `intern.abrechnung_geld_je_teilnahme`, damit ein späterer Typ eine eigene haben kann.
- Gleichzeitiges Einfrieren von Hand und durch den Lauf: `unique (aktion_id)` und eine Sperre auf die Aktion. Der zweite Versuch meldet „schon eingefroren“ und ändert nichts.
- Nach dem Einfrieren lehnen alle Hüllen für Streichen und Aufheben mit einem eigenen Fehlercode ab.
- Das Einfrieren legt je Verein mit Ansprechperson eine Benachrichtigung der neuen Art `abrechnung` an (B10). Versand wie in 4a C2.

## 6. Was Fan, Verein und Sponsor nach dem Stichtag sehen (B2)

- **Fan, Abschlussseite:** der eingefrorene Grundbetrag des Vereins statt des laufenden Zählers. Korrekturen sieht der Fan nicht.
- **Verein, eigener Stand:** Teilnahmen, davon gestrichen mit Gründen als Kategorie, Grundbetrag, Korrekturen, Summe und „ausgezahlt am …“, sobald vermerkt.
- **Sponsor:** der Abschlussbericht (Abschnitt 10).
- Vor dem Stichtag bleibt alles wie in 4a.

## 7. Korrekturen nach dem Stichtag (B5)

- Je Verein ein Betrag in Cent, plus oder minus, nie 0, mit Grund und kurzer Notiz. Nur nach dem Einfrieren.
- Die Obergrenze gilt für Korrekturen nicht. Die Summe je Verein darf aber nicht unter 0 fallen.
- Keine automatische Mail an den Verein. Er sieht die Korrektur in seinem Stand.

## 8. Auszahlungsliste (B8)

- **Seite je Aktion nach dem Stichtag**, eine Zeile je Verein, auch mit 0 €: Verein, Kennung, Teilnahmen, gestrichen, Grundbetrag, Korrekturen, Summe, ausgezahlt am.
- **CSV-Datei** mit denselben Spalten, UTF-8, Semikolon, Beträge in Euro mit Komma und zwei Nachkommastellen, Dateiname mit Kennung der Aktion und Datum des Stichtags. Route Handler im Betreiberbereich mit `no-store`.
- **Vermerk „ausgezahlt am“** je Verein, mit Datum. Fehler werden mit „Vermerk aufgehoben“ zurückgenommen, beides als neuer Eintrag.
- **Startseite:** Zahl der Vereine je Aktion, die noch auf Geld warten (Summe > 0 und kein gültiger Vermerk).
- **Sprache (Abschnitt 13):** „Vergütung je Teilnahme“, „Abrechnung“, „Auszahlung“. Nie „Guthaben“, „Weiterleitung“ oder „Treuhand“.

## 9. Verlosung (B6)

- **Auslosen:** Knopf in der Aktion, erst nach dem Einfrieren, genau einmal je Aktion.
- **Lostopf:** bestätigte, zählende, nicht gestrichene Teilnahmen mit bestätigter Einwilligung in die Verlosung (`einwilligung_ereignis` zur Art `verlosung`), deren Fan noch existiert. Sortiert nach Teilnahme-Kennung. Ein Los je Teilnahme, also je Person und Aktion (F4).
- **Ziehung:** `crypto.randomInt` auf dem Server, ohne Zurücklegen. Gezogen werden `verlosung_gewinner` Gewinner und 3 Ersatzlose. Das Protokoll speichert Zeitpunkt, Zahl der Lose und einen SHA-256-Prüfwert über die sortierten Teilnahme-Kennungen. So lässt sich später zeigen, dass der Topf nicht nachträglich verändert wurde.
- **Benachrichtigung:** Die Plattform schickt jedem Gewinner eine feste Mail mit Antwortfrist (`verlosung_antwort_tage`). Antwortadresse ist das Postfach von Hometurf. Der Betreiber sieht nur Rang und Kurznummer.
- **Nachrücken:** Knopf „Verfallen, nächstes Los“ je Gewinner, frühestens nach Ablauf der Antwortfrist. Er schickt die Mail an das nächste Ersatzlos. Sind alle Ersatzlose verbraucht, zeigt die Aktion „Kein Gewinner mehr“.
- **„Preis übergeben“** vermerkt der Betreiber. Eine Postadresse fragt er außerhalb der Plattform per Mail ab und löscht sie nach dem Versand (Z7).
- **Löschfristen:** `intern.fan_in_frist` nimmt den Fan eines gezogenen Loses aus, solange das Los weder verfallen noch übergeben ist, höchstens bis `verlosung_ziehung.zeitpunkt + frist_gewinner_tage`. Danach greifen die normalen Fristen. Löschen auf Wunsch des Fans geht immer, auch als Gewinner. Das Los gilt dann als verfallen.
- **Kopplung an die Werbe-Einwilligung:** Die Einstellung `verlosung_an_werbung_gekoppelt` aus Schritt 2 bleibt, wie sie ist. Ob die Kopplung erlaubt ist, entscheidet der Anwalt (Abschnitt 13). Bis dahin empfehle ich, sie bei echten Aktionen aus zu lassen.

## 10. Link für den Sponsor: Zwischenstand und Abschlussbericht (B7)

- **Ein Link je Aktion**, erzeugt im Betreiberbereich nach der Freischaltung, einmal angezeigt. Der Betreiber schickt ihn selbst. Ein neuer Link widerruft den alten. Widerrufen geht jederzeit.
- **Technik wie der Freigabe-Link aus 4a:** 32 Zufallsbytes, gespeichert nur als Prüfwert mit Teilschlüssel `sponsor` aus `BETREIBER_SCHLUESSEL` und eigenem Zweck `sponsor:stand`, Token im Fragment der Adresse, Ratenbegrenzung je IP (`sponsor_ip`), Kopfzeilen von `/sponsor` aus `next.config.ts` (`no-store`, `no-referrer`, kein Einbetten), dazu `noindex`.
- **Gültig** bis `abrechnung.zeitpunkt + sponsor_link_tage_nach_stichtag`, vor dem Stichtag ohne Ablauf.
- **Vor dem Stichtag (Zwischenstand):** Überschrift „Zwischenstand, vorläufig, vor Prüfung“. Je Verein Name, bestätigte Teilnahmen, Betrag bis jetzt. Dazu Summen und Zeitraum.
- **Nach dem Stichtag (Abschlussbericht):** die eingefrorenen Zahlen je Verein (Teilnahmen, Grundbetrag), Summen, Zeitraum, Stichtag. Korrekturen in einer eigenen Zeile je Verein, so bleibt der eingefrorene Teil unverändert. Bei Verlosung: „Ausgelost am …, Preis übergeben am …“ ohne Namen. Druckbar, ohne eigene Gestaltung.
- **Nie** Namen, Adressen, Domains oder Zeitpunkte einzelner Teilnahmen. Keine Schwelle für kleine Zahlen: Die Zahl der Teilnahmen je Verein verrät keine Person **[H5]**.
- In Produktion gesperrt bis zur Abnahme, wie die Freigabeseite (H7 aus 4a).

## 11. Fristen und täglicher Lauf

- **Neuer Teil `abrechnung`** in `intern.fristen`, im Lauf **vor** `pruefung`: friert jede freigeschaltete Aktion ein, deren Prüffrist abgelaufen ist und die noch keine Abrechnung hat. Der Bericht des Laufs bekommt die Zahl.
- **Teil `pruefung`** löscht wie bisher die Prüfmerkmale. Zusätzlich prüft er, dass die Aktion eingefroren ist. Ohne Abrechnung bricht er für diese Aktion mit Fehler ab, statt zu löschen. Das ist das zweite Netz.
- **Teil `fans`:** Die Ausnahme für gezogene Lose steht in `intern.fan_in_frist` (Abschnitt 9).
- **Teil `sponsor`:** löscht abgelaufene und widerrufene Sponsor-Links nach 30 Tagen **[H6]**.
- Abrechnung, Korrekturen, Vermerke, Streichungen und Ziehung fallen unter keine Frist. Sie enthalten keine Personendaten. Streichungen und Lose verweisen auf Teilnahme-Kennungen. Nach Löschung der Fan-Daten sind sie nicht mehr auf eine Person rückführbar.

## 12. Texte

Alles als feste Texte im Code wie in 4a, Rechtstexte nur per Pull Request mit Vermerk „ENTWURF, nicht rechtsgeprüft“:
- **Mail an Vereine am Stichtag (B10):** Aktion, Teilnahmen, davon gestrichen mit Gründen, Betrag, „Hometurf überweist in den nächsten Wochen“, Bitte um Bankverbindung per Mail, falls noch nicht geschickt.
- **Mail an den Gewinner:** Aktion, Preis wie vom Betreiber beim Auslosen eingetragen (Freitext ohne Personendaten, höchstens 200 Zeichen), Antwortfrist, Hinweis auf Verfall.
- **Zusage des Vereins, neue Fassung:** Satz, dass Hometurf ungültige Teilnahmen vor der Abrechnung streichen darf und der Verein Anzahl und Grund erfährt. Neue Version des Zusagetexts (Regel 6), Wortlaut vom Anwalt.
- **Teilnahmebedingungen der Verlosung:** neue Version des Einwilligungstexts `verlosung` mit Veranstalter, Zeitraum, Gewinn, Auslosung, Benachrichtigung, Antwortfrist, Verfall und Ersatzgewinner. Wortlaut vom Anwalt.

## 13. Recht und Steuern (zur Klärung vor echten Daten, Bauschritt 5)

Die Recherche vom 7. Dezember stützt sich auf Sekundärquellen und ist keine Rechtsberatung. Die Plattform ist so gebaut, dass sie zu den wahrscheinlichen Antworten passt:

| Nr. | Frage | Folge für die Plattform | Wer |
|---|---|---|---|
| R-A | Ist das Weitergeben des Vereinsgelds ein erlaubnispflichtiger Zahlungsdienst (ZAG, Finanztransfergeschäft)? Trägt die Gestaltung „Sponsor kauft eine Aktion zum Gesamtpreis, Hometurf schuldet den Vereinen eine Vergütung je Teilnahme“? | Sprache in Abschnitt 8, keine Guthaben, keine Konten | Anwalt |
| R-B | Rechnung des Vereins oder Gutschrift von Hometurf? Umsatzsteuer beim Verein (Sponsoring, wirtschaftlicher Geschäftsbetrieb)? | Keine Belege in der Plattform, nur Zahlen | Steuerberater |
| R-C | Aufbewahrungsfrist der Abrechnung (8 oder 10 Jahre) | Abrechnung ohne Fan-Daten, ohne Löschfrist | Steuerberater |
| R-D | Streichklausel in der Zusage des Vereins | Text in Abschnitt 12 | Anwalt |
| R-E | Teilnahmebedingungen, Kopplung an die Werbe-Einwilligung, Mindestalter bei der Verlosung | Texte in Abschnitt 12, Kopplung bis dahin aus | Anwalt |
| R-F | Sponsorenvertrag: Vorkasse des Vereinsbudgets, Umgang mit nicht abgerufenem Geld, Ausfall des Sponsors | nichts, nur Vertrag | Anwalt |

## 14. Reihenfolge, jeweils Tests zuerst

Kleine Pull Requests, je einer pro Zeile, jeder mit Lint, Typen, Tests, Build, Test im Browser und unabhängiger Prüfung (Arbeitsweise in CLAUDE.md).

| Zeile | Inhalt | Wichtigste Tests |
|---|---|---|
| A | Überblick: Spalten je Verein, Sortierung, Startseite mit Fristen und Warnungen | Zahlen aus `zaehlende_teilnahmen`, Warnung genau ab 7 Tagen, Mandantentrennung |
| B | Prüfen und Streichen: Tabelle, Hüllen, Prüfansicht, Gruppen | keine Namen und Adressen in der Antwort, nur bestätigte Teilnahmen der Aktion, jüngster Eintrag gilt, Zähler sinkt nicht, RLS, nur anfügen |
| C1 | Einfrieren: Tabellen, `abrechnung_einfrieren`, Knopf, Teil `abrechnung` im Lauf, zweites Netz in `pruefung` | Betrag gleich TypeScript für viele Fälle, Obergrenze, gestrichene zählen nicht, zurückgezogene Vereine dabei, genau einmal auch bei gleichzeitigem Aufruf, Lauf friert vor dem Löschen ein, `pruefung` löscht nie ohne Abrechnung, Zeitpunkte nach Europe/Berlin |
| C2 | Sicht nach dem Stichtag: Abschlussseite, Vereinsstand, Mail an Vereine | Fan sieht eingefrorenen Betrag, Verein sieht Streichungen nur als Zahl und Kategorie, Mail genau einmal je Verein |
| D | Korrekturen und Auszahlungsliste mit CSV und Vermerk | nur anfügen, Summe nie unter 0, CSV-Format, Vermerk aufheben, keine Bankdaten-Felder |
| E | Verlosung: Ziehung, Lose, Mail, Nachrücken, Übergabe, Ausnahme in `fan_in_frist`, neue Werte je Aktion | Lostopf genau nach Regeln, kein gestrichenes oder gelöschtes Los, Prüfwert des Topfs, einmal je Aktion, Löschen auf Wunsch geht immer, Ausnahme endet nach Frist |
| F | Sponsor-Link: Erzeugen, Widerrufen, Zwischenstand, Abschlussbericht | Token nur als Prüfwert, Ablauf, Widerruf, Ratenbegrenzung, Kopfzeilen, nie Personendaten, Bericht nach Stichtag unverändert außer Korrekturzeile und Verlosung |
| T | Texte: Zusage mit Streichklausel, Teilnahmebedingungen der Verlosung (ENTWURF) | Versionen unveränderlich, Prüfsummen |

Bestehende Tests ändern ihre Erwartung nur in diesen Fällen, und jeder Pull Request nennt sie:
- Listen aller Tabellen und Funktionen in `rls.test.ts` und `betreiber-rollen.test.ts`,
- die Abschlussseite und der Vereinsstand nach dem Stichtag (C2),
- die Liste der Handlungen im Protokoll und der Arten der Benachrichtigung.

## 15. Entscheidungen des Inhabers (Interview vom 7. Dezember 2026)

| Nr. | Frage | Entscheidung |
|---|---|---|
| B1 | Umfang | Laufzeit und Abschluss ohne Einladung bestehender Kontakte (K4) |
| B2 | Sichtbare Zahl | Bis zum Stichtag bestätigte Teilnahmen, beim Sponsor „vorläufig“. Ab dem Stichtag überall der eingefrorene Betrag, der Verein sieht dazu die Streichungen mit Grund |
| B3 | Stichtag | Von Hand nach Prüfung, frühestens nach der Nachfrist, solange die Prüffrist läuft. Warnung 7 Tage vorher. Verpasst, friert der Lauf vor dem Löschen der Prüfmerkmale ein |
| B4 | Prüfansicht | Gruppen ohne Namen und Adressen, einzelne Teilnahme nur mit Domain, Uhrzeit und Kurznummer, Grund aus fester Liste |
| B5 | Korrekturen | Vor dem Stichtag Streichungen aufheben, danach Betrag je Verein plus oder minus mit Grund, Obergrenze gilt nicht automatisch |
| B6 | Verlosung | Plattform zieht Gewinner und 3 Ersatzgewinner, schickt feste Mail mit 14 Tagen Antwortfrist, Betreiber sieht nur Kurznummer, Nachrücken per Knopf, Gewinner bis zur Übergabe höchstens 90 Tage von Löschfristen ausgenommen |
| B7 | Sponsor-Link | Ein Link für Zwischenstand und Bericht, Betreiber verschickt ihn selbst, keine gespeicherte Adresse, gültig bis 90 Tage nach dem Stichtag, widerrufbar |
| B8 | Auszahlungsliste | Seite, CSV und Vermerk „ausgezahlt am“, keine Bankdaten, keine Belege |
| B9 | Überblick | Zusätzliche Spalten je Verein, sortierbar, Startseite mit Summen und nächster Frist, keine Diagramme, keine Erinnerungsmails |
| B10 | Mail an Vereine | Feste Mail am Stichtag über die Benachrichtigungen aus 4a, keine Mail bei Korrekturen |

Zur Bestätigung durch den Inhaber:

| Nr. | Frage | Vorschlag |
|---|---|---|
| H1 | Warnung vor der Prüffrist | 7 Tage, als Betriebseinstellung |
| H2 | Verlosung und Löschfrist | Bei Verlosung muss die Löschfrist der Fans ohne Werbe-Einwilligung mindestens so lang sein wie die Prüffrist |
| H3 | Neue Betriebseinstellungen | Warnung 7 Tage, Antwortfrist der Gewinner 14 Tage, Sponsor-Link 90 Tage nach dem Stichtag |
| H4 | Schwellen der Prüfansicht | 3 gleiche IP-Prüfwerte in 10 Minuten, Bestätigung unter 10 Sekunden, Domain ab 30 % bei mindestens 10 Teilnahmen, als Konstanten im Code |
| H5 | Kleine Zahlen im Bericht | Keine Schwelle, weil nur Zahlen je Verein gezeigt werden |
| H6 | Alte Sponsor-Links | Prüfwert 30 Tage nach Ablauf oder Widerruf löschen |
