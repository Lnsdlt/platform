# Plan: Bauschritt 3, Durchstich Verein

Stand: 5. Dezember 2026. Fassung 1, wartet auf deine Freigabe. Gebaut wird erst danach.

Ziel (Produktdefinition, Abschnitt 8): Zusage, Wappen und Farbe, Materialpaket mit KI-Textvorschlägen. Das belegt die KI-Komponente. Der Verein bekommt dafür seinen Zugang (V4: genau eine benannte Ansprechperson) und sieht seinen Stand in Zahlen (V6).

Nicht in diesem Schritt:
- Oberfläche für Betreiber und Sponsor (Schritt 4). Einladungen legt bis dahin ein lokales Skript mit erfundenen Daten an.
- Freigabe durch den Sponsor als Funktion (Schritt 4, S7).
- Echter Anschluss an AWS Bedrock (kein Konto). Gebaut wird die Schnittstelle mit Ersatz in Tests und der festen Vorlage als Rückfall.
- Supabase Storage, Supabase Auth, Brevo und Plausible.
- Gestaltung über eine schlichte Platzhalter-Vorlage hinaus.
- Alles aus Stufe 2 oder „bewusst nie“: eigene Farbregeln je Verein, Kontakte oder Kontaktexport für den Verein, Einladung bestehender Kontakte, eigene Kampagnen des Vereins.

Mit **[H Nr.]** markierte Stellen beruhen auf einer Hypothese. Sie werden so gebaut, gelten aber erst, wenn du sie bestätigst. Mit **[P Nr.]** markierte Stellen sind offene Fragen an dich (Abschnitt 13). F, S, V, Z und R meinen die Checkliste der Produktdefinition.

## 1. Zugang für den Verein (Entscheidung Q1)

- **Anmeldung nur per Link aus einer Mail, ohne Passwort.** Selbst gebaut mit den Bausteinen aus Schritt 2: Prüfwerte, Mail-Schnittstelle, Ratenbegrenzung, Sperre für Produktion. Kein Supabase Auth.
- **Zwei Arten von Links:**
  - Einladung: vom Skript erzeugt, 7 Tage gültig **[H1]**.
  - Login: auf Anfrage, 30 Minuten gültig **[H1]**.
  - Beide gelten nur einmal. In der Datenbank liegt nur ihr Prüfwert, nie das Token selbst.
- **Wie bei der Bestätigung der Fans (P1):** Der Link öffnet eine Seite, angemeldet wird erst per Knopf (POST). So verbraucht ein Mailprogramm, das Links vorab öffnet, den Link nicht.
- **Sitzung:** 7 Tage ab Anmeldung, fest und ohne Verlängerung. Danach braucht es einen neuen Link.
  - Das Cookie ist `HttpOnly`, `SameSite=Lax`, `Path=/`, außer lokal `Secure` mit Präfix `__Host-`.
  - Gespeichert wird nur der Prüfwert des Sitzungs-Tokens.
  - Ein Knopf „Abmelden“ beendet die Sitzung sofort.
  - Wird die Ansprechperson ersetzt, enden alle ihre Sitzungen.
- **Login anfordern** unter `/verein/anmelden`:
  - Die Seite fragt nur nach der Mailadresse und antwortet immer gleich, ob die Adresse bekannt ist oder nicht.
  - Verstecktes Feld und Mindestzeit wie bei der Anmeldung der Fans.
  - Ratenbegrenzung wie P10: höchstens 3 Mails je Adresse und 20 Anfragen je IP in einer Stunde.
- **Server Actions:** Next.js prüft die Herkunft der Anfrage. Jede Aktion prüft zusätzlich die Sitzung selbst und verlässt sich nie auf eine Weiterleitung.
- **Sperre für Produktion** wie in Schritt 2: Login, Zusage, Upload und KI sind in Produktion gesperrt, bis die Abnahme (Schritt 5) erfolgt ist.

## 2. Datenmodell und Mandantentrennung

Neue Tabellen. Jede hat RLS und einen Test dafür (Regel 4).

| Tabelle | Inhalt |
|---|---|
| `ansprechperson` | Verein, Vorname, Nachname, Mail, normalisierte Mail, erstellt, ersetzt am. Genau eine aktive je Verein (eindeutiger Teilindex). |
| `verein_link` | Prüfwert des Tokens, Zweck (`einladung`, `login`), Ansprechperson, gültig bis, verbraucht am |
| `verein_sitzung` | Prüfwert des Tokens, Ansprechperson, Verein, erstellt, läuft ab, beendet am |
| `zusagetext` | Version, Text, Prüfsumme. Unveränderlich wie `einwilligungstext` (Trigger gegen Änderung und Löschen). |
| `zusage` | Verein, Zusagetext, Ansprechperson, Zeitpunkt. Nur anfügen. |
| `vereinsbild` | Verein, Wappen als PNG (bytea), Breite, Höhe, Prüfsumme, Rechte bestätigt am und durch, hochgeladen am. Die jüngste Zeile gilt, ältere bleiben bis zur Löschfrist. |
| `vereinsfarbe` | Verein, Farbwert `#rrggbb`, Schriftfarbe (`schwarz`, `weiss`), gesetzt am und durch. Die jüngste Zeile gilt. |
| `textvorschlag` | Aktion je Verein, Kanal (`whatsapp`, `instagram`, `aushang`), Tonlage, Rahmentext, Quelle (`vorlage`, `ki`), bei KI Modell und Zeitpunkt, Prüfergebnis, freigegeben am und durch. Nur anfügen, eine Freigabe ist ein Eintrag. |
| `ki_aufruf` | Aktion je Verein, Zeitpunkt, Ergebnis (`ok`, `abgelehnt`, `fehler`). Ohne Prompt und Antwort, nur für die Begrenzung (Abschnitt 6). |

Mandantentrennung:
- **Neue Rolle `verein_zugang`.** Die Rolle `fan_vorgang` aus Schritt 2 darf im Vereinskontext Fan-Zeilen lesen. Deshalb nutzt der Vereinszugang sie nicht.
  - `verein_zugang` hat kein Leserecht auf `fan`, `teilnahme`, `link_token`, `einwilligung_ereignis` und die Prüftabellen.
  - Ein Test belegt das für jede dieser Tabellen (Regel 7, V6).
- **Jeder Vorgang des Vereins** läuft über SECURITY-DEFINER-Funktionen in `intern`, mit `search_path=''`. Sie bekommen den Prüfwert der Sitzung, ermitteln daraus selbst den Verein und geben nur dessen Daten heraus. Den Verein bestimmt nie eine Eingabe.
- **Tests für Mandantentrennung:** Sitzung von Verein A liest, ändert und lädt nichts von Verein B. Eine abgelaufene, beendete oder fremde Sitzung bekommt nichts. Die RLS-Liste in `src/lib/db/rls.test.ts` wird um die neuen Tabellen und Funktionen erweitert.
- **Keine Bankverbindung** (Regel 13): kein Feld, keine Tabelle, kein Formular. Ein Test sucht im Schema nach Spalten wie `iban`, `bic`, `konto` und schlägt bei einem Treffer fehl.

## 3. Zusage (Entscheidung Q6)

- **Zusagetext:** versioniert und unveränderlich. Bis der Anwalt ihn freigibt, beginnt er mit „ENTWURF, nicht rechtsgeprüft.“ (V10 ist extern).
- **Inhalt des Entwurfs:**
  - Geld je bestätigter Teilnahme bis zur Obergrenze, Werte aus der Aktion.
  - Auszahlung durch Hometurf nach dem Ende.
  - Der Verein sieht nur Zahlen.
  - Pflichten: Material verteilen, keine erfundenen Teilnahmen.
  - Hinweis: „Deine Bankverbindung schickst du per Mail an Hometurf. In der Plattform wird sie nicht gespeichert.“
- **Gespeichert werden** Version des Zusagetextes, Zeitpunkt und Ansprechperson. Zusätzlich wird `aktion_je_verein.zugesagt_am` gesetzt, das die Aktionsseite aus Schritt 2 schon prüft.
- **Zweite Aktion (Z3):** Die Zusage gilt weiter, solange der Zusagetext dieselbe Version hat. Bei einer neuen Version sagt der Verein einmal neu zu. Wappen und Farbe bleiben erhalten.
- **Kein Widerruf der Zusage in der Plattform.** Rückzug läuft per Mail an Hometurf und wird in Schritt 4 vom Betreiber eingetragen **[P1]**.

## 4. Wappen und Farbe (Entscheidungen Q4 und Q5)

Wappen:
- **Dateien:** nur PNG und JPEG, höchstens 2 MB.
  - Geprüft wird an den ersten Bytes der Datei, nicht am Namen oder an der Angabe des Browsers.
  - Pixelzahl begrenzt gegen Dekompressionsbomben.
- **Neu berechnet mit `sharp`:** Der Server rechnet jedes Bild neu und speichert es als PNG ohne Metadaten, höchstens 1000 Pixel breit. Die Originaldatei wird nie gespeichert und nie ausgeliefert.
- **Rechte-Häkchen** ist Pflicht: „Wir dürfen dieses Wappen für die Aktion nutzen.“
- **Speicherort** bis Supabase: in der Datenbank. Ausgeliefert nur über eine Route mit `Content-Type: image/png`, `X-Content-Type-Options: nosniff` und eigener Prüfsumme im Pfad.

Farbe:
- **Genau eine Hauptfarbe** als `#rrggbb`.
- **Schriftfarbe automatisch:** Der Code berechnet den Kontrast nach WCAG und setzt die Schrift auf der Farbe schwarz oder weiß, je nachdem, was besser lesbar ist.
- **Keine zweite Farbe, keine eigenen Schriften.**
- **Einsatz:** als Akzent im Material und auf der Aktionsseite des Vereins.

## 5. Materialpaket (Entscheidungen Q2 und Q3)

Das Paket besteht aus drei Texten, dem QR-Aushang und einem Bild für soziale Medien.

Feste Bausteine:
- **Was der Code einsetzt, nie die KI:**
  - Vereinsname, Sponsorname, Betrag je Teilnahme, Obergrenze, Zeitraum.
  - Link zur Aktionsseite.
  - Kennzeichnung als Werbung: „Anzeige“ oder „#Werbung“ für soziale Medien, je Kanal fest. Endgültig klärt das der Anwalt **[P2]**.
- **Vorlage:** Ein Text ist ein Rahmen mit Platzhaltern wie `{betrag}` und `{link}`. Erst beim Anzeigen setzt der Code die Werte aus der Aktion ein.

Feste Vorlage als Rückfall:
- **Je Kanal mindestens zwei Tonlagen,** zum Beispiel „locker“ und „sachlich“ **[H2]**.
- **Versioniert wie die Einwilligungstexte.** Diese Vorlagen gibt der Sponsor einmal frei (S7). Die Funktion dafür kommt in Schritt 4, bis dahin gelten sie als Entwurf.

Bilder:
- **QR-Aushang:** PNG im Seitenverhältnis A4 zum Ausdrucken. Darauf Wappen, Vereinsfarbe, Aushangtext und QR-Code zur Aktionsseite.
- **Bild für soziale Medien:** quadratisches PNG mit Wappen, Farbe, Betrag und Sponsorname.
- **Erzeugt mit `ImageResponse` aus `next/og`** (Satori, in Next.js enthalten). Kein PDF in Stufe 1 **[H3]**.
- **Ohne KI,** wie es die Produktdefinition für Grafiken verlangt.
- **Layout als schlichter Platzhalter** in einer einzigen austauschbaren Datei, ohne eigene Gestaltungsentscheidungen. Sie wird ersetzt, sobald du ein Design freigibst.

## 6. KI-Textvorschläge

- **Schnittstelle** `textvorschlagen(eingabe) → Rahmentext`. Es gibt zwei Umsetzungen:
  - `ersatz`: in Tests und lokal, liefert feste Antworten.
  - `bedrock`: Claude über AWS Bedrock mit EU-Profil. Bleibt ausgeschaltet, bis das Konto da ist. Modellwahl beim Anschluss nach aktuellem Stand.
- **Eingabe an die KI:**
  - Nur Kanal, Tonlage, Sportart und die Platzhalter.
  - Keine Fan-Daten (Regel 3), keine Daten der Ansprechperson, kein Name des Vereins oder Sponsors und keine freie Eingabe des Vereins.
  - So gibt es keinen Weg für versteckte Anweisungen in den Aufruf.
  - Ein Test prüft die Eingabe gegen eine Liste erlaubter Felder.
- **Prüfung jedes Vorschlags, bevor ihn der Verein sieht:**
  - Alle Pflicht-Platzhalter kommen genau einmal vor.
  - Keine Ziffern, Geldbeträge, Daten, Links, Mailadressen und `#`-Begriffe außer den Platzhaltern.
  - Höchstlänge je Kanal.
  - Fällt die Prüfung durch oder antwortet die KI nicht, kommt die feste Vorlage. Der Verein sieht dann den Hinweis „Vorschlag nicht verfügbar, hier die Vorlage“.
- **Kennzeichnung:** Gespeichert wird, dass und mit welchem Modell ein Text KI-erzeugt ist.
- **Freigabe:** Kein Text gilt als freigegeben, bevor die Ansprechperson ihn ausdrücklich freigibt (ein Mensch gibt frei). Erst ein freigegebener Text erscheint im Materialpaket zum Kopieren. Eine Bearbeitung des Textes durch den Verein ist in Stufe 1 nicht vorgesehen **[P3]**.
- **Begrenzung gegen Kosten und Missbrauch:** höchstens 10 KI-Aufrufe je Verein und Aktion **[H4]**, gezählt aus `ki_aufruf`. Danach nur noch feste Vorlagen.
- **Sponsor (Entscheidung Q3):** Eine Einzelfreigabe durch den Sponsor entfällt. Die Fakten setzt immer der Code ein, die KI formuliert nur den Rahmen.

## 7. Was der Verein sieht

- **Bereich `/verein`:** Der Zugang führt durch drei Schritte, die je Aktion abgehakt werden: Zusage, Wappen und Farbe, Material.
- **Stand in Zahlen je Aktion:** bestätigte Teilnahmen und Geldbetrag, berechnet wie der Geldzähler aus Schritt 2 aus den Teilnahme-Datensätzen (Regel 10), mit Obergrenze.
- **Keine Namen, keine Adressen, keine Listen und kein Export** (Regel 7, V6). Ein Test prüft die Antwort der Funktion gegen eine Liste erlaubter Felder.
- **Teilen:** Link zur Aktionsseite zum Kopieren.

## 8. Datenschutz der Ansprechperson

- **Personendaten:** Name und Mail der Ansprechperson sind Personendaten. Es gelten RLS, Prüfwerte statt Tokens und erfundene Daten in Tests (Regel 2).
- **Auskunft:** Die Ansprechperson sieht ihre eigenen gespeicherten Daten im Bereich `/verein` **[H5]**.
- **Löschen und Ersetzen:**
  - Löschen läuft in Stufe 1 per Mail an Hometurf.
  - Ersetzen läuft per Skript (Schritt 4 als Oberfläche).
  - Beim Ersetzen bleiben Zusage und Freigaben als Nachweis mit der Kennung der Person erhalten. Name und Mail werden nach einer Frist entfernt **[P4]**.
- **Fristen** laufen über `fristen` aus Schritt 2, ergänzt um einen Teil `verein`:
  - abgelaufene Links und Sitzungen,
  - alte Wappen nach dem Ersetzen,
  - Daten ersetzter Ansprechpersonen nach Frist.

## 9. Oberfläche

Kein Designsystem freigegeben (CLAUDE.md). Daher schlichtes, semantisches HTML ohne eigene Gestaltung, wie in Schritt 2 (P4). Material-Bilder siehe Abschnitt 5. Vier Designentwürfe zur Auswahl mache ich erst, wenn du ein Design für Material oder Seiten beauftragst.

## 10. Reihenfolge, jeweils Tests zuerst

Je Abschnitt ein eigener Branch und ein Pull Request, aufeinander aufbauend, wie P8 in Schritt 2.

| Nr. | Branch | Thema | Tests zuerst für |
|---|---|---|---|
| A | `claude/schritt3-a-zugang` | Ansprechperson, Einladungsskript, Login-Link, Sitzung, Abmelden, Sperre | Link genau einmal auch gleichzeitig, Ablauf, neutrale Antwort, Ratenbegrenzung, Sitzung fremd oder abgelaufen, Rolle `verein_zugang` ohne Zugriff auf Fan-Daten |
| B | `-b-zusage` | Zusagetext, Zusage, Stand in Zahlen | Unveränderlicher Zusagetext, Zusage einmal je Version, Zahlen gleich Geldzähler, nur erlaubte Felder, Mandantentrennung, kein Bankfeld im Schema |
| C | `-c-wappen-farbe` | Upload, Neuberechnung, Farbe, Auslieferung | Formatprüfung an den Bytes, Größe, Metadaten entfernt, Rechte-Häkchen, Kontrastwahl, fremder Verein |
| D | `-d-material` | Feste Vorlagen, Bausteine, QR-Code, Aushang und Bild | Bausteine aus der Aktion, Werbekennzeichnung je Kanal, QR-Code führt zur richtigen Seite, Cent korrekt als Euro |
| E | `-e-ki` | KI-Schnittstelle, Ersatz, Prüfung, Rückfall, Freigabe, Begrenzung | Keine Fan-Daten und keine freie Eingabe im Aufruf, Rückfall bei Fehler und bei falscher Zahl, Kennzeichnung, Freigabe durch Menschen, Begrenzung |

Vor jedem Push laufen `npm run lint`, `npm run typecheck`, `npm test` und `npm run build`. Vor jedem Pull Request prüft ein unabhängiger Agent gegen CLAUDE.md, die Produktdefinition und diesen Plan.

## 11. Neue Abhängigkeiten

- **`sharp`:** Neuberechnung der Wappen.
  - Liegt schon als optionale Abhängigkeit von Next.js im Projekt. Wird ausdrücklich eingetragen, auf dieselbe Version wie bei Next.js.
  - Ohne Installationsskript (vorgebaute Pakete `@img/*`). Ich sehe es vor der Übernahme durch.
- **QR-Code: ein kleines Paket ohne Abhängigkeiten und ohne Installationsskripte,** etwa `qrcode-generator`. Ich sehe es vor der Übernahme durch und begründe es im Pull Request. Ein eigener QR-Encoder wäre mehr Code und fehleranfälliger.
- **Kein AWS-SDK in diesem Schritt.** Der Bedrock-Anschluss kommt mit dem Konto und wird dann eigens begründet.
- **Satori** über `next/og`, ohne neues Paket.

## 12. Neue Umgebungsvariablen

Nur Namen und erkennbar unkritische Beispielwerte in `.env.example`.

- `SITZUNG_SCHLUESSEL`: Schlüssel für Prüfwerte von Sitzungen und Vereinslinks, mindestens 32 Zeichen, verschieden von den anderen.
- `KI_ANBIETER`: `ersatz` (lokal und Tests) oder später `bedrock`.

## 13. Entscheidungen des Inhabers (5. Dezember 2026)

| Nr. | Frage | Entscheidung |
|---|---|---|
| Q1 | Login | Link aus einer Mail ohne Passwort, selbst gebaut, Sitzung 7 Tage. |
| Q2 | Gestaltung | Schlichter Platzhalter in einer austauschbaren Datei, bis ein Design freigegeben ist. |
| Q3 | KI und Sponsor | Feste Bausteine setzt der Code ein, die KI formuliert nur den Rahmen, der Verein gibt frei. Keine Einzelfreigabe durch den Sponsor. |
| Q4 | Wappen | PNG und JPEG bis 2 MB, neu berechnet ohne Metadaten, höchstens 1000 Pixel breit, Rechte-Häkchen, in der Datenbank bis Supabase. |
| Q5 | Farbe | Eine Hauptfarbe, Schrift darauf je nach Kontrast schwarz oder weiß. |
| Q6 | Einladung und Zusage | Einladung per Skript, Zusagetext versioniert als Entwurf, danach Zahlen und Material. Wappen, Farbe und Zusage bleiben für eine zweite Aktion. |

Offen, bitte bestätigen oder ändern:

| Nr. | Frage | Vorschlag |
|---|---|---|
| H1 | Gültigkeit der Links | Einladung 7 Tage, Login 30 Minuten |
| H2 | Tonlagen | Je Kanal „locker“ und „sachlich“ |
| H3 | Format des Aushangs | PNG in A4, kein PDF |
| H4 | KI-Begrenzung | 10 Aufrufe je Verein und Aktion, als Betriebseinstellung |
| H5 | Auskunft der Ansprechperson | Eigene Daten im Bereich `/verein` |
| P1 | Rückzug einer Zusage | Per Mail an Hometurf, eingetragen in Schritt 4 |
| P2 | Werbekennzeichnung | „Anzeige“ auf dem Aushang, „#Werbung“ in WhatsApp und Instagram. Endgültig klärt das der Anwalt. |
| P3 | Text selbst bearbeiten | In Stufe 1 nicht. Sonst müssten bearbeitete Texte erneut geprüft werden. |
| P4 | Frist für Daten ersetzter Ansprechpersonen | Name und Mail nach 90 Tagen entfernt, als Betriebseinstellung |
