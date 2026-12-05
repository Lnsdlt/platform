# Plan: Bauschritt 2, Durchstich Fan

Stand: 5. Dezember 2026. Freigegeben, Umsetzung läuft (A, B und C als Pull Request, D fertig zur Prüfung). Fassung 5 mit deinen Entscheidungen, nach vier unabhängigen Prüfungen gegen CLAUDE.md und die Produktdefinition.

Ziel (Produktdefinition, Abschnitt 8): Die Aktionsseite speichert echt, es gibt eine Bestätigungs-Mail, einen Geldzähler, Abmelden und Löschen. Das belegt Datenbank, Mail und Trennung der Vereine. Kopplung der Einwilligung und Altersabfrage werden schaltbar gebaut.

Nicht in diesem Schritt: Anmeldung von Verein oder Betreiber (Schritt 3 und 4), Aktion über eine Oberfläche anlegen (Schritt 4; bis dahin legt ein Skript erfundene Testdaten an), Streichungen, Auszahlungsliste, Einfrieren am Stichtag, Verlosung auslosen (alles Schritt 4), KI (Schritt 3), Brevo, Plausible, Gestaltung.

Mit **[H Nr.]** markierte Stellen beruhen auf einer Hypothese aus der Checkliste. Sie werden so gebaut, gelten aber erst, wenn du sie bestätigst. Mit **[P Nr.]** markierte Stellen sind Fragen an dich (Abschnitt 11). F, G, R, W und Z meinen die Checkliste der Produktdefinition.

## 1. Lokale Datenbank

- Postgres, Migrationen als reine SQL-Dateien unter `supabase/migrations/`. Sie enthalten nur Tabellen, Regeln und Funktionen, damit sie später unverändert auf Supabase laufen.
- Was Supabase schon mitbringt (Rollen `anon`, `authenticated`, `service_role`, Angaben in `request.jwt.claims`), legt ein eigenes Vorbereitungsskript an, das nur lokal und in der Prüfkette läuft, getrennt von den Migrationen.
- Versionen: In der Prüfkette läuft Postgres 17 als Dienst. Lokal startet `docker compose up` dasselbe. In dieser Arbeitsumgebung sind Docker-Images gesperrt, deshalb laufen meine Tests hier gegen den installierten Postgres 16. Maßgeblich ist die Prüfkette. Verwendet wird nur SQL, das auf beiden Versionen läuft. Die Supabase-Version prüfe ich beim Einrichten des Kontos.
- Die Anwendung spricht serverseitig direkt per SQL mit der Datenbank (Paket `postgres`, mit `prepare: false` für den Transaktions-Pooler von Supabase). Fans haben keine Anmeldung, alles läuft über Server Actions. Vor dem Code lese ich die Anleitung zu Server Actions in `node_modules/next/dist/docs/` (AGENTS.md).
- **RLS wirksam machen (Regel 4):**
  - Jeder Vorgang läuft in einer Transaktion, die mit `SET LOCAL ROLE` in die Rolle `fan_vorgang` wechselt. Die Rolle hat kein BYPASSRLS und ist nicht Eigentümerin der Tabellen. Ein Test prüft genau das.
  - Der Mandant wird je Transaktion gesetzt: `set_config('app.verein_id', …, true)`. Der Server liest ihn aus der AktionJeVerein der aufgerufenen Seite, nie aus einer Eingabe des Fans. Die Regeln lassen nur Zeilen dieses Vereins zu. Für jede Tabelle gibt es einen Test, dass Verein A nichts von Verein B liest oder schreibt.
  - Sechs Vorgänge greifen absichtlich über alle Vereine: das Auflösen der Kennung einer Aktionsseite, das Auflösen eines Link-Tokens (beide liefern nur Verein und Bezug, danach wird der Mandant gesetzt), die Doppelprüfung über den Prüfwert, Löschen bei allen Vereinen, die Auskunft und die Fristen-Funktion. Sie laufen nur über benannte SECURITY-DEFINER-Funktionen mit festem `search_path` und schmaler Rückgabe. Jede bekommt einen Test, dass sie keine Daten eines anderen Vereins herausgibt. Diese Funktionen und ihre Tests entstehen mit dem Abschnitt, der sie braucht (C bis E), nicht schon in B.
  - **Abweichung seit C:** Auch das Anlegen von Anmeldungen und das Bestätigen laufen über solche Funktionen (`intern.anmelden`, `intern.bestaetigen`, `intern.rate_zaehlen`). Nur so lassen sich Sperren, Zeitraum und Doppelprüfung in einem Schritt sicher halten. `fan_vorgang` darf seitdem nur noch lesen. Beim Schreiben schützt deshalb der Filter nach Verein in der Funktion, nicht RLS. Jede Funktion hat Tests mit fremdem Verein.
  - Offene Punkte aus der Prüfung von B, mit Test im jeweiligen Abschnitt:
    - C: Bestätigung und erneute Anmeldung sperren die Teilnahmezeile (`for update`), damit nach der Bestätigung kein "erteilt" und kein Bestätigungslink mehr entsteht.
    - C: Die Bestätigung gilt nur für die Einwilligungen derselben Anmeldung (desselben Links), nicht für später von jemand anderem angehängte.
    - C: Eine erneute Anmeldung nach der Bestätigung wird vor dem Einfügen erkannt, damit die neutrale Antwort gleich bleibt.
    - E: ~~Obergrenze für den Ablauf von Auskunftslinks~~ entfällt mit P11: Die Auskunft geht direkt per Mail, ohne Link.
  - Der Geldzähler wird über eine Funktion gelesen, die nur Zahlen zurückgibt, nie einzelne Teilnahmen.
  - Die Rolle `fan_vorgang` wird in der Migration als `NOLOGIN` angelegt. Die Anwendung meldet sich mit einer eigenen Login-Rolle an, nie mit `postgres` oder `service_role`. Diese Login-Rolle hat keine Rechte an Tabellen und kein BYPASSRLS, ist nicht Eigentümerin und darf nur in `fan_vorgang` wechseln. Passwort und Anmeldung richtest du außerhalb des Repositorys ein (Regel 1).
  - Ein Test prüft, dass jede Abfrage ohne `SET LOCAL ROLE` scheitert. Vergisst ein Codepfad den Rollenwechsel, fällt das sofort auf.
- **RLS auf allen Tabellen**, auch `sponsor`, `aktion` und `einwilligungstext`, jeweils mit Test. Supabase macht jede Tabelle in `public` über seine API erreichbar. Deshalb bekommen `anon` und `authenticated` keine Rechte an Tabellen. Für alle Funktionen gilt `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated`.
- **Schutz vor Produktion (Regel 8):** Tests und Skripte verbinden nur mit erlaubten Hosts (localhost, Dienst der Prüfkette) und brechen bei `APP_UMGEBUNG=produktion` ab. `leseUmgebung` wird ab jetzt beim Start aufgerufen.
- Jeder Testprozess bekommt eine eigene frische Datenbank, damit parallel laufende Tests sich nicht stören.
- Testumgebung: Supabase für Test wartet auf dein Konto. Bis dahin baut die Vercel-Vorschau, und die Aktionsseite zeigt dort einen Hinweis „Datenbank nicht eingerichtet“ statt eines Fehlers.
- **Sperre für Produktion (Schritt 5: echte Daten erst nach der Abnahme):** Bei `APP_UMGEBUNG=produktion` zeigt die Seite kein Formular, und jede Server Action lehnt ab. Das gilt, bis du nach der Abnahme freischaltest. Ein Test prüft das.

## 2. Datenmodell

| Tabelle | Inhalt | Bemerkung |
|---|---|---|
| `sponsor` | Name, Logo-Verweis | |
| `verein` | Name, Kurzname | Mandant |
| `aktion` | Sponsor, Titel, Kampagnentyp, Zeitraum, alle Einstellungen (Abschnitt 3), Verweis auf die geltenden Einwilligungstext-Versionen, Status (Entwurf, freigeschaltet) | Geldrelevante Einstellungen und Zeitraum sind ab der Freischaltung per Trigger gesperrt, auch in `aktion_geld_je_teilnahme` (Regeln 10 und 12) |
| `aktion_geld_je_teilnahme` | Betrag je Teilnahme in Cent, Obergrenze je Verein in Cent | Einstellungen des Kampagnentyps, Ganzzahl (Regel 14) |
| `aktion_je_verein` | Aktion, Verein, Kennung in der Adresse, Zusage des Vereins | Anmeldungen nur bei freigeschalteter Aktion und zugesagtem Verein |
| `einwilligungstext` | Art (Datenschutz, Werbung, Teilnahmebedingungen Verlosung), Version, Text, Prüfsumme | UPDATE, DELETE und TRUNCATE per Trigger gesperrt, auch für die Rolle der Anwendung (Regel 6) |
| `fan` | Verein, Vorname, Nachname, E-Mail, normalisierte E-Mail | eindeutig je Verein und normalisierter Adresse |
| `teilnahme` | AktionJeVerein, Verein, Fan (nach Löschen leer), angemeldet, bestätigt, Prüfmerkmale [P7], ob der Fan dafür neu angelegt wurde (`fan_neu`, für die Prüfung in Schritt 4, wird mit den Prüfmerkmalen zur Prüffrist auf null gesetzt). Ein abweichender Name hängt am Bestätigungslink (`link_token`) | Grundlage des Geldzählers (Regel 10). Je AktionJeVerein und Fan höchstens eine Teilnahme, auch bei gleichzeitigem Absenden (Test) |
| `adress_pruefwert` | Aktion, Prüfwert, Teilnahme | eindeutig je Aktion für bestätigte Teilnahmen (Regel 15) |
| `einwilligung_ereignis` | Fan oder nach Löschen nur Prüfwert, Teilnahme, Verein, Text-Version, Art (erteilt, bestätigt, widerrufen), Altersbestätigung, Zeitpunkt, Bestätigungslink der Anmeldung (`link_token_id`, damit nur die Einwilligungen des angeklickten Links bestätigt werden) | Die Rolle der Anwendung darf nur anfügen. Fan-Bezug entfernen und Löschen nach Frist gehen nur über die Lösch-Funktionen (Test). Nach der Prüffrist werden nur Ereignisse gelöschter Fans entfernt, der Nachweis eingetragener Fans bleibt |
| `link_token` | Prüfwert des Tokens, Zweck (bestätigen, abmelden, löschen, auskunft), Verein, Fan (immer, damit der Link mit dem Fan verfällt), Teilnahme (beim Bestätigen Pflicht), Ablauf (beim Bestätigen und bei der Auskunft Pflicht), verbraucht; beim Bestätigen zusätzlich abweichender Vor- und Nachname und abweichende Schreibweise der Adresse (`vorname_neu`, `nachname_neu`, `email_neu`) | im Klartext nur in der Mail. Abmelde- und Löschlinks laufen nicht ab, solange es den Fan gibt (Journey: jederzeit) |
| `anfrage_zaehler` | Prüfwert von Adresse oder IP, Zeitfenster, Anzahl | Ratenbegrenzung, wird nach 24 Stunden gelöscht. Zeitfenster und Löschfrist hängen nicht an einer Aktion. Sie stehen deshalb als Betriebseinstellung in der Tabelle `betrieb_einstellung`, nicht im Code [P10]. Die Prüfwerte bildet ein eigener Schlüssel `RATEN_SCHLUESSEL` |
| `betrieb_einstellung` | Werte, die für den ganzen Betrieb gelten, etwa die Ratenbegrenzung | nur Betreiber ändert |

- Zusammengesetzte Fremdschlüssel sorgen dafür, dass Verein in `teilnahme`, `fan` und `aktion_je_verein` nicht auseinanderlaufen. Dazu ein Test.
- **Prüfwert der Adresse [H Z1]:** HMAC-SHA256 über Aktion und normalisierte Adresse mit einem geheimen Schlüssel. Ohne Schlüssel nicht rückrechenbar. Mit Schlüssel kann Hometurf ihn neu berechnen, er ist also pseudonym, nicht anonym. Das muss der Anwalt bei R3 wissen. Bei Verlust des Schlüssels ist nur die Doppelprüfung laufender Aktionen betroffen. Ein Wechsel ist erst nach dem Ende aller laufenden Aktionen möglich.
- **Kampagnentyp** als Baustein mit fester Schnittstelle unter `src/kampagnentypen/`: Einstellungen prüfen und Stand aus Teilnahmen berechnen. Erster Typ: `geld-je-teilnahme`.

## 3. Einstellungen je Aktion (nie im Code)

| Einstellung | Testdaten |
|---|---|
| Betrag je Teilnahme (Cent) | 300 [H W6] |
| Obergrenze je Verein (Cent) | 50.000 [H W6] |
| Beginn, Ende | erfunden |
| Nachfrist für Bestätigungen nach dem Ende | 48 Stunden [H Z2] |
| Werbe-Einwilligung Pflicht oder Kür | beide Fälle getestet (F2 extern) |
| Altersabfrage aus oder Mindestalter | beide Fälle getestet (F3 extern) |
| Frist für unbestätigte Anmeldungen | 7 Tage [H R3] |
| Prüffrist nach dem Ende (Prüfwert und Streichungen) | erfunden [H G6, R3] |
| Löschfrist für bestätigte oder abgemeldete Fans ohne Werbe-Einwilligung, in Tagen nach dem Ende | 30 [P9] |
| Verlosung an oder aus | beide Fälle getestet |
| Verlosung an Werbe-Einwilligung gekoppelt | beide Fälle getestet, Testdaten „aus“ (Z4: klärt der Anwalt) |

Der Code kennt keine Standardwerte. Eine Gesamtobergrenze je Aktion [H W6: 15.000 €] wird nicht gespeichert, weil sie sich aus Obergrenze mal Vereine ergibt.

## 4. Ablauf für den Fan

1. **Aktionsseite** `/aktion/[kennung]`: Sponsor, Betrag je Teilnahme, Geldzähler, Formular mit Vorname, Nachname, E-Mail, Datenschutz-Hinweis, Werbe-Einwilligung je nach Einstellung, Altersbestätigung je nach Einstellung, bei Verlosung ein Hinweis mit Teilnahmebedingungen. Ob die Verlosung an die Werbe-Einwilligung gekoppelt ist, ist eine Pflicht-Einstellung ohne Standardwert (Z4: klärt der Anwalt). Anrede Du.
2. **Absenden:** Der Server weist Anmeldungen vor dem Beginn, nach dem Ende, bei nicht freigeschalteter Aktion und bei Vereinen ohne Zusage ab, auch bei direktem Aufruf. Dazu die Prüfungen gegen erfundene Teilnahmen (Abschnitt 6). Danach wird die Teilnahme unbestätigt gespeichert und die Bestätigungs-Mail verschickt. Die Antwort ist immer gleich neutral und gleich schnell, damit niemand fremde Teilnahmen ausforschen kann.
   - Ist die Adresse beim Verein schon bekannt, wird nichts überschrieben. Ein abweichender Name wird an dem neuen Bestätigungslink gespeichert, die Mail nennt ihn, und er gilt erst, wenn genau dieser Link bestätigt wird. Die Mail geht bei einem unbestätigten Fan an die zuletzt eingegebene Schreibweise der Adresse, bei einem bestätigten an die bestätigte (siehe 5). Ist die Frist einer unbestätigten Teilnahme abgelaufen, beginnt eine erneute Anmeldung sie neu, alte Bestätigungslinks verfallen.
3. **Bestätigung [P1]:** Der Link aus der Mail öffnet eine Seite, das Bestätigen geschieht per Knopf (POST). Sicherheitsfilter in Mailprogrammen rufen Links sonst selbst auf.
   - Die Teilnahme zählt genau einmal, auch bei mehrfachem oder gleichzeitigem Klick (Regel 11). Dafür laufen Bestätigung und Eintrag des Prüfwerts in einer Transaktion, mit Zeilensperren (Fan, Teilnahme, Bestätigungslinks, immer in dieser Reihenfolge) und eindeutigem Index. Der Beginn der Frist geht bei gleichzeitigen Anmeldungen nie zurück, und das Markieren eines Links als verbraucht kann nicht an der Prüfung seines Ablaufs scheitern. Ein Test prüft gleichzeitige Bestätigungen bei zwei Vereinen.
   - Das Token gilt bis zum früheren der beiden Zeitpunkte: Frist für unbestätigte Anmeldungen oder Ende plus Nachfrist [H Z2].
   - Ist die Adresse in dieser Aktion schon bei einem Verein bestätigt, gilt die erste. Die zweite bekommt eine neutrale Antwort [H G5]. Vorschlag [P5]: Was nur für diese zweite Anmeldung neu angelegt wurde, wird sofort gelöscht. Ein Kontakt, den der zweite Verein schon aus einer früheren Aktion kennt, bleibt mit seiner Einwilligung bestehen [H Z3].
   - Es zählt jede bestätigte Teilnahme unabhängig vom Werbe-Häkchen [H G3].
4. **Danach:** Seite mit neuem Stand und Teilen-Knopf.
5. **Geldzähler:** Anzahl aller bestätigten Teilnahmen mit Bestätigung im Zeitraum plus Nachfrist, mal Betrag, höchstens Obergrenze. Immer aus den Datensätzen gerechnet. Streichungen kommen erst mit Schritt 4 und wirken nur in der Abrechnung [H Z2]. Ist die Obergrenze erreicht, bleibt das Formular offen und der Zähler zeigt sichtbar, dass er steht [H G1].
6. **Nach dem Ende:** Abschlussseite mit dem Ergebnis des Vereins, ohne Formular (F7). Während der Nachfrist steht dabei, dass das Ergebnis vorläufig ist und bis wann Bestätigungen noch zählen.
   - Umsetzung D: Der Zähler wird bei jedem Aufruf über `intern.geldzaehler` aus `teilnahme` gezählt. Die Funktion gibt nur eine Zahl zurück und nur für eine Aktionsseite des Vereins im laufenden Vorgang, sonst nichts (Abschnitt 2). Der Kampagnentyp rechnet die Zahl in Cent um (`src/kampagnentypen/`). Eine nicht freigeschaltete Aktion oder eine ohne Zusage des Vereins zeigt nur „noch nicht offen“, ohne Sponsor und Titel. Vor dem Beginn zeigt die Seite Titel, Sponsor, Verein und Beginn, aber kein Formular. Die Seite nach dem Bestätigen zeigt den Stand des Vereins, dessen Link geklickt wurde, bei „bestätigt“ und „schon dabei“ gleich, in der Nachfrist mit dem Hinweis „vorläufig“, und solange die Aktion läuft einen Teilen-Knopf. Er teilt nur den Link der Aktionsseite. Grenze: Wer den Stand kurz vorher gesehen hat, merkt bei „schon dabei“, dass der Zähler nicht steigt. Das kann nur, wer Zugang zum Postfach hat (wie in Abschnitt 5).
   - Verlosung im Formular: Ohne Kopplung steht am Knopf „Mit ‚Mitmachen‘ nimmst du an der Verlosung teil und akzeptierst ihre Teilnahmebedingungen“, mit Kopplung steht ein entsprechender Satz direkt an der Werbe-Checkbox. Die Teilnahmebedingungen sind aufklappbar. Ob das als Erklärung reicht, klärt der Anwalt mit Z4.
   - Datenschutz im Formular: Mit dem Absenden speichert `intern.anmelden` eine Einwilligung „erteilt“ zur geltenden Fassung des Datenschutztextes. Deshalb steht über dem Knopf sichtbar „Mit ‚Mitmachen‘ meldest du dich an und akzeptierst die Datenschutzhinweise unten“, direkt darunter der aufklappbare Text. Ob „erteilt“ dafür die richtige Art ist, nimmt der Anwalt mit Z4 auf.
   - Einwilligungstexte werden an Leerzeilen in Absätze geteilt. Einfache Zeilenumbrüche innerhalb eines Absatzes zeigt schlichtes HTML als Leerzeichen. Der Wortlaut bleibt (Regel 6). Aufzählungen in Texten brauchen später eine Gestaltung, die Zeilen erhält. Ausnahme: Der Werbetext steht als Beschriftung der Checkbox in einem Stück, weil eine Beschriftung keine Absätze enthalten darf. Der Hinweis „nötig“ oder „freiwillig“ steht getrennt darunter.
   - Grenze: Eine unbekannte Kennung zeigt „nicht gefunden“, eine nicht freigeschaltete Aktion oder ein Verein ohne Zusage „noch nicht offen“. Wer Kennungen rät, erfährt so, dass es eine gibt, aber weder Sponsor noch Titel. Wie die Kennungen gebildet werden, entscheidet sich in Schritt 4. Ob beide Fälle gleich aussehen sollen, entscheidest du.
7. **Abmelden und Löschen:** Jede Mail enthält Links zum Abmelden und Löschen. Auch sie öffnen nur eine Seite, die Handlung geschieht per Knopf.
   - Abmelden widerruft die Werbe-Einwilligung und stoppt Mails. Der Zähler bleibt [H G4].
   - Löschen entfernt sofort Name und Adresse bei allen Vereinen, bei denen die Adresse geführt wird, dazu abweichende Namen und Schreibweisen der Adresse an Bestätigungslinks und die Domain in den Prüfmerkmalen. Ob das über alle Vereine geht, hängt davon ab, wer verantwortlich ist (R1, extern). Bis dahin wird es so gebaut. Offene Tokens verfallen. Die Teilnahme bleibt als anonyme Zahl [H G4]. Die Einwilligungs-Ereignisse bleiben als Nachweis ohne Name und Adresse, nur mit Prüfwert, bis zum Ende der Prüffrist [H R3, P6].
   - Umsetzung E: Abmelden schreibt für jede bestätigte Werbe-Einwilligung des Fans bei diesem Verein ein Ereignis „widerrufen“. Eine Werbe-Einwilligung gilt, solange nach ihrer Bestätigung kein Widerruf kam. Wer vor dem Bestätigen abmeldet, widerruft auch die noch unbestätigte Werbe-Einwilligung: Der spätere Klick auf den Bestätigungslink zählt die Teilnahme, die Werbung gilt nicht. Erst eine neue Anmeldung mit Werbe-Einwilligung, die bestätigt wird, lässt sie wieder gelten, denn die Mail dazu nennt sie ausdrücklich. Der Abmeldelink bleibt gültig.
   - Umsetzung E: Löschen findet alle Fans mit derselben normalisierten Adresse bei allen Vereinen. Unbestätigte Teilnahmen und ihre Ereignisse werden ganz gelöscht, sie zählen nie. Bestätigte Teilnahmen bleiben ohne Fan und ohne Domain. Den Prüfwert der Adresse je Aktion, den nur die Anwendung bilden kann, bekommt jedes Ereignis schon bei der Anmeldung. So bleibt der Nachweis nach dem Löschen ohne weiteren Schritt erhalten, und weder Löschen noch Fristen brauchen dafür die Adresse.
8. **Auskunft:** Eine Seite, auf der man seine Adresse eingibt. Die Daten aller Vereine (R1, extern) gehen per Mail an genau diese Adresse, mit derselben neutralen Antwort und Ratenbegrenzung.
   - Umsetzung E: Die Daten gehen direkt per Mail [P11]. Es werden nur Daten von Fans geschickt, deren gespeicherte Adresse genau der eingegebenen entspricht (ohne Groß- und Kleinschreibung), nicht jeder Schreibweise mit derselben normalisierten Adresse. Sonst bekäme bei einem Anbieter, der `name+x` als eigenes Postfach führt, ein Fremder die Daten (Grenze aus P2). Gibt es keine Daten, geht keine Mail hinaus. Die Antwort ist in jedem Fall gleich. Wie jede Mail enthält die Auskunft neue Links: zum Abmelden je Verein und einen zum Löschen bei allen Vereinen.
9. **Fristen:** Eine Funktion löscht unbestätigte Anmeldungen nach Ablauf (nur die Teilnahme und einen dafür neu angelegten Fan, nie einen schon bekannten), alte Zähler der Ratenbegrenzung, Prüfwerte, Prüfmerkmale und Ereignisse gelöschter Fans nach der Prüffrist sowie Name und Adresse bestätigter oder abgemeldeter Fans ohne Werbe-Einwilligung nach ihrer Frist. Für jede Frist gibt es einen Test. Ein Zeitplan, der sie regelmäßig aufruft, ist Voraussetzung für Schritt 5 (echte Daten). Er kommt mit dem Hosting.
   - Umsetzung E: Die Fristen laufen in einer Datenbankfunktion in dieser Reihenfolge: unbestätigte Anmeldungen (nach ihrer Frist oder nach Ende plus Nachfrist), Fans ohne geltende Werbe-Einwilligung (wenn für alle ihre Teilnahmen das Ende plus Löschfrist vorbei ist), Prüfwerte, Prüfmerkmale und Nachweise gelöschter Fans (nach Ende plus Prüffrist, frühestens nach Ende plus Nachfrist, damit die Doppelprüfung bis zur letzten Bestätigung greift), Zähler der Ratenbegrenzung. Zurück kommen nur Zahlen. Die Funktion läuft auch in Produktion, denn Löschen nach Frist ist Pflicht und gibt nichts heraus.

## 5. Mail

- Eine Schnittstelle `MailVersand`. Lokal schreibt sie Mails als Dateien in einen ignorierten Ordner, in Tests in den Speicher. Brevo kommt, wenn das Konto da ist.
- Absender ist der Verein (W2): Der Name lautet „Verein x Sponsor“, die Adresse ist eine Hometurf-Adresse, die erst mit Brevo festgelegt wird.
- Keine Mail-Inhalte und Adressen in Logs (Regel 2). Einwilligungstexte und Mails entstehen ohne KI. Die Texte sind als ungeprüfte Entwürfe gekennzeichnet, bis der Anwalt sie freigibt.
- Die Bestätigungsmail nennt, was der Klick bestätigt: die Teilnahme und, nur falls erteilt, Werbung und Verlosung. Grundlage sind die zum Link gespeicherten Einwilligungen. Ob das für den Double-Opt-in-Nachweis reicht, klärt der Anwalt. Die Mail nennt auch den eingegebenen Namen. Weil jeder eine fremde Adresse eingeben kann, ist das freier Text in einer Mail an Fremde, begrenzt nur durch die Ratenbegrenzung. Ob der Name in die Mail gehört, bewertet der Anwalt mit.
- Bei einem noch unbestätigten Fan geht die Mail an die zuletzt eingegebene Schreibweise der Adresse, und erst der Klick macht sie zur Adresse des Fans. Bei einem bestätigten Fan geht sie an die bestätigte Adresse. Grenze aus P2: Führt ein Anbieter `name+x` als eigenes Postfach, könnte dessen Inhaber die Teilnahme eines noch unbestätigten Fans `name` bestätigen und dessen Adresse werden. Einen gängigen Anbieter, bei dem das so ist, kennen wir nicht. Punkt für den Anwalt.
- Bei „schon dabei“ sehen Seite und Antwort der Server Action genauso aus wie bei „bestätigt“. Weil die Teilnahme dann gelöscht wird, zeigt ein erneuter Aufruf des Links „ungültig“. Das erfährt nur, wer Zugang zum Postfach hat. Bei einem schon bekannten Fan bleiben Abmelde- und Löschlink dieser Anmeldung bestehen, damit sie in der verschickten Mail weiter funktionieren. Sie enthalten keine Personendaten und verfallen mit dem Fan.
- Adressen mit Kompatibilitätszeichen (etwa Vollbreite, Ligaturen) und mit unsichtbaren Formatzeichen vor dem @ (etwa weiches Trennzeichen, ZWNJ) werden abgewiesen statt umgedeutet. Für die Zielgruppe kommt das praktisch nicht vor.
- Die Domain der Adresse wird vor der Doppelprüfung in ASCII (Punycode) und ohne Punkt am Ende geschrieben, damit dieselbe Domain nur einmal zählt.

## 6. Schutz gegen erfundene Teilnahmen [P3]

- Fest: Double-Opt-in, eine bestätigte Teilnahme je Adresse und Aktion über den Prüfwert, Obergrenze je Verein, Zeitraum serverseitig geprüft.
- Vorschlag:
  - ein verstecktes Feld gegen Bots;
  - eine Mindestzeit zum Ausfüllen und ein Höchstalter der Formularmarke, Werte in `betrieb_einstellung`. Die Marke ist an die Aktionsseite gebunden. Innerhalb des Höchstalters lässt sie sich mehrfach verwenden, das begrenzt nur die Ratenbegrenzung;
  - eine Ratenbegrenzung je Adresse und je IP in der Datenbank, nur als Prüfwert gespeichert und nach 24 Stunden gelöscht. Das schützt auch fremde Adressen vor Massen-Mails. IPv6 zählt je /64. Anfragen ohne erkennbare IP teilen sich einen Zähler;
  - Wegwerf-Adressen werden nur markiert, nicht abgewiesen, damit Hometurf sie in Schritt 4 prüfen kann [H G6]. Die Liste der Domains liegt als Datei im Repository, du pflegst sie über Pull Requests.
  - Prüfmerkmale je Teilnahme für die Prüfung in Schritt 4 [P7]: Domain der Adresse, Wegwerf-Hinweis, grober IP-Prüfwert und Zeitpunkt. Gelöscht werden sie zur Prüffrist. Bei einer erneuten Anmeldung bleiben Domain, Wegwerf-Hinweis und IP der ersten stehen. `angemeldet_am` ist dagegen der Beginn der Bestätigungsfrist und wird bei jeder erneuten Anmeldung neu gesetzt. Den Zeitpunkt der ersten Anmeldung zeigt der älteste Bestätigungslink (`erstellt_am`). Ob sie für die Prüfung je Link gebraucht werden, entscheidet sich in Schritt 4.

## 7. Oberfläche [P4]

Kein Designsystem freigegeben (CLAUDE.md). Daher nur schlichtes, semantisches HTML ohne eigene Gestaltung.

## 8. Reihenfolge, jeweils Tests zuerst [P8]

| Nr. | Thema | Tests zuerst für |
|---|---|---|
| A | Lokale Datenbank, Vorbereitungsskript, Migrationen, Testhelfer, Postgres in der Prüfkette, `docs/umgebungen.md` nachziehen | Migrationen laufen, Sperre gegen Produktion und fremde Hosts |
| B | Datenmodell und RLS | Mandantentrennung je Tabelle, Rolle ohne BYPASSRLS, vereinsübergreifende Funktionen geben nichts Fremdes heraus, unveränderliche Einwilligungstexte, gesperrte Geldeinstellungen, zusammengesetzte Schlüssel |
| C | Anmeldung, Einwilligung, Double-Opt-in, Mail-Schnittstelle, Schutzmaßnahmen, Sperre für Produktion | Einwilligung je Einstellung, Bestätigung genau einmal auch gleichzeitig, doppelte Adresse, neutrale Antworten, Zeitraum, Freischaltung und Zusage, Ratenbegrenzung, Sperre für Produktion |
| D | Geldzähler, Aktionsseite, Abschlussseite | Zählung, Obergrenze, Zeitraum und Nachfrist, Cent |
| E | Abmelden, Löschen, Auskunft, Fristen | Widerruf, Löschen über alle Vereine ohne Zählerverlust, Auskunft, alle Fristen |

Vor jedem Push laufen `npm run lint`, `npm run typecheck`, `npm test` und `npm run build`.

## 9. Neue Abhängigkeiten

- `postgres`: Datenbankzugriff, ohne eigene Abhängigkeiten und ohne Installationsskripte. Ich sehe es vor der Übernahme durch.
- Sonst keine. Eingaben werden ohne Zusatzpaket geprüft.

## 10. Neue Umgebungsvariablen

In `.env.example` stehen nur Namen und erkennbar unkritische Beispielwerte. Gitleaks muss in der Prüfkette grün bleiben.

- `DATABASE_URL`
- `PRUEFWERT_SCHLUESSEL`
- `TOKEN_SCHLUESSEL`
- `RATEN_SCHLUESSEL`
- `MAIL_VERSAND` (`datei`, `speicher`, später `brevo`)
- `APP_BASIS_URL`

## 11. Entscheidungen des Inhabers (5. Dezember 2026)

| Nr. | Frage | Entscheidung |
|---|---|---|
| P1 | Bestätigen | Der Link öffnet eine Seite, bestätigt wird per Knopf (POST). |
| P2 | Normalisierung der Adresse | Kleinschreibung, Leerzeichen entfernen, `+zusatz` bei allen Anbietern entfernen, bei Gmail zusätzlich die Punkte. |
| P3 | Schutzmaßnahmen | Alle vier: verstecktes Feld und Mindestzeit, Ratenbegrenzung, Wegwerf-Adressen markieren, Prüfmerkmale speichern. Kein Captcha-Dienst. |
| P4 | Oberfläche | Schlichtes, semantisches HTML ohne Gestaltung. |
| P5 | Zweite Anmeldung bei anderem Verein | Was nur dafür neu angelegt wurde, wird sofort gelöscht. Ein bestehender Kontakt bleibt. |
| P6 | Nachweis nach dem Löschen | Bleibt ohne Name und Adresse, nur mit Prüfwert, bis zum Ende der Prüffrist. Endgültig klärt das der Anwalt. |
| P7 | Prüfmerkmale | Domain, Wegwerf-Hinweis, grober IP-Prüfwert und Zeitpunkt, gelöscht zur Prüffrist (mit P3). |
| P8 | Pull Requests | Je Abschnitt ein eigener Branch und ein Pull Request, aufeinander aufbauend: `claude/schritt2-a-datenbank`, `-b-datenmodell`, `-c-anmeldung`, `-d-geldzaehler`, `-e-loeschen`. |
| P9 | Löschfrist für Fans ohne Werbe-Einwilligung | Einstellung je Aktion. Testdaten und erste Aktion: 30 Tage nach dem Ende. |
| P11 | Auskunft (Abschnitt E) | Direkt per Mail an die eingegebene Adresse, ohne Auskunftslink. |
| P10 | Ratenbegrenzung | Betriebseinstellung: höchstens 3 Mails je Adresse und 20 Anmeldungen je IP in einer Stunde, Prüfwerte nach 24 Stunden gelöscht. |
