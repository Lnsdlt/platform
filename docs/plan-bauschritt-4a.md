# Plan: Bauschritt 4a, Durchstich Betreiber und Sponsor: Einrichten und Start

Stand: 7. Dezember 2026. Fassung 18, verschlankt nach dreizehn unabhängigen Prüfungen. Grundsatz: Grundstein des Endprodukts, die einfachste Lösung, die die Regeln erfüllt und erweiterbar bleibt; aufwendige Absicherungen nur bei Geld, Zählung und Personendaten. Entwurf zur Freigabe durch den Inhaber.

## Ziel

Produktdefinition, Abschnitte 3 und 8:
- Der Betreiber legt eine Aktion einmal an. Das System erzeugt je Verein eine Fassung.
- Der Sponsor gibt Seite und Texte einmal frei (S7).
- Danach schaltet der Betreiber frei.

Das deckt die Phasen 2 und 3 der Journey ab. Dazu kommen die offenen Punkte aus Schritt 3, die vor echten Daten in die Oberfläche müssen:
- Ersetzen, Löschen und Auskunft der Ansprechperson (Plan 3, Abschnitt 8),
- der Rückzug einer Zusage (Plan 3, P1),
- die Mail „neu zusagen“ (Plan 3, Abschnitt 3),
- der Zeitplan für die Fristen.

Schritt 4 ist in zwei Hälften geteilt (E1). Dieser Plan deckt nur 4a ab. Für 4b gibt es einen eigenen Plan mit eigener Freigabe.

## Nicht in diesem Schritt

- **Alles aus 4b:**
  - Überblick über die Laufzeit,
  - Prüfung auffälliger Teilnahmen und Streichen,
  - Einfrieren am Stichtag und Korrekturen,
  - Auszahlungsliste und Abschlussbericht,
  - Zwischenstand per Link für den Sponsor,
  - Verlosung auslosen.
- **Einladung bestehender Kontakte zu einer weiteren Aktion** im Namen des Vereins (Stufe 1, Querschnitt, K4): frühestens 4b, sonst in einem eigenen Plan **[P6]**.
- **Logo des Sponsors (E8):** Es kommt mit dem Designsystem, mit denselben Prüfungen wie das Wappen. Bis dahin erscheint der Sponsor überall mit seinem Namen.
- **Neue Fassungen von Rechts- und Werbetexten (E4):** Das betrifft Einwilligungstexte, Zusagetexte, Vorlagen, Werbekennzeichnung und Datenschutzhinweise.
  - Sie kommen weiter nur per Pull Request. Die Oberfläche wählt nur aus vorhandenen Versionen.
  - Die Funktion „Texte freigeben“ des Betreibers aus der Produktdefinition (Abschnitt 4) ist damit in Stufe 1 das Zusammenführen dieses Pull Requests durch den Inhaber.
- **Import (E7):** kein Datei-Import von Vereinen, Ansprechpersonen oder Kontakten.
- **Erinnerungsmails an schwache Vereine:** gehen in Stufe 1 von Hand, nicht aus der Plattform.
- **Externe Dienste:** Brevo, Supabase Auth, Supabase Storage, Plausible und Bedrock. Mails laufen weiter über die bestehende Mail-Schnittstelle.
  - **4a läuft vollständig nur lokal, bis Brevo angeschlossen ist** (Abschnitt 12).
- **Gestaltung:** nichts über schlichtes, semantisches HTML hinaus (CLAUDE.md, Plan 3, Abschnitt 9).
- **Stufe 2 und „bewusst nie“ bleiben ausgeschlossen:**
  - kein Selbstbuchen durch den Sponsor,
  - kein Kontaktexport für irgendwen,
  - keine Kampagnen der Vereine,
  - kein Konto für Fans.

## Verweise

- „Plan 2“ und „Plan 3“ meinen die Pläne der Schritte 2 und 3.
- E1 bis E10 sind Entscheidungen des Inhabers aus dem Interview vom 6. Dezember 2026 (Abschnitt 14).
- **[H Nr.]** und **[P Nr.]** sind Vorschläge und Fragen an den Inhaber. Sie gelten erst nach seiner Bestätigung.
- F, S, V, G, W, Z und R meinen die Checkliste der Produktdefinition.

Vor dem Code lese ich die passenden Teile der Next.js-Doku in `node_modules/next/dist/docs/` (AGENTS.md): Server Actions, `cookies` unter `cacheComponents`, `after`, Route Handler und Formulare.

## 1. Zugang für den Betreiber (E2, E9)

Der Betreiberzugang ist der mächtigste Zugang der Plattform. Er wird strenger gebaut als der Vereinszugang, aber aus denselben Bausteinen: Prüfwerte, Mail-Schnittstelle, Ratenbegrenzung, Herkunftsprüfung und Sperre für Produktion. Es gibt kein Supabase Auth und kein neues Paket.

### Wer Betreiber ist (E9)

- **`BETREIBER_ADRESSEN`:** eine oder mehrere Mailadressen, durch Komma getrennt.
  - Gesetzt in Vercel. In Produktion anfangs nur mit deiner Adresse. In der Testumgebung steht dort ein Funktionspostfach ohne Bezug zu einer Person, etwa ein eigenes Test-Postfach für Hometurf. So passt es zu den erfundenen Testdaten, die die Tabelle in `docs/umgebungen.md` verlangt.
  - In `.env.example` steht nur ein Beispiel mit `example.invalid`.
  - Agenten ändern sie nie. Lokal enthält sie nur erfundene Adressen.
- **Fehlt die Variable, ist sie leer oder fehlerhaft,** ist der Betreiberbereich aus. Es läuft dann auch kein Abgleich. Ein Fehler beim Deployment löscht so nie die TOTP-Schlüssel. `intern.betreiber_abgleichen` weist eine leere Liste auch selbst ab (Test).
- **Tabelle `betreiber`:** eine Zeile je Adresse, die sich einmal angemeldet hat. `intern.betreiber_login_anfordern` legt sie bei der ersten Login-Anfrage mit `on conflict do nothing` auf den eindeutigen Index an (Test: zwei gleichzeitige erste Anfragen). Sie enthält:
  - die Mail,
  - den verschlüsselten TOTP-Schlüssel,
  - den Zeitpunkt der Einrichtung,
  - den zuletzt verwendeten Zeitschritt.
- **Abgleich mit der Liste:** Er schreibt nur bei jeder Login-Anfrage und im täglichen Lauf (Abschnitt 9), und nur mit gültiger, nicht leerer Liste.
  - **Sitzungsprüfung nur lesend:** `intern.betreiber_sitzung_gueltig` bekommt die geprüfte Liste von der Anwendung und lehnt eine Adresse, die nicht darin steht, ab. So verliert eine entfernte Adresse ihren Zugang sofort, ohne dass die Sitzungsprüfung selbst etwas schreibt.
  - Steht eine Adresse nicht mehr in der Liste, enden ihre Sitzungen, ihre offenen Links verfallen, und ihr TOTP-Schlüssel wird gelöscht.
  - **Eigene Transaktion:** Der Abgleich läuft immer in einer eigenen, kurzen Transaktion, nie in einer Hülle. Er sperrt zuerst nur die Zeilen, die sich ändern müssen (entfernte und wieder eingetragene Adressen), mit `select … order by id for no key update` und prüft danach die Liste erneut. Test: zwei gleichzeitige Abgleiche ohne Deadlock und ohne Fehler.
  - Der Abgleich ist eine eigene Funktion. Sie ist nur für `betreiber_zugang` und die Rolle des Fristenlaufs `fristen_zugang` freigegeben, nicht für `fan_vorgang` (Abschnitt 2).
- **Zurücksetzen (E9, ergänzt um [P5]):**
  - **Problem:** Entfernen und Wiedereintragen (E9) funktioniert nur, solange eine andere Adresse in der Liste bleibt. Bei einer leeren Liste läuft kein Abgleich. Steht anfangs nur deine Adresse darin, wärst du nach einem verlorenen Telefon dauerhaft ausgesperrt.
  - **Vorschlag:** Eine Datenbankfunktion `intern.betreiber_zuruecksetzen(mail)`, für keine Rolle der Anwendung freigegeben, mit Protokolleintrag. Sie leert TOTP-Schlüssel, `eingerichtet_am`, Sperre und Fehlversuche und beendet Sitzungen und Links dieser Adresse. Du rufst sie in Test und Produktion selbst im SQL-Editor von Supabase auf, so wie du dort schon das Passwort von `hometurf_server` und die Betriebseinstellungen setzt. Lokal ruft sie das Skript `npm run betreiber:zuruecksetzen` auf. Danach richtest du die Authenticator-App beim nächsten Login neu ein. Eine unbekannte Adresse ergibt eine klare Meldung und ändert nichts (Test). Agenten rufen sie nie gegen Test oder Produktion auf (Regel 8).
  - **Rollback in Vercel:** Ein älteres Deployment bringt seine damaligen Umgebungsvariablen mit, also auch eine frühere `BETREIBER_ADRESSEN`. Eine dort noch stehende, inzwischen entfernte Adresse wäre wieder eingetragen. Deshalb steht in `docs/umgebungen.md`: Nach jedem Rollback die Variablen prüfen und bei Bedarf ein neues Deployment auslösen.
  - Das Entfernen und Wiedereintragen nach E9 wirkt bei mehreren Adressen weiter, aber nur, wenn zwischen Entfernen und Wiedereintragen ein Abgleich lief: eine Login-Anfrage irgendeines Betreibers oder der tägliche Lauf. Ob das geschah, zeigt der Protokolleintrag „entfernt“, den auch die Startseite zeigt. Der verlässliche Weg zum Zurücksetzen ist `intern.betreiber_zuruecksetzen`. So steht es auch in `docs/umgebungen.md`.
  - Nach jeder Änderung einer Variable braucht Vercel ein neues Deployment. Das steht in `docs/umgebungen.md`.
  - **Ein Wechsel von `BETREIBER_SCHLUESSEL`** sperrt alle Betreiber aus und macht offene Login- und Freigabe-Links ungültig. Danach wird jede Adresse mit `intern.betreiber_zuruecksetzen` zurückgesetzt, und offene Freigaben werden neu angefragt. So steht es auch in `docs/umgebungen.md`.
  - Test: Die einzige Adresse lässt sich zurücksetzen.

### Anmeldung in zwei Schritten (E2)

**1. Mail-Link wie beim Verein (Plan 3, Abschnitt 1):**
- Das Token steht im Fragment und wird erst per POST eingelöst.
- Der Link gilt einmal. Gespeichert wird nur sein Prüfwert.
- Die Antwort ist immer gleich. Link und Mail entstehen erst danach (`after()`).
- Eigene Ratenbegrenzung mit den Arten `betreiber_login_adresse` und `betreiber_login_ip`. Die Prüfregel `anfrage_zaehler_art_check` (Migration `vereinslogin`) wird in A1 um diese Arten und um `sponsor_ip` erweitert.
- Gültigkeit 15 Minuten **[H1]**.
- Gesucht wird nur unter den Adressen in `BETREIBER_ADRESSEN`, exakt, ohne Groß- und Kleinschreibung.
- Verstecktes Feld und Mindestzeit wie beim Verein, mit eigener Formularmarke. Dafür gibt es die Hülle `intern.betreiber_formular_zeiten`.

**2. Code aus der Authenticator-App (TOTP, RFC 6238):**
- Ein eingelöster Link ergibt eine **Vorsitzung**. Sie gilt 10 Minuten und erlaubt nur die Eingabe des Codes oder die Einrichtung.
- Erst ein richtiger Code ergibt eine neue Zeile als eigentliche Sitzung. Die Vorsitzung wird dabei beendet.
- **Parameter:** SHA-1, 6 Ziffern, 30 Sekunden, je ein Zeitschritt Toleranz **[H2]**.
- **Kein Code zweimal:** Ein Zeitschritt, der nicht größer ist als der zuletzt verwendete, wird abgelehnt.
- **Fehlversuche:**
  - Nach 5 falschen Codes endet die Vorsitzung. Es braucht dann einen neuen Mail-Link **[H2]**. Die 5 ist eine benannte Konstante `FEHLVERSUCHE_JE_VORSITZUNG` im Code, kein Produktwert einer Aktion.
  - Zusätzlich zählt `betreiber` die falschen Codes über alle Vorsitzungen seit der letzten erfolgreichen Anmeldung. Ein richtiger Code setzt den Zähler auf null. Nach `betreiber_totp_fehlversuche` falschen Codes (Testwert 10) wird der Login dieser Adresse gesperrt, bis sie zurückgesetzt wurde (siehe Zurücksetzen). So lässt sich der Code mit einem übernommenen Postfach nicht durch viele neue Links erraten **[H2]**.
  - Es gibt einen Protokolleintrag und einen Hinweis auf der Startseite.
- **Aufteilung zwischen Anwendung und Datenbank:** Die Datenbank kennt `BETREIBER_SCHLUESSEL` nicht. Entschlüsseln und HMAC laufen deshalb in Node, die Entscheidung in der Datenbank:
  1. `intern.betreiber_link_einloesen` gibt die Kennung des Betreibers (für das AAD) und „Schlüssel vorhanden: ja/nein“ zurück.
  2. Ohne Schlüssel verschlüsselt die Anwendung einen neuen vorläufigen Schlüssel und legt ihn mit `intern.betreiber_vorsitzung_schluessel` an der Vorsitzung ab, nur wenn dort noch keiner liegt. Dieselbe Funktion gibt das gespeicherte Chiffrat zurück, das vorläufige oder das aus `betreiber`, dazu seinen Prüfwert und den letzten Zeitschritt. Sie sperrt nichts über ihre Transaktion hinaus.
  3. Die Anwendung entschlüsselt und berechnet das Ergebnis: den passenden Zeitschritt im Toleranzfenster, „falsch“ oder „nicht entschlüsselbar“.
  4. `intern.betreiber_code_pruefen` und `intern.betreiber_einrichten` bekommen dieses Ergebnis und den Prüfwert des verwendeten Chiffrats.
- **Atomar:**
  - In einer Transaktion unter `FOR NO KEY UPDATE` auf die Zeile in `betreiber` und `FOR UPDATE` auf die Vorsitzung prüfen sie: Chiffrat unverändert (sonst Ablehnung ohne Fehlversuch, die Seite lädt neu), Vorsitzung aktiv, nicht gesperrt, Zeitschritt größer als der letzte. Erst dann zählen sie Fehlversuche, schreiben den Zeitschritt fort, schreiben das Protokoll (auch „nicht entschlüsselbar“) und beginnen die Sitzung.
  - So gilt ein Code nie gegen einen inzwischen geänderten Schlüssel (Test).
  - Tests:
    - derselbe Code zweimal gleichzeitig ergibt genau eine Sitzung,
    - sechs falsche Codes gleichzeitig beenden die Vorsitzung nach dem fünften.
- Gebaut mit `node:crypto`. Getestet mit den Testvektoren aus RFC 6238 und erfundenen Schlüsseln.

### Einrichtung beim ersten Mal (E9)

- **Anzeige:** Hat die Adresse noch keinen TOTP-Schlüssel, zeigt die Vorsitzung einen neu erzeugten Schlüssel.
  - Er erscheint als QR-Code (mit dem vorhandenen `qrcode-generator`) und als Text.
  - Bis zur Bestätigung liegt er verschlüsselt an der Vorsitzung.
- **Bestätigung:**
  - Erst wenn ein erster Code stimmt, wird der Schlüssel unter `FOR NO KEY UPDATE` auf `betreiber` übernommen, und die Sitzung beginnt.
  - Bei zwei gleichzeitigen Einrichtungen gewinnt nur die erste. Die zweite wird abgelehnt (Test).
- **Schlüssel nur verschlüsselt:**
  - Verfahren: AES-256-GCM. Die Kennung des Betreibers dient als zusätzliche Angabe (AAD). So passt ein Schlüssel nie zu einer anderen Zeile.
  - Den Teilschlüssel dafür leitet HKDF aus `BETREIBER_SCHLUESSEL` ab. Ebenso entstehen getrennte Teilschlüssel für die Prüfwerte von Betreiber-Links und -Sitzungen und für die Freigabe-Links des Sponsors (Abschnitt 5).
  - `BETREIBER_SCHLUESSEL` läuft durch dieselben Prüfungen wie die anderen Schlüssel:
    - mindestens 32 Zeichen,
    - verschieden von den anderen,
    - der Beispielwert ist außerhalb von `lokal` abgewiesen.
- **Scheitert das Entschlüsseln,** etwa nach einem Wechsel von `BETREIBER_SCHLUESSEL`, wird abgelehnt. Es entsteht ein Protokolleintrag, und eine neue Einrichtung gibt es nicht. Neu einrichten geht nur über das Zurücksetzen. So kann ein Schlüsselwechsel nie dazu führen, dass jemand allein mit dem Postfach den zweiten Faktor neu einrichtet (Test).
- **Restrisiko:** Wer vor der ersten Einrichtung dein Postfach kontrolliert, kann den zweiten Faktor selbst einrichten. Deshalb richtest du ihn sofort nach dem Eintragen der Adresse ein. Das steht in `docs/umgebungen.md`. Jede Einrichtung steht im Protokoll und auf der Startseite.
- **Die Einrichtungsseite** wird mit `no-store` ausgeliefert.
- **Sperrreihenfolge beim Betreiber,** für jede schreibende Funktion: erst `betreiber`, dann `betreiber_sitzung`, dann `betreiber_link`.
  - Abgleich, Zurücksetzen, Code-Prüfung und Einrichtung sperren `betreiber` mit `FOR NO KEY UPDATE`. Das verträgt sich mit den `FOR KEY SHARE`-Sperren, die Fremdschlüssel auf `betreiber` nehmen.
  - Einlösen, Abmelden und Login-Anforderung sperren zuerst `betreiber` mit `FOR KEY SHARE` und erst dann Link oder Sitzung.
  - Hüllen mit einer Handlung sperren über `intern.betreiber_sitzung_gueltig(…, sperren => true)` `betreiber` und die Sitzung mit `FOR SHARE`. So läuft keine Handlung mit einer Sitzung weiter, die der Abgleich gerade beendet.
  - Nur die Lesefunktionen für Seiten prüfen die Sitzung ohne Sperre (`sperren => false`).
  - Tests ohne Deadlock: Abgleich gleichzeitig mit Einlösen und mit Abmelden, Zurücksetzen gleichzeitig mit Einlösen.
- **Schreiben in `betreiber`:** Wie überall auf der Plattform hat keine Rolle Rechte an der Tabelle. Geschrieben wird nur über die `SECURITY DEFINER`-Funktionen dieses Abschnitts, jede mit eigenen Tests. Ein schlanker Trigger sichert nur die zwei Dinge, die nie passieren dürfen: Der Zeitschritt steigt nur, und Zeilen werden nie gelöscht. Gegen die Eigentümerin der Tabellen schützt wie bei den anderen Sperren nur die Prüfung der Migrationen.
  - Einrichtung setzt TOTP-Schlüssel, `eingerichtet_am` und Zeitschritt. Die Code-Prüfung schreibt Zeitschritt und Fehlversuche fort und setzt `gesperrt_am`. Entfernen und Zurücksetzen leeren Schlüssel, `eingerichtet_am`, Fehlversuche und `gesperrt_am`. Das Entfernen setzt `entfernt_am`, das Wiedereintragen leert es. Code-Prüfung und Einrichtung lehnen unter der Sperre auf `betreiber` ab, wenn `entfernt_am` gesetzt ist (Test: Link vor dem Entfernen ausgestellt, danach eingelöst). Die Fristen leeren die Mail, nur bei gesetztem `entfernt_am`.
  - Das Zurücksetzen läuft nur über `intern.betreiber_zuruecksetzen` (siehe oben).
- **Eine aus der Liste entfernte Adresse:**
  - Der Abgleich setzt `betreiber.entfernt_am` und leert den TOTP-Schlüssel. Ein erneutes Eintragen leert `entfernt_am`.
  - Nach der Betriebseinstellung `frist_entfernter_betreiber_tage` (Testwert 90) leeren die Fristen die Mail. Die Zeile wird nicht gelöscht, wie bei `ansprechperson`.
  - Die Kennung bleibt als Bezug für Protokoll und Rückzug, ohne Mail.

### Sitzung

- Sie gilt fest 8 Stunden ab Anmeldung, ohne Verlängerung **[H1]**.
- **Cookie:** eigener Name, `HttpOnly`, `SameSite=Strict`, `Path=/`; außer lokal zusätzlich `Secure` und Präfix `__Host-`.
- Gespeichert wird nur der Prüfwert. „Abmelden“ beendet die Sitzung sofort.
- **Betreiber und Ansprechperson schließen sich aus.** Dieselbe Adresse kann nie beides sein:
  - Eine Adresse aus `BETREIBER_ADRESSEN` lässt sich nicht als Ansprechperson anlegen.
  - Eine aktive Ansprechperson wird als Betreiber abgelehnt.
  - **Warum:** Der Vereinszugang hat keinen zweiten Faktor. Wer das Postfach einer Ansprechperson übernimmt, soll damit nie zugleich in den Betreiberbereich kommen. Außerdem bleiben die Rollen im Protokoll eindeutig.
  - **Mechanismus:** Die Datenbank kennt `BETREIBER_ADRESSEN` nicht. Deshalb bekommen die Hüllen für Anlegen, Einsetzen und Ersetzen einer Ansprechperson die geprüfte Liste von der Anwendung, wie der Abgleich. Die Login-Anforderung prüft umgekehrt `ansprechperson`. Eine eigene Sperre für den gleichzeitigen Fall gibt es nicht: Er setzt voraus, dass ein Betreiber im selben Augenblick die eigene Adresse als Ansprechperson einträgt und sich damit anmeldet, und er wäre im Protokoll sichtbar.
  - Test für beide Richtungen.

### Schutz

- **Jede Server Action und jeder Route Handler des Betreibers prüft:**
  - die Sperre für Produktion,
  - den `Origin`-Kopf gegen `APP_BASIS_URL` (fehlt er, wird abgelehnt),
  - die Sitzung selbst,
  - den bestätigten zweiten Faktor.
- **Downloads** wie die Auskunft laufen als POST, nie als GET.
- **Kein `"use cache"`** in `/betrieb` und `/sponsor`. Ein Test sucht danach wie `kein-cache.test.ts`.
- **Sperre für Produktion:** Login, Handlungen des Betreibers und die Freigabeseite des Sponsors sind gesperrt wie der Rest, bis zur Abnahme in Schritt 5 **[H7]**.

### Protokoll

- **Tabelle `betreiber_protokoll`:** Einträge entstehen für:
  - jede Handlung des Betreibers, die etwas ändert oder Personendaten zeigt,
  - die Ereignisse des Zugangs: Einlösen eines Mail-Links, Einrichtung des TOTP, Anmeldung, Ende einer Vorsitzung nach Fehlversuchen, Sperre nach Fehlversuchen, gescheitertes Entschlüsseln, Abmelden, Entfernen durch den Abgleich und Zurücksetzen.
- Ein Eintrag enthält:
  - wer (Kennung des Betreibers; leer beim Zurücksetzen über den SQL-Editor und beim Abgleich, die betroffene Zeile steht dann unter den Objekten),
  - wann,
  - welche Handlung (aus einer festen Liste),
  - welche Objekte (nur Kennungen, nie Namen oder Adressen).
- Es wird nur angefügt. Ein Trigger verbietet `update`, `delete` und `truncate`. RLS, Revoke und Test.
- Der Eintrag entsteht in derselben Transaktion wie die Handlung. Ohne Eintrag gibt es keine Handlung (Test).
- **Anzeigen von Personendaten:** Seiten, die Personendaten zeigen, also die Ansprechperson und die Person beim Sponsor, holen sie über eine Lesefunktion. Diese Funktion schreibt beim Aufruf den Eintrag „angezeigt“. Listen zeigen keine Personendaten. Links auf solche Seiten laden nicht vorab (`prefetch={false}`), damit kein Eintrag „angezeigt“ ohne echten Aufruf entsteht (Test).
- Im Betreiberbereich ist das Protokoll lesbar, mit Kennungen und Zeiten. Die Startseite zeigt die letzten 10 Anmeldungen, Einrichtungen, Entfernungen, Zurücksetzungen und Sperren.

### Kopfzeilen

- `/betrieb` und `/sponsor` senden diese Kopfzeilen:
  - `Content-Security-Policy: frame-ancestors 'none'`,
  - `X-Frame-Options: DENY`,
  - `Referrer-Policy: no-referrer`,
  - `Cache-Control: no-store`.
- Test.

## 2. Datenmodell und Rechte

### Rollen

Neue Rollen werden gebaut wie `verein_zugang` (Plan 3, Abschnitt 2):
- `nologin`, `noinherit`, Mitglied von nichts,
- nur `hometurf_server` darf in sie wechseln,
- kein Recht an irgendeiner Tabelle,
- alles läuft über einzeln freigegebene `SECURITY DEFINER`-Funktionen in `intern`,
- Merkmale mit Test.

Die Rollen:
- **`betreiber_zugang`:**
  - **Funktionen vor der Sitzung:** `intern.betreiber_login_anfordern`, `intern.betreiber_link_einloesen`, `intern.betreiber_vorsitzung_schluessel`, `intern.betreiber_code_pruefen`, `intern.betreiber_einrichten`, `intern.betreiber_abmelden`, `intern.betreiber_abgleichen`, `intern.betreiber_formular_zeiten` und `intern.betreiber_rate_zaehlen`. Die letzte ist eine Hülle, die nur die Arten `betreiber_login_*` zählt.
  - **`intern.rate_zaehlen`** zählt künftig nur noch die bisherigen Arten (`adresse`, `ip`, `verein_login_*`). Die neuen Arten zählen nur die Hüllen. So können `fan_vorgang` und `verein_zugang` die Zähler von Betreiber und Sponsor nicht hochtreiben (Test).
  - **Funktionen mit Sitzung:** Je Handlung gibt es eine `SECURITY DEFINER`-Hülle mit dem Präfix `betreiber_`. Dazu gehören:
    - `intern.betreiber_verein_anlegen`, `intern.betreiber_verein_aendern`, `intern.betreiber_einladen`,
    - `intern.betreiber_ansprechperson_einsetzen`, `_ersetzen`, `_loeschen` und `_auskunft`,
    - `intern.betreiber_sponsor_speichern`, `intern.betreiber_aktion_anlegen`, `intern.betreiber_aktion_speichern`, `intern.betreiber_verein_hinzufuegen`, `intern.betreiber_verein_entfernen`, `intern.betreiber_kennung_aendern`,
    - `intern.betreiber_freigabe_anfragen`, `intern.betreiber_freigabe_widerrufen` (leert Name und Mail der widerrufenen Anfrage sofort, nicht erst im nächsten Lauf der Fristen), `intern.betreiber_freigabe_name_entfernen`,
    - `intern.betreiber_freischalten`, `intern.betreiber_rueckzug`,
    - `intern.betreiber_benachrichtigungen_offen`, `intern.betreiber_benachrichtigung_versendet`,
    - die Lesefunktionen für die Seiten aus Abschnitt 8.
  - Jede Hülle prüft Sitzung und zweiten Faktor über `intern.betreiber_sitzung_gueltig`, schreibt den Protokolleintrag und ruft erst dann die bestehende Funktion auf. Die Hüllen für Ersetzen, Löschen und Freischalten rufen dabei die bestehenden Funktionen `intern.ansprechperson_*` und `intern.aktion_freischalten` auf.
  - Wo eine Mail folgt (Einladen, Freigabe-Anfrage an die Person beim Sponsor, offene Benachrichtigungen), gibt die Hülle die Mail-Daten zurück: Adresse, Name, Link oder Werte. Alle Benachrichtigungen (`neu_zusagen`, `start`, `uebernommen`) gehen nur über den Versand aus Abschnitt 4. Freischalten und Hinzufügen legen Benachrichtigungen an und geben selbst keine Mail-Daten zurück. `intern.aktion_freischalten` gibt weiter `uebernommen` zurück, mit denselben Kennungen wie bisher (`aktion_je_verein_id`, `ansprechperson_id`, `zusage_id`), ohne Adresse, Name oder Werte. So bleiben die Prüfungen auf `.uebernommen` in `freischaltung.test.ts` gültig. Die Liste erlaubter Felder nimmt sie ausdrücklich auf. Die Anwendung liest keine Tabellen.
  - Die vollständige Liste steht in der Migration. Der Test unter „Fan-Daten“ gleicht sie ab. Jede Zeile in Abschnitt 11 ergänzt die Liste um ihre Funktionen.
  - **Bisherige Wege direkt über Tabellen:**
    - Heute schreiben `einladungAnlegen` und `ladeEin` direkt in Tabellen. `ersetzeAnsprechperson` und `freischalteAktion` rufen `intern.ansprechperson_*` und `intern.aktion_freischalten` auf. Diese Funktionen sind aber nicht `SECURITY DEFINER` und für keine Rolle freigegeben.
    - Für den Betreiber wird das Anlegen der Einladung neu als Datenbankfunktion `intern.betreiber_einladen` gefasst. Ersetzen, Löschen, Auskunft und Freischalten laufen über die Hüllen.
    - Die TS-Helfer bleiben nur für die lokalen Skripte. `betreiber_zugang` bekommt nie Rechte an Tabellen.
  - Helfer `imBetreiberzugang`, entsprechend `imVereinszugang`. Für `/api/fristen` gibt es den Helfer `imFristenzugang`.
- **`sponsor_zugang`:**
  - Genau drei Funktionen: `intern.sponsor_vorschau`, `intern.sponsor_freigeben` und `intern.sponsor_rate_zaehlen`. Die letzte ist eine Hülle, die nur die Art `sponsor_ip` zählt (Abschnitt 5). `intern.rate_zaehlen` selbst wird keiner neuen Rolle freigegeben.
  - Vorschau und Freigeben ermitteln die Anfrage selbst aus dem Prüfwert des Tokens.
- **`fristen_zugang`:**
  - Am Ende von 4a genau diese Funktionen: `intern.fristen`, `intern.betreiber_abgleichen` und `intern.fristen_lauf_eintragen`. Welcher Pull Request welche freigibt, steht in Abschnitt 9.
  - `/api/fristen` nutzt nur diese Rolle.
  - Die Freigabe von `intern.fristen` für `fan_vorgang` wird entzogen. `docs/umgebungen.md` hatte eine eigene Rolle dafür schon vorgesehen.
  - `fristenAbarbeiten` und die bestehenden Tests werden umgestellt.

**Anpassung von `grundlage`:**
- `grundlage.sql` erlaubt `hometurf_server` bisher nur Mitgliedschaften in `fan_vorgang` und `verein_zugang`. Da Rollen für den ganzen Server gelten, scheitert sonst jede frische Testdatenbank, sobald eine neue Rolle angelegt ist.
- A1 passt die Prüfung dort an. Das geht, weil auf Supabase noch nichts angewendet ist (wie Plan 3, A1).
- Dazu kommen ein Vermerk in `docs/umgebungen.md`, die Rollentests in `rls.test.ts` und der Hinweis auf `docker compose down -v` für bestehende lokale Datenbanken.

### Fan-Daten

- Keine Rolle aus 4a sieht Fan-Daten. Keine Funktion dieses Plans gibt Namen, Adressen oder Prüfmerkmale von Fans heraus.
- **Test:** Er prüft die Rückgaben aller Betreiber- und Sponsorfunktionen gegen eine Liste erlaubter Felder. Er gleicht außerdem ab, dass jede neue Rolle genau die Funktionen ihrer Liste ausführen darf und keine weiteren.

### Neue Tabellen

Jede Tabelle hat RLS (`enable` und `force`), Revoke für `anon`, `authenticated` und `service_role` und einen Test (Regel 4).

| Tabelle | Inhalt | Besonderheit |
|---|---|---|
| `betreiber` | Mail (nach der Frist leer), verschlüsselter TOTP-Schlüssel, eingerichtet am, letzter Zeitschritt, Fehlversuche seit der letzten Anmeldung, gesperrt am, entfernt am | Eindeutiger Teilindex auf `lower(mail)`. Geschrieben nur über Funktionen; ein Trigger sichert Zeitschritt und Löschschutz (Abschnitt 1). Zeilen werden nie gelöscht. |
| `betreiber_link` | Prüfwert, Betreiber, gültig bis, verbraucht am | Ändert sich nur einmal, beim Verbrauchen (wie `verein_link`) |
| `betreiber_sitzung` | Prüfwert, Betreiber, Art (`vorsitzung`, `sitzung`), verschlüsselter vorläufiger TOTP-Schlüssel (nur Vorsitzung), läuft ab, Fehlversuche, beendet am | Eine Vorsitzung wird nie zur Sitzung. Bei richtigem Code entsteht eine neue Zeile. Mit dem Ende der Vorsitzung wird der vorläufige Schlüssel geleert. |
| `betreiber_protokoll` | Betreiber, Zeitpunkt, Handlung, Objekt-Kennungen | Nur anfügen |
| `datenschutzhinweis_sponsor` | Version, Text, Prüfsumme | Versioniert und unveränderlich wie `datenschutzhinweis_verein`, als ENTWURF gekennzeichnet |
| `sponsor_freigabe_anfrage` | Aktion, Name und Mail der angefragten Person, Prüfwert des Links, gültig bis, verbraucht am, widerrufen am | Ein Trigger lässt außer Verbrauchen und Widerrufen nur das Leeren von Name und Mail zu (wie `ansprechperson`) |
| `sponsor_freigabe` | Aktion, Anfrage, eingetippter Name, Zeitpunkt, Prüfwert des Stands, Fassungen von Aktionsseite und Material, Version des Datenschutzhinweises | Nur anfügen. Ausnahme ist das Leeren des Namens zur Frist oder sofort auf Wunsch (Trigger). |
| `freigabe_vorlage` | Freigabe und die genauen Kennungen der Vorlagen je Kanal und Tonlage | Nur anfügen. Daraus liest das Material nach der Freischaltung (Abschnitt 5). |
| `zusage_rueckzug` | AktionJeVerein, Zeitpunkt, `nach_freischaltung`, Grund aus fester Liste (`wunsch_des_vereins`, `verein_nicht_erreichbar`, `sonstiges`), Betreiber | Nur anfügen, höchstens einer je AktionJeVerein. Kein Freitext, damit keine Personendaten hineingeraten. |
| `benachrichtigung` | AktionJeVerein, Art (`neu_zusagen`, `start`, `uebernommen`), fällig seit, Zustand (`offen`, `versendet`, `ohne_mail`), erledigt am | Nur Kennungen. Höchstens eine offene je AktionJeVerein und Art (Teilindex). Der Zustand geht nur von `offen` zu `versendet` oder `ohne_mail`, `erledigt_am` wird genau einmal gesetzt (Trigger). |
| `fristen_lauf` | Zeitpunkt, Zahlen je Teil | Nur anfügen, nur Zahlen, etwa eine Zeile am Tag. Kein Löschen in 4a. |

### Änderungen an bestehenden Tabellen

- **`aktion`, neue Spalten ohne Standardwert:**
  - `region`: Freitext, 1 bis 100 Zeichen, nur zur Übersicht **[H5]**.
  - `hoechstzahl_vereine`: ganze Zahl, mindestens 1, höchstens 1000 per Check **[H6]**. So bleibt die Höchstsumme weit unter der Grenze sicherer Ganzzahlen in `src/lib/geld.ts`.
  - `frist_freigabe_name_tage`: Löschfrist je Aktion, wie die übrigen Fristen (CLAUDE.md) **[H3]**.
  - `sponsor_freigabe_id`: Verweis auf die Freigabe, mit der freigeschaltet wurde (Abschnitt 5). Die Spalte entsteht in D1 mit `sponsor_freigabe`, die übrigen in C1. Gesetzt nur von `intern.aktion_freischalten`, im selben UPDATE wie der Status. Danach ist die Aktion gesperrt (Trigger `aktion_gesperrt`).
  - Wie in Plan 3 entstehen die Pflichtspalten mit einem vorläufigen Standardwert, der sofort wieder entfernt wird. So überstehen lokale Datenbanken mit bestehenden Zeilen die Migration.
  - Bestehende Testdaten und Helfer setzen sie ausdrücklich.
  - Die Höchstsumme (Höchstzahl mal Obergrenze) wird als `bigint` gerechnet.
- **`aktion_je_verein.kennung`:** nach der Freischaltung unveränderlich (Trigger, E3). Der Trigger liest den Status der Aktion mit `FOR SHARE` in der Sperrreihenfolge aus Abschnitt 4.
- **`betrieb_einstellung`, neue Spalten ohne bleibende Standardwerte:**
  - `betreiber_login_gueltig_minuten`
  - `betreiber_sitzung_stunden`
  - `betreiber_vorsitzung_minuten`
  - `betreiber_totp_fehlversuche`
  - `raten_betreiber_login_je_adresse`
  - `raten_betreiber_login_je_ip`
  - `raten_sponsor_je_ip`
  - `sponsor_freigabe_gueltig_tage`
  - `frist_entfernter_betreiber_tage`
  - Mitzuziehen sind `testdaten.ts` und der Test „genau eine Zeile Betriebseinstellung“.

### Keine Bankverbindung (Regel 13)

Der Test „kein Bankfeld im Schema“ wird auf alle neuen Tabellen und auf die Eingabefelder der Betreiberformulare erweitert. Er sucht nach `iban`, `bic`, `konto` und `bank`.

## 3. Vereine und Ansprechpersonen (E7)

**Verein anlegen:**
- Formular mit Name, Kurzname, Vorname, Nachname und Mail der Ansprechperson.
- Die Namen werden gegen die Zeichen der Schrift geprüft, wie im Einladungsskript (Plan 3, Abschnitt 5).
- Eine Adresse gilt für höchstens eine aktive Ansprechperson (P6 aus Plan 3). Keine Adresse aus `BETREIBER_ADRESSEN`.

**Verein ändern:** Name und Kurzname lassen sich korrigieren, mit Zeichenprüfung und Protokolleintrag (Hülle `intern.betreiber_verein_aendern`). Das Material zeigt danach den neuen Namen.

**Liste bekannter Vereine:** Name, Kurzname, ob Wappen und Farbe da sind, Zahl bisheriger Aktionen. Keine Zahlen zu Fans außer denen, die der Verein selbst sieht.

**Verein einer Aktion hinzufügen:**
- Per Haken aus der Liste. Dabei entsteht je Verein eine `aktion_je_verein` mit Kennung (Abschnitt 4).
- Nach der Freischaltung geht das bis zum Ende der Aktion, höchstens bis `hoechstzahl_vereine` **[H6]**. Die Höchstzahl gehört zum freigegebenen Stand. So bleiben die Höchstkosten des Sponsors (Vereine mal Obergrenze, G2) die, die er freigegeben hat.
- **Übernahme der Zusage beim Hinzufügen nach der Freischaltung (Z3):**
  - Es gelten dieselben Regeln wie beim Freischalten. Dafür wird die Übernahme aus `intern.aktion_freischalten` in eine Funktion `intern.zusage_uebernehmen(aktion_je_verein)` herausgezogen, die beide Wege nutzen.
  - Das Hinzufügen mit Übernahme legt eine Benachrichtigung `uebernommen` an. Die Mail geht wie alle Benachrichtigungen über den Versand (Abschnitt 4). Weil die Tabelle `benachrichtigung` erst in C2 entsteht, zieht C2 das Hinzufügen nach (Test: Hinzufügen mit Übernahme ergibt genau eine Benachrichtigung `uebernommen`).
  - Tests: Übernahme beim Hinzufügen, keine Übernahme einer zurückgezogenen Zusage, alle Tests zur Freischaltung bleiben grün.

**Verein aus einer Aktion entfernen:**
- Nur vor der Freischaltung, und nur solange die `aktion_je_verein` keine abhängigen Zeilen hat (Zusage, Textvorschlag, KI-Aufruf, Rückzug, Benachrichtigung). Diese Tabellen sind nur zum Anfügen und Nachweise.
- Gibt es abhängige Zeilen, lehnt die Funktion mit klarer Meldung ab. Stattdessen gibt es den Rückzug (Abschnitt 7), der auch im Entwurf geht.
- Tests für beide Fälle.

**Einladen:**
- B baut den Knopf je Verein. Der Knopf „alle noch nicht eingeladenen Vereine der Aktion“ kommt mit C, weil die Vereine einer Aktion dort entstehen.
- Ein schon bekannter Verein bekommt bei einer weiteren Aktion eine Einladung, die die neue Aktion nennt und auf den bestehenden Zugang verweist. Die Zusage übernimmt die Freischaltung oder das Hinzufügen (Abschnitt 3).
- Er nutzt die neue Datenbankfunktion `intern.betreiber_einladen` (Abschnitt 2), mit denselben Regeln wie `einladungAnlegen` aus Plan 3. Erneutes Einladen erzeugt einen neuen Link.
- **„Noch nicht eingeladen“** liest sich aus `betreiber_protokoll`. Scheitert der Versand nach dem Eintrag, zeigt die Oberfläche einen Hinweis; nachgeladen wird mit dem Einzelknopf. Lädt der Betreiber im Rahmen einer Aktion ein, trägt die Hülle die Kennung der `aktion_je_verein` im Protokolleintrag ein. Noch nicht eingeladen ist eine `aktion_je_verein` ohne einen solchen Eintrag. `verein_link` bleibt ohne Bezug zur Aktion (Test).
- Mails gehen erst, wenn du sie auslöst.

**Ansprechperson ersetzen, löschen und Auskunft (Plan 3, Abschnitt 8):**
- Knöpfe im Betreiberbereich. Sie rufen dieselben Funktionen auf wie die Skripte, jetzt über `betreiber_zugang`, jeweils mit Protokolleintrag.
- **Ersetzen:** neue Person mit Name und Mail. Nach Ersetzen und Einsetzen folgt die Einladung automatisch in derselben Handlung: Die Hülle gibt die Mail-Daten der Einladung zurück, ein eigener Klick auf „Einladen“ ist nicht nötig.
- **Einsetzen:**
  - Hat ein Verein keine aktive Ansprechperson mehr, etwa nach dem Löschen, setzt der Betreiber eine neue ein.
  - Es gelten dieselben Prüfungen wie beim Anlegen: Zeichen, eine Adresse je Person, keine Betreiber-Adresse.
  - Danach folgt die Einladung, mit Protokolleintrag.
  - Das ist der Weg „nach dem Einsetzen einer neuen Person“ aus Plan 3, Abschnitt 3.
- **Löschen:** Name und Mail werden sofort entfernt.
- **Auskunft:**
  - Die Daten einer aktuellen oder früheren Ansprechperson kommen als Textdatei zum Herunterladen, per POST, mit `no-store` und Protokolleintrag.
  - Du schickst sie selbst per Mail **[P1]**.
- Die Skripte bleiben für lokal und Tests.

## 4. Aktion anlegen und je Verein erzeugen

**Sponsor anlegen:** nur mit Namen, geprüft gegen die Zeichen der Schrift. Kein Logo (E8).

**Aktion anlegen im Entwurf:**
- **Felder:**
  - Sponsor, Titel, Region [H5], Kampagnentyp,
  - Höchstzahl der Vereine [H6],
  - Frist für den Namen in der Freigabe [H3],
  - alle Einstellungen je Aktion aus Plan 2, Abschnitt 3:
    - Beginn und Ende,
    - Nachfrist und Fristen,
    - Werbe-Einwilligung Pflicht oder Kür,
    - Altersabfrage mit Mindestalter,
    - Verlosung mit Kopplung,
    - Versionen der Einwilligungstexte,
  - die Werte des Kampagnentyps, also Betrag je Teilnahme und Obergrenze.
- **Kein Feld hat einen Standardwert oder eine Vorauswahl,** auch nicht Pflicht oder Kür, Mindestalter und Kopplung. Jede Einstellung wird ausdrücklich gesetzt (CLAUDE.md).
- Die Prüfung macht der Kampagnentyp über seine feste Schnittstelle (`src/kampagnentypen/`).
- **Beträge:** in Euro mit höchstens zwei Nachkommastellen, ohne Gleitkomma in ganze Cent umgerechnet (Regel 14). Tests für „3“, „3,00“, „3,5“, „0,01“, „3,999“ und negative Werte.
- **Zeiten:**
  - Eingabe und Anzeige in Europe/Berlin, gespeichert als `timestamptz`.
  - Eine Zeit, die es wegen der Zeitumstellung nicht gibt oder die doppelt vorkommt, wird mit Hinweis abgewiesen.
  - Tests am letzten Sonntag im März und im Oktober.
- **Einwilligungstexte:**
  - Auswahl nur aus vorhandenen Versionen der passenden Art.
  - Den Verlosungstext gibt es genau dann, wenn die Verlosung an ist. Das erzwingt schon die Datenbank.
  - Tests für falsche Art, fehlende Version, Verlosungstext ohne Verlosung und Verlosung ohne Text.

**Ändern im Entwurf:**
- **Sperrreihenfolge beim Speichern:**
  1. Sponsor, alter und neuer, nach `id` geordnet, mit `FOR SHARE`; nach der Sperre auf `aktion` prüft das Speichern, dass der alte Sponsor noch gilt, sonst bricht es mit eigenem Fehlercode ab, wie HTF04 in `intern.aktion_freischalten` (das Speichern der Aktion kann den Sponsor wechseln, ändert aber nie seinen Namen; den ändert nur `intern.betreiber_sponsor_speichern`),
  2. Geld-Zeile mit `FOR NO KEY UPDATE`, gleich beim ersten Zugriff,
  3. `aktion` mit `FOR NO KEY UPDATE`, vor jedem Schreiben.
  - So ist die Reihenfolge dieselbe wie bei Zusage und Freischalten. Weil das Speichern die Geld-Zeile von Anfang an exklusiv sperrt, muss es keine Sperre hochstufen: Zusage und Freischalten halten sie mit `FOR SHARE` und warten, oder das Speichern wartet auf sie. Zwei Speichervorgänge laufen nacheinander.
  - **Die Geld-Zeile fehlt nie:** „Aktion anlegen“ legt `aktion` und `aktion_geld_je_teilnahme` in derselben Transaktion an. Das Speichern ändert nur und legt nie an. Zwei gleichzeitige erste Speichervorgänge gibt es daher nicht (Test: Speichern ohne Geld-Zeile wird abgelehnt).
  - Tests ohne Deadlock: Speichern gleichzeitig mit Zusage, Freischalten, Rückzug und einem zweiten Speichern (in C) und mit Freigeben (in D, wo das Freigeben entsteht).
- Alle Felder sind bis zur Freischaltung änderbar.
- Die bestehenden Rücksetz-Trigger aus Plan 3 setzen Zusagen zurück, wenn sich zugesagte Werte ändern.
- Ob eine Freigabe des Sponsors noch gilt, entscheidet der Prüfwert des Stands (Abschnitt 5). Änderungen an Feldern außerhalb des Stands lassen sie bestehen: Region, die Löschfristen und die Frist für den Namen.

**Nach der Freischaltung** ändert die Oberfläche keine Werte der Aktion mehr. Möglich bleiben nur Vereine hinzufügen (bis zur Höchstzahl) und der Rückzug.

**Kennung je Verein (E3):**
- **Bildung aus dem Kurznamen:**
  - klein geschrieben, Umlaute und ß umgeschrieben (ä wird ae),
  - jedes andere Zeichen außer `a-z` und `0-9` wird zu `-`,
  - mehrere Bindestriche werden zu einem, keiner am Anfang oder Ende,
  - auf 55 Zeichen gekürzt, ohne Bindestrich am Ende,
  - ist danach nichts übrig, gilt `verein`.
- Dazu kommen `-` und vier Zufallszeichen aus `node:crypto`, ohne die verwechselbaren `0 o 1 l i`. Beispiel: `tsg-1896-k7m2`.
- Das Ergebnis passt immer zur Prüfung der Spalte (`^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$`). Tests für:
  - einen 60 Zeichen langen Kurznamen,
  - einen Kurznamen nur aus Sonderzeichen,
  - Umlaute,
  - führende und doppelte Bindestriche.
- Bei einer Kollision wird neu gezogen, höchstens fünfmal, dann gibt es einen Fehler.
- Bis zur Freischaltung lässt sich die Kennung ändern, mit derselben Prüfung. Danach ist sie unveränderlich.

**Sperrreihenfolge:**
- Alle neuen Funktionen halten die Reihenfolge aus Plan 3 und `intern.aktion_freischalten` ein:
  1. `lock table zusagetext in share mode`, wo eine Zusage entstehen kann,
  2. `sponsor` mit `FOR SHARE`,
  3. Geld-Zeile mit `FOR SHARE`,
  4. `aktion`,
  5. `aktion_je_verein`,
  6. `ansprechperson`.
- **Verein hinzufügen:**
  - Es beginnt wie `intern.aktion_freischalten`: Sperre auf `zusagetext`, `sponsor` und Geld-Zeile.
  - Danach sperrt es `aktion` mit `FOR NO KEY UPDATE`. So zählen gleichzeitige Hinzufügungen nacheinander gegen die Höchstzahl, wie die Uploads in Plan 3, Abschnitt 4.
  - Erst dann legt es die `aktion_je_verein` an und übernimmt gegebenenfalls die Zusage.
  - `intern.zusage_uebernehmen` sperrt selbst weder `zusagetext` noch `sponsor`, Geld-Zeile oder `aktion`. Geldwerte, Sponsorname und Zusagetext bekommt sie vom Aufrufer, der diese Sperren schon hält. Sie sperrt nur noch `aktion_je_verein` und `ansprechperson`. Die Quelle der Übernahme sperrt sie mit `FOR KEY SHARE` und prüft danach erneut, dass dort kein Rückzug besteht (Test: Rückzug bei der Quelle gleichzeitig mit Freischalten oder Hinzufügen).
- **Kennung ändern und Verein entfernen:** `aktion` mit `FOR NO KEY UPDATE`, dann `aktion_je_verein`. Die Prüfung „vor der Freischaltung“ läuft unter dieser Sperre.
- **Trigger auf `kennung`:** Er läuft nur bei `before update of kennung`. Er ist nur eine Absicherung. Die Reihenfolge stellen die Aufrufer her, indem sie `aktion` vorher sperren.
- **Zählen für die Höchstzahl:** Es zählen alle nicht zurückgezogenen Vereine und die nach der Freischaltung zurückgezogenen, weil diese Teilnahmen und damit Kosten haben können. Im Entwurf zurückgezogene zählen nie, denn sie haben keine Teilnahmen. Dafür trägt `zusage_rueckzug` die Spalte `nach_freischaltung`, die der Rückzug unter der Sperre der Aktion aus deren Status setzt. So liegt die Zahl nach der Freischaltung nie über der Höchstzahl (Test). Für „mindestens ein Verein“ beim Freischalten zählen nur nicht zurückgezogene.
- **Tests:**
  - Zwei gleichzeitige Hinzufügungen bei Höchstzahl minus 1 ergeben genau einen neuen Verein.
  - Ohne Deadlock, jeweils gleichzeitig mit dem Freischalten: Kennung ändern, Verein entfernen, Verein hinzufügen.
  - Ohne Deadlock: Hinzufügen gleichzeitig mit einer Änderung des Sponsornamens, mit einer neuen Version des Zusagetextes und mit einer Änderung der Geld-Zeile.

**Mails an Vereine: „neu zusagen“, Start und Übernahme (Plan 3, Abschnitt 3):**
- **Auslöser:** Die Rücksetz-Trigger legen je zurückgesetzter Zusage eine offene Zeile `neu_zusagen` in `benachrichtigung` an, mit `on conflict do nothing` auf den Teilindex. Mehrfaches Ändern im Entwurf erzeugt so nur eine Mail. Freischalten legt `start` und `uebernommen` an, Hinzufügen mit Übernahme nur `uebernommen` (Abschnitte 3 und 6).
- **Zurückgezogene Vereine:**
  - Ein Rückzug lässt `zugesagt_am` stehen, als Nachweis der früheren Zusage.
  - Die Rücksetz-Trigger überspringen zurückgezogene `aktion_je_verein`. Es entsteht also keine Rücksetzung und keine Benachrichtigung.
  - Der Rückzug schließt offene Benachrichtigungen mit `ohne_mail`.
- **Versand, bewusst einfach:**
  - Die Startseite zeigt die offenen Benachrichtigungen. Ein Knopf verschickt sie. Rücksetzungen per Migration, etwa durch einen neuen Zusagetext, erscheinen dort genauso.
  - `intern.betreiber_benachrichtigungen_offen` schließt zuerst in einem UPDATE alle offenen Zeilen mit `ohne_mail`, deren Mail nicht mehr passt, und liefert dann die übrigen mit Mail-Daten:
    - `neu_zusagen` passt, solange `zugesagt_am` leer ist, es keinen Rückzug gibt und die Aktion noch nicht beendet ist,
    - `start` und `uebernommen` passen, solange `zugesagt_am` gesetzt ist und es keinen Rückzug gibt,
    - ohne aktive Ansprechperson bleibt die Zeile offen.
  - Die Anwendung verschickt danach außerhalb jeder Transaktion. Nach jeder erfolgreichen Mail setzt `intern.betreiber_benachrichtigung_versendet` die Zeile auf `versendet`, nur wenn sie noch offen ist. Scheitert eine Mail, bleibt die Zeile offen und wird beim nächsten Klick erneut versucht. Der Fehler wird nur mit Code protokolliert.
  - Der Versand sperrt keine `aktion_je_verein` und hält keine Sperre über den Mailversand. Deshalb braucht er keine eigene Sperrreihenfolge.
  - **Bewusst in Kauf genommen:** Klicken zwei Betreiber gleichzeitig, kann ein Verein dieselbe Mail zweimal bekommen. Kommt ein Rückzug genau zwischen Lesen und Versand, kann eine letzte Mail noch hinausgehen. Beides ist harmlos: Es geht um Hinweise an den Verein, nicht um Geld, Zählung oder Fan-Daten.
  - Der tägliche Lauf verschickt keine Mails. So hängt er nicht von `MAIL_VERSAND` ab.
- Tests:
  - eine offene Benachrichtigung trotz mehrfachem Rücksetzen,
  - Versand markiert sie, eine gescheiterte Mail bleibt offen,
  - nach neuer Zusage vor dem Versand keine Mail `neu_zusagen`,
  - `start` und `uebernommen` gehen bei gesetzter Zusage hinaus, nach einem Rückzug nicht,
  - der Rückzug schließt offene Benachrichtigungen,
  - für zurückgezogene Vereine keine Benachrichtigung,
  - ohne aktive Person keine Mail,
  - Speichern gleichzeitig mit dem Versand ohne Deadlock,
  - keine Personendaten in der Tabelle.

## 5. Freigabe durch den Sponsor (E5, S7)

### Anfrage

- Du trägst im Entwurf Name und Mail der Person beim Sponsor ein und löst die Anfrage aus.
- Die Mail enthält:
  - den Link `/sponsor/freigabe#<token>`,
  - den Datenschutzhinweis für diese Person (`datenschutzhinweis_sponsor`, ENTWURF bis zur Prüfung durch den Anwalt).
- **Der Link:**
  - gilt 14 Tage (`sponsor_freigabe_gueltig_tage`, E5) und nur für diese Aktion,
  - lässt sich widerrufen,
  - eine neue Anfrage widerruft die alte.
- **Eine Anfrage geht erst, wenn alle Werte der Aktion und des Kampagnentyps gesetzt sind.** Über den Betreiber kann keine unvollständige Aktion entstehen; die Prüfung ist eine Absicherung für alte Daten, ihr Test legt die Aktion über den Verwaltungszugang an. Beim Freigeben sperrt die Funktion in der Reihenfolge unter „Prüfung in der Datenbank“. `aktion.sponsor_freigabe_id` verweist über einen zusammengesetzten Fremdschlüssel `(sponsor_freigabe_id, id)` auf `sponsor_freigabe (id, aktion_id)`. So passt die Freigabe immer zur selben Aktion.
- **Anfragen und Freigeben gibt es nur im Entwurf.** Das Freischalten widerruft alle noch offenen Anfragen der Aktion. Nach der Freischaltung kann also keine zweite Freigabe mehr entstehen (Test).
- **Sperrreihenfolge:** Anfragen und Freigeben sperren wie Zusage und Freischalten: `sponsor` mit `FOR SHARE`, Geld-Zeile mit `FOR SHARE`, `aktion` (Freigeben mit `FOR SHARE`, Anfragen mit `FOR NO KEY UPDATE`, damit zwei gleichzeitige Anfragen nacheinander laufen und die zweite die erste widerruft; Test), dann die Anfrage mit `FOR UPDATE`. Die Geld-Zeile wird nie nach `aktion` gesperrt.
- In der Datenbank liegt nur der Prüfwert des Tokens. Er wird mit einem eigenen Teilschlüssel aus `BETREIBER_SCHLUESSEL` gebildet (Abschnitt 1).

### Vorschau für den Sponsor

- **Zugang:** Die Rolle `sponsor_zugang` führt Vorschau und Freigeben aus (Abschnitt 2). Es gibt keine Sitzung, das Token ist der einzige Ausweis.
- **Token:** Es steht im Fragment und wird per POST übertragen, wie beim Verein. Das Ansehen verbraucht den Link nicht (Test).
- **Das Musterformular** in der Vorschau ist nur Ansicht. Es hat keine Aktion und sendet nichts ab (Test).
- **Prüfungen jeder Server Action:**
  - Sperre für Produktion,
  - `Origin` gegen `APP_BASIS_URL`,
  - Ratenbegrenzung je IP mit der neuen Art `sponsor_ip` (`raten_sponsor_je_ip`),
  - Tests für alle drei.
- **Inhalt der Seite:** Die Vorschau rendert dieselben Komponenten wie `src/app/aktion/[kennung]/`, `src/app/bestaetigen/` und `src/lib/material/`, nur mit Musterdaten, keine Nachbildung. D1 schneidet dafür `page.tsx` so zu, dass die Darstellung ohne Datenbankzugriff aufrufbar ist. Gezeigt wird der aktuelle Stand der Aktion, also:
  - Titel, Zeitraum, Betrag je Teilnahme, Obergrenze je Verein,
  - Höchstzahl der Vereine und daraus die Höchstsumme,
  - die Aktionsseite mit einem Musterverein „Musterverein“, mit Formular nach den Einstellungen (Pflicht oder Kür, Altersabfrage, Verlosung). Link und QR-Code der Vorschau nutzen die Kennung `muster-vorschau`. Eine Prüfung in der Datenbank sorgt dafür, dass sie nie vergeben wird.
  - alle Vorlagen je Kanal und Tonlage mit eingesetzten Werten,
  - die Werbekennzeichnung je Kanal, mit dem Hinweis, dass sie eine rechtliche Angabe ist und der Anwalt sie festlegt,
  - Aushang und Bild als Vorschau mit dem Musterverein ohne Wappen,
  - Nachfrist und Frist für unbestätigte Anmeldungen, weil beide zum Stand gehören,
  - die Seite nach der Bestätigung (`/bestaetigen/[token]`, mit Stand und Satz zum Teilen) und der Text der Bestätigungsmail, jeweils mit Musterwerten. Beide gehören zu „Seite und Texte“ (S7).
- **Bilder:** Sie kommen in der Antwort der POST-Anfrage als Daten-URL. Das Token steht nie in einer Bild-URL.
- Keine Vereinsnamen, keine Zahlen zu Teilnahmen, der Datenschutzhinweis.

### Freigeben

- Der Sponsor tippt seinen Namen ein und klickt auf „Freigeben“. Das Formular sendet den Prüfwert des gezeigten Stands mit.
- **Der Name:** 1 bis 200 Zeichen, ohne Steuer- und Formatzeichen, an den Rändern gekürzt. Er wird überall nur als Text angezeigt.
- **Prüfung in der Datenbank:**
  - Sperren in der Reihenfolge `sponsor`, Geld-Zeile und `aktion`, jeweils mit `FOR SHARE`, dann die Anfrage mit `FOR UPDATE` (wie oben unter „Sperrreihenfolge“).
  - Unter diesen Sperren muss der Stand noch derselbe sein. Sonst wird abgelehnt, und die Seite lädt den neuen Stand.
- **Gespeichert werden:**
  - der Zeitpunkt,
  - der eingetippte Name,
  - der Prüfwert des Stands,
  - die Fassungen von Aktionsseite und Material,
  - die Version des Datenschutzhinweises,
  - die Kennungen der Vorlagen (in `freigabe_vorlage`).
- Der Link ist danach verbraucht.
- **Tests:**
  - zweimal gleichzeitig ergibt genau eine Freigabe,
  - Freigeben gleichzeitig mit einer Änderung der Geld-Zeile oder des Sponsornamens ohne Deadlock und ohne veralteten Stand,
  - Freigeben gleichzeitig mit einer neuen Vorlage.

### Prüfwert des Stands

- **Er umfasst alle Spalten von `aktion` außer diesen, dazu die Teile des Kampagnentyps (unten):**
  - `id`, `erstellt_am`, `status`, `region`, `sponsor_freigabe_id`,
  - die Löschfristen `pruef_frist_tage`, `loeschfrist_ohne_werbung_tage` und `frist_freigabe_name_tage`.
- Die Nachfrist gehört dazu, weil sie bestimmt, bis wann Bestätigungen zählen. Ebenso gehört `frist_unbestaetigt_tage` dazu, weil sie die Gültigkeit der Bestätigungslinks begrenzt und damit, welche Bestätigungen zählen.
- **Dazu kommen:**
  - der Name des Sponsors,
  - die Kennungen der Einwilligungstexte (schon Spalten der Aktion),
  - Kennung, Version und Prüfsumme der jeweils höchsten Vorlage je Kanal und Tonlage. Die Kennung gehört dazu, damit eine neue Version mit gleichem Text einen neuen Stand ergibt, zu dem `freigabe_vorlage` passt.
  - die Fassungen von Aktionsseite und Material.
- **Teile des Kampagnentyps:** Welche Werte des Typs zum Stand gehören (bei „Geld je Teilnahme“ Betrag und Obergrenze) und wie die Höchstsumme entsteht, liefert der Kampagnentyp über seine feste Schnittstelle in `src/kampagnentypen/` und als Datenbankfunktion je Typ, bei „Geld je Teilnahme“ `intern.stand_geld_je_teilnahme(aktion)`. `intern.aktion_stand` liest die Werte des Typs nur über diese Funktion, nie direkt aus `aktion_geld_je_teilnahme`.
- **Nicht dazu gehört die Werbekennzeichnung.** Sie ist eine rechtliche Angabe. Wie in Plan 3, Abschnitt 5 entschieden, trägt jede endgültige Fassung immer die höchste Version, auch nach einer Freigabe. Der Test in `src/lib/material/paket.test.ts` dazu bleibt unverändert gültig.
- **Berechnet** wird der Prüfwert von einer Datenbankfunktion `intern.aktion_stand(aktion, fassung_seite, fassung_material)`. Die Fassungen übergibt die Anwendung oder das Skript.
- **Aus einer Abfrage:** Die Funktion gibt den Prüfwert und die Kennungen der Vorlagen zusammen zurück. Freigeben speichert beides aus diesem einen Aufruf. So können Stand und `freigabe_vorlage` nicht auseinanderlaufen.
- **Test wie in Plan 3, Abschnitt 3:** Er gleicht die Spalten von `aktion` mit der Liste der Bestandteile und der Ausnahmen ab, und je Kampagnentyp die Spalten seiner Tabelle (hier `aktion_geld_je_teilnahme`) mit der Liste der Bestandteile und Ausnahmen seiner Stand-Funktion. So muss eine neue Spalte einer der Listen zugeordnet werden.

### Fassungen von Aktionsseite und Material

- Feste Texte und Aufbau dessen, was der Sponsor freigibt, stehen im Code:
  - die Aktionsseite unter `src/app/aktion/[kennung]/`, dort teils in `texte.ts`, teils direkt in `page.tsx` und `formular.tsx`,
  - Aushang und Bild in `src/lib/material/layout.tsx`, etwa „je bestätigter Teilnahme“ und „mit {sponsor}“.
- **Zwei Fassungsnummern:** `AKTIONSSEITE_FASSUNG` und `MATERIAL_FASSUNG`. Beide gehören zum Stand.
- **Je ein Test** speichert die Prüfsumme aller Dateien unter `src/`, die von den Einstiegen aus importiert werden, ohne Tests. Einstiege sind `src/app/aktion/[kennung]/page.tsx` beziehungsweise die Erzeugung von Aushang und Bild und der Texte in `src/lib/material/`. Der Test folgt dazu den Importen. So zählen auch `src/lib/mail/bestaetigungsmail.ts` (Text der Bestätigungsmail, nie auf der Ausnahmeliste), `src/lib/geld.ts`, `src/lib/material/texte.ts`, `src/lib/aktion/aktionsseite.ts`. Er schlägt fehl, wenn sich eine dieser Dateien ändert, ohne dass die Fassungsnummer steigt.
  - **Ausnahmeliste:** Rein technische Module ohne sichtbaren Inhalt stehen ausdrücklich in einer Ausnahmeliste im Test, jede mit einem Satz Begründung, etwa `src/lib/server/abhaengigkeiten.ts`, `src/lib/server/fehler.ts`, Mailversand und Datenbankzugriff. Ihr Inhalt zählt nicht zur Prüfsumme, ihre eigenen Importe schon, außer sie stehen selbst auf der Liste. Ein neuer Import muss entweder zählen oder auf die Liste. Ein Test prüft, dass jeder Eintrag der Liste existiert und vom Einstieg aus erreicht wird. So macht nicht jede technische Änderung alle Freigaben im Entwurf ungültig.
  - **Weitere Einstiege für die Aktionsseite:** `src/app/bestaetigen/[token]/page.tsx` mit `danach.tsx` und `src/app/bestaetigen/texte.ts`, dazu `src/app/layout.tsx` und jedes Layout auf dem Pfad zu `src/app/aktion/[kennung]/`, samt ihren CSS-Importen wie `src/app/globals.css`. Sie umschließen die Seite, ohne von `page.tsx` importiert zu werden. Der Test findet die Layouts über die Ordner des Pfads, nicht nur über Importe.
  - Das trifft jede Änderung an Text oder Aufbau, auch durch das spätere Designsystem.
  - Ein reiner Umbau ohne sichtbare Wirkung erhöht die Fassung ebenfalls. Das ist der sichere Fall.
- **Während laufender Aktionen:** Eine neue Fassung wirkt sofort auf alle Aktionsseiten und auf das Material. Deshalb muss ein Pull Request, der eine Fassung erhöht, das in der Beschreibung ausdrücklich nennen. Agenten kennen die Aktionen in Produktion nicht (Regel 8). Die betroffenen Aktionen ermittelst du vor dem Zusammenführen im Betreiberbereich und klärst die Änderung bei Bedarf mit dem Sponsor **[P3]**.

### Freischalten nur mit gültiger Freigabe

- `intern.aktion_freischalten` bekommt beide Fassungen als Parameter. Sie verlangt eine Freigabe, deren Prüfwert gleich `intern.aktion_stand` ist. Sonst lehnt sie mit einem eigenen Fehlercode ab (Test).
- Unter mehreren passenden Freigaben nimmt sie die jüngste. Diese speichert sie im selben UPDATE wie den Status in `aktion.sponsor_freigabe_id`.
- Das gilt auch für das Skript `aktion:freischalten`. Für lokale Tests legt `verein:einladen` eine erfundene Freigabe an, nur lokal.
- **Mails des Skripts:** `intern.aktion_freischalten` gibt nach D2 keine Mail-Daten mehr zurück. Das Skript ruft danach denselben Versand auf wie der Betreiberbereich, über die innere Funktion ohne Betreiber-Hülle und mit dem Verwaltungszugang, nur lokal. Die Mails liegen so weiter in `.mails/`. `src/lib/aktion/freischalten.ts` und die Zeile in `docs/umgebungen.md` werden in D2 angepasst (Test: Skript erzeugt je Übernahme genau eine Mail `uebernommen` und je weiterer Zusage eine Mail `start`).
- **Testhelfer:** `legeAktionAn` und die Freischaltung in `datenmodell.test.ts`, `freischaltung.test.ts` und den übrigen Tests werden in D2 auf einen Helfer umgestellt, der vor dem Freischalten eine Freigabe anlegt (wie in Plan 3, B2).
  - **Mindestens ein Verein:** Heute schaltet `legeAktionAn` ohne Verein frei, und die Tests legen ihre Vereine erst danach mit `legeAktionJeVereinAn` an (43 Aufrufe in 15 Dateien, darunter `einladen.ts` und `testhilfe.ts`). Deshalb legt der Helfer vor dem Freischalten einen erfundenen Hilfsverein mit `aktion_je_verein` an und setzt `hoechstzahl_vereine` großzügig. Tests, die alle Vereine einer Aktion zählen, rechnen den Hilfsverein ausdrücklich heraus.
  - `legeAktionJeVereinAn` legt Vereine nach der Freischaltung weiter über den Verwaltungszugang der Tests an. Das ist zulässig, weil H6 das Hinzufügen nach der Freischaltung erlaubt. Die Höchstzahl prüft nur die Funktion des Betreibers.
  - Die eigenen Aufrufe von `intern.aktion_freischalten` legen vorher einen Verein an, wo ein Test die Freischaltung erwartet: `src/app/verein/material/[aktion]/route.test.ts`, `paket.test.ts`, `src/lib/ki/vorschlag.test.ts`, `src/lib/verein/zusage.test.ts`, `src/lib/db/zusage.test.ts`, `src/lib/db/datenmodell.test.ts` und `src/lib/db/freischaltung.test.ts`. Die vollständige Liste ermittelt D2 mit einer Suche nach `aktion_freischalten` unter `src/`.
  - In den Gleichzeitigkeitstests von `freischaltung.test.ts` (etwa `mittenInDerFreischaltung`) legt die Vorbereitung die Freigabe an, nicht der Aufruf von `freischalten`. So prüfen sie weiter dieselbe Sperrfolge.
  - `AKTIONSSEITE_FASSUNG` und `MATERIAL_FASSUNG` stehen in einer Datei ohne Importe über `@/`, damit das lokale Skript `aktion:freischalten` sie direkt laden kann.
  - Zusage für D2: Alle Tests aus Schritt 2 und 3 bleiben grün, außer den bewusst geänderten Tests aus der Liste in Abschnitt 11.
- **Beendete Aktionen in Tests:**
  - Mehrere bestehende Tests legen eine schon beendete, freigeschaltete Aktion an, etwa `aktionBeendetVor` in `src/lib/fan/fristen.test.ts`, dazu Tests in `aktionsseite.test.ts`, `anmeldung.test.ts` und `ablauf.test.ts`. Der Test zur beendeten Aktion in `freischaltung.test.ts` wird ersetzt, nicht umgestellt (siehe oben).
  - Das geht nicht mehr über `intern.aktion_freischalten`, weil Freischalten nach dem Ende abgelehnt wird und das Ende danach gesperrt ist.
  - Die erfundene Freigabe aller Testhelfer füllt `freigabe_vorlage` aus `intern.aktion_stand`, sonst wäre das Material nach der Freischaltung leer.
  - Dafür gibt es den Testhelfer `legeBeendeteAktionAn` in `src/lib/db/testdaten.ts`. Er setzt mit dem Verwaltungszugang der Tests `hometurf.freischaltung`, legt eine erfundene Freigabe an und setzt Status und `sponsor_freigabe_id` direkt.
  - Wie bei den anderen Sperren schützt gegen die Eigentümerin der Tabellen nur die Prüfung der Migrationen. Der Helfer wird in `docs/umgebungen.md` vermerkt.
  - Test: Keine Rolle der Anwendung kann diesen Weg gehen.

### Eingefrorene Vorlagen [H4]

- **Problem:** Bisher gilt im Material immer die höchste Version einer Vorlage. Eine frühere Textfreigabe des Vereins bleibt außerdem endgültig, auch wenn es inzwischen eine neuere Vorlage gibt (`paket.test.ts`: „eine frühere Freigabe bleibt gültig“). Nach der Freischaltung sähen Vereine und Fans so Texte, die der Sponsor nie freigegeben hat.
- **Nach der Freischaltung:**
  - Das Material liest die Vorlagen nur aus der `freigabe_vorlage` der Freigabe in `aktion.sponsor_freigabe_id`.
  - Als endgültige Fassung zählt aus Vorlagen nur eine Textfreigabe des Vereins, deren `vorlage_id` dort steht. Sonst zeigt der Kanal „Bitte Text neu freigeben“.
  - Als „geltende“ Vorlage gilt für `intern.verein_text_freigeben` dann genau die eingefrorene Vorlage, nicht die höchste. Der Verein kann sie auch nach einer neuen Version freigeben. Eine neuere Version weist die Funktion für diese Aktion als „veraltet“ ab.
- **KI-Texte** bleiben nach Q3 aus Plan 3 außen vor. Der Code setzt die festen Bausteine ein, die KI formuliert nur den Rahmen, und der Verein gibt frei. Der Sponsor gibt KI-Texte nicht einzeln frei.
- **Neue Versionen** gelten nur für Aktionen, die danach freigegeben werden.
- **Die Werbekennzeichnung** wird nicht eingefroren (siehe Prüfwert).
- **Umgestellt werden** `intern.verein_material`, `intern.verein_text_freigeben` und die Prüfungen aus D und E. Der Test „eine frühere Freigabe bleibt gültig“ wird angepasst: Er gilt vor der Freischaltung und für Freigaben mit eingefrorener Vorlage.
- **Tests:**
  - eine neue Version nach der Freischaltung ändert das Material nicht,
  - eine ältere Vereinsfreigabe als die eingefrorene ist nach der Freischaltung nicht endgültig,
  - vor der Freischaltung zeigt die Vorschau die höchste Version als Entwurf,
  - die Kennzeichnung ist weiter die höchste Version,
  - nach einer neuen Version kann der Verein die eingefrorene Vorlage freigeben und erhält eine endgültige Fassung, die neue Version wird abgelehnt.

### Personendaten beim Sponsor

- Name und Mail der angefragten Person und der eingetippte Name sind Personendaten. Ein Datenschutzhinweis gilt für sie (oben).
- **Name und Mail der Anfrage** werden entfernt, sobald die Anfrage verbraucht, widerrufen oder abgelaufen ist. Das macht der Teil `sponsor` der Fristen.
- **Der eingetippte Name** bleibt als Nachweis bis zur Frist `frist_freigabe_name_tage` nach dem Ende der Aktion. Testwert 3 Jahre, endgültig klärt das der Anwalt **[H3]**. Danach bleibt die Freigabe ohne Namen.
- **Auskunft und Löschen auf Wunsch:**
  - Beides läuft per Mail an Hometurf.
  - Der Betreiber sieht dazu Name, Zeitpunkt und Stand der Freigabe, mit Protokolleintrag.
  - Ein Knopf „Name sofort entfernen“ leert den Namen. Die Freigabe bleibt als Nachweis ohne Namen.
- **Tests:** Fristen, sofortiges Entfernen, Auskunft nur dieser Anfrage.

## 6. Freischalten

- **Knopf im Betreiberbereich.** Er ruft `intern.aktion_freischalten` über eine Betreiberfunktion auf, mit Protokolleintrag.
- **Voraussetzungen,** alle in der Datenbank unter der Sperre der Aktion geprüft, in genau dieser Reihenfolge. Die erste nicht erfüllte bestimmt den Fehlercode (Test je Fall):
  1. Entwurf,
  2. vor dem Ende der Aktion,
  3. Betrag und Obergrenze gesetzt (so behält der bestehende Test „Ohne Geld“ ohne Verein seine Meldung),
  4. mindestens ein Verein,
  5. nicht mehr Vereine als `hoechstzahl_vereine`,
  6. gültige Freigabe des Sponsors (Abschnitt 5).
- **Übernahme:** wie in Plan 3, über `intern.zusage_uebernehmen` (Abschnitt 3). Sie übernimmt keine zurückgezogene Zusage und übernimmt auch nicht in eine zurückgezogene `aktion_je_verein`. 
- **Benachrichtigung zum Start (Phase 3 der Journey):**
  - Beim Freischalten legt die Funktion für jede `aktion_je_verein` mit gültiger Zusage eine Benachrichtigung `start` an: Die Aktion ist freigeschaltet, das Material steht im Bereich `/verein` bereit.
  - Für übernommene Zusagen (P5 aus Plan 3) ist die Art `uebernommen`. Diese Mail nennt zusätzlich die endgültigen Werte und den Weg zum Rückzug per Mail an Hometurf.
  - Beide laufen über denselben Versand wie „neu zusagen“ (Abschnitt 4), mit der Prüfung je Art. Eine gescheiterte Mail bleibt offen und geht nicht still verloren. `intern.aktion_freischalten` gibt keine Mail-Daten zurück.
  - Ein Verein, der erst nach der Freischaltung zusagt, bekommt keine Start-Mail. Er sieht das Material sofort.
  - Tests: Start-Mail je Verein mit Zusage, keine für Vereine ohne Zusage oder zurückgezogene, `uebernommen` mit den endgültigen Werten.
- **Tests:**
  - ohne Verein,
  - nach dem Ende,
  - mehr Vereine als die Höchstzahl,
  - ohne oder mit veralteter Freigabe,
  - gleichzeitig mit einer neuen Vorlage ohne Deadlock.

## 7. Rückzug einer Zusage (E6, P1 aus Plan 3)

**Eintragen:**
- Ein Verein meldet den Rückzug per Mail an Hometurf. Du trägst ihn im Betreiberbereich mit einem Grund ein.
- Erlaubt für eine `aktion_je_verein`, im Entwurf oder nach der Freischaltung, bis zum Ende der Aktion plus Nachfrist.

**Wirkung (E6):**
- Die Aktionsseite dieses Vereins nimmt keine Anmeldungen mehr an. Sie zeigt einen neutralen Hinweis ohne Grund.
- Offene Bestätigungslinks zählen nicht mehr. `intern.bestaetigen` gibt nach dem Rückzug ein eigenes Ergebnis `zurueckgezogen` zurück, nicht `schon_dabei`. Die Seite zeigt dann den Text aus P4 („Hier sind keine Anmeldungen mehr möglich.“), ohne Stand, ohne Teilen-Knopf und ohne Hinweis auf eine Einwilligung. So glaubt niemand, Teilnahme oder Einwilligung seien bestätigt. Geheim ist der Rückzug nicht, die Aktionsseite zeigt ihn ohnehin. Wer vor dem Rückzug bestätigt hat und den Link danach erneut anklickt, bekommt weiter `bestaetigt`, denn die Prüfung „schon bestätigt“ kommt vor der Prüfung auf den Rückzug (Test). Die Bestätigung nach dem Rückzug speichert nichts:
  - kein `bestaetigt_am`,
  - kein Eintrag in `adress_pruefwert`,
  - kein Ereignis.
  - Die Teilnahme bleibt unbestätigt und verfällt mit der Frist. So bleibt die Adresse für einen anderen Verein derselben Aktion frei (G5, Regel 15).
- Bis zum Rückzug bestätigte Teilnahmen bleiben gezählt: im Geldzähler, im Stand des Vereins und später in der Abrechnung.
- Der Verein behält seinen Zugang und sieht seine Zahlen. Für diese Aktion gibt es nicht mehr:
  - Zusage,
  - Textfreigaben,
  - KI-Vorschläge,
  - endgültiges Material.
- Eine zurückgezogene Zusage ist nie Quelle einer Übernahme.
- **Keine Wiederaufnahme** in derselben Aktion, auch nicht über eine Rücksetzung und neue Zusage im Entwurf **[P2]**.

**Sperren:**
- Der Rückzug sperrt zuerst `aktion` mit `FOR NO KEY UPDATE`, dann die `aktion_je_verein` mit `FOR UPDATE`. Die strengere Sperre auf `aktion` ist nötig, weil eine Änderung der Geld-Zeile `aktion` nur mit `FOR SHARE` hält (`intern.sperre_geld_je_teilnahme`). Ohne sie könnte die Rücksetzung einen gleichzeitigen Rückzug überholen. Das Rücksetzen läuft dann erst nach dem Rückzug und überspringt die Zeile (Test: Änderung der Geld-Zeile gleichzeitig mit dem Rückzug). Den Zeitpunkt setzt er danach mit `clock_timestamp()`.
- Abgelehnt wird ein zweiter Rückzug und ein Rückzug nach Ende plus Nachfrist.
- Die Funktionen des Vereins, die etwas für eine Aktion anlegen, sperren die `aktion_je_verein` mindestens mit `FOR KEY SHARE` und prüfen unter der Sperre, ob es einen Rückzug gibt:
  - `intern.zusagen` und `intern.verein_ki_reservieren` sperren sie schon mit `FOR NO KEY UPDATE`,
  - `intern.verein_text_freigeben`, `intern.verein_ki_text_freigeben` und `intern.verein_ki_abschliessen` bekommen die Sperre neu. In `intern.verein_ki_abschliessen` kommt sie vor `ki_aufruf FOR UPDATE`, also erst `aktion_je_verein`, dann `ki_aufruf`, wie in `intern.verein_ki_reservieren`.
- `intern.anmelden` und `intern.bestaetigen` sperren dieselbe Zeile mit `FOR KEY SHARE`. Unter dieser Sperre prüfen sie, ob es einen Rückzug gibt, bevor `bestaetigt_am`, der Adress-Prüfwert und die Ereignisse entstehen.
- `FOR KEY SHARE` blockiert weder Zusage noch KI, die `FOR NO KEY UPDATE` nutzen. Nur der Rückzug wartet auf laufende Bestätigungen und umgekehrt.
- So kann nach dem Rückzug keine Bestätigung mehr entstehen. Gezählt bleibt jede bestätigte Teilnahme.

**Geänderte Funktionen,** jeweils um „nicht zurückgezogen“ ergänzt:
- Fan: `intern.anmelden`, `intern.bestaetigen`, `intern.aktionsseite` (gibt „zurückgezogen“ zurück).
- Verein: `intern.zusagen`, `intern.verein_aktion_offen`, `intern.verein_text_freigeben`, `intern.verein_ki_text_freigeben`, `intern.verein_ki_reservieren`, `intern.verein_ki_abschliessen` (nach dem Rückzug wird ein laufender Aufruf als `fehler` abgeschlossen, ohne Textvorschlag), `intern.verein_material` (endgültige Fassung), `intern.verein_aktionen` (Zustand „zurückgezogen“).
- Übernahme: `intern.uebernahme_quelle` und `intern.zusage_uebernehmen`.
- Rücksetzen: `intern.zusagen_zuruecksetzen` überspringt zurückgezogene `aktion_je_verein`.
- Aktionsseite: Den Zustand bestimmt heute `src/lib/aktion/aktionsseite.ts` über Tabellen als `fan_vorgang`. Das Merkmal „zurückgezogen“ kommt dazu als Rückgabe von `intern.aktionsseite`. `fan_vorgang` bekommt kein Leserecht auf `zusage_rueckzug`.

**Tests zuerst:**
- Anmeldung nach dem Rückzug wird abgelehnt.
- Bestätigung nach dem Rückzug zählt nicht, hinterlässt keinen Adress-Prüfwert und zeigt den Text aus P4 ohne Stand und Teilen-Knopf (Ergebnis `zurueckgezogen`). Dieselbe Adresse zählt danach bei einem anderen Verein der Aktion.
- Bestätigung und Rückzug gleichzeitig: Die Bestätigung zählt vollständig oder gar nicht.
- Der Geldzähler ist vor und nach dem Rückzug gleich.
- Zusage, Textfreigabe, KI-Vorschlag und KI-Freigabe nach dem Rückzug werden abgelehnt.
- Keine neue Zusage nach Rückzug und Rücksetzung im Entwurf.
- Ein KI-Aufruf, der vor dem Rückzug reserviert wurde, speichert danach keinen Vorschlag.
- Material nach dem Rückzug ist nicht endgültig.
- Ohne Deadlock gleichzeitig mit dem Rückzug: Anmeldung, Bestätigung, Zusage, Textfreigabe und Freischalten.
- Ein zweiter Rückzug und ein Rückzug nach Ende plus Nachfrist werden abgelehnt.
- Keine Übernahme.
- **Mandantentrennung:** Der Rückzug bei Verein A ändert nichts an Seite, Zählung und Material von Verein B.
- Alle Tests aus Schritt 2 und 3 bleiben grün, außer den bewusst geänderten Tests aus der Liste in Abschnitt 11.

## 8. Was Betreiber und Sponsor sehen

**Betreiber, Bereich `/betrieb`:**
- **Startseite:**
  - letzter Lauf der Fristen; mehr als `FRISTEN_WARNUNG_STUNDEN` = 26 zurück ergibt eine Warnung (benannte Konstante: ein Tag plus Spielraum; ein technischer Schwellenwert des Betriebs, kein Produktwert einer Aktion, deshalb keine Einstellung je Aktion),
  - offene Benachrichtigungen,
  - die Betriebseinstellungen zum Lesen.
- **Aktionen** mit Zustand: Entwurf, Freigabe angefragt, freigegeben, freigeschaltet, läuft, beendet.
- **Eine Aktion:**
  - Einstellungen und Vereine,
  - Kennungen,
  - Zusage-Zustand je Verein,
  - Einladungen, Freigabe und Rückzüge.
- **Vereine:** Liste mit „Ansprechperson vorhanden: ja/nein“, ohne Name und Mail. Name und Mail nur auf der Seite eines Vereins, über die Lesefunktion mit Eintrag „angezeigt“ (Abschnitt 1).
- **Protokoll.**
- **Zuordnung zu den Pull Requests:** Startseite und Protokoll entstehen in A2. Vereinsliste und Seite eines Vereins in B. E ergänzt die Seite eines Vereins um eine schlichte Liste seiner Aktionen (je `aktion_je_verein` Name der Aktion, Kennung, Zusage-Zustand) mit dem Knopf „Rückzug eintragen“. Aktionsliste und Seite einer Aktion entstehen in C1, die offenen Benachrichtigungen auf der Startseite in C2, Freigabe und Freischalten auf der Seite einer Aktion in D1 und D2, der letzte Lauf der Fristen in F.
- Je Verein und Aktion nur die Zahlen, die auch der Verein sieht. Keine Fan-Daten (Abschnitt 2).

**Sponsor:** In 4a nur die Freigabeseite. Der Zwischenstand per Link kommt mit 4b.

**Fans, Zustände der Aktionsseite:**
- Bisher gibt es „nicht gefunden“ und „noch nicht offen“. Neu kommt „zurückgezogen“ dazu.
- Plan 2 hat offengelassen, ob sie gleich aussehen sollen.
- **Vorschlag [P4]:**
  - „Zurückgezogen“ zeigt während der Laufzeit den neutralen Text „Hier sind keine Anmeldungen mehr möglich.“, ohne Grund.
  - Nach dem Ende zeigt es wie jede Aktion die Abschlussseite mit dem Ergebnis des Vereins (F7). Gezählte Teilnahmen bleiben ja bestehen.
  - „Noch nicht offen“ und „nicht gefunden“ bleiben wie bisher.

## 9. Zeitplan für die Fristen (E10)

- **`vercel.json`** bekommt einen Eintrag `crons` mit einem täglichen Aufruf von `/api/fristen` um 03:17 UTC **[H8]**. Die Region `fra1` bleibt.
- **CLAUDE.md** wird angepasst (E10):
  - Bisher steht dort „Region `fra1` in `vercel.json`. Nicht ändern.“
  - Neu: „Region `fra1` in `vercel.json`, nicht ändern. Zeitpläne (`crons`) nur mit Freigabe des Inhabers.“
- **Route Handler `GET /api/fristen`:**
  - Er läuft nur mit dem Kopf `Authorization: Bearer <CRON_SECRET>`, den Vercel bei Zeitplänen mitschickt. Der Vergleich läuft in konstanter Zeit.
  - Ohne Kopf oder mit falschem Kopf: 401 ohne weitere Angaben.
  - Ohne `CRON_SECRET`: Die Route ist aus und gibt 404.
  - Der Handler ruft zuerst `await connection()` auf, damit er unter `cacheComponents` nie beim Build vorab erzeugt wird (Test).
  - Er nutzt nur die Rolle `fristen_zugang` (Abschnitt 2) und hängt nicht von `MAIL_VERSAND`, `BETREIBER_SCHLUESSEL` oder den Schlüsseln der Fans ab.
    - Fehlt `BETREIBER_ADRESSEN` oder ist die Variable ungültig, entfällt nur der Abgleich.
  - Er ruft `fristenAbarbeiten` auf und schreibt einen Eintrag in `fristen_lauf`. Die Antwort enthält nur Zahlen. `no-store`.
  - Er läuft auch in Produktion, weil Löschen Pflicht ist und nichts herausgibt (Plan 2, Abschnitt 4.9).
  - Vercel ruft Zeitpläne nur bei Produktions-Deployments auf. In der Testumgebung läuft er also nicht von selbst. Das steht in `docs/umgebungen.md`.
  - Im Hobby-Tarif ruft Vercel einen Zeitplan nur ungefähr innerhalb der angegebenen Stunde auf. Auch das steht in `docs/umgebungen.md`. Die Warnung nach 26 Stunden deckt das ab.
- **Neue Teile der Fristen,** jeweils in dem Pull Request, der ihre Tabellen baut:
  - A1 legt `fristen_zugang` mit nur `intern.fristen` an und entzieht `fan_vorgang` die Freigabe. A2 gibt der Rolle `intern.betreiber_abgleichen`, F gibt ihr `intern.fristen_lauf_eintragen`. Der Rollentest prüft je Pull Request genau die bis dahin vorhandenen Funktionen.
  - A2 baut den Teil `betreiber` in `intern.fristen`: abgelaufene Links und Sitzungen, vorläufige Schlüssel, Mail entfernter Betreiber. Er hält die Sperrreihenfolge `betreiber`, `betreiber_sitzung`, `betreiber_link` ein (Abschnitt 1).
  - D1 baut den Teil `sponsor`.
  - F baut Zeitplan, `/api/fristen`, `fristen_lauf` und den Aufruf des Abgleichs im täglichen Lauf. Der Abgleich bleibt die eigene Funktion `intern.betreiber_abgleichen`, kein Teil von `intern.fristen`. `fristen_lauf` wird in 4a nicht gelöscht.
- **Tests:**
  - ohne Kopf, mit falschem Kopf, ohne `CRON_SECRET`, Erfolg,
  - Eintrag in `fristen_lauf`,
  - nur Zahlen in der Antwort,
  - ohne `MAIL_VERSAND` lauffähig,
  - leere oder fehlende `BETREIBER_ADRESSEN` löschen keinen TOTP-Schlüssel,
  - `fan_vorgang` darf `intern.fristen` nicht mehr ausführen,
  - jede neue Frist,
  - `vercel.json` enthält weiter `fra1`.

## 10. Oberfläche

- Kein Designsystem freigegeben. Deshalb schlichtes, semantisches HTML ohne eigene Gestaltung, wie in den Schritten 2 und 3.
- Formulare nutzen Server Actions mit der Prüfreihenfolge der bestehenden Aktionen: Sperre, Herkunft, Sitzung, dann `refresh()`.
- Fehlermeldungen nennen nie Personendaten.

## 11. Reihenfolge, jeweils Tests zuerst

Je Thema ein eigener Branch und ein Pull Request, aufeinander aufbauend, in der Reihenfolge der Tabelle: A1, A2, B, E, C1, C2, D1, D2, F. Der Rückzug (E) kommt vor C und D, weil deren Tests zurückgezogene Vereine brauchen. Die Buchstaben bleiben, damit die Verweise im Plan stimmen.

C und D sind groß. Damit jeder Pull Request ein Thema hat (CLAUDE.md), sind sie in der Tabelle in C1, C2, D1 und D2 geteilt.

| Nr. | Branch | Thema | Tests zuerst für |
|---|---|---|---|
| A1 | `claude/schritt4a-a1-rollen` | Rollen `betreiber_zugang`, `sponsor_zugang` und `fristen_zugang` mit Anpassung von `grundlage`, Tabellen `betreiber`, `betreiber_link`, `betreiber_sitzung` und `betreiber_protokoll`, neue Betriebseinstellungen, Helfer `imBetreiberzugang` und `imFristenzugang`, Umstellung von `intern.fristen` auf `fristen_zugang`, Prüfregel `anfrage_zaehler_art_check` um die neuen Arten erweitert | Rollenmerkmale, keine Rechte an Tabellen, RLS und Revoke je Tabelle, Protokoll nur anfügen, kein Zugriff auf Fan-Daten, Liste erlaubter Funktionen je Rolle, Trigger auf `betreiber` (Zeitschritt steigt nur, Zeilen nie gelöscht), keine Rolle hat Rechte an `betreiber`, Hüllen `betreiber_rate_zaehlen` und `sponsor_rate_zaehlen` zählen nur ihre Arten, `rate_zaehlen` zählt nur noch die bisherigen Arten, `fan_vorgang` ohne `fristen` |
| A2 | `-a2-login` | `BETREIBER_ADRESSEN` und `BETREIBER_SCHLUESSEL` mit HKDF, Login anfordern, Link einlösen, Vorsitzung, TOTP mit Einrichtung, Sitzung, Abmelden, Abgleich, Herkunft, Formularmarke mit `intern.betreiber_formular_zeiten`, `intern.betreiber_zuruecksetzen` mit Skript `betreiber:zuruecksetzen` in `package.json`, Sperre, Teil `betreiber` der Fristen, `intern.betreiber_abgleichen` für `fristen_zugang`, Startseite und Protokoll | RFC-6238-Testvektoren, Vorsitzung erreicht keine Betreiberfunktion, Ablauf von Vorsitzung und Sitzung, Cookie-Attribute, Kopfzeilen, Code nicht zweimal auch gleichzeitig, Fehlversuche auch gleichzeitig, zwei Einrichtungen gleichzeitig, Einrichtung nur nach richtigem Code, Link einmal auch gleichzeitig, neutrale Antwort, eigene Ratenbegrenzung, Sperre nach zu vielen Fehlversuchen über alle Vorsitzungen seit der letzten Anmeldung, richtiger Code setzt den Zähler zurück, vorläufiger Schlüssel nach Ende der Vorsitzung geleert, entfernte Adresse verliert sofort den Zugang, Zurücksetzen über `intern.betreiber_zuruecksetzen` (nur Verwaltungszugang, Protokolleintrag, unbekannte Adresse ändert nichts), Skript `betreiber:zuruecksetzen`, Code der Einrichtung gilt kein zweites Mal, Sitzungsprüfung lehnt eine entfernte Adresse sofort ab, ohne zu schreiben, nach dem Zurücksetzen ist die Sperre aufgehoben, Formularmarke und Mindestzeit, leere Liste löscht nichts, auch nicht beim direkten Aufruf der Datenbankfunktion, Abgleich gleichzeitig mit Code-Eingabe, zwei gleichzeitige Abgleiche, gescheitertes Entschlüsseln richtet nicht neu ein, Protokoll der Zugangsereignisse, kein TOTP-Schlüssel und kein Code in Logs, Adresse nie zugleich Ansprechperson, AAD, fehlender `Origin`, kein Cache, Sperre in Produktion, fehlende Variablen legen Fan- und Vereinsbereich nicht lahm, Frist für entfernte Betreiber leert die Mail und behält die Zeile |
| B | `-b-vereine` | Verein anlegen und ändern (`intern.betreiber_verein_aendern`), Liste, Einladen per Knopf als Datenbankfunktion, Ansprechperson einsetzen, Ersetzen, Löschen und Auskunft der Ansprechperson über den Betreiber | Herkunft, Sitzung und zweiter Faktor für jede Handlung, Zeichenprüfung, eine Adresse je Person, keine Betreiber-Adresse auch beim Ersetzen, Protokolleintrag je Handlung und ohne Eintrag keine Handlung, Einsetzen nur ohne aktive Person, Löschen entfernt Name und Mail sofort und beendet Sitzungen und Links, Zusagen und Freigaben bleiben ohne Personendaten, Auskunft nur der gewählten Person per POST, Ersetzen beendet Sitzungen, Liste erlaubter Felder |
| E | `-e-rueckzug` | Rückzug eintragen über die Liste der Aktionen auf der Seite eines Vereins (Abschnitt 8) und seine Wirkung in allen genannten Funktionen. Die Übernahme sichert E in `intern.uebernahme_quelle` und `intern.aktion_freischalten` ab. C übernimmt die Regel beim Herausziehen in `intern.zusage_uebernehmen`. | Herkunft, Sitzung, zweiter Faktor und Protokolleintrag, RLS, Revoke und Trigger von `zusage_rueckzug`, Grund nur aus der festen Liste, Anzeige „zurückgezogen“ während der Laufzeit und Abschlussseite danach (P4), Verein behält Zugang und Zahlen, alle Tests aus Abschnitt 7, `zusagen_zuruecksetzen` überspringt zurückgezogene Vereine |
| C1 | `-c1-aktion` | Sponsor und Aktion anlegen und ändern, neue Spalten `region`, `hoechstzahl_vereine` und `frist_freigabe_name_tage`, Kennung, Vereine hinzufügen und entfernen mit Übernahme, `intern.zusage_uebernehmen`, Einladen aller noch nicht eingeladenen Vereine, `intern.betreiber_einladen` mit optionaler Kennung der `aktion_je_verein` und Einzelknopf je Verein auf der Seite der Aktion | Herkunft, Sitzung, zweiter Faktor und Protokolleintrag für jede Handlung, Zeichenprüfung auch beim Ändern des Sponsornamens, kein Standardwert und keine Vorauswahl, Auswahl der Einwilligungstexte, Cent ohne Gleitkomma, Zeitumstellung, Bildung der Kennung mit Grenzfällen, Kollision, Kennung nach Freischaltung unveränderlich, `muster-vorschau` nie vergeben, Entfernen nur ohne abhängige Zeilen (Zusage, Textvorschlag, KI-Aufruf, Rückzug; Benachrichtigung prüft C2), Hinzufügen bis zur Höchstzahl mit Übernahme, keine Übernahme aus und in zurückgezogene Vereine, nach der Freischaltung zurückgezogene zählen zur Höchstzahl und im Entwurf zurückgezogene nicht, zwei gleichzeitige Hinzufügungen bei Höchstzahl minus 1, Sperren ohne Deadlock (Abschnitt 4), auch beim Speichern gleichzeitig mit Zusage, Freischalten, Rückzug und zweitem Speichern, „noch nicht eingeladen“ aus dem Protokoll, kein Bankfeld, Hinzufügen nach dem Ende abgelehnt, Sperre in Produktion, alle Tests aus Abschnitt 3 |
| C2 | `-c2-benachrichtigung` | Tabelle `benachrichtigung` mit den Arten `neu_zusagen`, `start` und `uebernommen`, Anlegen durch die Rücksetz-Trigger, einfacher Versand mit Prüfung je Art über die inneren Funktionen `intern.benachrichtigungen_offen` und `intern.benachrichtigung_versendet` (für keine Rolle freigegeben, genutzt von den Betreiber-Hüllen und vom lokalen Skript). C2 zieht das Hinzufügen mit Übernahme (Benachrichtigung `uebernommen`), das Entfernen (auch keine Benachrichtigung als abhängige Zeile) und den Rückzug aus E nach: Der Rückzug schließt offene Benachrichtigungen. | RLS, Revoke und Trigger von `benachrichtigung`, Benachrichtigung einmal trotz mehrfachem Rücksetzen, nicht nach neuer Zusage, nicht an zurückgezogene Vereine, Prüfung je Art, gescheiterte Mail bleibt offen, Hinzufügen mit Übernahme ergibt genau eine `uebernommen`, Rückzug schließt offene Benachrichtigung, Speichern gleichzeitig mit Versand ohne Deadlock, Entfernen mit Benachrichtigung abgelehnt, keine Personendaten in der Tabelle, alle Tests aus Abschnitt 4 |
| D1 | `-d1-freigabe` | `datenschutzhinweis_sponsor`, Spalte `aktion.sponsor_freigabe_id` mit Fremdschlüssel und Schutz (gesetzt erst in D2), Freigabe-Anfrage, Seite für den Sponsor, Freigeben, `intern.aktion_stand` mit `intern.stand_geld_je_teilnahme`, Fassungen von Aktionsseite und Material, Teil `sponsor` der Fristen | Herkunft, Sitzung, zweiter Faktor und Protokolleintrag für die Handlungen des Betreibers, Liste erlaubter Felder der Sponsorfunktionen, Kopfzeilen und kein `use cache` für `/sponsor`, Bilder nur als Daten-URL und Token nie in einer Bild-URL, keine Namen und Mails des Sponsors in Logs, Auskunft an die Person beim Sponsor, RLS, Revoke und Trigger von `datenschutzhinweis_sponsor` (unveränderlich), `sponsor_freigabe_anfrage`, `sponsor_freigabe` und `freigabe_vorlage`, Link einmal, Widerruf, Ablauf, Anfragen und Freigeben nur im Entwurf, Stand und Vorlagen aus einem Aufruf, neue Vorlage mit gleichem Text ergibt neuen Stand, Name des Sponsors geprüft, `Origin` und Ratenbegrenzung, Rolle `sponsor_zugang`, Trennung zwischen Aktionen (ein Token von Aktion A liefert mit Stand oder Kennungen von Aktion B weder Vorschau noch Freigabe), Stand geändert gibt Ablehnung, gleichzeitig zweimal und mit Änderungen ohne Deadlock, Spaltenabgleich des Stands, Prüfsummentests für `AKTIONSSEITE_FASSUNG` und `MATERIAL_FASSUNG` mit Ausnahmeliste, Fristen und sofortiges Entfernen des Namens, Anfrage nur mit vollständigen Werten, Fremdschlüssel der Freigabe auf dieselbe Aktion, Speichern gleichzeitig mit Freigeben ohne Deadlock, Sperre in Produktion, alle Tests aus Abschnitt 5 außer den eingefrorenen Vorlagen |
| D2 | `-d2-freischalten` | Eingefrorene Vorlagen, Freischalten im Betreiberbereich mit Benachrichtigungen `start` und `uebernommen`, Umstellung der Testhelfer | `sponsor_freigabe_id` nur über `aktion_freischalten` setzbar, Freischalten nach dem Ende abgelehnt, eingefrorene Vorlage auch nach neuer Version freigebbar, Freischalten widerruft offene Anfragen, Material nutzt nur die Freigabe aus `sponsor_freigabe_id`, Freischalten ohne Verein, über der Höchstzahl, ohne oder mit veralteter Freigabe, neue Vorlage nach Freischaltung ändert das Material nicht, ältere Vereinsfreigabe nicht endgültig, Kennzeichnung bleibt höchste Version, Start- und Übernahme-Benachrichtigung beim Freischalten, `aktion_freischalten` gibt keine Mail-Daten zurück, Testhelfer mit Hilfsverein und `legeBeendeteAktionAn` nur über den Verwaltungszugang, alle Tests aus Schritt 2 und 3 bleiben grün außer den bewusst geänderten aus der Liste unten, alle Tests aus Abschnitt 6 |
| F | `-f-fristen` | `crons` in `vercel.json`, `/api/fristen`, `fristen_lauf`, `intern.fristen_lauf_eintragen` für `fristen_zugang`, Abgleich im täglichen Lauf, Anzeige des letzten Laufs, Anpassung von CLAUDE.md. Die Teile `betreiber` und `sponsor` der Fristen entstehen schon in A2 und D1. | RLS, Revoke und Nur-anfügen von `fristen_lauf`, Rolle `fristen_zugang` mit genau ihren Funktionen, alle Tests aus Abschnitt 9 |

**Bewusst geänderte bestehende Tests:** Nur die hier genannten Tests aus Schritt 2 und 3 werden geändert. Jede Pull-Request-Beschreibung nennt sie mit Grund. Wird beim Bauen ein anderer bestehender Test rot, wird nicht angepasst, sondern nachgefragt.
- **Jeder Pull Request ab A1:** die vollständige Liste der `SECURITY DEFINER`-Funktionen in `src/lib/db/rls.test.ts` (Abgleich mit `toEqual`) bekommt die neuen Funktionen dieses Pull Requests.
- **Jeder Pull Request mit neuer Tabelle:** `ALLE_TABELLEN` in `src/lib/db/rls.test.ts` bekommt sie: A1 `betreiber`, `betreiber_link`, `betreiber_sitzung`, `betreiber_protokoll`; E `zusage_rueckzug`; C2 `benachrichtigung`; D1 `datenschutzhinweis_sponsor`, `sponsor_freigabe_anfrage`, `sponsor_freigabe`, `freigabe_vorlage`; F `fristen_lauf`.
- **A1:**
  - `src/lib/db/rls.test.ts`, Mitgliedschaften von `hometurf_server`: die drei neuen Rollen kommen hinzu.
  - `src/lib/db/rls.test.ts`, Funktionen von `fan_vorgang`: `fristen` entfällt.
  - `src/lib/fan/fristen.test.ts`, „kennt nur die vorgesehenen Teile“, und `src/lib/db/ansprechperson.test.ts`, „weist unbekannte Teile ab“: Sie rufen `intern.fristen` künftig als `fristen_zugang` statt als `fan_vorgang` auf.
- **A2 und D1:** die feste Liste der Berichtsfelder von `intern.fristen` in `src/lib/db/ansprechperson.test.ts` bekommt die Teile `betreiber` (A2) und `sponsor` (D1).
- **D2 zusätzlich:** `src/lib/db/freischaltung.test.ts`, „ist für keine Rolle der Anwendung aufrufbar“: Die Signatur von `intern.aktion_freischalten` bekommt die beiden Fassungen. `scripts/skript-hilfe.ts` (`fehlerMeldung`) bekommt die neuen Fehlercodes der Freischaltung.
- **C1:** direkte `insert into aktion` in Tests, etwa in `src/lib/db/datenmodell.test.ts`, setzen die neuen Pflichtspalten (Abschnitt 2).
- **E:**
  - `src/lib/db/anmeldung.test.ts`, Spaltenabgleich von `intern.aktionsseite`: Die Spalte „zurückgezogen“ kommt hinzu. Die Funktion wird dafür mit `drop function` neu angelegt.
  - `src/lib/db/freischaltung.test.ts`, Feldabgleich von `intern.verein_aktionen`: Der Zustand „zurückgezogen“ kommt hinzu.
- **D2:**
  - `src/lib/db/freischaltung.test.ts`, „übernimmt nicht bei einer schon beendeten Aktion“: ersetzt durch „Freischalten nach dem Ende abgelehnt“.
  - `src/lib/db/freischaltung.test.ts`, „baut je Übernahme eine Mail …“ und der Skripttest: Sie prüfen künftig die Benachrichtigungen `uebernommen` und `start` und die Mails nach dem Versand statt der Rückgabe von `freischalteAktion`.
  - `src/lib/material/paket.test.ts`, „eine frühere Freigabe bleibt gültig“: Er gilt vor der Freischaltung und für Freigaben mit eingefrorener Vorlage (Abschnitt 5).
  - Die Umstellung der Testhelfer (Abschnitt 5) ändert Vorbereitungen, nicht die Erwartungen.

Vor jedem Pull Request:
- `npm run lint`, `npm run typecheck`, `npm test` und `npm run build`,
- ein Rauchtest im Browser,
- eine Prüfung durch einen unabhängigen Agenten gegen CLAUDE.md, die Produktdefinition und diesen Plan.

## 12. Abhängigkeiten, Umgebungsvariablen und Umgebungen

**Keine neuen Pakete:**
- TOTP, HKDF und AES-256-GCM kommen aus `node:crypto`.
- Der QR-Code kommt aus dem vorhandenen `qrcode-generator`.
- Zeitzonen laufen über `Intl.DateTimeFormat` mit `Europe/Berlin`.

**Neue Umgebungsvariablen:** nur Namen und erkennbar unkritische Beispielwerte in `.env.example`, je eine Zeile in der Tabelle in `docs/umgebungen.md`.
- **`BETREIBER_ADRESSEN`:** erlaubte Adressen. Fehlt sie, ist der Betreiberbereich aus.
- **`BETREIBER_SCHLUESSEL`:** Ausgangsschlüssel für die Teilschlüssel aus Abschnitt 1. Gelesen nur im Betreiber- und im Sponsorbereich.
- **`RATEN_SCHLUESSEL`** (besteht seit Plan 2): jetzt auch im Betreiber- und Sponsorbereich gelesen, für die IP-Prüfwerte der Ratenbegrenzung.
- **`CRON_SECRET`:** Geheimnis für den Zeitplan. Es gelten dieselben Prüfungen wie für die anderen Schlüssel in `src/lib/sicherheit/schluessel.ts`: mindestens 32 Zeichen, verschieden von den anderen Schlüsseln, und der Beispielwert ist außerhalb von `lokal` abgewiesen. Gelesen nur in `/api/fristen`. Verglichen wird nur mit den Schlüsseln, die gesetzt sind. Ein fehlender Schlüssel der Fans oder `BETREIBER_SCHLUESSEL` schaltet die Route nicht ab (Test).
- **`SITZUNG_SCHLUESSEL`** (besteht seit Plan 3): Er wird jetzt auch im Betreiberbereich gelesen, weil die Einladung einen Vereinslink mit Prüfwert erzeugt.
- **`TOKEN_SCHLUESSEL`** (besteht seit Plan 2): jetzt auch im Betreiberbereich gelesen, weil `formularMarke` ihn nutzt (`src/lib/sicherheit/pruefwerte.ts`).
- Fehlen diese Werte oder werden sie abgewiesen, legt das weder die Seiten der Fans noch den Vereinsbereich lahm (Test).

**Test und Produktion:**
- **Lokal:** Bis Brevo angeschlossen ist, ist 4a nur lokal vollständig nutzbar. `MAIL_VERSAND` kennt nur `datei` und `speicher`. Auf Vercel käme der Login-Link nicht an.
- **Der Anschluss an Brevo** ist ein eigener Pull Request, sobald das Konto da ist.
- **Die Zeile in `betrieb_einstellung`** legst du in Test und Produktion selbst per SQL in Supabase an, mit einer Vorlage in `docs/umgebungen.md` ohne Geheimnisse. Agenten verbinden nie mit diesen Umgebungen (Regel 8). Der Betreiberbereich zeigt die Werte nur zum Lesen.

## 13. Datenschutz

- **Neue Personendaten in 4a:**
  - Mail des Betreibers,
  - Name und Mail der Person beim Sponsor,
  - der eingetippte Name in der Freigabe.
- Fan-Daten gibt es in 4a für niemanden (Abschnitt 2).
- **Logs** enthalten nur Fehlercodes und Kennungen, nie Mails, Namen, Tokens oder TOTP-Codes (Test wie in Schritt 3).
- **Fristen und Löschen** für die Person beim Sponsor regelt Abschnitt 5, für die Ansprechperson gilt Plan 3, Abschnitt 8.
- **Für den Anwalt** werden notiert:
  - die Aufbewahrung von `betreiber_protokoll` und `benachrichtigung`, bisher ohne Frist, nur Kennungen,
  - H3 (Frist für den Namen),
  - der Datenschutzhinweis für die Person beim Sponsor,
  - die Werbekennzeichnung in der Vorschau.

## 14. Entscheidungen des Inhabers (Interview vom 6. Dezember 2026)

| Nr. | Frage | Entscheidung |
|---|---|---|
| E1 | Umfang | Schritt 4 in zwei Hälften mit eigenem Plan und eigener Freigabe: 4a Einrichten und Start, 4b Laufzeit und Abschluss |
| E2 | Login des Betreibers | Mail-Link und Code aus einer Authenticator-App (TOTP), selbst gebaut ohne neues Paket, Sitzung 8 Stunden, unveränderliches Protokoll |
| E3 | Kennung | Kurzname plus vier Zufallszeichen, nach der Freischaltung unveränderlich |
| E4 | Rechtstexte | Neue Fassungen nur per Pull Request, die Oberfläche wählt nur aus vorhandenen Versionen |
| E5 | Freigabe durch den Sponsor | Link mit Vorschau und Knopf, Name eintippen, Nachweis mit genauen Versionen, Link einmal und 14 Tage, neue Version braucht neue Freigabe, ohne Freigabe kein Freischalten |
| E6 | Rückzug | Seite sofort zu, offene Links zählen nicht mehr, bis dahin bestätigte Teilnahmen bleiben gezählt |
| E7 | Vereine | Einzeln anlegen, bei späteren Aktionen auswählen, kein Datei-Import, Einladung per Knopf |
| E8 | Logo des Sponsors | Später, mit dem Designsystem |
| E9 | Einrichtung des Betreibers | Adressen in einer Umgebungsvariable in Vercel, TOTP beim ersten Login, Zurücksetzen durch Entfernen und erneutes Eintragen |
| E10 | Zeitplan der Fristen | Eintrag `crons` in `vercel.json`, Region bleibt fra1, CLAUDE.md wird angepasst |

Zur Bestätigung durch den Inhaber:

| Nr. | Frage | Vorschlag |
|---|---|---|
| H1 | Gültigkeit beim Betreiber | Login-Link 15 Minuten, Vorsitzung 10 Minuten, Sitzung 8 Stunden, als Betriebseinstellungen |
| H2 | TOTP | 6 Ziffern, 30 Sekunden, ein Zeitschritt Toleranz, 5 Fehlversuche je Vorsitzung, Sperre nach 10 Fehlversuchen seit der letzten erfolgreichen Anmeldung bis zum Zurücksetzen |
| H3 | Name der freigebenden Person beim Sponsor | Als Nachweis bis zu einer Frist je Aktion nach ihrem Ende, Testwert 3 Jahre, endgültig klärt das der Anwalt. Name und Mail der Anfrage werden nach Verbrauch, Widerruf oder Ablauf entfernt |
| H4 | Was die Freigabe umfasst | Alle Werte der Aktion außer Region und Löschfristen (Nachfrist und Frist für unbestätigte Anmeldungen gehören dazu), Sponsorname, Einwilligungstexte, Vorlagen, Fassungen von Aktionsseite und Material (`AKTIONSSEITE_FASSUNG`, `MATERIAL_FASSUNG`). Nach der Freischaltung gelten die freigegebenen Vorlagen weiter. Die Werbekennzeichnung gilt immer in der höchsten Version, wie in Plan 3 |
| H5 | Region | Freitext je Aktion, nur zur Übersicht |
| H6 | Vereine nach der Freischaltung | Hinzufügen bis zum Ende, höchstens bis zur Höchstzahl der Vereine, die zum freigegebenen Stand gehört, mit Übernahme bestehender Zusagen |
| H7 | Produktion | Betreiberbereich und Freigabeseite gesperrt bis zur Abnahme, der Zeitplan der Fristen läuft auch in Produktion |
| H8 | Uhrzeit des Zeitplans | Täglich 03:17 UTC |
| P1 | Auskunft der Ansprechperson | Als Textdatei zum Herunterladen, du schickst sie selbst |
| P2 | Wiederaufnahme nach Rückzug | Keine Wiederaufnahme in derselben Aktion |
| P3 | Neue Fassung der Aktionsseite während laufender Aktionen | Nur mit ausdrücklichem Hinweis im Pull Request und deiner Zustimmung, bei Bedarf nach Rücksprache mit dem Sponsor |
| P4 | Zustände der Aktionsseite | „Zurückgezogen“ zeigt während der Laufzeit „Hier sind keine Anmeldungen mehr möglich.“ und nach dem Ende die Abschlussseite mit dem Ergebnis |
| P5 | Zurücksetzen bei nur einer Adresse | Zusätzlich zu E9 eine Datenbankfunktion `intern.betreiber_zuruecksetzen(mail)`, die du selbst im SQL-Editor von Supabase aufrufst (lokal per Skript). Sonst wärst du als einziger Betreiber nach einem verlorenen Telefon ausgesperrt |
| P6 | Einladung bestehender Kontakte zu einer weiteren Aktion (K4) | Nicht in 4a, frühestens 4b oder ein eigener Plan |
