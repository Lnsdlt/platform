# Plan: Bauschritt 3, Durchstich Verein

Stand: 5. Dezember 2026. Fassung 2, nach einer unabhängigen Prüfung gegen CLAUDE.md, die Produktdefinition und den bestehenden Code. Wartet auf deine Freigabe. Gebaut wird erst danach.

Ziel (Produktdefinition, Abschnitt 8): Zusage, Wappen und Farbe, Materialpaket mit KI-Textvorschlägen. Das belegt die KI-Komponente. Der Verein bekommt dafür seinen Zugang (V4: genau eine benannte Ansprechperson) und sieht seinen Stand in Zahlen (V6).

Nicht in diesem Schritt:
- Oberfläche für Betreiber und Sponsor (Schritt 4). Einladungen legt bis dahin ein lokales Skript mit erfundenen Daten an.
- Freigabe durch den Sponsor als Funktion (Schritt 4, S7).
- Echter Anschluss an AWS Bedrock (kein Konto). Gebaut wird die Schnittstelle mit Ersatz in Tests und der festen Vorlage als Rückfall.
- Supabase Storage, Supabase Auth, Brevo und Plausible.
- Gestaltung über eine schlichte Platzhalter-Vorlage hinaus. Wappen und Farbe erscheinen deshalb noch nicht auf der Aktionsseite der Fans. Das kommt mit dem Designsystem.
- Einladung bestehender Kontakte zu einer weiteren Aktion (Stufe 1, aber nicht Schritt 3).
- Farbregeln je Verein (Stufe 1): Hier kommt nur der Teil aus Q5, eine Hauptfarbe mit Schrift nach Kontrast. Weitere Regeln warten auf das Designsystem.
- Stufe 2 und „bewusst nie“ bleiben ausgeschlossen: eigene Kampagnen des Vereins, Kontakte oder Kontaktexport für den Verein, Import alter Mitgliederlisten, KI bei Logos und Grafiken.

Mit **[H Nr.]** markierte Stellen beruhen auf einer Hypothese. Sie werden so gebaut, gelten aber erst, wenn du sie bestätigst. Mit **[P Nr.]** markierte Stellen sind offene Fragen an dich (Abschnitt 13). F, S, V, Z und R meinen die Checkliste der Produktdefinition.

Vor dem Code lese ich die passenden Teile der Next.js-Doku in `node_modules/next/dist/docs/` (AGENTS.md): Server Actions, `cookies`, Route Handler und `ImageResponse`.

## 1. Zugang für den Verein (Entscheidung Q1)

- **Anmeldung nur per Link aus einer Mail, ohne Passwort.** Selbst gebaut mit den Bausteinen aus Schritt 2: Prüfwerte, Mail-Schnittstelle, Ratenbegrenzung, Sperre für Produktion. Kein Supabase Auth.
- **Zwei Arten von Links:**
  - Einladung: vom Skript erzeugt.
  - Login: auf Anfrage.
  - Beide gelten nur einmal. In der Datenbank liegt nur ihr Prüfwert, nie das Token selbst.
  - Die Gültigkeit beider Links und die Dauer der Sitzung sind Betriebseinstellungen in `betrieb_einstellung`, ohne Standardwert. Testdaten: Einladung 7 Tage, Login 30 Minuten **[H1]**, Sitzung 7 Tage (Q1).
- **Token im Fragment:** Der Link lautet `/verein/login#<token>`. Das Fragment schickt der Browser nicht an den Server, also landet das Token in keinem Zugriffsprotokoll.
  - Die Seite zeigt einen Knopf „Anmelden“. Erst der Knopf schickt das Token per POST, wie bei der Bestätigung der Fans (P1). So verbraucht ein Mailprogramm, das Links vorab öffnet, den Link nicht.
  - Dafür braucht die Seite ein kleines Stück Code im Browser, das das Fragment in das Formular übernimmt.
- **Sitzung:**
  - Gilt fest ab Anmeldung, ohne Verlängerung. Danach braucht es einen neuen Link.
  - Cookie mit `HttpOnly`, `SameSite=Lax`, `Path=/`. Außer lokal zusätzlich `Secure` und Präfix `__Host-`.
  - Gespeichert wird nur der Prüfwert des Sitzungs-Tokens.
  - Ein Knopf „Abmelden“ beendet die Sitzung sofort.
  - Wird die Ansprechperson ersetzt, enden alle ihre Sitzungen, und ihre offenen Links werden ungültig.
- **Login anfordern** unter `/verein/anmelden`:
  - Die Seite fragt nur nach der Mailadresse und antwortet immer gleich, ob die Adresse bekannt ist oder nicht.
  - Gesucht wird exakt, ohne Groß- und Kleinschreibung, nicht über die normalisierte Adresse aus P2. Der Link geht nur an die gespeicherte Adresse der Ansprechperson. So bekommt `name+x` nie den Zugang von `name`.
  - Verstecktes Feld und Mindestzeit wie bei der Anmeldung der Fans.
  - **Eigene Ratenbegrenzung:** neue Arten `verein_login_adresse` und `verein_login_ip` mit eigenen Grenzwerten in `betrieb_einstellung`. Testdaten: 3 je Adresse und 20 je IP in einer Stunde. Ein Test belegt, dass sich die Zähler von Fans und Vereinen nicht beeinflussen. Sonst sperren etwa 20 Fan-Anmeldungen im WLAN des Vereinsheims den Login.
- **Schutz gegen fremde Formulare (CSRF):** `SameSite=Lax` plus die Herkunftsprüfung von Next.js für Server Actions. Jede Aktion prüft zusätzlich die Sitzung selbst und verlässt sich nie auf eine Weiterleitung. Ein Test schickt eine Aktion ohne gültige Sitzung.
- **Sperre für Produktion** wie in Schritt 2: Login, Zusage, Upload und KI sind in Produktion gesperrt, bis die Abnahme (Schritt 5) erfolgt ist.
- **Einladungsskript** (`npm run verein:einladen`):
  - Verbindet wie `db:vorbereiten` über `src/lib/db/ziel.ts` nur mit localhost und bricht bei `APP_UMGEBUNG=produktion` ab (Regel 8).
  - Legt Verein, Ansprechperson und `aktion_je_verein` mit erfundenen Daten an.
  - Schreibt die Einladungsmail über die Mail-Schnittstelle, lokal in `.mails/`.

## 2. Datenmodell und Mandantentrennung

Neue Tabellen. Jede hat in derselben Migration RLS (`enable` und `force`), ein `revoke all` für `public`, `anon`, `authenticated` und `service_role` und einen Test dafür (Regel 4).

| Tabelle | Inhalt |
|---|---|
| `ansprechperson` | Verein, Vorname, Nachname, Mail, erstellt, ersetzt am. Genau eine aktive je Verein (eindeutiger Teilindex). `unique (id, verein_id)` |
| `verein_link` | Prüfwert des Tokens, Zweck (`einladung`, `login`), Ansprechperson, gültig bis, verbraucht am |
| `verein_sitzung` | Prüfwert des Tokens, Ansprechperson und Verein (zusammengesetzter Fremdschlüssel auf `ansprechperson (id, verein_id)`), erstellt, läuft ab, beendet am |
| `zusagetext` | Version, Text, Prüfsumme. Unveränderlich wie `einwilligungstext` (Trigger gegen Ändern, Löschen und Leeren). |
| `zusage` | `aktion_je_verein`, Zusagetext, Ansprechperson, Zeitpunkt, Art (`erteilt`, `uebernommen`), bei Übernahme die Zusage, aus der sie stammt. Dazu die **Momentaufnahme** der angezeigten Werte: Betrag je Teilnahme in Cent, Obergrenze in Cent, Beginn, Ende, Sponsorname. Nur anfügen. |
| `vereinsbild` | Verein, Wappen als PNG (bytea), Breite, Höhe, Prüfsumme, Rechte bestätigt am und durch, hochgeladen am. Die jüngste Zeile gilt. |
| `vereinsfarbe` | Verein, Farbwert `#rrggbb`, Schriftfarbe (`schwarz`, `weiss`), gesetzt am und durch. Die jüngste Zeile gilt. |
| `textvorschlag` | Aktion je Verein, Kanal (`whatsapp`, `instagram`, `aushang`), Tonlage, Rahmentext, Quelle (`vorlage`, `ki`), bei KI Modell und Zeitpunkt, Prüfergebnis, freigegeben am und durch. Nur anfügen, eine Freigabe ist ein Eintrag. |
| `ki_aufruf` | Aktion je Verein, Zeitpunkt, Ergebnis (`ok`, `abgelehnt`, `fehler`). Ohne Prompt und Antwort, nur für die Begrenzung (Abschnitt 6). |

Neue Spalten in `betrieb_einstellung`, ohne Standardwert: Gültigkeit von Einladung und Login, Dauer der Sitzung, Grenzwerte der Login-Ratenbegrenzung, KI-Aufrufe je Verein und Aktion (H4), Frist für alte Wappen (H6), Frist für Daten ersetzter Ansprechpersonen (P4).

**Neue Rolle `verein_zugang`.** Die Rolle `fan_vorgang` aus Schritt 2 darf im Vereinskontext Fan-Zeilen lesen. Deshalb nutzt der Vereinszugang sie nicht.
- **Merkmale:** NOLOGIN, NOINHERIT, kein BYPASSRLS, Eigentümerin von nichts. Nur `hometurf_server` darf in sie wechseln.
- **Rechte:**
  - Kein Recht auf irgendeine Tabelle, auch nicht auf die neuen.
  - Insbesondere kein Leserecht auf `fan`, `teilnahme`, `link_token`, `einwilligung_ereignis` und die Prüftabellen. Ein Test belegt das je Tabelle (Regel 7, V6).
  - Alles läuft über SECURITY-DEFINER-Funktionen in `intern` mit `search_path=''`. Ausführen dürfen sie nur `verein_zugang`, alle anderen Rollen sind ausgeschlossen.
  - Jede Funktion bekommt den Prüfwert der Sitzung, ermittelt daraus selbst den Verein und gibt nur dessen Daten heraus. Den Verein bestimmt nie eine Eingabe.
  - Weil die Eigentümerin der Funktionen BYPASSRLS hat, schützt beim Schreiben der ausdrückliche Filter nach Verein in jeder Funktion, wie seit Abschnitt C in Schritt 2. Tests prüfen ihn für jede Funktion.
- **Anpassung des Bestands:**
  - Die Prüfung in der Migration `grundlage` erlaubt bisher nur die Mitgliedschaft von `hometurf_server` in `fan_vorgang`. Da Rollen für den ganzen Server gelten, würde jede frische Testdatenbank sonst an `grundlage` scheitern.
  - Ich passe die Prüfung in `grundlage` selbst an, sodass sie auch `verein_zugang` erlaubt. Das geht, weil auf Supabase noch nichts angewendet ist. Begründet wird das im Pull Request.
  - Nachgezogen werden die Rollentests in `rls.test.ts`, ein eigener Helfer `imVereinszugang` neben `imVereinsvorgang` und der Abschnitt „Rollen der Anwendung“ in `docs/umgebungen.md`.
- **Tests für Mandantentrennung:**
  - Eine Sitzung von Verein A liest, ändert und lädt nichts von Verein B.
  - Eine abgelaufene, beendete oder fremde Sitzung bekommt nichts.
  - Eine Abfrage ohne Rollenwechsel scheitert.
  - Die RLS-Liste in `rls.test.ts` wird um alle neuen Tabellen und Funktionen erweitert.
- **Keine Bankverbindung** (Regel 13): kein Feld, keine Tabelle, kein Formular. Ein Test sucht im Schema nach Spalten wie `iban`, `bic`, `konto`, `bank` und schlägt bei einem Treffer fehl.

## 3. Zusage (Entscheidung Q6)

- **Zusagetext:** versioniert und unveränderlich. Bis der Anwalt ihn freigibt, beginnt er mit „ENTWURF, nicht rechtsgeprüft.“ (V10 ist extern).
- **Inhalt des Entwurfs:**
  - Geld je bestätigter Teilnahme bis zur Obergrenze, mit den Werten der Aktion.
  - Auszahlung durch Hometurf nach dem Ende.
  - Der Verein sieht nur Zahlen.
  - Pflichten: Material verteilen, keine erfundenen Teilnahmen.
  - Hinweis: „Deine Bankverbindung schickst du per Mail an Hometurf. In der Plattform wird sie nicht gespeichert.“
- **Gespeichert werden** je `aktion_je_verein`: Zusagetext, Ansprechperson, Zeitpunkt und die Momentaufnahme von Betrag, Obergrenze, Zeitraum und Sponsor, so wie sie angezeigt wurden. Zusätzlich wird `aktion_je_verein.zugesagt_am` gesetzt, das die Aktionsseite aus Schritt 2 schon prüft.
- **Änderung nach der Zusage:** Ändern sich Betrag, Obergrenze, Zeitraum oder Sponsor einer Aktion im Entwurf nach einer Zusage, setzt ein Trigger `zugesagt_am` zurück, und der Verein muss neu zusagen. Ein Test belegt das. Nach der Freischaltung sind die Werte ohnehin gesperrt (Schritt 2).
- **Zweite Aktion (Z3):**
  - Die Zusage bleibt. Wird der Verein in eine weitere Aktion aufgenommen (Skript, ab Schritt 4 die Oberfläche) und gilt noch dieselbe Version des Zusagetextes, legt das System eine Zusage der Art `uebernommen` an, mit Momentaufnahme der neuen Werte und Verweis auf die ursprüngliche Zusage.
  - Die Ansprechperson bekommt eine Mail mit den neuen Werten.
  - Bei einer neuen Version des Zusagetextes sagt der Verein einmal aktiv neu zu.
  - Wappen und Farbe gelten je Verein und bleiben ohnehin.
  - Ob die Mail einen Widerspruch ermöglichen soll, ist offen **[P5]**.
- **Kein Widerruf der Zusage in der Plattform.** Ein Rückzug läuft per Mail an Hometurf und wird in Schritt 4 vom Betreiber eingetragen **[P1]**.

## 4. Wappen und Farbe (Entscheidungen Q4 und Q5)

Wappen:
- **Dateien:** nur PNG und JPEG, höchstens 2 MB.
  - Geprüft wird an den ersten Bytes der Datei, nicht am Namen oder an der Angabe des Browsers.
- **Neu berechnet mit `sharp`:**
  - `limitInputPixels` ist ausdrücklich gesetzt, gegen Dekompressionsbomben.
  - Bei JPEG wird zuerst die gespeicherte Ausrichtung angewendet (`rotate()`).
  - Gespeichert wird ein PNG ohne Metadaten, höchstens 1000 Pixel breit. Die Originaldatei wird nie gespeichert und nie ausgeliefert.
- **Größe der Anfrage:** Server Actions nehmen standardmäßig höchstens 1 MB an. `experimental.serverActions.bodySizeLimit` wird auf `3mb` gesetzt, mit Spielraum für den Aufbau der Anfrage.
  - Das gilt für alle Server Actions, also auch die Formulare der Fans. Deren Felder prüfen ihre Länge weiterhin selbst.
  - Tests: 2 MB werden angenommen, knapp darüber abgewiesen.
- **Rechte-Häkchen** ist Pflicht: „Wir dürfen dieses Wappen für die Aktion nutzen.“
- **Speicherort** bis Supabase: in der Datenbank. Ausgeliefert nur über eine Route mit `Content-Type: image/png`, `X-Content-Type-Options: nosniff` und der Prüfsumme im Pfad.
- **Ältere Wappen** nach dem Ersetzen werden nach einer Frist gelöscht (Betriebseinstellung, Testdaten 30 Tage **[H6]**).

Farbe:
- **Genau eine Hauptfarbe** als `#rrggbb`.
- **Schriftfarbe automatisch:** Der Code berechnet den Kontrast nach WCAG und setzt die Schrift auf der Farbe schwarz oder weiß, je nachdem, was besser lesbar ist.
- **Keine zweite Farbe, keine eigenen Schriften.**
- **Einsatz:** im Material (Abschnitt 5) und im Bereich `/verein` als Vorschau. Auf der Aktionsseite der Fans erst mit dem Designsystem.

## 5. Materialpaket (Entscheidungen Q2 und Q3)

Das Paket besteht aus drei Texten, dem QR-Aushang und einem Bild für soziale Medien.

Feste Bausteine:
- **Was der Code einsetzt, nie die KI:**
  - Vereinsname, Sponsorname, Betrag je Teilnahme, Obergrenze, Zeitraum.
  - Link zur Aktionsseite.
  - Kennzeichnung als Werbung, je Kanal fest **[P2]**.
- **Vorlage:** Ein Text ist ein Rahmen mit Platzhaltern wie `{betrag}` und `{link}`. Erst beim Anzeigen setzt der Code die Werte aus der Aktion ein.
- **Zuständigkeit der Platzhalter:** Was zum Kampagnentyp gehört, also `{betrag}` und `{obergrenze}`, liefert der Kampagnentyp „Geld je Teilnahme“ über seine feste Schnittstelle unter `src/kampagnentypen/`. Allgemeine Platzhalter wie `{verein}`, `{sponsor}`, `{zeitraum}` und `{link}` liefert das Materialpaket.
- **Beträge** werden aus Cent (Ganzzahl) erst bei der Anzeige in Euro umgewandelt (Regel 14).

Feste Vorlage als Rückfall:
- **Je Kanal mindestens zwei Tonlagen,** zum Beispiel „locker“ und „sachlich“ **[H2]**.
- **Versioniert wie die Einwilligungstexte.** Diese Vorlagen gibt der Sponsor einmal frei (S7). Die Funktion dafür kommt in Schritt 4, bis dahin gelten sie als Entwurf.

Bilder:
- **QR-Aushang:** PNG in A4 mit 1240 × 1754 Pixeln (150 dpi). Darauf Wappen, Vereinsfarbe, Aushangtext und QR-Code zur Aktionsseite. Kein PDF in Stufe 1 **[H3]**.
- **Bild für soziale Medien:** quadratisches PNG, 1080 × 1080 Pixel, mit Wappen, Farbe, Betrag und Sponsorname.
- **Erzeugt mit `ImageResponse` aus `next/og`** (Satori, in Next.js enthalten):
  - Nur Flexbox.
  - Das Wappen wird zur Laufzeit aus der Datenbank geladen, nicht ins Bundle gepackt.
  - Ein Test prüft, dass Umlaute und ß richtig erscheinen. Sonst liefern wir eine Schrift mit freier Lizenz mit (ttf, otf oder woff), begründet im Pull Request.
- **Ohne KI,** wie es die Produktdefinition für Grafiken verlangt.
- **Layout als schlichter Platzhalter** in einer einzigen austauschbaren Datei, ohne eigene Gestaltungsentscheidungen. Sie wird ersetzt, sobald du ein Design freigibst.

## 6. KI-Textvorschläge

- **Schnittstelle** `textvorschlagen(eingabe) → Rahmentext`. Es gibt zwei Umsetzungen:
  - `ersatz`: in Tests und lokal, liefert feste Antworten.
  - `bedrock`: Claude über AWS Bedrock mit EU-Profil. Bleibt ausgeschaltet, bis das Konto da ist. Modellwahl beim Anschluss nach aktuellem Stand.
- **Eingabe an die KI:**
  - Nur Kanal, Tonlage und die Liste der Platzhalter, alles aus festen Wertelisten.
  - Keine Fan-Daten (Regel 3), keine Daten der Ansprechperson, kein Name des Vereins oder Sponsors und keine freie Eingabe des Vereins.
  - So gibt es keinen Weg für versteckte Anweisungen in den Aufruf.
  - Ein Test prüft die Eingabe gegen eine Liste erlaubter Felder und Werte.
- **Prüfung jedes Vorschlags, bevor ihn der Verein sieht:**
  - Alle Pflicht-Platzhalter kommen genau einmal vor, unbekannte Platzhalter gar nicht.
  - Keine Ziffern, Geldbeträge, Daten, Links, Mailadressen und `#`-Begriffe außer den Platzhaltern.
  - Höchstlänge je Kanal.
  - Fällt die Prüfung durch oder antwortet die KI nicht, kommt die feste Vorlage. Der Verein sieht dann den Hinweis „Vorschlag nicht verfügbar, hier die Vorlage“.
- **Kennzeichnung:** Gespeichert wird, dass und mit welchem Modell ein Text KI-erzeugt ist.
- **Freigabe:** Kein Text gilt als freigegeben, bevor die Ansprechperson ihn ausdrücklich freigibt (ein Mensch gibt frei). Erst ein freigegebener Text erscheint im Materialpaket zum Kopieren. Eine Bearbeitung des Textes durch den Verein ist in Stufe 1 nicht vorgesehen **[P3]**.
- **Begrenzung gegen Kosten und Missbrauch:**
  - Höchstzahl der KI-Aufrufe je Verein und Aktion als Betriebseinstellung, Testdaten 10 **[H4]**, danach nur noch feste Vorlagen.
  - Zählen und Eintragen in `ki_aufruf` laufen unter einer Sperre der Zeile in `aktion_je_verein`. Ein Test mit gleichzeitigen Aufrufen belegt die Grenze.
- **Sponsor (Entscheidung Q3):** Eine Einzelfreigabe durch den Sponsor entfällt. Die Fakten setzt immer der Code ein, die KI formuliert nur den Rahmen.

## 7. Was der Verein sieht

- **Bereich `/verein`:**
  - Je Verein, einmal erledigt: Wappen und Farbe.
  - Je Aktion: Zusage und Material.
  - Bei einer zweiten Aktion sind Wappen und Farbe schon abgehakt.
- **Stand in Zahlen je Aktion:** bestätigte Teilnahmen und Geldbetrag, berechnet wie der Geldzähler aus Schritt 2 aus den Teilnahme-Datensätzen (Regel 10), mit Obergrenze.
- **Keine Namen, keine Adressen, keine Listen und kein Export** (Regel 7, V6). Ein Test prüft die Antwort der Funktion gegen eine Liste erlaubter Felder.
- **Teilen:** Link zur Aktionsseite zum Kopieren.

## 8. Datenschutz der Ansprechperson

- **Personendaten:** Name und Mail der Ansprechperson sind Personendaten. Es gelten RLS, Prüfwerte statt Tokens und erfundene Daten in Tests (Regel 2).
- **Auskunft:** Die Ansprechperson sieht im Bereich `/verein` alle zu ihr gespeicherten Daten: Name, Mail, ihre Zusagen, Freigaben, hochgeladene Wappen und Sitzungen **[H5]**. Ein Test belegt, dass dort nur ihre eigenen Daten erscheinen.
- **Ersetzen** (Skript, ab Schritt 4 die Oberfläche):
  - Beendet alle Sitzungen und macht offene Links ungültig.
  - Zusagen und Freigaben bleiben als Nachweis mit der Kennung der Person erhalten.
  - Name und Mail werden nach einer Frist entfernt **[P4]**.
- **Löschen auf Wunsch** läuft in Stufe 1 per Mail an Hometurf und dann wie Ersetzen, mit sofortigem Entfernen von Name und Mail.
- **Fristen** laufen über `fristen` aus Schritt 2, ergänzt um einen Teil `verein`:
  - abgelaufene Links und Sitzungen,
  - alte Wappen (H6),
  - Name und Mail ersetzter Ansprechpersonen (P4).

## 9. Oberfläche

Kein Designsystem freigegeben (CLAUDE.md). Daher schlichtes, semantisches HTML ohne eigene Gestaltung, wie in Schritt 2 (P4). Material-Bilder siehe Abschnitt 5. Vier Designentwürfe zur Auswahl mache ich erst, wenn du ein Design für Material oder Seiten beauftragst.

## 10. Reihenfolge, jeweils Tests zuerst

Je Abschnitt ein eigener Branch und ein Pull Request, aufeinander aufbauend, wie P8 in Schritt 2.

| Nr. | Branch | Thema | Tests zuerst für |
|---|---|---|---|
| A | `claude/schritt3-a-zugang` | Rolle `verein_zugang` mit Anpassung von `grundlage`, Ansprechperson, Einladungsskript, Login-Link im Fragment, Sitzung, Abmelden, Sperre, Ersetzen, Auskunft der Ansprechperson, Fristen für Links und Sitzungen | Rollenmerkmale, kein Zugriff auf Fan-Daten, Link genau einmal auch gleichzeitig, Ablauf, exakte Adresssuche, neutrale Antwort, getrennte Ratenbegrenzung, Sitzung fremd, abgelaufen oder beendet, Ersetzen beendet Sitzungen und Links, Auskunft nur eigene Daten, Fristen, Skript nur gegen localhost |
| B | `-b-zusage` | Zusagetext, Zusage mit Momentaufnahme, Übernahme für eine zweite Aktion, Stand in Zahlen | Unveränderlicher Zusagetext, Momentaufnahme, Änderung setzt Zusage zurück, Übernahme nur bei gleicher Version, Zahlen gleich Geldzähler, nur erlaubte Felder, Mandantentrennung, kein Bankfeld im Schema |
| C | `-c-wappen-farbe` | Upload, Neuberechnung, Farbe, Auslieferung, Frist für alte Wappen | Formatprüfung an den Bytes, 2 MB angenommen und darüber abgewiesen, Metadaten entfernt, Ausrichtung, Rechte-Häkchen, Kontrastwahl, fremder Verein, Frist |
| D | `-d-material` | Feste Vorlagen, Bausteine über den Kampagnentyp, QR-Code, Aushang und Bild | Bausteine aus der Aktion, Cent korrekt als Euro, Werbekennzeichnung je Kanal, QR-Code führt zur richtigen Seite, Umlaute im Bild |
| E | `-e-ki` | KI-Schnittstelle, Ersatz, Prüfung, Rückfall, Freigabe, Begrenzung | Nur erlaubte Felder im Aufruf, Rückfall bei Fehler und bei falscher Zahl, Kennzeichnung, Freigabe durch Menschen, Begrenzung auch gleichzeitig |

Vor jedem Push laufen `npm run lint`, `npm run typecheck`, `npm test` und `npm run build`. Vor jedem Pull Request prüft ein unabhängiger Agent gegen CLAUDE.md, die Produktdefinition und diesen Plan.

## 11. Neue Abhängigkeiten

- **`sharp`:** Neuberechnung der Wappen.
  - Liegt schon als optionale Abhängigkeit von Next.js im Projekt. Wird ausdrücklich mit genau der Version eingetragen, die Next.js mitbringt (derzeit 0.35.6).
  - Ohne Installationsskript (vorgebaute Pakete `@img/*`). Ich sehe es vor der Übernahme durch.
- **QR-Code: ein kleines Paket ohne Abhängigkeiten und ohne Installationsskripte,** etwa `qrcode-generator`. Ich sehe es vor der Übernahme durch und begründe es im Pull Request. Ein eigener QR-Encoder wäre mehr Code und fehleranfälliger.
- **Kein AWS-SDK in diesem Schritt.** Der Bedrock-Anschluss kommt mit dem Konto und wird dann eigens begründet.
- **Satori** über `next/og`, ohne neues Paket. Eine Schrift nur, falls die mitgelieferte keine Umlaute kann (Abschnitt 5).

## 12. Neue Umgebungsvariablen und Einstellungen

Nur Namen und erkennbar unkritische Beispielwerte in `.env.example`.

- `SITZUNG_SCHLUESSEL`: Schlüssel für Prüfwerte von Sitzungen und Vereinslinks. Er läuft durch dieselben Prüfungen wie die bestehenden Schlüssel: mindestens 32 Zeichen, verschieden von den anderen, Beispielwert außerhalb von `lokal` abgewiesen. Dazu die Tabelle in `docs/umgebungen.md`.
- `KI_ANBIETER`: `ersatz` (lokal und Tests) oder später `bedrock`.
- In `next.config`: `experimental.serverActions.bodySizeLimit = '3mb'` (Abschnitt 4).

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
| H1 | Gültigkeit der Links | Einladung 7 Tage, Login 30 Minuten, als Betriebseinstellung |
| H2 | Tonlagen | Je Kanal „locker“ und „sachlich“ |
| H3 | Format des Aushangs | PNG in A4, kein PDF |
| H4 | KI-Begrenzung | 10 Aufrufe je Verein und Aktion, als Betriebseinstellung |
| H5 | Auskunft der Ansprechperson | Eigene Daten im Bereich `/verein` |
| H6 | Frist für alte Wappen | 30 Tage nach dem Ersetzen, als Betriebseinstellung |
| P1 | Rückzug einer Zusage | Per Mail an Hometurf, eingetragen in Schritt 4 |
| P2 | Werbekennzeichnung | „Anzeige“ auf dem Aushang, „#Werbung“ in WhatsApp und Instagram. Endgültig klärt das der Anwalt. |
| P3 | Text selbst bearbeiten | In Stufe 1 nicht. Sonst müssten bearbeitete Texte erneut geprüft werden. |
| P4 | Frist für Daten ersetzter Ansprechpersonen | Name und Mail nach 90 Tagen entfernt, als Betriebseinstellung |
| P5 | Übernommene Zusage bei einer zweiten Aktion | Mail mit den neuen Werten und dem Hinweis, dass ein Rückzug per Mail an Hometurf geht (wie P1) |
