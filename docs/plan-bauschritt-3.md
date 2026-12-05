# Plan: Bauschritt 3, Durchstich Verein

Stand: 5. Dezember 2026. Fassung 10, nach zehn unabhängigen Prüfungen gegen CLAUDE.md, die Produktdefinition und den bestehenden Code (letzte Prüfung: erfüllt, danach nur ihre Klarstellungen eingearbeitet). Vom Inhaber am 5. Dezember 2026 freigegeben, einschließlich aller Vorschläge zu H1 bis H9 und P1 bis P6.

Ziel (Produktdefinition, Abschnitt 8): Zusage, Wappen und Farbe, Materialpaket mit KI-Textvorschlägen. Das belegt die KI-Komponente. Der Verein bekommt dafür seinen Zugang (V4: genau eine benannte Ansprechperson) und sieht seinen Stand in Zahlen (V6).

Nicht in diesem Schritt:
- Oberfläche für Betreiber und Sponsor (Schritt 4). Einladungen, Freischaltung und das Ersetzen einer Ansprechperson laufen bis dahin über lokale Skripte mit erfundenen Daten. Die Testumgebung (Vercel und Supabase) kann bis Schritt 4 keine Vereine einladen.
- Freigabe durch den Sponsor als Funktion (Schritt 4, S7).
- Echter Anschluss an AWS Bedrock (kein Konto). Gebaut wird die Schnittstelle mit Ersatz in Tests und der festen Vorlage als Rückfall.
- Supabase Storage, Supabase Auth, Brevo und Plausible.
- Gestaltung über eine schlichte Platzhalter-Vorlage hinaus. Wappen und Farbe erscheinen deshalb noch nicht auf der Aktionsseite der Fans. Das kommt mit dem Designsystem.
- Einladung bestehender Kontakte zu einer weiteren Aktion (Stufe 1, aber nicht Schritt 3).
- Farbregeln je Verein (Stufe 1): Hier kommt nur der Teil aus Q5, eine Hauptfarbe mit Schrift nach Kontrast. Weitere Regeln warten auf das Designsystem.
- Stufe 2 und „bewusst nie“ bleiben ausgeschlossen: eigene Kampagnen des Vereins, Kontakte oder Kontaktexport für den Verein, Import alter Mitgliederlisten, KI bei Logos und Grafiken.

Verweise auf Entscheidungen aus Schritt 2 heißen „Schritt 2, P Nr.“, um sie von den offenen Fragen dieses Plans zu unterscheiden.

Mit **[H Nr.]** und **[P Nr.]** markierte Stellen waren Hypothesen und Fragen an den Inhaber. Er hat sie am 5. Dezember 2026 wie vorgeschlagen bestätigt (Abschnitt 13). F, S, V, Z und R meinen die Checkliste der Produktdefinition.

Vor dem Code lese ich die passenden Teile der Next.js-Doku in `node_modules/next/dist/docs/` (AGENTS.md): Server Actions, `cookies` mit Suspense-Grenze unter `cacheComponents`, `after`, Route Handler und `ImageResponse`.

## 1. Zugang für den Verein (Entscheidung Q1)

**Anmeldung nur per Link aus einer Mail, ohne Passwort.** Selbst gebaut mit den Bausteinen aus Schritt 2: Prüfwerte, Mail-Schnittstelle, Ratenbegrenzung, Sperre für Produktion. Kein Supabase Auth.

Links:
- Es gibt zwei Arten:
  - Einladung: vom Skript erzeugt.
  - Login: auf Anfrage.
- Beide gelten nur einmal. In der Datenbank liegt nur ihr Prüfwert, nie das Token selbst.
- **Gültigkeit:** Die Gültigkeit beider Links und die Dauer der Sitzung sind Betriebseinstellungen (Abschnitt 2). Testdaten: Einladung 7 Tage, Login 30 Minuten **[H1]**, Sitzung 7 Tage (Q1).
- **Token im Fragment:** Der Link lautet `/verein/login#<token>`. Das Fragment schickt der Browser nicht an den Server, also landet das Token in keinem Zugriffsprotokoll.
  - Ein kleines Stück Code im Browser übernimmt das Fragment in ein Formular und entfernt es danach mit `history.replaceState` aus der Adresszeile.
  - Erst der Knopf „Anmelden“ schickt das Token per POST, wie bei der Bestätigung der Fans (Schritt 2, P1). So verbraucht ein Mailprogramm, das Links vorab öffnet, den Link nicht.
  - Eingelöst wird unter Zeilensperre. Ein Test mit zwei gleichzeitigen Einlösungen belegt, dass genau eine Sitzung entsteht.
- **Aktive Ansprechperson unter Sperre:** Zusage, Textfreigabe, Upload, Setzen der Farbe und die Übernahme bei der Freischaltung sperren die Ansprechperson mit `FOR SHARE` (in der Kette einer Aktion als Letztes, siehe Abschnitt 3, bei der Upload-Zählung vor der Vereinszeile) und prüfen erst dann, dass sie aktiv ist. So geht nichts an eine gerade ersetzte oder gelöschte Person.
- **Reihenfolge der Sperren:** Login anfordern, Link einlösen, Ersetzen und Löschen sperren zuerst die Zeile in `ansprechperson` und prüfen unter dieser Sperre, dass die Person noch aktiv ist. So entsteht nach dem Ersetzen weder ein Link noch eine Sitzung für die ersetzte Person. Ein Test lässt Ersetzen und Einlösen gleichzeitig laufen.

Sitzung:
- **Laufzeit:** fest ab Anmeldung, ohne Verlängerung. Danach braucht es einen neuen Link.
- **Cookie:** `HttpOnly`, `SameSite=Lax`, `Path=/`. Außer lokal zusätzlich `Secure` und Präfix `__Host-`.
- **Speicherung:** nur der Prüfwert des Sitzungs-Tokens.
- **Zuordnung:** Jede Sitzung gehört genau einer Ansprechperson und damit genau einem Verein.
- **Abmelden:** Der Knopf „Abmelden“ beendet die Sitzung sofort.
- **Ersetzen:** Wird die Ansprechperson ersetzt oder gelöscht, enden alle ihre Sitzungen, und ihre offenen Links werden ungültig. Zusätzlich verlangt jede Prüfung einer Sitzung, dass die Ansprechperson noch aktiv ist. Ein Test belegt: Eine Sitzung nach dem Ersetzen bekommt nichts.

Login anfordern unter `/verein/anmelden`:
- **Antwort:** Die Seite fragt nur nach der Mailadresse und antwortet immer gleich, ob die Adresse bekannt ist oder nicht. Ratenbegrenzung und Prüfung laufen vor der Antwort. Das Anlegen des Links und die Mail laufen erst danach (`after()`), damit sich bekannte und unbekannte Adressen nicht an der Antwortzeit unterscheiden.
- **Exakte Suche:** Gesucht wird exakt, ohne Groß- und Kleinschreibung, nicht über die normalisierte Adresse aus Schritt 2, P2. Der Link geht nur an die gespeicherte Adresse der Ansprechperson. So bekommt `name+x` nie den Zugang von `name`.
- **Eine Adresse, ein Verein:** Eine Mailadresse darf nur bei einer aktiven Ansprechperson stehen (eindeutiger Teilindex auf `lower(mail)`). Das Einladungsskript lehnt eine zweite ab. Wer zwei Vereine vertritt, nutzt zwei Adressen **[P6]**.
- **Verstecktes Feld und Mindestzeit** wie bei der Anmeldung der Fans, mit einer eigenen Formularmarke für diese Seite.
- **Eigene Ratenbegrenzung:** neue Arten `verein_login_adresse` und `verein_login_ip` mit eigenen Grenzwerten (Abschnitt 2). Testdaten: 3 je Adresse und 20 je IP. Das Zeitfenster ist das gemeinsame `raten_fenster_minuten` aus Schritt 2 (Testdaten 60 Minuten).
  - Ein Test belegt, dass sich die Zähler von Fans und Vereinen nicht beeinflussen. Sonst sperren etwa 20 Fan-Anmeldungen im WLAN des Vereinsheims den Login.

Schutz:
- **Kein Zwischenspeicher:** Sitzungsabhängige Daten und Routen nutzen nie `"use cache"`, damit sich Vereine im Cache nicht vermischen. Ein Test sucht im Vereinsbereich nach `"use cache"`.
- **Schutz gegen fremde Formulare (CSRF):** `SameSite=Lax` plus die Herkunftsprüfung von Next.js für Server Actions.
  - Weil diese Prüfung Anfragen ohne `Origin`-Kopf durchlässt, prüft jede Aktion des Vereins den Kopf zusätzlich selbst gegen `APP_BASIS_URL`. Fehlt er, wird abgelehnt. In der Testumgebung gilt das nur für die Adresse aus `APP_BASIS_URL`, nicht für andere Vorschau-Adressen von Vercel. Das wird in `docs/umgebungen.md` vermerkt.
  - Jede Aktion prüft außerdem die Sitzung selbst und verlässt sich nie auf eine Weiterleitung.
  - Tests: Anfrage ohne Sitzung, ohne `Origin` und mit fremdem `Origin`.
- **Sperre für Produktion** wie in Schritt 2: Login, Zusage, Upload und KI sind in Produktion gesperrt, bis die Abnahme (Schritt 5) erfolgt ist.

Skripte bis Schritt 4:
- **`npm run verein:einladen`** legt Verein, Ansprechperson und `aktion_je_verein` mit erfundenen Daten an. Es nimmt die Kennung einer bestehenden Aktion entgegen oder legt Sponsor, Aktion, Geldwerte und die nötigen erfundenen Einwilligungstexte ebenfalls an.
- **`npm run verein:ersetzen`** ersetzt oder löscht eine Ansprechperson.
- **`npm run aktion:freischalten`** schaltet eine Aktion frei.
- Die Skripte laufen wie `db:vorbereiten` mit reinem Node, ohne neues Paket wie `tsx`. Module, die sie brauchen (etwa `src/lib/mail/versand.ts`, `src/lib/sicherheit/schluessel.ts`), werden dafür auf relative Importe mit Endung umgestellt, wie schon `migrationen.ts`. Das gilt auch für `src/lib/konfiguration.ts` und `pruefeBasisUrl` aus `bestaetigungsmail.ts`. `DateiVersand` verzichtet auf Parameter-Properties, die Node beim Entfernen der Typen nicht versteht.
- Alle Skripte verbinden wie `db:vorbereiten` über `src/lib/db/ziel.ts` nur mit localhost und brechen bei `APP_UMGEBUNG=produktion` ab (Regel 8).
- Das Token steht nur in der Mail-Datei unter `.mails/` und nie auf der Konsole.

## 2. Datenmodell und Mandantentrennung

Jede neue Tabelle hat in derselben Migration:
- RLS mit `enable` und `force`,
- ein `revoke all` für `public`, `anon`, `authenticated` und `service_role`,
- einen Test dafür (Regel 4).

„Nur anfügen“ heißt: ein Trigger sperrt Ändern, Löschen und Leeren, nicht nur fehlende Rechte. Zusammengesetzte Fremdschlüssel halten Verein und Bezug gleich, wie bei `teilnahme`. Dafür bekommt `aktion_je_verein` zusätzlich `unique (id, verein_id)`, und `textvorschlag` bekommt `unique (id, verein_id, kanal)` für `textfreigabe`.

| Tabelle | Inhalt |
|---|---|
| `ansprechperson` | Verein, Vorname, Nachname, Mail, erstellt, ersetzt am, Daten entfernt am. Genau eine aktive je Verein, eine Mailadresse nur bei einer aktiven Person (eindeutige Teilindizes). Name und Mail sind leer erlaubt, aber Pflicht, solange die Person aktiv ist (Prüfregel). `unique (id, verein_id)` |
| `verein_link` | Prüfwert des Tokens, Zweck (`einladung`, `login`), Ansprechperson, gültig bis, verbraucht am |
| `verein_sitzung` | Prüfwert des Tokens, Ansprechperson und Verein (Fremdschlüssel auf `ansprechperson (id, verein_id)`), erstellt, läuft ab, beendet am |
| `zusagetext` | Kampagnentyp, Version, Text mit Platzhaltern, Prüfsumme, `unique (kampagnentyp, version)`. Unveränderlich wie `einwilligungstext`. Es gilt die höchste Version je Kampagnentyp. Die erste Version kommt per Migration, spätere ebenfalls als neue Migration. |
| `zusage` | `aktion_je_verein` und Verein (zusammengesetzt), Zusagetext, Ansprechperson (zusammengesetzt mit Verein), Zeitpunkt, Art (`erteilt`, `uebernommen`), bei Übernahme die Zusage, aus der sie stammt (zusammengesetzt über `zusage (id, verein_id)`), Prüfwert der Zusage über die Rohwerte (Abschnitt 3), Sponsorname, Beginn, Ende, Nachfrist. Nur anfügen. |
| `zusage_geld_je_teilnahme` | Typeigene Momentaufnahme zur Zusage: Betrag je Teilnahme in Cent, Obergrenze in Cent. Nur anfügen. Weitere Kampagnentypen bringen eigene Tabellen mit. |
| `vereinsbild` | Verein, Wappen als PNG (bytea), Breite, Höhe, Prüfsumme, Rechte bestätigt am, hochgeladen von (zusammengesetzt mit Verein), hochgeladen am. Die jüngste Zeile gilt. Ändern ist gesperrt. Der Trigger gegen Löschen lässt nur Zeilen durch, die nicht die jüngste ihres Vereins sind und länger als die Frist ersetzt sind (Test dafür). |
| `vereinsfarbe` | Verein, Farbwert `#rrggbb`, Schriftfarbe (`schwarz`, `weiss`), gesetzt von (zusammengesetzt mit Verein), gesetzt am. Die jüngste Zeile gilt. Nur anfügen. Eine unveränderte Wiederholung wird nicht erneut gespeichert. |
| `vorlage` | Kampagnentyp, Kanal (`whatsapp`, `instagram`, `aushang`), Tonlage, Version, Rahmentext, Prüfsumme, `unique (kampagnentyp, kanal, tonlage, version)`, `unique (id, kanal)`. Erste Versionen per Migration. Unveränderlich wie `einwilligungstext`. Kein Personen- oder Mandantenbezug, trotzdem RLS, Revoke und Test wie `einwilligungstext`. |
| `werbekennzeichnung` | Kanal, Version, Text, Prüfsumme, `unique (kanal, version)`. Unveränderlich wie `einwilligungstext`, erste Version per Migration. RLS, Revoke und Test wie `vorlage`. Es gilt die höchste Version je Kanal. |
| `textvorschlag` | `aktion_je_verein` und Verein (zusammengesetzt über `aktion_je_verein (id, verein_id)`), Kanal, Tonlage, Rahmentext, Quelle (`vorlage` mit Fremdschlüssel über Vorlage und Kanal, damit der Kanal zur Vorlage passt, oder `ki` mit Modell und Zeitpunkt), Prüfergebnis. Nur anfügen. Vorschläge aus einer Vorlage sind eindeutig je `aktion_je_verein`, Kanal, Tonlage und Vorlage-Version und entstehen erst beim Freigeben, nicht beim Anzeigen. Die Vorschau aus einer Vorlage wird berechnet, ohne zu speichern. |
| `textfreigabe` | Textvorschlag mit Verein und Kanal (zusammengesetzt über `textvorschlag (id, verein_id, kanal)`), Version der Werbekennzeichnung (Fremdschlüssel über Kanal und Version auf `werbekennzeichnung`, damit an den Kanal des Textvorschlags gebunden), Ansprechperson (zusammengesetzt mit Verein), Zeitpunkt. Nur anfügen. Eine erneute Freigabe desselben Vorschlags mit derselben Version wird nicht erneut gespeichert. |
| `upload_versuch` | Verein, Zeitpunkt. Nur für die Upload-Begrenzung (Abschnitt 4), ohne Inhalt. |
| `datenschutzhinweis_verein` | Version, Text, Prüfsumme. Unveränderlich wie `einwilligungstext`, erste Version per Migration, als ENTWURF gekennzeichnet. RLS, Revoke und Test. |
| `ki_aufruf` | `aktion_je_verein` und Verein, Zeitpunkt, Ergebnis (`laeuft`, `ok`, `abgelehnt`, `fehler`). Ohne Prompt und Antwort, nur für die Begrenzung (Abschnitt 6). Das Ergebnis darf nur einmal von `laeuft` auf einen Endwert wechseln. Ein Aufruf, der länger als eine Höchstdauer auf `laeuft` steht, zählt als `fehler`. Nach Ablauf der Höchstdauer ist nur noch der Wechsel auf `fehler` erlaubt, und eine späte Antwort der KI wird nicht gespeichert (Test). |

Neue Spalten in `betrieb_einstellung`:
- Gültigkeit von Einladung und Login, Dauer der Sitzung.
- Grenzwerte der Login-Ratenbegrenzung.
- KI-Aufrufe je Verein und Aktion (H4). Es zählen alle Aufrufe, auch `fehler` und `abgelehnt`.
- Höchstdauer eines KI-Aufrufs, nach der `laeuft` als `fehler` gilt (Testdaten 60 Sekunden).
- Uploads je Verein und Tag (H7).
- Frist für alte Wappen (H6).
- Frist für Daten ersetzter Ansprechpersonen (P4).

Die Fristen für alte Wappen und ersetzte Ansprechpersonen sind Betriebseinstellungen und keine Einstellungen je Aktion, weil sie am Verein hängen und nicht an einer Aktion.

Die Werte bekommen wie in Abschnitt C von Schritt 2 nur in der Migration einen vorläufigen Standardwert, der sofort wieder entfernt wird (`drop default`). So scheitert die Migration nicht an der bestehenden Zeile, und im Code steht kein Wert. Das wird in `docs/umgebungen.md` vermerkt.

**Neue Rolle `verein_zugang`.** Die Rolle `fan_vorgang` aus Schritt 2 darf im Vereinskontext Fan-Zeilen lesen. Deshalb nutzt der Vereinszugang sie nicht.
- **Merkmale:** NOLOGIN, NOINHERIT, kein BYPASSRLS, Eigentümerin von nichts. Nur `hometurf_server` darf in sie wechseln.
- **Rechte:**
  - `usage` auf das Schema `intern`, aber kein Recht auf irgendeine Tabelle.
  - Insbesondere kein Leserecht auf `fan`, `teilnahme`, `link_token`, `einwilligung_ereignis` und die Prüftabellen. Ein Test belegt das je Tabelle (Regel 7, V6).
- **Funktionen:** Alles läuft über SECURITY-DEFINER-Funktionen in `intern` mit `search_path=''`. Ausführen darf sie nur `verein_zugang`, `fan_vorgang` und alle anderen Rollen sind ausgeschlossen.
  - Vor der Anmeldung, ohne Sitzung:
    - `intern.verein_login_anfordern(mail, link_pruefwert)`
    - `intern.verein_link_einloesen(link_pruefwert, sitzung_pruefwert)`
    - die Ratenbegrenzung über `intern.rate_zaehlen`. Deren Prüfregel und Fallunterscheidung bekommen die neuen Arten mit eigenen Grenzwerten. Freigegeben wird sie zusätzlich für `verein_zugang`.
  - Nach der Anmeldung: Jede Funktion bekommt den Prüfwert der Sitzung, ermittelt daraus selbst den Verein und gibt nur dessen Daten heraus. Den Verein bestimmt nie eine Eingabe.
  - Weil die Eigentümerin der Funktionen BYPASSRLS hat, schützt beim Schreiben der ausdrückliche Filter nach Verein in jeder Funktion, wie seit Abschnitt C in Schritt 2. Tests prüfen ihn für jede Funktion.
- **Nicht freigegeben:** Die Freischalt-Funktion und die Funktion für die Quelle der Übernahme sind weder `verein_zugang` noch `fan_vorgang` freigegeben. Die Funktionen des Vereins rufen die Quelle nur intern auf. Test in der RLS-Liste.
- **Ausnahme Fristen:** Der neue Teil `verein` läuft über `intern.fristen` aus Schritt 2 und damit wie bisher über `fan_vorgang`. Er löscht nur Fälliges und gibt nichts heraus. Das wird als Ausnahme in `docs/umgebungen.md` vermerkt.
- **Anpassung des Bestands:**
  - Die Prüfung in der Migration `grundlage` erlaubt bisher nur die Mitgliedschaft von `hometurf_server` in `fan_vorgang`. Da Rollen für den ganzen Server gelten, würde jede frische Testdatenbank sonst an `grundlage` scheitern.
  - Ich passe die Prüfung in `grundlage` selbst an, sodass sie auch `verein_zugang` erlaubt. Das geht, weil auf Supabase noch nichts angewendet ist. Begründet wird das im Pull Request und vermerkt in `docs/umgebungen.md`, mit Hinweis: Ältere Branches brauchen danach lokal `docker compose down -v`.
  - Nachgezogen werden die Rollentests in `rls.test.ts`, ein eigener Helfer `imVereinszugang` neben `imVereinsvorgang` und der Abschnitt „Rollen der Anwendung“ in `docs/umgebungen.md`.
- **Tests für Mandantentrennung:**
  - Eine Sitzung von Verein A liest, ändert und lädt nichts von Verein B.
  - Eine abgelaufene, beendete oder fremde Sitzung bekommt nichts.
  - Eine Abfrage ohne Rollenwechsel scheitert.
  - Die RLS-Liste in `rls.test.ts` wird um alle neuen Tabellen und Funktionen erweitert.
- **Keine Bankverbindung** (Regel 13): kein Feld, keine Tabelle, kein Formular. Ein Test sucht im Schema nach Spalten wie `iban`, `bic`, `konto`, `bank` und schlägt bei einem Treffer fehl.

## 3. Zusage (Entscheidung Q6)

Zusagetext:
- **Versioniert und unveränderlich.** Bis der Anwalt ihn freigibt, beginnt er mit „ENTWURF, nicht rechtsgeprüft.“ (V10 ist extern).
- **Inhalt des Entwurfs:**
  - Geld je bestätigter Teilnahme bis zur Obergrenze, mit den Werten der Aktion.
  - Auszahlung durch Hometurf nach dem Ende.
  - Der Verein sieht nur Zahlen.
  - Pflichten: Material verteilen, keine erfundenen Teilnahmen.
  - Hinweis: „Deine Bankverbindung schickst du per Mail an Hometurf. In der Plattform wird sie nicht gespeichert.“

Zusagen:
- **Voraussetzung:** Ohne vollständige Einstellungen des Kampagnentyps (für „Geld je Teilnahme“ also Betrag und Obergrenze) gibt es keine Zusage.
- **Nur gesehene Werte zählen:** Der Prüfwert wird über kanonische Rohwerte gebildet: Version und Prüfsumme des Zusagetextes, Betrag und Obergrenze in Cent, Beginn und Ende als ISO-Zeitpunkte in UTC, Nachfrist, Sponsorname. So hängt er nicht an der Formatierung von Euro und Datum.
  - Die Seite bekommt Rohwerte und Prüfwert aus derselben Datenbankfunktion und schickt den Prüfwert mit dem Formular zurück.
  - `intern.zusagen` liest die Werte unter Sperre neu, bildet denselben Prüfwert und lehnt bei Abweichung ab („Die Werte haben sich geändert, bitte neu lesen“).
  - Eine beendete Aktion lehnt `intern.zusagen` ebenfalls ab.
  - Ist `zugesagt_am` unter der Sperre schon gesetzt, etwa durch eine gleichzeitige Übernahme, legt `intern.zusagen` nichts an und antwortet „schon zugesagt“. Die Übernahme greift ebenso nur, wenn `zugesagt_am` leer ist.
  - Die Momentaufnahme stammt immer aus der Datenbank, nie aus dem Formular.
  - Tests für jeden dieser Fälle, auch für eine beendete Aktion.
- **Gespeichert werden** je `aktion_je_verein`:
  - Zusagetext, Ansprechperson, Zeitpunkt und der Prüfwert über die Rohwerte.
  - Die Momentaufnahme: Sponsorname, Beginn, Ende, Nachfrist und typeigen Betrag und Obergrenze.
  - Zusätzlich wird `aktion_je_verein.zugesagt_am` gesetzt, das die Aktionsseite aus Schritt 2 schon prüft. Ein Trigger lässt `zugesagt_am` nur zusammen mit einer passenden Zeile in `zusage` zu. Die Testdaten aus Schritt 2 werden darauf umgestellt.
- **Reihenfolge der Sperren:** Alle Wege sperren in dieser Reihenfolge: `sponsor`, dann `aktion_geld_je_teilnahme`, dann `aktion`, dann `aktion_je_verein`, zuletzt `ansprechperson`. Sie folgt dem bestehenden Trigger `sperre_geld_je_teilnahme`, der erst die Geld-Zeile und dann die Aktion hält.
  - `intern.zusagen` liest die Bezüge zuerst ohne Sperre. Dann sperrt sie `sponsor`, `aktion_geld_je_teilnahme` und `aktion` mit `FOR SHARE`, `aktion_je_verein` mit `FOR NO KEY UPDATE` (blockiert keine Anmeldungen der Fans) und die Ansprechperson mit `FOR SHARE`, und prüft unter den Sperren erneut.
  - Die Freischalt-Funktion nutzt dieselbe Reihenfolge und ändert `aktion` erst, nachdem sie Sponsor und Geld-Zeile gesperrt hat.
  - Die Rücksetz-Trigger halten die Reihenfolge von selbst ein, weil sie von der geänderten Zeile aus nur nach hinten sperren. Der Trigger auf den Sponsornamen sperrt vorher die Entwurfs-Aktionen des Sponsors nach `id` geordnet, wie der Trigger auf `zusagetext`. Test: Sponsorname gleichzeitig mit Änderung der Aktion und mit neuer Version des Zusagetextes.
  - Tests: Zusage gleichzeitig mit Änderung der Geld-Zeile, der Aktion, des Sponsornamens und mit Freischaltung, Freischaltung gleichzeitig mit Änderung der Geld-Zeile und mit Ersetzen der Ansprechperson, jeweils ohne Deadlock.
- **Nachfrist:** Die Nachfrist gehört in Momentaufnahme und Prüfwert, weil sie mitbestimmt, welche Teilnahmen Geld bringen.

Änderung nach der Zusage:
- **Vor der Freischaltung** setzen Trigger `zugesagt_am` zurück, wenn sich etwas ändert, das in der Momentaufnahme steht:
  - in `aktion`: Beginn, Ende, Nachfrist, Sponsor,
  - in `aktion_geld_je_teilnahme`: Einfügen, Ändern, Löschen,
  - in `sponsor`: Name.
  - Allgemein gilt: Jede Spalte der Momentaufnahme setzt zurück. Ein Test gleicht die Spalten der Momentaufnahme mit den Spalten der Trigger ab.
  - Der Verein muss dann aktiv neu zusagen. Je ein Test.
  - Eine Mail an die Ansprechperson, dass neu zugesagt werden muss, kommt mit der Übersicht des Betreibers in Schritt 4. Bis dahin zeigt `/verein` den Hinweis.
- **Nach der Freischaltung** sind Zeitraum, Sponsor und Geldwerte schon gesperrt (Schritt 2). Neu gesperrt wird der Name eines Sponsors, solange eine freigeschaltete Aktion an ihm hängt. Ein Test dafür.

Zweite Aktion (Z3):
- **Übernahme:** Die Zusage bleibt. Die übernommene Zusage entsteht erst bei der Freischaltung der neuen Aktion, wenn die Werte gesperrt sind, und nur, wenn noch dieselbe Version des Zusagetextes gilt. Freischaltung und Übernahme sind eine Datenbankfunktion, die das Skript aufruft und Schritt 4 wiederverwendet. Ein Trigger auf `insert or update` lässt den Status `freigeschaltet` nur über diese Funktion zu, auch beim Anlegen. Der Trigger erkennt die Funktion an einer Einstellung, die über die `SET`-Klausel der Funktion nur während ihres Aufrufs gilt, nicht für den Rest der Transaktion (Test). Wie bei den bestehenden Sperren schützt gegen die Eigentümerin der Tabellen nur die Prüfung der Migrationen. Das wird in `docs/umgebungen.md` vermerkt. Ein Test für beide Wege.
- **Quelle der Übernahme:** Übernommen wird nur die jüngste Zusage des Vereins an einer anderen `aktion_je_verein`, deren `zugesagt_am` noch gesetzt ist, deren Aktion freigeschaltet ist und die dieselbe Version des Zusagetextes und denselben Kampagnentyp hat. Ab Schritt 4 kommt hinzu: nicht zurückgezogen (P1).
  - Eine zurückgesetzte Zusage oder eine Zusage zu einer Aktion im Entwurf wird nie übernommen.
  - Diese Regel ist eine einzige Datenbankfunktion. Vorschau („vorgemerkt“) und Freischaltung nutzen beide diese Funktion.
- **Vorgemerkt:** Bis zur Freischaltung gilt eine vorgemerkte Übernahme für Vorschau, KI-Vorschläge und Textfreigabe wie eine gültige Zusage. So kann der Verein das Material vor dem Start vorbereiten.
- **Neue Version vor der Freischaltung:** Wird eine neue Version des Zusagetextes eingespielt, setzt ein Trigger auf `zusagetext` (er sperrt alle Entwurfs-Aktionen des Kampagnentyps zuerst, nach `id` geordnet, mit `FOR NO KEY UPDATE`; das hält gleichzeitige Freischaltungen und Zusagen an, aber keine Anmeldungen der Fans) sofort `zugesagt_am` für alle noch nicht freigeschalteten Aktionen dieses Kampagnentyps zurück. Der Verein sieht in `/verein` sofort „Bitte neu zusagen“ und sagt neu zu. `intern.zusagen` liest die geltende Version des Zusagetextes erst nach dem Sperren der Aktion. Tests: neue Version nacheinander und gleichzeitig mit einer Zusage.
- **Gültige Zusage** heißt überall: `zugesagt_am` ist gesetzt. Nach der Freischaltung bleibt eine neue Version des Zusagetextes für diese Aktion ohne Wirkung.
- **Ansprechperson bei Übernahme:** Die übernommene Zusage trägt die zur Freischaltung aktive Ansprechperson. Ist keine aktiv, entfällt die Übernahme, und der Verein sagt nach dem Einsetzen einer neuen Person aktiv zu. Ein Test dafür.
- **Inhalt:** Sie trägt die Momentaufnahme der endgültigen Werte und den Verweis auf die ursprüngliche Zusage.
- **Mail:** Die Ansprechperson bekommt eine Mail mit den endgültigen Werten.
- **Neue Version des Zusagetextes:** Der Verein sagt einmal aktiv neu zu.
- **Bis zur Freischaltung** zeigt der Bereich `/verein` die neue Aktion als „wartet auf Freischaltung“. Einen Rücksetz-Trigger braucht es dafür nicht.
- **Widerspruch:** Ob die Mail einen Widerspruch ermöglichen soll, ist offen **[P5]**.
- **Wappen und Farbe** gelten je Verein und bleiben ohnehin.

Rückzug: **Kein Widerruf der Zusage in der Plattform.** Ein Rückzug läuft per Mail an Hometurf und wird in Schritt 4 vom Betreiber eingetragen **[P1]**.

## 4. Wappen und Farbe (Entscheidungen Q4 und Q5)

Wappen:
- **Dateien:** nur PNG und JPEG, höchstens 2 MB.
  - Geprüft wird an den ersten Bytes der Datei, nicht am Namen oder an der Angabe des Browsers.
- **Neu berechnet mit `sharp`:**
  - `limitInputPixels` ist ausdrücklich gesetzt, gegen Dekompressionsbomben.
  - Bei JPEG wird zuerst die gespeicherte Ausrichtung angewendet (`rotate()`).
  - Dann wird das Bild auf höchstens 1000 Pixel Breite verkleinert, nie vergrößert (Q4). Zusätzlich gilt eine Höchsthöhe von 2000 Pixeln gegen extrem schmale Bilder **[H8]**.
  - Gespeichert wird ein PNG ohne Metadaten. Die Originaldatei wird nie gespeichert und nie ausgeliefert.
- **Upload über einen eigenen Route Handler** statt einer Server Action. So bleibt die Grenze aller Server Actions bei 1 MB, auch für die Formulare der Fans.
  - Der Handler prüft Sitzung, `Origin` und Sperre wie die Aktionen des Vereins (Abschnitt 1).
  - Er liest höchstens 2 MB plus Spielraum für den Aufbau der Anfrage und bricht darüber ab, auch wenn `Content-Length` fehlt oder falsch ist.
  - Tests: 2 MB werden angenommen, knapp darüber abgewiesen, ohne Sitzung oder mit fremdem `Origin` abgewiesen.
- **Begrenzung:** höchstens eine Zahl an Upload-Versuchen je Verein und Kalendertag in Europe/Berlin (Betriebseinstellung, Testdaten 10 **[H7]**). So läuft weder die Datenbank voll noch der Server mit fehlgeschlagenen Dekodierungen.
  - Gezählt wird vor dem Dekodieren über eine eigene Funktion `intern.verein_upload_zaehlen(sitzung_pruefwert)`. Sie ermittelt den Verein selbst aus der Sitzung, sperrt die Ansprechperson mit `FOR SHARE` und die Vereinszeile mit `FOR NO KEY UPDATE`, damit gleichzeitige Versuche nacheinander zählen (Test), und schreibt in eine eigene Tabelle `upload_versuch`, nicht in `anfrage_zaehler` mit dessen Stundenfenster.
  - Der Teil `verein` von `fristen` löscht Versuche erst nach Ende ihres Tages.
  - Tests: Der 11. Versuch am selben Tag wird abgewiesen, am Folgetag ist wieder einer erlaubt, und die Frist löscht keinen laufenden Tag.
- **Rechte-Häkchen** ist Pflicht: „Wir dürfen dieses Wappen für die Aktion nutzen.“
- **Speicherort und Auslieferung:**
  - Bis Supabase liegt das Wappen in der Datenbank.
  - Ausgeliefert nur über eine Route mit `Content-Type: image/png`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` und der Prüfsumme im Pfad.
  - Die Route verlangt eine gültige Sitzung des eigenen Vereins und liest über eine Funktion von `verein_zugang`. Die Prüfsumme ist kein Zugriffsschutz.
  - Aushang und Bild betten das Wappen serverseitig ein und brauchen die Route nicht.
- **Ältere Wappen** nach dem Ersetzen werden nach einer Frist gelöscht (Betriebseinstellung, Testdaten 30 Tage **[H6]**).

Farbe:
- **Genau eine Hauptfarbe** als `#rrggbb`.
- **Schriftfarbe automatisch:** Der Code berechnet den Kontrast nach WCAG und setzt die Schrift auf der Farbe schwarz oder weiß, je nachdem, was besser lesbar ist.
- **Keine zweite Farbe, keine eigenen Schriften.**
- **Einsatz:** im Material (Abschnitt 5) und im Bereich `/verein` als Vorschau. Auf der Aktionsseite der Fans erst mit dem Designsystem.

## 5. Materialpaket (Entscheidungen Q2 und Q3)

Das Paket besteht aus drei Texten, dem QR-Aushang und einem Bild für soziale Medien.

Wann was geht:
- **Mit gültiger oder vorgemerkter Zusage:** Vorschau des Materials, KI-Vorschläge und Freigabe von Texten.
- **Erst bei freigeschalteter Aktion und gültiger Zusage:** Herunterladen und Kopieren der endgültigen Fassung, wie in der Produktdefinition (Phase 3).
- **Vorher** ist jedes Bild und jeder Text sichtbar als „Vorschau“ gekennzeichnet.
- **Nur freigegebene Texte:** Die endgültige Fassung enthält je Kanal nur einen vom Verein freigegebenen Text, und zwar die jüngste Freigabe. Ohne Freigabe zeigt der Kanal den Hinweis „Noch kein Text freigegeben“, und der Aushang wird ohne Aushangtext nicht als endgültige Fassung erzeugt.
- **Material-Routen** verlangen eine gültige Sitzung, filtern in der Funktion nach dem Verein der Sitzung und kennzeichnen den Zustand (Vorschau oder endgültig).
- Tests für alle Zustände.

Feste Bausteine:
- **Was der Code einsetzt, nie die KI:**
  - Vereinsname, Sponsorname, Betrag je Teilnahme, Obergrenze, Zeitraum.
  - Link zur Aktionsseite.
  - Kennzeichnung als Werbung, je Kanal fest **[P2]**. Sie steht versioniert in der eigenen Tabelle `werbekennzeichnung`, nicht als Konstante im Code, weil der Anwalt sie noch ändern kann.
  - Der Code setzt sie bei jedem Text außerhalb des Rahmentexts ein, bei Vorlage wie bei KI-Text. Die bei der Freigabe gezeigte Version wird gespeichert. Die endgültige Fassung trägt immer die geltende, also höchste Version, auch wenn der Anwalt nach der Freigabe eine neue einspielt. Ein Test dafür.
  - Test in D und E: Jede endgültige Fassung trägt die Kennzeichnung ihres Kanals, auch ein KI-Text.
- **Vorlage:** Ein Text ist ein Rahmen mit Platzhaltern wie `{betrag}` und `{link}`. Erst beim Anzeigen setzt der Code die Werte aus der Aktion ein.
- **Zuständigkeit der Platzhalter:** Was zum Kampagnentyp gehört, also `{betrag}` und `{obergrenze}`, liefert der Kampagnentyp „Geld je Teilnahme“.
  - Dafür bekommt die Schnittstelle in `src/kampagnentypen/typ.ts` die Methode `platzhalter(einstellungen)`. Die Momentaufnahme für die Zusage entsteht in der Datenbank, in der typeigenen Tabelle.
  - Allgemeine Platzhalter wie `{verein}`, `{sponsor}`, `{zeitraum}` und `{link}` liefert das Materialpaket.
- **Beträge** werden aus Cent (Ganzzahl) erst bei der Anzeige in Euro umgewandelt (Regel 14).

Feste Vorlage als Rückfall:
- **Je Kanal mindestens zwei Tonlagen,** zum Beispiel „locker“ und „sachlich“ **[H2]**.
- **Gespeichert in `vorlage`,** versioniert und unveränderlich wie die Einwilligungstexte. Diese Vorlagen gibt der Sponsor einmal frei (S7). Die Funktion dafür kommt in Schritt 4, bis dahin gelten sie als Entwurf.

Bilder:
- **QR-Aushang:** PNG in A4 mit 1240 × 1754 Pixeln (150 dpi). Darauf Wappen, Vereinsfarbe, Aushangtext und QR-Code zur Aktionsseite. Kein PDF in Stufe 1 **[H3]**.
- **Bild für soziale Medien:** quadratisches PNG, 1080 × 1080 Pixel, mit Wappen, Farbe, Betrag und Sponsorname.
- **Erzeugt mit `ImageResponse` aus `next/og`** (Satori, in Next.js enthalten):
  - Nur Flexbox.
  - Das Wappen wird zur Laufzeit aus der Datenbank geladen, nicht ins Bundle gepackt.
  - Die mitgelieferte Schrift Geist enthält nach erster Prüfung Umlaute, ß und €.
  - Satori würde fehlende Zeichen und Emoji zur Laufzeit von fremden Servern nachladen. Deshalb werden Texte für Bilder vorher gegen den Zeichensatz der Schrift geprüft. Emoji und fremde Zeichen werden abgewiesen und auch von Vorlagen und KI-Prüfung (Abschnitt 6) für den Aushang ausgeschlossen.
  - Der Test ersetzt `fetch` so, dass jeder Aufruf nach außen scheitert.
- **Fehlendes Wappen oder fehlende Farbe:** Die Vorschau zeigt einen Hinweis. Die endgültige Fassung braucht beides.
- **Namen aus der Datenbank:** Zeichen außerhalb der Schrift in Vereins- oder Sponsorname werden beim Anlegen abgewiesen (Skript, später Schritt 4) und blockieren so nie das fertige Material. Die Prüfung entsteht in D, das Einladungsskript aus A2 wird dort darauf umgestellt (Test).
- **Ohne KI,** wie es die Produktdefinition für Grafiken verlangt.
- **Layout als schlichter Platzhalter** in einer einzigen austauschbaren Datei, ohne eigene Gestaltungsentscheidungen. Sie wird ersetzt, sobald du ein Design freigibst.

## 6. KI-Textvorschläge

- **Schnittstelle** `textvorschlagen(eingabe) → Rahmentext`. Es gibt zwei Umsetzungen:
  - `ersatz`: in Tests und lokal, liefert feste Antworten. Außerhalb von `lokal` und `test` wird `ersatz` abgewiesen.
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
- **Darstellung:** KI-Texte werden nur als Text dargestellt, nie als HTML.
- **Kennzeichnung:** Gespeichert wird, dass und mit welchem Modell ein Text KI-erzeugt ist.
- **Freigabe:** Kein Text gilt als freigegeben, bevor die Ansprechperson ihn ausdrücklich freigibt (ein Mensch gibt frei, Tabelle `textfreigabe`, gebaut in D). Erst ein freigegebener Text erscheint im Materialpaket. Eine Bearbeitung des Textes durch den Verein ist in Stufe 1 nicht vorgesehen **[P3]**.
- **Begrenzung gegen Kosten und Missbrauch:**
  - Ein Aufruf erzeugt einen Text für einen Kanal und eine Tonlage. Höchstzahl der KI-Aufrufe je Verein und Aktion als Betriebseinstellung, Testdaten 10 **[H4]**. Danach gibt es nur noch feste Vorlagen.
  - In einer kurzen Transaktion wird gezählt und ein Platz in `ki_aufruf` mit Ergebnis `laeuft` reserviert. Gesperrt wird dabei die Zeile in `aktion_je_verein` mit `FOR NO KEY UPDATE`, damit Anmeldungen der Fans nicht warten.
  - Der KI-Aufruf selbst läuft außerhalb der Transaktion. Danach wird das Ergebnis eingetragen.
  - Tests: Die Grenze hält auch bei gleichzeitigen Aufrufen, und eine Anmeldung wartet nicht auf einen laufenden KI-Aufruf.
  - Eine Gesamtgrenze über alle Vereine und zwischengespeicherte Vorschläge kommen mit dem echten Anschluss.
- **Sponsor (Entscheidung Q3):** Eine Einzelfreigabe durch den Sponsor entfällt. Die Fakten setzt immer der Code ein, die KI formuliert nur den Rahmen.

## 7. Was der Verein sieht

- **Bereich `/verein`:**
  - Je Verein, einmal erledigt: Wappen und Farbe.
  - Je Aktion: Zusage und Material, mit dem Zustand der Aktion (Entwurf, wartet auf Freischaltung, freigeschaltet vor Beginn, läuft, beendet).
  - Bei einer zweiten Aktion sind Wappen und Farbe schon abgehakt.
- **Stand in Zahlen je Aktion:** bestätigte Teilnahmen und Geldbetrag, berechnet wie der Geldzähler aus Schritt 2 aus den Teilnahme-Datensätzen (Regel 10), mit Obergrenze.
- **Keine Namen, keine Adressen, keine Listen und kein Export** (Regel 7, V6). Ein Test prüft die Antwort der Funktion gegen eine Liste erlaubter Felder.
- **Teilen:** Link zur Aktionsseite zum Kopieren.

## 8. Datenschutz der Ansprechperson

- **Personendaten:** Name und Mail der Ansprechperson sind Personendaten. Es gelten RLS, Prüfwerte statt Tokens und erfundene Daten in Tests (Regel 2).
- **Auskunft:** Die Ansprechperson sieht im Bereich `/verein` alle zu ihr gespeicherten Daten: Name, Mail, Links, Sitzungen, ihre Zusagen, Freigaben, hochgeladene Wappen und gesetzte Farben **[H5]**.
  - Nachweise einer früheren Ansprechperson erscheinen nur als „frühere Ansprechperson“, ohne Name und Mail.
  - Tests: nur eigene Daten, nichts von der Vorgängerin.
- **Ersetzen** (Skript, ab Schritt 4 die Oberfläche):
  - Beendet alle Sitzungen und macht offene Links ungültig.
  - Zusagen und Freigaben bleiben als Nachweis mit der Kennung der Person erhalten.
  - Name und Mail werden nach einer Frist entfernt **[P4]**.
- **Löschen auf Wunsch** läuft in Stufe 1 per Mail an Hometurf und dann per Skript wie Ersetzen. Name und Mail werden dabei sofort entfernt.
- **Bis Schritt 4:** Die Skripte verbinden nur mit localhost. Schritt 4 muss deshalb eine Funktion für den Betreiber liefern, mit der Ersetzen, Löschen und Auskunft der Ansprechperson auch in Produktion gehen, bevor echte Daten kommen (Schritt 5).
- **Auskunft für eine frühere Ansprechperson,** die keinen Zugang mehr hat, läuft ebenfalls per Mail an Hometurf und dann per Skript `npm run verein:auskunft`. Test: nur Daten dieser Person.
- **Fristen** laufen über `fristen` aus Schritt 2, ergänzt um einen Teil `verein`:
  - abgelaufene Links und Sitzungen,
  - alte Wappen (H6),
  - Name und Mail ersetzter Ansprechpersonen (P4).
- **Wachsende Auskunft:** A3 baut Auskunft, Ersetzen und Löschen für Ansprechperson, Links und Sitzungen. B1, C und D erweitern sie um ihre Tabellen, jeweils mit Tests zuerst (Abschnitt 10).
- **Datenschutzhinweis:** Einladungsmail und Bereich `/verein` zeigen einen Datenschutzhinweis für die Ansprechperson. Er liegt versioniert und unveränderlich in einer eigenen Tabelle `datenschutzhinweis_verein` (RLS, Revoke, Test), ist als ENTWURF gekennzeichnet und wird mit Schritt 5 vom Anwalt freigegeben. Gebaut in A2.
- **Tests zuerst:**
  - Name und Mail sind nach dem Löschen sofort weg und nach der Frist ebenfalls.
  - Zusagen und Freigaben bleiben ohne Personendaten.
  - Jede Frist hat einen eigenen Test.

## 9. Oberfläche

Kein Designsystem freigegeben (CLAUDE.md). Daher schlichtes, semantisches HTML ohne eigene Gestaltung, wie in Schritt 2 (Schritt 2, P4). Material-Bilder siehe Abschnitt 5. Vier Designentwürfe zur Auswahl mache ich erst, wenn du ein Design für Material oder Seiten beauftragst.

## 10. Reihenfolge, jeweils Tests zuerst

Je Thema ein eigener Branch und ein Pull Request, aufeinander aufbauend, wie Schritt 2, P8.

| Nr. | Branch | Thema | Tests zuerst für |
|---|---|---|---|
| A1 | `claude/schritt3-a1-rolle` | Rolle `verein_zugang` mit Anpassung von `grundlage`, Tabellen `ansprechperson`, `verein_link`, `verein_sitzung`, neue Betriebseinstellungen samt Anpassung von `legeBetriebseinstellungAn` in `testdaten.ts` und des Tests „genau eine Zeile Betriebseinstellung“ in `datenmodell.test.ts` (spätere Pull Requests ziehen ihre Spalten dort ebenso nach), Helfer `imVereinszugang` | Rollenmerkmale, kein Zugriff auf Fan-Daten, RLS und Revoke je Tabelle, Abfrage ohne Rollenwechsel scheitert, eindeutige Ansprechperson und Mail |
| A2 | `-a2-login` | Datenschutzhinweis für die Ansprechperson, Einladungsskript, Login anfordern, Link im Fragment einlösen, Sitzung, Abmelden, Herkunftsprüfung, Sperre | Link genau einmal auch gleichzeitig, Ablauf, exakte Adresssuche, neutrale Antwort, getrennte Ratenbegrenzung, Sitzung fremd, abgelaufen oder beendet, fehlender oder fremder `Origin`, Skript nur gegen localhost, unveränderlicher Datenschutzhinweis mit RLS |
| A3 | `-a3-ansprechperson` | Ersetzen, Löschen auf Wunsch, Auskunft der Ansprechperson (auch per Skript für frühere Personen) und Fristen, zunächst für Ansprechperson, Links und Sitzungen | Ersetzen beendet Sitzungen und Links, auch gleichzeitig mit Einlösen, Löschen entfernt sofort, Frist entfernt später, Auskunft nur eigene Daten |
| B1 | `-b1-zusage` | Zusagetext mit Trigger für neue Versionen, Zusage mit Prüfwert und Momentaufnahme, Rücksetz-Trigger, Sperre des Sponsornamens, Anzeige des Zustands in `/verein`, Umstellung der Testdaten auf eine Zusage-Zeile (Helfer `legeZusageAn`) | Unveränderlicher Zusagetext, neue Version setzt nicht freigeschaltete Zusagen zurück, Abweichung wird abgelehnt, keine Zusage ohne Einstellungen oder nach dem Ende, Momentaufnahme aus der Datenbank, jeder Rücksetz-Trigger, `zugesagt_am` nur mit passender Zusage, Nebenläufigkeit ohne Deadlock mit Geld-Zeile, Aktion und Sponsorname, neue Version des Zusagetextes gleichzeitig mit einer Zusage, alle Tests aus Schritt 2 bleiben grün, Mandantentrennung, kein Bankfeld im Schema, Sperre in Produktion, Auskunft enthält Zusagen, Ersetzen und Löschen lassen sie ohne Personendaten |
| B2 | `-b2-freischaltung` | Freischalt-Funktion und -Skript mit Übernahme, Umstellung von `legeAktionAn` und der Nebenläufigkeitstests in `datenmodell.test.ts` auf die Freischalt-Funktion, Stand in Zahlen, Link zum Teilen | Freischaltung nur über die Funktion (Anlegen und Ändern), Quelle der Übernahme (keine zurückgesetzte und keine Entwurfs-Zusage), Übernahme nur bei gleicher Version, Übernahme ohne aktive Person, Freischaltung ohne Deadlock, auch gleichzeitig mit Zusage, Ersetzen und neuer Version des Zusagetextes, alle Tests aus Schritt 2 bleiben grün, Zahlen gleich Geldzähler, nur erlaubte Felder |
| C | `-c-wappen-farbe` | Upload, Neuberechnung, Farbe, Auslieferung, Begrenzung, Frist für alte Wappen | Formatprüfung an den Bytes, Route Handler mit Sitzung und `Origin`, 2 MB angenommen und darüber abgewiesen, Metadaten entfernt, Ausrichtung, Größe, Rechte-Häkchen, Kontrastwahl, Route nur für eigenen Verein, Begrenzung, Frist, Sperre in Produktion, Auskunft enthält Wappen und Farbe, Ersetzen und Löschen lassen sie ohne Personendaten |
| D | `-d-material` | Tabellen `vorlage`, `werbekennzeichnung`, `textvorschlag` (Quelle `vorlage`) und `textfreigabe`, Platzhalter über den Kampagnentyp, QR-Code, Aushang und Bild, Vorschau und endgültige Fassung | Bausteine aus der Aktion, Cent korrekt als Euro, Werbekennzeichnung je Kanal auf jeder endgültigen Fassung, an den QR-Generator übergebene Adresse ist die richtige Aktionsseite, Umlaute im Bild ohne Abruf nach außen, Vorschau ohne Freischaltung, endgültig nur mit Freigabe und gültiger Zusage, fehlendes Wappen oder fehlende Farbe, Auskunft enthält Freigaben, Ersetzen und Löschen lassen sie ohne Personendaten |
| E | `-e-ki` | KI-Schnittstelle, Ersatz, Quelle `ki` in `textvorschlag`, Prüfung, Rückfall, `ki_aufruf` und Begrenzung | Nur erlaubte Felder im Aufruf, Rückfall bei Fehler und bei falscher Zahl, Kennzeichnung als KI-Text, Werbekennzeichnung auch auf KI-Texten, KI-Text erst nach Freigabe im Material, nur mit Zusage, Begrenzung auch gleichzeitig, Höchstdauer, Anmeldung wartet nicht, Sperre in Produktion |

Vor jedem Push laufen `npm run lint`, `npm run typecheck`, `npm test` und `npm run build`. Vor jedem Pull Request prüft ein unabhängiger Agent gegen CLAUDE.md, die Produktdefinition und diesen Plan.

## 11. Neue Abhängigkeiten

- **`sharp`:** Neuberechnung der Wappen.
  - Liegt schon als optionale Abhängigkeit von Next.js im Projekt. Wird ausdrücklich mit genau der Version eingetragen, die Next.js mitbringt (derzeit 0.35.6).
  - Ohne Installationsskript (vorgebaute Pakete `@img/*`). Ich sehe es vor der Übernahme durch.
- **QR-Code: ein kleines Paket ohne Abhängigkeiten und ohne Installationsskripte,** etwa `qrcode-generator`. Ich sehe es vor der Übernahme durch und begründe es im Pull Request. Ein eigener QR-Encoder wäre mehr Code und fehleranfälliger.
- **Kein AWS-SDK in diesem Schritt.** Der Bedrock-Anschluss kommt mit dem Konto und wird dann eigens begründet.
- **Satori** über `next/og`, ohne neues Paket und ohne zusätzliche Schrift.

## 12. Neue Umgebungsvariablen und Einstellungen

Nur Namen und erkennbar unkritische Beispielwerte in `.env.example`.

- `SITZUNG_SCHLUESSEL`: Schlüssel für Prüfwerte von Sitzungen und Vereinslinks. Er läuft durch dieselben Prüfungen wie die bestehenden Schlüssel: mindestens 32 Zeichen, verschieden von den anderen, Beispielwert außerhalb von `lokal` abgewiesen. Dazu die Tabelle in `docs/umgebungen.md`.
- `KI_ANBIETER`: `ersatz` (nur lokal und Tests) oder später `bedrock`. Fehlt der Wert, gibt es nur feste Vorlagen, kein Startfehler.
- Beide Werte werden nur im Vereinsbereich gelesen, in eigenen Abhängigkeiten. Ein fehlender oder abgewiesener Wert legt die Seiten der Fans nicht lahm.

## 13. Entscheidungen des Inhabers (5. Dezember 2026)

| Nr. | Frage | Entscheidung |
|---|---|---|
| Q1 | Login | Link aus einer Mail ohne Passwort, selbst gebaut, Sitzung 7 Tage. |
| Q2 | Gestaltung | Schlichter Platzhalter in einer austauschbaren Datei, bis ein Design freigegeben ist. |
| Q3 | KI und Sponsor | Feste Bausteine setzt der Code ein, die KI formuliert nur den Rahmen, der Verein gibt frei. Keine Einzelfreigabe durch den Sponsor. |
| Q4 | Wappen | PNG und JPEG bis 2 MB, neu berechnet ohne Metadaten, höchstens 1000 Pixel breit, Rechte-Häkchen, in der Datenbank bis Supabase. |
| Q5 | Farbe | Eine Hauptfarbe, Schrift darauf je nach Kontrast schwarz oder weiß. |
| Q6 | Einladung und Zusage | Einladung per Skript, Zusagetext versioniert als Entwurf, danach Zahlen und Material. Wappen, Farbe und Zusage bleiben für eine zweite Aktion. |

Bestätigt wie vorgeschlagen (5. Dezember 2026):

| Nr. | Frage | Vorschlag |
|---|---|---|
| H1 | Gültigkeit der Links | Einladung 7 Tage, Login 30 Minuten, als Betriebseinstellung |
| H2 | Tonlagen | Je Kanal „locker“ und „sachlich“ |
| H3 | Format des Aushangs | PNG in A4, kein PDF |
| H4 | KI-Begrenzung | 10 Aufrufe je Verein und Aktion, als Betriebseinstellung |
| H5 | Auskunft der Ansprechperson | Eigene Daten im Bereich `/verein` |
| H6 | Frist für alte Wappen | 30 Tage nach dem Ersetzen, als Betriebseinstellung |
| H7 | Uploads je Verein und Tag | 10, als Betriebseinstellung |
| H8 | Höchsthöhe des Wappens | 2000 Pixel, zusätzlich zu Q4 (1000 Pixel Breite) |
| H9 | Fristen, die am Verein hängen (alte Wappen, Daten ersetzter Ansprechpersonen) | Betriebseinstellungen statt Einstellungen je Aktion, weil sie zu keiner Aktion gehören. CLAUDE.md nennt Löschfristen sonst je Aktion. |
| P1 | Rückzug einer Zusage | Per Mail an Hometurf, eingetragen in Schritt 4 |
| P2 | Werbekennzeichnung | „Anzeige“ auf dem Aushang, „#Werbung“ in WhatsApp und Instagram. Endgültig klärt das der Anwalt. |
| P3 | Text selbst bearbeiten | In Stufe 1 nicht. Sonst müssten bearbeitete Texte erneut geprüft werden. |
| P4 | Frist für Daten ersetzter Ansprechpersonen | Name und Mail nach 90 Tagen entfernt, als Betriebseinstellung |
| P5 | Übernommene Zusage bei einer zweiten Aktion | Mail mit den endgültigen Werten bei der Freischaltung und dem Hinweis, dass ein Rückzug per Mail an Hometurf geht (wie P1) |
| P6 | Eine Person für zwei Vereine | Je Verein eine eigene Mailadresse. Eine Adresse kann nicht zwei Vereine vertreten. |
