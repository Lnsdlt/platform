# Plan: Bauschritt 4b, Durchstich Betreiber und Sponsor: Laufzeit und Abschluss

Stand: 7. Dezember 2026. Fassung 10, nach zehn unabhängigen Prüfungen (die zehnte: erfüllt). Grundsatz wie in 4a: Grundstein des Endprodukts, die einfachste Lösung, die die Regeln erfüllt und erweiterbar bleibt; aufwendige Absicherungen nur bei Geld, Zählung und Personendaten. Entwurf zur Freigabe durch den Inhaber.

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
- **Bankverbindungen und Zahlungen:** nichts davon in der Plattform (Regel 13). Ein Vermerk zur Auszahlung ist nur ein Eintrag mit Datum und Betrag, keine Zahlung **[H9]**.
- **PDF-Erzeugung:** Der Abschlussbericht ist eine druckbare Seite, kein neues Paket.
- **Erinnerungsmails an schwache Vereine:** weiter von Hand.
- **Diagramme und Gestaltung:** schlichtes, semantisches HTML wie bisher.
- **Neue Fassungen von Rechtstexten:** weiter nur per Pull Request (E4 aus 4a). Die Texte, die 4b braucht, stehen in Abschnitt 12.
- **Wiederbuchung durch den Sponsor:** gehört zum Verkauf, nicht zur Plattform. Eine neue Aktion legt der Betreiber wie bisher an.
- **„Liste einwilligter Kontakte“ für den Verein (Phase 5 der Journey):** Der Verein sieht in Stufe 1 weiter nur Zahlen (Regel 7, V6). Die Liste liegt bei Hometurf und dient später K4.
- **Stufe 2 und „bewusst nie“:** kein Kontaktexport, kein Konto für Fans, keine Kampagnen der Vereine.

## Verweise

- E1 bis E10, H1 bis H8 und P1 bis P6 meinen Plan 4a, Abschnitt 14, wo „aus 4a“ dabeisteht; sonst meinen H1 bis H9 Abschnitt 15 dieses Plans.
- B1 bis B10 sind die Entscheidungen des Inhabers aus dem Interview vom 7. Dezember 2026 (Abschnitt 15).
- **[H Nr.]** sind Vorschläge, die erst nach Bestätigung gelten.
- F, S, V, G, W, Z, K und R meinen die Checkliste der Produktdefinition.

Vor dem Code lese ich die passenden Teile der Next.js-Doku in `node_modules/next/dist/docs/` (AGENTS.md), vor allem Route Handler für die CSV-Datei.

## 1. Zeitlicher Ablauf einer Aktion

Die Reihenfolge ist fest. Die Plattform setzt sie durch, weil der nächtliche Lauf sonst Grundlagen löscht, bevor sie gebraucht werden.

| Phase | Beginnt | Was geht | Was nicht geht |
|---|---|---|---|
| Laufzeit | `beginn` | Teilnahmen, Zwischenstand, Streichen und Aufheben | Einfrieren, Auslosen |
| Nachfrist | `ende` | Bestätigungen zählen noch (Z2), Streichen und Aufheben | Einfrieren, Auslosen |
| Prüfung | `ende + nachfrist_stunden + 1 Stunde` | Streichen und Aufheben, Einfrieren | Auslosen |
| Abgerechnet | Einfrieren (Stichtag), spätestens im ersten nächtlichen Lauf nach dem Ende der Prüffrist | Korrekturen, Vermerke zur Auszahlung, Auslosen bis zur Löschfrist, Bericht | Streichen und Aufheben |

- **Ende der Prüffrist** heißt überall `intern.pruef_ende(aktion)` = `ende + pruef_frist_tage × 24 Stunden`. Eine Hilfsfunktion, damit es genau eine Definition gibt. Die zwei Bedingungen `now() >= …` im bestehenden Teil `pruefung` (Ende plus Prüffrist, Ende plus Nachfrist) ergeben wegen der CHECK-Bedingung unten denselben Zeitpunkt.
- **Bedingungen an die Aktion (C1), als CHECK auf `aktion`, damit sie für jeden Weg gelten:**
  - `pruef_frist_tage × 24 > nachfrist_stunden + 1` **[H1]**. Sonst gäbe es kein Fenster zum Prüfen, und das Netz könnte vor dem Ende der Nachfrist einfrieren.
  - `loeschfrist_ohne_werbung_tage ≥ pruef_frist_tage`, immer **[H1]**. Sonst löscht der Teil `fans` vor dem Einfrieren die Fans ohne Werbe-Einwilligung und `intern.fan_entfernen` leert dabei ihre Domains. Die Prüfansicht verlöre die Domain-Anzeige; die übrigen Merkmale bleiben.
  - Bestehende Aktionen sind nur Testdaten; die Migration prüft sie mit und bricht bei Verstoß ab.
- **Einfrieren von Hand (B3):** Knopf „Abrechnung einfrieren“ in der Aktion, ab `ende + nachfrist_stunden + 1 Stunde`, solange nicht eingefroren. Die Stunde Abstand (Konstante **[H4]**) fängt eine Bestätigung auf, deren Transaktion kurz vor dem Ende der Nachfrist begonnen hat und erst danach festgeschrieben wird. Eine Obergrenze braucht es nicht: Mit Ablauf der Prüffrist friert das Netz ein.
- **Netz (B3):** Hat der Betreiber bis `pruef_ende` nicht eingefroren, friert der nächtliche Lauf die Aktion ein. Der Teil `abrechnung` läuft als **erster** Teil des Laufs, vor `unbestaetigt`, `fans` und `pruefung`. Art `automatisch`, ohne Betreiber. Je Aktion in einem eigenen Block mit Fehlerbehandlung: Scheitert eine Aktion, bleibt sie ohne Abrechnung, `pruefung` überspringt sie, die Startseite warnt, und der Rest des Laufs läuft weiter.
- **Warnung:** Die Startseite warnt 7 Tage vor `pruef_ende` jeder nicht eingefrorenen Aktion. Die 7 Tage sind eine Konstante im Code (B3). Ist `pruef_ende` vorbei und die Aktion trotzdem nicht eingefroren (Netz gescheitert), sagt die Warnung deutlich: Die Prüfmerkmale bleiben liegen, und bei Verlosung läuft die Zeit zum Auslosen ab.
- **Bekannte Grenze:** `abrechnung` läuft vor `fans`. Nur wenn `pruef_ende` genau zwischen beide Teile fällt und die Löschfrist gleich der Prüffrist ist, kann `fans` zuerst löschen. Das betrifft nur die Domain-Anzeige.
- **Verlosung nach dem Einfrieren:** Ausgelost wird unter den endgültigen Teilnahmen, solange `ende + loeschfrist_ohne_werbung_tage` nicht vorbei ist. Danach lehnt „Auslosen“ mit eigenem Fehlercode ab, statt still mit kleinerem Topf zu ziehen; sonst wären nur noch Fans mit Werbe-Einwilligung im Topf, also faktisch eine Kopplung (Abschnitt 9). Die Startseite warnt 7 Tage vorher.
- **Bei Verlosung (E):** Die CHECK-Bedingung verschärft sich zu `loeschfrist_ohne_werbung_tage ≥ pruef_frist_tage + 14`. Weil das Netz erst im ersten Lauf nach `pruef_ende` einfriert, bleiben mindestens etwa 13 Tage zum Auslosen **[H1]**. Für `frist_gewinner_tage` gibt es keine Bedingung: Ist sie zu kurz, bekommt ein später Nachrücker keine Mail mehr (Abschnitt 9).
- **Zeit:** `beginn` und `ende` sind Zeitpunkte, die der Betreiber in Europe/Berlin eingibt (4a). Das Ende der Prüffrist rechnet `intern.pruef_ende` in Stunden (24 × Tage), unabhängig von der Zeitzone der Sitzung; der Teil `pruefung` nutzt diese Funktion. Die übrigen bestehenden Fristen in Tagen (etwa die Löschfrist) rechnen weiter mit `make_interval(days => …)` in der Zeitzone der Sitzung. Diese muss deshalb UTC bleiben, sonst weichen sie über die Zeitumstellung um bis zu eine Stunde ab. Die Anzeige erfolgt in Europe/Berlin.

## 2. Datenmodell und Rechte

Neue Tabellen. Alle haben RLS mit `enable` und `force`, Revoke für `public`, `anon`, `authenticated` und `service_role`, und sind nur über SECURITY-DEFINER-Hüllen erreichbar, wie in 4a (Regel 4): schreibend nur über `intern.betreiber_*` mit Protokoll und über den Teil `abrechnung` des Laufs, lesend zusätzlich über die bestehenden Hüllen der anderen Rollen (siehe „Rollen“). Alle mit „nur anfügen“ haben Trigger gegen Ändern, Löschen und Leeren (Regel 12).

| Tabelle | Inhalt | Nur anfügen |
|---|---|---|
| `teilnahme_streichung` | `nr` (Identity), `teilnahme_id`, `art` (`gestrichen`/`aufgehoben`/`behalten`), `grund` (feste Liste, Pflicht genau bei `gestrichen`: CHECK `(art = 'gestrichen') = (grund is not null)`), `betreiber_id`, `zeitpunkt` | ja |
| `abrechnung` | `aktion_id` (unique), `zeitpunkt`, `art` (`hand`/`automatisch`), `betreiber_id` (null bei automatisch) | ja |
| `abrechnung_verein` | `abrechnung_id`, `aktion_je_verein_id`, `gezaehlt`, `gestrichen`, `grundbetrag_cent`; `unique (abrechnung_id, aktion_je_verein_id)`. Der Schlüssel ist `aktion_je_verein`, weil Benachrichtigung, Abschlussseite, Vereinsstand und Rückzug daran hängen | ja |
| `abrechnung_korrektur` | `abrechnung_verein_id` (Fremdschlüssel), `betrag_cent` (≠ 0, plus oder minus), `grund` (feste Liste), `betreiber_id`, `zeitpunkt` | ja |
| `auszahlung_vermerk` | `abrechnung_verein_id` (Fremdschlüssel), `betrag_cent` (mit Vorzeichen, nie 0: plus für ausgezahlt, minus für zurückerhalten oder Gegenbuchung), `datum`, `betreiber_id`, `zeitpunkt` | ja |
| `verlosung_ziehung` | `aktion_id` (unique), `zeitpunkt`, `lose` (Anzahl im Topf), `betreiber_id` | ja |
| `verlosung_los` | `ziehung_id`, `rang` (1 bis Gewinner plus 3), `teilnahme_id`; `unique (ziehung_id, rang)` | ja |
| `verlosung_ereignis` | `los_id`, `art` (`benachrichtigt`/`verfallen`/`uebergeben`), `betreiber_id`, `zeitpunkt`; je Los höchstens ein Eintrag `verfallen` oder `uebergeben` (eindeutiger Teilindex über `los_id` für diese beiden Arten) | ja |
| `sponsor_stand_link` | `aktion_id`, `pruefwert`, `erstellt_am`, `widerrufen_am`, `betreiber_id`; eindeutiger Teilindex `(aktion_id) where widerrufen_am is null` | ja, bis auf das einmalige Setzen von `widerrufen_am` |

- **Keine Fan-Daten in der Abrechnung:** `abrechnung_verein` und `abrechnung_korrektur` enthalten nur Zahlen je Verein. Sie fallen unter keine Löschfrist der Fans und bleiben für die Aufbewahrung erhalten (Abschnitt 13). Betrag je Teilnahme, Obergrenze und Rückzug liest die Abrechnung aus `aktion_geld_je_teilnahme` und `zusage_rueckzug`. Betrag und Obergrenze ändern sich nach der Freischaltung nicht mehr. Ein Rückzug ist bis Ende plus Nachfrist möglich und steht damit vor dem frühesten Einfrieren fest. Kopien braucht es nicht.
- **Kurznummer** einer Teilnahme = die ersten 6 Zeichen ihrer `id`. Keine eigene Spalte. Sie ist nicht eindeutig über alle Teilnahmen einer Aktion (24 Bit), reicht aber als Bezug in der Prüfansicht des Betreibers je Verein und unter den wenigen gezogenen Losen. Vereine und Sponsor sehen keine Kurznummern.
- **Begriffe:** bestätigt = `gezaehlt` + `gestrichen`. `gezaehlt` sind die Teilnahmen, für die Geld fließt. Vor dem Stichtag zeigen alle Seiten „bestätigt“, danach zeigen Betreiber, Verein und Sponsor „gezählt“ und „gestrichen“ getrennt (der Fan sieht nach dem Stichtag nur den Betrag, Abschnitt 6), damit die Zahlen erkennbar zusammenpassen.
- **Streichung je Teilnahme:** `teilnahme_streichung` verweist auf die Teilnahme, nicht auf den Fan. Damit geht Streichen auch, wenn der Fan seine Daten schon gelöscht hat (G4). Es gilt der Eintrag mit der höchsten `nr` je Teilnahme, nicht der jüngste Zeitpunkt: `zeitpunkt` ist der Beginn der Transaktion und kann nach einer Sperre älter sein als der Eintrag davor. Die Frist `pruefung` löscht keine Streichungen. Einträge zu Teilnahmen, die die Frist `unbestaetigt` löscht, gibt es nicht, weil nur bestätigte Teilnahmen gestrichen werden können.
- **Gründe als feste Listen:** Streichung: `wegwerf`, `haeufung`, `muster`, `hinweis`. Korrektur: `nachzahlung`, `rueckforderung`, `fehler_abrechnung`, `sonstiges`. Kein Freitext, damit keine Personendaten hineingeraten (Regel 2).
- **Werbe-Einwilligungen im Bericht [H8]:** nicht in 4b. Die Produktdefinition verlangt nur Zahlen je Verein, und eine saubere Zählung je Teilnahme (Widerrufe über Links, Einwilligungen aus früheren Aktionen, gelöschte Fans) wäre eigene Logik. Später, wenn ein Sponsor danach fragt.
- **Neue Werte je Aktion (offene Produktwerte):** `verlosung_preis` (Freitext ohne Personendaten, 1 bis 200 Zeichen, Testwert „Zwei Karten für ein Heimspiel“), `verlosung_gewinner` (Anzahl 1 bis 10 per CHECK, Testwert 1), `verlosung_antwort_tage` (Testwert 14) und `frist_gewinner_tage` (Löschfrist für gezogene Lose, Testwert 90). Alle vier sind Pflicht, wenn die Verlosung an ist, und leer, wenn sie aus ist (CHECK in beide Richtungen), damit sie den Stand von Aktionen ohne Verlosung nicht berühren. Preis, Gewinnerzahl und Antwortfrist stehen in den Teilnahmebedingungen und gehören deshalb zum freigegebenen Stand (H4 aus 4a) und auf die Freigabeseite, `frist_gewinner_tage` nicht, weil Löschfristen außerhalb des Stands liegen **[H2]**.
  - `intern.aktion_stand` nimmt jede Spalte von `aktion` in den Prüfwert, außer einer Ausschlussliste. `frist_gewinner_tage` kommt auf diese Liste.
  - Die neuen Spalten ändern den Prüfwert aller Aktionen. Freigaben von Aktionen im Entwurf werden dadurch ungültig, und bei freigeschalteten Aktionen zeigt `betreiber_freigaben` danach „passt: nein“. Beides sind nur Testdaten und steht im Text des Pull Requests.
  - Neue Spalten werden wie in 4a mit `add column … default` angelegt und der Standardwert danach entfernt, weil der Trigger Änderungen an freigeschalteten Aktionen sperrt. Ausnahme: Die vier Werte der Verlosung bekommen keinen Standardwert (bestehende Aktionen ohne Verlosung bleiben leer). Bestehende Aktionen mit Verlosung gibt es nur in Testdaten; die Migration bricht ab, wenn es welche gibt, wie in C1 aus 4a.
- **Eine Definition der zählenden Teilnahmen (Regel 10):** `intern.zaehlende_teilnahmen` liefert heute nur eine Zahl. Neu ist `intern.zaehlende_teilnahme_ids(aktion_je_verein)` als Menge; die Zahl wird zu `count(*)` darüber. Abrechnung, Lostopf und Überblick nutzen die Menge.
- **Sponsor-Link nach dem Stichtag:** gültig 90 Tage (B7), als Konstante im Code wie die 7-Tage-Warnung.
- **Sperren:** Streichen, Aufheben, Einfrieren, Auslosen und Sponsor-Link erzeugen sperren die Aktion mit `FOR NO KEY UPDATE` und prüfen darunter den Zustand: Streichen und Aufheben nur ohne Abrechnung, Einfrieren nur ohne Abrechnung, Auslosen nur mit Abrechnung und ohne Ziehung. Den Sponsor-Link erzeugen geht vor und nach dem Stichtag. Damit laufen sie je Aktion nacheinander. Anmelden und Bestätigen nehmen auf die Aktion höchstens `FOR KEY SHARE` (über den Fremdschlüssel von `adress_pruefwert`) und geraten damit nicht in Konflikt. Korrekturen und Vermerke sperren die Zeile des Vereins in `abrechnung_verein` mit `FOR UPDATE`. Verfallen und Übergeben sperren die Zeile in `verlosung_ziehung` mit `FOR UPDATE`, damit je Los nur eines davon gilt und das Nachrücken eindeutig ist. Benachrichtigen liest die Adresse unter `FOR SHARE` auf dieselbe Zeile und prüft dabei, dass das Los noch aktiv ist; ein verfallenes Los bekommt so keine Mail. Die Sperre gilt nicht über den Mailversand. Ein Doppelklick auf „Benachrichtigen“ kann deshalb selten eine zweite gleiche Mail schicken. Das nehmen wir hin wie bei den Vereinsmails in 4a C2.
- **Rollen und Hüllen je Sicht:**
  - `betreiber_zugang`: die neuen Hüllen `intern.betreiber_*`.
  - `fristen_zugang`: der Teil `abrechnung` über `intern.fristen` (Abschnitt 11).
  - `fan_vorgang`: `intern.geldzaehler` behält seine Bedeutung (Anzahl). Neu ist `intern.abschluss_verein(aktion_je_verein)` für `fan_vorgang`, das nach dem Stichtag den eingefrorenen Grundbetrag in Cent des eigenen Vereins liefert, sonst nichts; die Abschlussseite nutzt es statt der Rechnung im Kampagnentyp; `intern.auskunft` nennt Streichung und Los der eigenen Teilnahme.
  - `verein_zugang`: `intern.verein_aktionen` liefert nach dem Stichtag die Abrechnung, Korrekturen und den Vermerk nur des angemeldeten Vereins.
  - `sponsor_zugang`: eine neue Funktion `intern.sponsor_stand(token)` nur für die Aktion des Links.
  - Die Rollentests aus 4a werden je Pull Request ergänzt, dazu je Sicht ein Test zur Mandantentrennung (Abschnitt 14).
- Das Protokoll des Betreibers bekommt neue Handlungen: `teilnahme_gestrichen`, `streichung_aufgehoben`, `teilnahme_behalten`, `abrechnung_eingefroren`, `korrektur_eingetragen`, `auszahlung_vermerkt`, `pruefansicht_angezeigt` (wie das bestehende `angezeigt`, weil sie Domains zeigt), `ausgelost`, `gewinner_benachrichtigt`, `los_verfallen`, `preis_uebergeben`, `sponsor_link_erzeugt`, `sponsor_link_widerrufen`. Das Einfrieren durch den Lauf kommt ebenfalls ins Protokoll, mit leerer `betreiber_id`.

## 3. Überblick während der Laufzeit (B9)

- **Aktion im Betreiberbereich:** Die Tabelle je Verein bekommt die Spalten letzte Teilnahme vor … Tagen, Teilnahmen der letzten 7 Tage und Obergrenze erreicht (ja/nein). Die Zahl der Auffälligkeiten (Abschnitt 4) kommt mit Zeile B dazu. Sortieren per Link mit Parameter in der Adresse, ohne JavaScript.
- **Startseite:** je Aktion, die läuft, noch nicht abgerechnet ist, eine offene Verlosung hat oder einen Verein mit offenem Betrag: Summe der Teilnahmen, Betrag bis jetzt und die nächste Frist (Ende, Nachfrist, Prüffrist oder Löschfrist für die Verlosung), dazu die Warnungen aus Abschnitt 1.
- Alle Zahlen kommen aus `intern.zaehlende_teilnahme_ids` (Regel 10). Kein eigenes Zählfeld.

## 4. Prüfen und Streichen (B4)

- **Prüfansicht je Aktion und Verein**, ohne Namen und ohne Adressen. Sie zeigt Gruppen aus den Merkmalen, die es schon gibt (`pruef_domain`, `pruef_wegwerf`, `pruef_ip_wert`, `angemeldet_am`, `bestaetigt_am`):
  - Teilnahmen mit Wegwerf-Domain,
  - Teilnahmen mit einem IP-Prüfwert, der in der Aktion mindestens 3-mal vorkommt, über alle Vereine gezählt, mit der Zeitspanne zwischen erster und letzter; angezeigt wird beim Verein nur sein Anteil,
  - Teilnahmen, deren Bestätigung weniger als 10 Sekunden nach der Anmeldung kam (ob eine erneute Anmeldung `angemeldet_am` neu setzt, prüft der Bau und hält es im Test fest),
  - Die Schwellen sind Konstanten im Code mit Test **[H3]**. Sie entscheiden nichts, sie zeigen nur an.
  - Eine Gruppe nach dem Anteil einzelner Domains gibt es nicht. Sie bräuchte eine Liste großer Anbieter und wäre für gelöschte Fans blind, weil `intern.fan_entfernen` `pruef_domain` sofort leert. Wegwerf-Domain, IP-Prüfwert und schnelle Bestätigung decken G6 ab.
- **Einzelne Teilnahme:** Kurznummer, Domain, Uhrzeit von Anmeldung und Bestätigung. Nie Vorname, Nachname oder Adresse.
- **Streichen** je Teilnahme oder je Gruppe, immer mit Grund aus der Liste. Beim Streichen einer Gruppe schickt das Formular die Kennungen, die die Ansicht gezeigt hat; der Server rechnet die Gruppe nicht neu, damit keine ungesehene Teilnahme gestrichen wird. **Aufheben** nur je Teilnahme. Beides ab dem Beginn bis zum Einfrieren und nur für zählende Teilnahmen der Aktion.
- Die Prüfansicht mit Gruppen gibt es bis zum Einfrieren. Danach zeigt sie nur noch die Zahlen der Streichungen; die Merkmale löscht der Teil `pruefung` am Ende der Prüffrist.
- **Der sichtbare Zähler sinkt bis zum Stichtag nicht** (B2, Z2). Streichungen wirken erst in der Abrechnung.
- **Der Verein** sieht bis zum Stichtag nichts von Streichungen. Ab dem Stichtag sieht er die Zahl der Streichungen und die Gründe als Kategorie (Abschnitt 6).

## 5. Einfrieren am Stichtag (B3)

- `intern.abrechnung_einfrieren(aktion, art, betreiber)` rechnet je Verein der Aktion (E6 aus 4a):
  - Vereine der Aktion mit `zugesagt_am is not null`, ohne die schon im Entwurf zurückgezogenen (`nach_freischaltung = false`, wie in `intern.vereine_gezaehlt`), aber mit den nach der Freischaltung zurückgezogenen. Vereine ohne Zusage haben keine Teilnahmen und stehen nicht in der Abrechnung,
  - `gezaehlt` = zählende Teilnahmen nach `intern.zaehlende_teilnahme_ids` ohne gestrichene,
  - `gestrichen` = zählende Teilnahmen, deren Eintrag mit der höchsten `nr` `gestrichen` ist,
  - `grundbetrag_cent` = `least(gezaehlt × betrag_cent, obergrenze_cent)`, in ganzen Cent als Ganzzahl (Regel 14), mit `bigint` für das Produkt.
- **Zwei Rechnungen, ein Vergleichstest (Regel 10):** Heute rechnet nur TypeScript Betrag und Obergrenze (`src/kampagnentypen/geld-je-teilnahme.ts`), für die Anzeige während der Laufzeit. Für das Geld rechnet ab jetzt die Datenbank beim Einfrieren, und nur diese Zahl gilt. Ein Test prüft für viele Fälle, dass beide dasselbe ergeben. Der Kampagnentyp bekommt dafür die SQL-Funktion `intern.abrechnung_geld_je_teilnahme`, damit ein späterer Typ eine eigene haben kann.
- Gleichzeitiges Einfrieren von Hand und durch den Lauf: `unique (aktion_id)` und die Sperre aus Abschnitt 2. Der zweite Versuch meldet „schon eingefroren“ und ändert nichts. Eine Streichung, die gleichzeitig läuft, wartet auf die Sperre und wird danach abgelehnt.
- Nach dem Einfrieren lehnen alle Hüllen für Streichen und Aufheben mit einem eigenen Fehlercode ab.
- **Mail an die Vereine (C2):** `abrechnung_einfrieren` legt je Verein der Abrechnung eine Benachrichtigung der neuen Art `abrechnung` an (B10), auch für zurückgezogene Vereine. Wie in 4a wird sie immer angelegt und wartet, falls gerade keine Ansprechperson da ist. Versand wie in 4a C2. Dafür werden `intern.benachrichtigung_passt` und `intern.benachrichtigungen_offen` angepasst: Die Art `abrechnung` ist von der Prüfung auf Rückzug ausgenommen (die Zusage bleibt Bedingung), und die Abfrage liefert Teilnahmen, Streichungen mit Gründen und Betrag mit. Die Bitte um die Bankverbindung steht nur bei einem Betrag über 0 € in der Mail. Aktionen, die zwischen C1 und C2 eingefroren wurden, sind Testdaten und bekommen keine Mail.

## 6. Was Fan, Verein und Sponsor nach dem Stichtag sehen (B2)

- **Fan, Abschlussseite:** nur der eingefrorene Grundbetrag des Vereins statt des laufenden Zählers, keine Anzahl der Teilnahmen. Korrekturen sieht der Fan nicht.
- **Verein, eigener Stand:** gezählt, gestrichen mit Gründen als Kategorie, Grundbetrag, Korrekturen mit Grund, Summe und „letzter Vermerk zur Auszahlung am …“ mit Datum und Betrag, sobald einer da ist, und „offen“, wenn er nicht 0 ist.
- **Betreiber:** derselbe Abschlussbericht wie für den Sponsor, im Betreiberbereich, auch ohne Sponsor-Link, druckbar (Produktdefinition Abschnitt 3: „erstellt Bericht“).
- **Sponsor:** der Abschlussbericht (Abschnitt 10).
- Vor dem Stichtag bleibt alles wie in 4a.

## 7. Korrekturen nach dem Stichtag (B5)

- Je Verein ein Betrag in Cent, plus oder minus, nie 0, mit Grund aus der festen Liste. Nur nach dem Einfrieren.
- Die Obergrenze gilt für Korrekturen nicht. Die Summe je Verein darf aber nicht unter 0 fallen. Geprüft unter der Sperre der Zeile des Vereins, gerechnet in `bigint`.
- Der Verein sieht Betrag und Grund, der Sponsor nur den Betrag.
- Anzeige mit Vorzeichen: `euro()` in `src/lib/geld.ts` lehnt negative Beträge ab. Es kommt eine zweite Funktion für Beträge mit Vorzeichen dazu.
- Keine automatische Mail an den Verein. Er sieht die Korrektur in seinem Stand.

## 8. Auszahlungsliste (B8)

- **Seite je Aktion nach dem Stichtag**, eine Zeile je Verein der Abrechnung, auch mit 0 €: Verein, Kennung, gezählt, gestrichen, Grundbetrag, Korrekturen, Summe, Datum des letzten Vermerks.
- **CSV-Datei** mit denselben Spalten plus „offen“, UTF-8, Semikolon, Beträge in Euro mit Komma und zwei Nachkommastellen, Dateiname mit Kennung der Aktion und Datum des Stichtags. Route Handler im Betreiberbereich mit `no-store`. Felder nach RFC 4180 in Anführungszeichen, wenn sie `;`, `"` oder einen Zeilenumbruch enthalten, und mit BOM am Anfang, damit Excel UTF-8 erkennt. Zellen, die mit `=`, `+`, `-`, `@`, Tabulator oder Wagenrücklauf beginnen, bekommen ein vorangestelltes Hochkomma, damit Tabellenprogramme sie nicht als Formel ausführen. Beträge sind davon ausgenommen, weil sie Zahlen sind.
- **Vermerke zur Auszahlung** je Verein mit Datum und Betrag mit Vorzeichen, nie 0: plus für „ausgezahlt“, minus für „zurückerhalten“ nach einer Rückforderung oder als Gegenbuchung zu einem Tippfehler. Eine Art, jeder Vermerk als neuer Eintrag, nichts wird geändert.
- **Offen** je Verein = Summe minus Summe aller Vermerke. So wird ein Verein nach einer Nachzahlung wieder „wartend“. Nach einer Rückforderung kann „offen“ negativ sein und wird mit Vorzeichen gezeigt, bis „zurückerhalten“ vermerkt ist.
- **Startseite:** Zahl der Vereine je Aktion mit offenem Betrag ungleich 0.
- **Sprache (Abschnitt 13):** „Vergütung je Teilnahme“, „Abrechnung“, „Auszahlung“. Nie „Guthaben“, „Weiterleitung“ oder „Treuhand“.

## 9. Verlosung (B6)

- **Auslosen:** Knopf in der Aktion, erst nach dem Einfrieren und vor `ende + loeschfrist_ohne_werbung_tage` (Abschnitt 1), genau einmal je Aktion. Der Preis steht schon in der Aktion (Abschnitt 2), der Fan kennt ihn also bei der Einwilligung.
- **Lostopf:** zählende, nicht gestrichene Teilnahmen, deren Fan noch existiert und die eine bestätigte Einwilligung zu einem Einwilligungstext der Art `verlosung` haben (`einwilligung_ereignis` mit `art = 'bestaetigt'`, Verbindung über `einwilligungstext_id`). Auch Teilnahmen zurückgezogener Vereine, soweit sie bis zum Rückzug bestätigt wurden **[H7]**. Ein Los je Teilnahme, also je Person und Aktion (F4). Einen Widerruf nur der Verlosung gibt es nicht. Wer nicht mehr mitlosen will, löscht seine Daten.
- **Ziehung:** eine Hülle unter der Sperre der Aktion (Abschnitt 2), ein Statement mit CTE: Der Topf wird einmal gelesen, daraus entstehen `verlosung_ziehung` mit der Zahl der Lose (über `RETURNING`) und die Lose. So passen Zahl und Lose auch bei gleichzeitigem Löschen zusammen. Der Topf entsteht in einer Unterabfrage, die je Teilnahme einmal einen Zufallsschlüssel `gen_random_uuid()` bildet (sichere Quelle, ohne Erweiterung). `rang` vergibt `row_number()` über diesen Schlüssel. Die Einwilligung ist über `einwilligung_ereignis.teilnahme_id = teilnahme.id` gebunden. Ein zweiter gleichzeitiger Versuch wartet auf die Sperre und bekommt „schon ausgelost“. Gezogen werden `verlosung_gewinner` Gewinner und 3 Ersatzlose, bei kleinerem Topf so viele, wie es Lose gibt. Gespeichert werden Zeitpunkt, Zahl der Lose und die gezogenen Lose. Einen Prüfwert über den ganzen Topf gibt es nicht: Nach den Löschfristen ließe er sich nicht mehr nachrechnen.
- **Plätze und Nachrücken:** Es gibt `verlosung_gewinner` Plätze. Ein Los ist erledigt, wenn es übergeben oder verfallen ist. „Übergeben“ ist endgültig, auch wenn der Fan danach seine Daten löscht. Verfallen heißt Eintrag `verfallen`, nichts anderes. Nach `verlosung_ziehung.zeitpunkt + frist_gewinner_tage` rückt niemand mehr nach und es geht keine Mail mehr hinaus; offene Plätze zeigen „Kein Gewinner mehr“. Aktiv sind die ersten `verlosung_gewinner` Lose nach Rang unter den nicht verfallenen. Ersatzlose rücken also der Reihe nach für jeden frei werdenden Platz nach. Ein aktives Los ohne erfolgreichen Eintrag `benachrichtigt` bekommt die Mail beim nächsten Klick erneut. `benachrichtigt` darf je Los mehrfach vorkommen; die Antwortfrist beginnt mit dem ersten Eintrag (`min(zeitpunkt)`), eine erneute Mail setzt sie nicht zurück. Scheitert der Versand dauerhaft (etwa eine ungültige Adresse), darf der Betreiber ein aktives Los ohne Eintrag `benachrichtigt` sofort auf „Verfallen“ setzen; das steht im Protokoll.
- **Benachrichtigung:** Die Plattform schickt jedem aktiven Los eine feste Mail mit Hometurf als Absender (keine Kampagnenmail des Vereins) mit Preis, Antwortfrist (`verlosung_antwort_tage`), seiner Kurznummer als Bezug für die Antwort und Abmelde- und Löschlink wie alle Mails an Fans. Antwortadresse ist das Postfach von Hometurf. Der Betreiber sieht nur Rang und Kurznummer. Der Eintrag `benachrichtigt` entsteht erst nach erfolgreichem Versand, wie in 4a C2. Eine gescheiterte Mail bleibt offen und wird beim nächsten Klick erneut versucht.
- **Weg der Adresse:** Eine Hülle nach dem Muster von `intern.benachrichtigungen_offen` (`intern.betreiber_gewinner_versand`) liefert die Mailadresse nur an den Versand. Für Abmelde- und Löschlink erzeugt die Anwendung je Mail neue Tokens und gibt nur deren Prüfwerte an die Hülle; die legt sie unter der Sperre des Fans in `link_token` an, wie `intern.auskunft` es heute tut. Das Klartext-Token steht nur in der Mail. Adresse und Tokens werden nie angezeigt und nie protokolliert.
- **Knopf „Verfallen“** je aktivem Los, nach Ablauf der Antwortfrist. Danach wird das nächste Los aktiv und kann benachrichtigt werden. Hat der Fan seine Daten gelöscht (`teilnahme.fan_id is null`), zeigt die Aktion „Daten gelöscht“. Der Betreiber entscheidet dann: „Verfallen“ geht sofort, oder „Übergeben“, wenn der Preis schon unterwegs ist. Ein Los ohne Fan bekommt keine Mail. Sind alle Lose verbraucht, zeigt die Aktion für den Platz „Kein Gewinner mehr“.
- **Auskunft an den Fan (Art. 15):** Die Auskunftsmail nennt, ob seine Teilnahme gestrichen wurde und mit welchem Grund, und ob sie gezogen wurde, mit Rang und Stand.
- **„Preis übergeben“** vermerkt der Betreiber. Eine Postadresse fragt er außerhalb der Plattform per Mail ab und löscht sie nach dem Versand (Z7).
- **Postfach von Hometurf:** Die Antworten der Gewinner (Mailadresse, Postadresse) liegen außerhalb der Plattform. Auch dafür gilt Regel 5: Postfach bei einem Dienst in der EU mit Auftragsverarbeitungsvertrag. Die Mails löscht der Betreiber nach der Übergabe, spätestens nach `frist_gewinner_tage`. Das kommt in `docs/umgebungen.md` und in die Liste für den Anwalt (R-E).
- **Löschfristen:** `intern.fan_in_frist` nimmt den Fan eines Loses aus, solange das Los nicht erledigt ist und noch mindestens ein Platz offen ist, höchstens bis `verlosung_ziehung.zeitpunkt + frist_gewinner_tage`. Das gilt für aktive Lose und für wartende Ersatzlose; ohne Ersatzlose wäre Nachrücken nach dem Löschen der Fans ohne Werbe-Einwilligung nicht möglich. Verfallene und übergebene Lose sind sofort wieder normalen Fristen unterworfen, und sind alle Plätze übergeben, endet die Ausnahme für alle Lose der Aktion **[H6]**. Löschen auf Wunsch des Fans geht immer, auch als Gewinner.
- **Kopplung an die Werbe-Einwilligung:** Die Einstellung `verlosung_an_werbung_gekoppelt` aus Schritt 2 bleibt, wie sie ist. Ob die Kopplung erlaubt ist, entscheidet der Anwalt (Abschnitt 13). Bis dahin empfehle ich, sie bei echten Aktionen aus zu lassen. Offene Frage dazu in R-E: Wer gekoppelt teilnimmt und später nur die Werbung abbestellt, bleibt im Lostopf.

## 10. Link für den Sponsor: Zwischenstand und Abschlussbericht (B7)

- **Ein Link je Aktion**, erzeugt im Betreiberbereich nach der Freischaltung, einmal angezeigt. Der Betreiber schickt ihn selbst. Ein neuer Link widerruft den alten in derselben Transaktion unter der Sperre der Aktion; der Teilindex sichert, dass höchstens einer gültig ist. Widerrufen geht jederzeit.
- **Technik wie der Freigabe-Link aus 4a:** 32 Zufallsbytes, gespeichert nur als Prüfwert mit Teilschlüssel `sponsor` aus `BETREIBER_SCHLUESSEL` und eigenem Zweck `sponsor:stand`, Token im Fragment der Adresse, Ratenbegrenzung je IP (`sponsor_ip`), Kopfzeilen von `/sponsor` aus `next.config.ts` (`no-store`, `no-referrer`, kein Einbetten), dazu `noindex`.
- **Gültig** bis 90 Tage nach `abrechnung.zeitpunkt`, vor dem Stichtag ohne Ablauf.
- **Vor dem Stichtag (Zwischenstand):** Überschrift „Zwischenstand, vorläufig, vor Prüfung“. Je Verein Name, bestätigte Teilnahmen, Betrag bis jetzt, auch für zurückgezogene Vereine mit dem Vermerk „zurückgezogen“, damit es zur Abrechnung passt. Dazu Summen und Zeitraum. Abschlussbericht für Sponsor und Betreiber ist eine gemeinsame Darstellung, keine zwei Seiten.
- **Nach dem Stichtag (Abschlussbericht):** die eingefrorenen Zahlen je Verein (gezählt, gestrichen, Grundbetrag), Summen, Zeitraum, Stichtag. Korrekturen in einer eigenen Zeile je Verein, so bleibt der eingefrorene Teil unverändert. Bei Verlosung: „Ausgelost am …, Preis übergeben am …“ ohne Namen. Druckbar, ohne eigene Gestaltung.
- **Nie** Namen, Adressen, Domains oder Zeitpunkte einzelner Teilnahmen, keine Gründe von Korrekturen. Keine Schwelle für kleine Zahlen: Die Zahl der Teilnahmen je Verein verrät keine Person **[H5]**.
- In Produktion gesperrt bis zur Abnahme, wie die Freigabeseite (H7 aus 4a).

## 11. Fristen und täglicher Lauf

- **Neuer Teil `abrechnung`** in `intern.fristen`, als **erster** Teil des Laufs (`src/lib/fan/fristen.ts`): friert jede freigeschaltete Aktion ein, deren `pruef_ende` vorbei ist und die noch keine Abrechnung hat. Der Bericht des Laufs bekommt die Zahl der eingefrorenen Aktionen; gescheiterte leitet die Startseite aus dem Zustand ab. Dann friert der Betreiber von Hand ein, nachdem er die Ursache behoben hat.
- **Teil `pruefung`** liegt heute in `intern.fristen_schritt2` (hinter den umbenannten Fassungen von `intern.fristen`). Die Migration ersetzt diese Funktion mit `create or replace` und behält die Kette. Er löscht wie bisher die Prüfmerkmale, aber nur für Aktionen mit Abrechnung: Die Bedingung `exists abrechnung` steht an allen vier Stellen, die fällige Aktionen auswählen, auch in der Sperrabfrage auf `fan`. Aktionen ohne Abrechnung überspringt er still; Entwürfe haben keine Teilnahmen, für sie ändert das nichts. Die Startseite leitet die Warnung aus dem Zustand ab (freigeschaltet, `pruef_ende` vorbei, keine Abrechnung).
- **Teil `fans`:** Die Ausnahme für gezogene Lose steht in `intern.fan_in_frist` (Abschnitt 9).
- **Sponsor-Links** werden nicht gelöscht. Der Prüfwert eines zufälligen Tokens ist kein Personendatum.
- Abrechnung, Korrekturen, Vermerke, Streichungen und Ziehung fallen unter keine Frist. Abrechnung, Korrekturen und Vermerke enthalten nur Zahlen je Verein. Streichungen und Lose verweisen auf Teilnahmen: Solange der Fan existiert, etwa mit Werbe-Einwilligung, sind sie ihm zuzuordnen und stehen deshalb in seiner Auskunft (Abschnitt 9). Nach dem Löschen seiner Daten sind sie nicht mehr auf ihn rückführbar.

## 12. Texte

Alles als feste Texte im Code wie in 4a, Rechtstexte nur per Pull Request mit Vermerk „ENTWURF, nicht rechtsgeprüft“:
- **Mail an Vereine am Stichtag (B10):** Aktion, bestätigte Teilnahmen, davon gezählt und gestrichen mit Gründen, Betrag. Bei einem Betrag über 0 €: „Hometurf überweist in den nächsten Wochen“ und die Bitte um Bankverbindung per Mail, falls noch nicht geschickt.
- **Mail an den Gewinner:** Aktion, Preis aus `aktion.verlosung_preis`, Antwortfrist, Kurznummer als Bezug, Hinweis auf Verfall, Abmelde- und Löschlink.
- **Zusage des Vereins, neue Fassung:** Satz, dass Hometurf ungültige Teilnahmen vor der Abrechnung streichen darf und der Verein Anzahl und Grund erfährt. Neue Version des Zusagetexts (Regel 6), Wortlaut vom Anwalt. Eine neue Version setzt über den Trigger `ruecksetzen_zusagetext` die Zusagen aller Aktionen im Entwurf zurück und erzeugt Benachrichtigungen `neu_zusagen`. Das steht im Text des Pull Requests.
- **Teilnahmebedingungen der Verlosung:** neue Version des Einwilligungstexts `verlosung` mit Veranstalter, Zeitraum, Gewinn, Auslosung, Benachrichtigung, Antwortfrist, Verfall und Ersatzgewinner. Wortlaut vom Anwalt. Der Text ist für alle Aktionen gleich (Regel 6) und hat feste Platzhalter für Preis, Gewinnerzahl, Antwortfrist, Zeitraum und Sponsor. Die Aktionsseite füllt sie aus der Aktion. Diese Werte sind nach der Freischaltung gesperrt (`intern.sperre_freigeschaltete_aktion`), deshalb belegen Textversion und Aktion zusammen, was der Fan gesehen hat. Ein Test prüft, dass jeder Platzhalter gefüllt wird. Aktionen im Entwurf zeigen über `text_verlosung_id` fest auf eine Version; der Betreiber wählt die neue im Formular, freigeschaltete Aktionen behalten ihre. Die Kurznummern der gezogenen Lose einer Ziehung müssen verschieden sein, sonst trägt die Mail den Rang zusätzlich als Bezug.

## 13. Recht und Steuern (zur Klärung vor echten Daten, Bauschritt 5)

Die Recherche vom 7. Dezember stützt sich auf Sekundärquellen und ist keine Rechtsberatung. Die Plattform ist so gebaut, dass sie zu den wahrscheinlichen Antworten passt:

| Nr. | Frage | Folge für die Plattform | Wer |
|---|---|---|---|
| R-A | Ist das Weitergeben des Vereinsgelds ein erlaubnispflichtiger Zahlungsdienst (ZAG, Finanztransfergeschäft)? Trägt die Gestaltung „Sponsor kauft eine Aktion zum Gesamtpreis, Hometurf schuldet den Vereinen eine Vergütung je Teilnahme“? | Sprache in Abschnitt 8, keine Guthaben, keine Konten | Anwalt |
| R-B | Rechnung des Vereins oder Gutschrift von Hometurf? Umsatzsteuer beim Verein (Sponsoring, wirtschaftlicher Geschäftsbetrieb)? | Keine Belege in der Plattform, nur Zahlen | Steuerberater |
| R-C | Aufbewahrungsfrist der Abrechnung (8 oder 10 Jahre) | Abrechnung ohne Fan-Daten, ohne Löschfrist | Steuerberater |
| R-D | Streichklausel in der Zusage des Vereins | Text in Abschnitt 12 | Anwalt |
| R-E | Teilnahmebedingungen mit Platzhaltern je Aktion, Kopplung an die Werbe-Einwilligung (auch: wer nur die Werbung abbestellt, bleibt im Lostopf), Mindestalter bei der Verlosung, Postfach und Löschfrist für Antworten der Gewinner; Datenschutzhinweis für Fans zu Prüfen und Streichen, Gewinnermail und längerer Speicherung gezogener Lose; wie lange Prüfmerkmale liegen bleiben dürfen, wenn das Einfrieren scheitert | Texte in Abschnitt 12, Kopplung bis dahin aus | Anwalt |
| R-F | Sponsorenvertrag: Vorkasse des Vereinsbudgets, Umgang mit nicht abgerufenem Geld, Ausfall des Sponsors, wer Korrekturen nach dem Stichtag trägt | nichts, nur Vertrag | Anwalt |

## 14. Reihenfolge, jeweils Tests zuerst

Kleine Pull Requests, je einer pro Zeile, jeder mit Lint, Typen, Tests, Build, Test im Browser und unabhängiger Prüfung (Arbeitsweise in CLAUDE.md).

| Zeile | Inhalt | Wichtigste Tests |
|---|---|---|
| T | Texte: Zusage mit Streichklausel (ENTWURF); die Teilnahmebedingungen der Verlosung kommen mit E, weil ihre Platzhalter die neuen Werte brauchen | Versionen unveränderlich, Prüfsummen |
| A | Überblick: `zaehlende_teilnahme_ids`, Spalten je Verein, Sortierung, Startseite mit Summen und Ende und Nachfrist | Zahl gleich `count(*)` der Menge, Mandantentrennung |
| B | Prüfen und Streichen: Tabelle, Hüllen, Prüfansicht, Gruppen, Spalte Auffälligkeiten im Überblick | keine Namen und Adressen in der Antwort, nur zählende Teilnahmen der Aktion, höchste `nr` gilt, Gruppe nur mit gezeigten Kennungen, Zähler sinkt nicht, RLS, nur anfügen |
| C1 | Einfrieren: `pruef_ende`, CHECK-Bedingungen auf `aktion` mit gleicher Prüfung und verständlicher Meldung im Formular (`src/lib/betrieb/aktionen.ts`), Tabellen, `abrechnung_einfrieren`, Knopf, Teil `abrechnung` als erster im Lauf mit Fehlerbehandlung je Aktion, `pruefung` nur mit Abrechnung, Warnung zur Prüffrist auf der Startseite | Betrag gleich TypeScript für viele Fälle, Obergrenze, gestrichene zählen nicht, nach der Freischaltung zurückgezogene Vereine dabei, Vereine ohne Zusage oder mit Rückzug im Entwurf nicht dabei, `gezaehlt`, `gestrichen` und Grundbetrag jederzeit aus `teilnahme` und `teilnahme_streichung` nachrechenbar (Regel 10), Summe `gezaehlt + gestrichen` über alle Vereine = alle zählenden Teilnahmen der Aktion, `abrechnung` und `abrechnung_verein` nur anfügen,  genau einmal auch bei gleichzeitigem Aufruf, Streichen gleichzeitig mit Einfrieren, Bestätigungen der Nachfrist dabei, Lauf friert vor dem Löschen ein, eine scheiternde Aktion hält den Lauf nicht auf, `pruefung` überspringt ohne Abrechnung, Warnung genau ab 7 Tagen, Zeitpunkte nach Europe/Berlin |
| C2 | Sicht nach dem Stichtag: Abschlussseite, Vereinsstand, Art `abrechnung` und Mail an Vereine, Auskunft mit Streichung | Fan sieht eingefrorenen Betrag, Verein sieht Streichungen nur als Zahl und Kategorie, Mail genau einmal je Verein auch zurückgezogen, wartet ohne Ansprechperson, ohne Bankbitte bei 0 €, Abschlussseite und Vereinsstand zeigen nur den eigenen Verein, Auskunft nur die eigene Teilnahme |
| D | Korrekturen und Auszahlungsliste mit CSV und Vermerk | nur anfügen, Summe nie unter 0 auch bei gleichzeitigen Korrekturen, offen nach Nachzahlung, negativ nach Rückforderung und wieder 0 nach „zurückerhalten“, Vermerke mit Vorzeichen nie 0, Verein A sieht keine Abrechnung, Korrektur oder keinen Vermerk von Verein B, CSV-Format mit Maskierung, BOM und Formel-Schutz, keine Bankdaten-Felder |
| E | Verlosung: Ziehung, Lose, Mail, Nachrücken, Übergabe, Ausnahme in `fan_in_frist`, neue Werte je Aktion mit Stand und Freigabeseite, verschärfte CHECK-Bedingung, Warnung zur Löschfrist, Auskunft, neue Version der Teilnahmebedingungen mit Platzhaltern (ENTWURF) | Lostopf genau nach Regeln, kein gestrichenes oder gelöschtes Los, zurückgezogene Vereine dabei, kleiner Topf, mehrere Plätze mit Nachrücken der Reihe nach, einmal je Aktion auch gleichzeitig, Ablehnung nach der Löschfrist, Mail mit Wiederholung, Adresse nie in Antwort oder Protokoll, Löschen auf Wunsch geht immer, danach „Verfallen“ sofort oder „Übergeben“ möglich, übergebenes Los bleibt übergeben, Ziehung in einem Statement, `verlosung_*` nur anfügen, Adresse nur über `intern.betreiber_gewinner_versand`, Links neu und nur als Prüfwert gespeichert, Antwortfrist ab erstem `benachrichtigt`, ohne Verlosung alle vier Werte leer, Verfallen ohne erfolgreichen Versand,  nach `frist_gewinner_tage` kein Nachrücken und keine Mail, Platzhalter der Teilnahmebedingungen gefüllt, Ausnahme für aktive und wartende Lose, erledigte Lose fallen sofort heraus, die Ausnahme endet für alle Lose, wenn alle Plätze übergeben sind oder die Frist abläuft |
| F | Sponsor-Link und Bericht: Erzeugen, Widerrufen, Zwischenstand, Abschlussbericht, Bericht im Betreiberbereich | Token nur als Prüfwert, Ablauf, Widerruf, höchstens ein gültiger Link auch bei gleichzeitigem Erzeugen, `sponsor_stand_link` nur anfügen außer `widerrufen_am` genau einmal, Link zeigt nur seine eigene Aktion, Ratenbegrenzung, Kopfzeilen, nie Personendaten, Bericht nach Stichtag unverändert außer Korrekturzeile und Verlosung |

C1 und E werden beim Bau je in zwei Pull Requests geteilt: C1a (CHECK-Bedingungen, `pruef_ende`, Tabellen, `abrechnung_einfrieren`, Knopf) und C1b (Teil `abrechnung` im Lauf, `pruefung` nur mit Abrechnung, Warnung); Ea (Werte je Aktion, CHECK, Stand, Freigabeseite, Teilnahmebedingungen mit Platzhaltern) und Eb (Ziehung, Mail, Nachrücken, Übergabe, Ausnahme in `fan_in_frist`, Auskunft). Die Tests der Zeile gehen mit dem Teil, den sie prüfen.

Bestehende Tests und Testhelfer ändern sich nur in diesen Fällen, und jeder Pull Request nennt sie:
- `src/lib/db/testdaten.ts` (Ea): `legeAktionAn` mit Verlosung bekommt die vier neuen Werte, ebenso u. a. `src/lib/betrieb/aktionen.test.ts`, `src/lib/db/anmeldung.test.ts` und `src/lib/aktion/aktionsseite.test.ts`,
- Listen aller Tabellen und Funktionen in `rls.test.ts` und `betreiber-rollen.test.ts`,
- die Abschlussseite und der Vereinsstand nach dem Stichtag (C2),
- die Liste der Handlungen im Protokoll und der Arten der Benachrichtigung,
- `src/lib/fan/fristen.test.ts` (C1): Testwerte, die die neuen CHECK-Bedingungen verbieten (etwa Prüffrist 90 bei Löschfrist 30, Prüffrist 0 bei Nachfrist 48), bekommen erlaubte Werte; die Tests zu `pruefung` legen vorher eine Abrechnung an, und ein neuer Test zeigt, dass ohne Abrechnung nichts gelöscht wird,
- `sponsor-freigabe.test.ts` (E): die Listen der Bestandteile und Ausnahmen des Stands um die neuen Spalten.

## 15. Entscheidungen des Inhabers (Interview vom 7. Dezember 2026)

| Nr. | Frage | Entscheidung |
|---|---|---|
| B1 | Umfang | Laufzeit und Abschluss ohne Einladung bestehender Kontakte (K4) |
| B2 | Sichtbare Zahl | Bis zum Stichtag bestätigte Teilnahmen, beim Sponsor „vorläufig“. Ab dem Stichtag überall der eingefrorene Betrag, der Verein sieht dazu die Streichungen mit Grund |
| B3 | Stichtag | Von Hand nach Prüfung, frühestens nach der Nachfrist, bis zum ersten nächtlichen Lauf nach dem Ende der Prüffrist. Warnung 7 Tage vorher. Verpasst, friert der Lauf vor dem Löschen der Prüfmerkmale ein |
| B4 | Prüfansicht | Gruppen ohne Namen und Adressen, einzelne Teilnahme nur mit Domain, Uhrzeit und Kurznummer, Grund aus fester Liste |
| B5 | Korrekturen | Vor dem Stichtag Streichungen aufheben, danach Betrag je Verein plus oder minus mit Grund, Obergrenze gilt nicht automatisch |
| B6 | Verlosung | Plattform zieht Gewinner und 3 Ersatzgewinner, schickt feste Mail mit 14 Tagen Antwortfrist, Betreiber sieht nur Kurznummer, Nachrücken per Knopf, Gewinner bis zur Übergabe höchstens 90 Tage von Löschfristen ausgenommen |
| B7 | Sponsor-Link | Ein Link für Zwischenstand und Bericht, Betreiber verschickt ihn selbst, keine gespeicherte Adresse, gültig bis 90 Tage nach dem Stichtag, widerrufbar |
| B8 | Auszahlungsliste | Seite, CSV und Vermerk „ausgezahlt am“, keine Bankdaten, keine Belege |
| B9 | Überblick | Zusätzliche Spalten je Verein, sortierbar, Startseite mit Summen und nächster Frist, keine Diagramme, keine Erinnerungsmails |
| B10 | Mail an Vereine | Feste Mail am Stichtag über die Benachrichtigungen aus 4a, keine Mail bei Korrekturen |

Vom Inhaber am 7. Dezember 2026 mit „Go“ bestätigt, so wie sie hier stehen (ohne die beiden angebotenen Vereinfachungen zu H2 und H9):

| Nr. | Frage | Vorschlag |
|---|---|---|
| H1 | Fristen passen zusammen | Prüffrist länger als Nachfrist plus eine Stunde; Löschfrist der Fans ohne Werbe-Einwilligung mindestens so lang wie die Prüffrist, bei Verlosung mindestens Prüffrist plus 14 Tage. Sonst lässt sich die Aktion nicht speichern |
| H2 | Werte der Verlosung je Aktion | Preis, Gewinnerzahl und Antwortfrist (Testwert 14 Tage) je Aktion und Teil der Freigabe durch den Sponsor, weil sie in den Teilnahmebedingungen stehen; Frist für Gewinner (Testwert 90 Tage) je Aktion als Löschfrist |
| H3 | Schwellen der Prüfansicht | IP-Prüfwert mindestens 3-mal in der Aktion (mit Zeitspanne), Bestätigung unter 10 Sekunden, als Konstanten im Code; keine Gruppe nach Domain-Anteil |
| H4 | Einfrieren nach der Nachfrist | Frühestens eine Stunde nach dem Ende der Nachfrist, damit keine laufende Bestätigung fehlt |
| H5 | Kleine Zahlen im Bericht | Keine Schwelle, weil nur Zahlen je Verein gezeigt werden |
| H6 | Ersatzlose und Löschfristen (Ergänzung zu B6) | Auch die Fans der wartenden Ersatzlose sind ausgenommen, sonst kann niemand nachrücken. Verfallene und übergebene Lose fallen sofort heraus; sind alle Plätze übergeben, endet die Ausnahme ganz, spätestens nach `frist_gewinner_tage` (Testwert 90). H2 und H6 lösen die festen 14 und 90 Tage aus B6 durch Werte je Aktion ab |
| H7 | Verlosung und zurückgezogene Vereine | Teilnahmen bis zum Rückzug sind im Lostopf, weil die Fans echt mitgemacht haben |
| H8 | Werbe-Einwilligungen im Bericht | Nicht in 4b. Der Bericht zeigt nur gezählt, gestrichen und Beträge. Die Zahl der Werbe-Einwilligungen kommt später, wenn ein Sponsor danach fragt |
| H9 | Vermerk zur Auszahlung mit Betrag (Ergänzung zu B8) | Statt nur „ausgezahlt am“ ein Vermerk mit Datum und Betrag mit Vorzeichen. So zeigt die Liste „offen“ auch nach Nachzahlung oder Rückforderung richtig. Die einfachere Alternative ist nur ein Datum je Verein, Abgleich nach Korrekturen dann außerhalb |
