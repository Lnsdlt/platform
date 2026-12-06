# Umgebungen

| Umgebung | Zweck | Daten | Wer darf ändern |
|---|---|---|---|
| lokal | Entwicklung auf dem eigenen Rechner | erfundene Testdaten | Entwickler und Agenten |
| test | Kopie des Produkts zum Ausprobieren | erfundene Testdaten | Agenten über Pull Requests |
| produktion | Echtbetrieb | echte Daten | nur über zusammengeführten Code auf `main` |

Die Umgebung steht in der Variable `APP_UMGEBUNG` (`lokal`, `test`, `produktion`). Fehlt sie, gilt `lokal`. Die Prüfung liegt in `src/lib/umgebung.ts` und weist unbekannte Werte ab. Beim Start jeder Server-Instanz ruft `src/instrumentation.ts` sie auf. Ein unbekannter Wert bricht den Start ab.

## Lokale Datenbank

Lokal und in der Prüfkette läuft Postgres 17 ohne Supabase. Was Supabase von sich aus mitbringt (Rollen `anon`, `authenticated`, `service_role`, Schema `auth`, Voreinstellungen für Rechte), bildet `db/lokal/supabase-nachbau.sql` nach. Diese Datei läuft nie gegen Supabase. Weil `postgres` auf Supabase kein Superuser ist, laufen die Migrationen lokal über eine eigene Verbindung als nachgebaute Rolle `nachbau_postgres`: kein Superuser, mit CREATEROLE, CREATEDB und BYPASSRLS, Mitglied von `anon`, `authenticated` und `service_role` und Eigentümerin der Datenbank. `pgcrypto` und `uuid-ossp` liegen wie auf Supabase im Schema `extensions`, das im Suchpfad steht.

Meldet der Nachbau, die Rolle `nachbau_postgres` stamme aus einer älteren Fassung, die lokale Datenbank neu aufsetzen: `docker compose down -v`, dann `docker compose up -d` und `npm run db:vorbereiten`.

### Regeln für Migrationen

- Funktionen aus Erweiterungen immer mit Schema ansprechen, etwa `extensions.digest(...)`.
- Rollen gelten für den ganzen Postgres-Server. Lokal teilen sich alle Testdatenbanken einen Server, auf Supabase hat jedes Projekt seinen eigenen. Rollen deshalb immer so anlegen:

```sql
do $$
begin
  create role beispiel_rolle nologin;
exception when duplicate_object or unique_violation then null;
end
$$;
```

- Ändern sich die Eigenschaften einer Rolle, braucht es eine neue Migration mit `alter role`. Lokal hilft danach `docker compose down -v`.
- Jede neue Tabelle bekommt in derselben Migration `enable` und `force row level security`, ein `revoke all` für `public`, `anon`, `authenticated` und `service_role` und danach nur die Rechte und Regeln, die sie braucht (Regel 4). Die Migration `grundlage` schaltet die Voreinstellung von Supabase ab, nach der neue Tabellen in `public` sofort für `anon` offen sind.

### Rollen der Anwendung

- `hometurf_server`: Login-Rolle der Anwendung. Kein Superuser, kein BYPASSRLS, kein eigenes Recht an Tabellen, nur Mitglied von `fan_vorgang` und `verein_zugang`, jeweils ohne Vererbung. Die Migration legt sie ohne Passwort an. Lokal setzen `npm run db:vorbereiten` und die Tests den unkritischen Beispielwert `hometurf_server_lokal`. Auf Supabase setzt der Inhaber das Passwort selbst im SQL-Editor (`alter role hometurf_server password '…'`) und hinterlegt die Verbindung nur in Vercel (Regel 1).
- `fan_vorgang`: Jeder Vorgang wechselt mit `set local role fan_vorgang` in diese Rolle und setzt `app.verein_id` für die Transaktion (`src/lib/db/vereinsvorgang.ts`). Die RLS-Regeln lassen nur Zeilen dieses Vereins durch. `fan_vorgang` darf nur lesen. Geschrieben wird ausschließlich über die Funktionen im Schema `intern` mit `security definer` (seit Abschnitt C). Weil ihre Eigentümerin BYPASSRLS hat, schützt beim Schreiben nicht RLS, sondern der ausdrückliche Filter nach Verein in jeder Funktion. Tests prüfen ihn für jede Funktion.
- `verein_zugang` (seit Bauschritt 3, Abschnitt A1): Rolle für den Zugang der Vereine. Kein Login, keine Vererbung, kein BYPASSRLS, Eigentümerin von nichts, Mitglied von nichts. Nur `hometurf_server` (und die anlegende Rolle mit ADMIN) darf in sie wechseln (`imVereinszugang` in `src/lib/db/vereinsvorgang.ts`). Sie hat kein Recht an irgendeiner Tabelle, auch nicht an `ansprechperson`, `verein_link` und `verein_sitzung`, und liest damit nie Fan-Daten (Regel 7). Sie darf nur das Schema `intern` nutzen und genau diese Funktionen ausführen (seit Abschnitt A2): `verein_login_anfordern`, `verein_link_einloesen`, `verein_bereich`, `verein_auskunft` (seit A3), `verein_abmelden`, `verein_aktionen` und `zusagen` (seit B1), `verein_upload_zaehlen`, `verein_wappen_speichern`, `verein_farbe_setzen` und `verein_wappen_lesen` (seit C), `verein_material` und `verein_text_freigeben` (seit D), dazu `rate_zaehlen` (mit eigenen Arten `verein_login_adresse` und `verein_login_ip`) und `formular_zeiten` aus Schritt 2. Jede Funktion nach der Anmeldung bekommt den Prüfwert der Sitzung und ermittelt daraus selbst Verein und Ansprechperson, über den inneren Baustein `verein_sitzung_gueltig` (nicht beendet, nicht abgelaufen, Person nicht ersetzt). Der ist für niemanden freigegeben. `fan_vorgang` darf keine dieser Funktionen ausführen.
- Zusage (seit Bauschritt 3, Abschnitt B1): `zugesagt_am` in `aktion_je_verein` lässt sich nur zusammen mit einer Zeile in `zusage` setzen, die in derselben Transaktion entstanden ist und zu den geltenden Werten passt, auch für die Eigentümerin der Tabellen. Eine zurückgesetzte Zusage lässt sich also nie per Update wieder gültig machen, der Verein sagt neu zu. Zusagen und ihre Momentaufnahme werden nur angefügt. Vor der Freischaltung setzen Trigger `zugesagt_am` zurück, sobald sich Beginn, Ende, Nachfrist, Sponsor, Betrag, Obergrenze oder der Name des Sponsors ändern oder eine neue Version des Zusagetextes eingespielt wird. Der Name eines Sponsors ist gesperrt, solange eine freigeschaltete Aktion an ihm hängt. Wer Werte einer Aktion im Entwurf ändert, muss also damit rechnen, dass die Vereine neu zusagen. Eine neue Version des Zusagetextes setzt die Zusagen aller Aktionen im Entwurf zurück. Während sie eingespielt wird, warten Zusagen (Sperre auf die Tabelle `zusagetext`). Sie gehört deshalb in eine eigene, kurze Migration.
- Nachträgliche Änderung an `grundlage`: Die Prüfung der Mitgliedschaften dort erlaubt seit Bauschritt 3 auch `hometurf_server` in `verein_zugang`. Rollen gelten für den ganzen Server, ohne diese Änderung schlüge jede frische Testdatenbank fehl. Geändert wurde die Migration, bevor auf Supabase etwas angewendet war. Ältere Branches scheitern lokal an `grundlage`, sobald `verein_zugang` auf dem Server existiert. Abhilfe: `docker compose down -v`, dann neu aufsetzen.
- Grenze der Sperren: Einwilligungstexte, freigeschaltete Aktionen und Geldeinstellungen sperren Trigger. Die Eigentümerin der Tabellen (die Migrationsrolle, auf Supabase `postgres`) könnte Trigger abschalten. Gegen sie schützt nur die Prüfung jeder Migration im Pull Request, nicht die Datenbank.
- Grenze der Funktionen: `intern.anmelden` vertraut darauf, dass die normalisierte Adresse zur eingegebenen passt, und `intern.bestaetigen` übernimmt den Prüfwert der Adresse, den die Anwendung berechnet. Beides prüft die Datenbank nicht, weil sie den Schlüssel nicht kennt. Wer Code in die Anwendung einschleust, könnte damit Mails eines unbestätigten Fans umleiten oder Regel 15 umgehen. Über das Formular geht das nicht.
- Grenze von Abschnitt E: `intern.anmelden` übernimmt auch den Prüfwert der Adresse für die Einwilligungs-Ereignisse ungeprüft. `intern.auskunft` gibt die Daten zu jeder Adresse heraus, die ihr die Anwendung nennt, und `intern.fristen` kann die Anwendungsrolle jederzeit aufrufen (es löscht nur Fälliges). Wer Code in die Anwendung einschleust, käme so an Daten zu Adressen, die er kennt. Über die Seiten geht das nicht: Die Auskunft geht nur per Mail an die eingegebene Adresse.
- Grenze aus P2 auch beim Löschen: Löschen sucht über die normalisierte Adresse (Plan 4.7). Führt ein Anbieter `name+x` als eigenes Postfach, kann dessen Inhaber mit dem Löschlink aus seiner Mail die Daten von `name` bei allen Vereinen löschen. Die Zähler bleiben. Für den Anwalt bei R1/P2 notiert.
- Grenze aus P2 bei der Auskunft: Eine andere Schreibweise bekommt nur, was sie selbst eingegeben hat. An der Form der Mail (eigener Vereinsblock oder offene Anmeldung, Name oder kein Name) kann sie aber erkennen, ob es zur Grundadresse schon einen Fan gibt und ob ein geratener Name stimmt. Umgekehrt nennt die Auskunft an einen bestätigten Fan auch, was eine andere Schreibweise bei ihm eingegeben hat (Name, Einwilligungen), wie schon dessen Bestätigungsmail. Wirksam nur bei Anbietern, die `name+x` als eigenes Postfach führen. Für den Anwalt bei R1/P2 notiert.
- Die Auskunft zählt die Fans einer Adresse kurz vor dem Sperren. Kommt dazwischen ein Fan hinzu, fehlt in dieser Mail sein Abmeldelink. Der Löschlink ist immer dabei.
- Die Auskunftsmail an eine andere Schreibweise der Adresse enthält keine Links zum Abmelden und Löschen. Solche Links wirken auf den Fan der Grundadresse, und der gehört zu einer anderen Schreibweise. Die Bestätigungsmail dieser Anmeldung enthält ihre Links, und unbestätigte Anmeldungen verfallen mit der Frist.
- Hat das Original bestätigt, sind die Links einer anderen Schreibweise verbraucht. Deren erteilte Einwilligungs-Ereignisse bleiben gespeichert, erscheinen aber in keiner Auskunft mehr. Für die Vollständigkeit nach Art. 15 beim Anwalt (R1/P2) notiert.
- Die Auskunft dauert mit Daten etwas länger als ohne, weil dann Links angelegt und die Mail gebaut werden. Die Ratenbegrenzung (3 je Adresse und Stunde) begrenzt, wie oft sich das messen lässt.
- Die Löschfrist überspringt einen Fan, wenn einem seiner Einwilligungs-Ereignisse der Prüfwert fehlt (nur bei Daten aus der Zeit vor Abschnitt E). Die übrigen Löschungen laufen weiter. Vor echten Daten prüfen, dass es solche Ereignisse nicht gibt.
- Der Prüfwert der Adresse steht an den Einwilligungs-Ereignissen eingetragener Fans auch nach der Prüffrist. Das ist unkritisch, weil Name und Adresse beim Fan ohnehin stehen. Nach dem Löschen des Fans gehen die Ereignisse mit der Prüffrist.
- `intern.fristen` darf heute die Rolle der Anwendung aufrufen. Wenn der Zeitplan mit dem Hosting kommt, eine eigene Rolle nur dafür erwägen.
- Das Token steht auch bei `/abmelden/<token>` und `/loeschen/<token>` im Pfad (siehe unten).
- Grenze der Trennung: Innerhalb einer Transaktion könnte eingeschleustes SQL `app.verein_id` selbst umsetzen. RLS schützt also vor vergessenen Filtern und Programmfehlern, nicht vor eingeschleustem SQL. Dagegen helfen nur Abfragen mit Parametern (wie überall in `postgres`-Tagged-Templates) und keine Eingaben in `unsafe`.

| Pfad | Inhalt |
|---|---|
| `docker-compose.yml` | lokaler Postgres auf `localhost:54322` |
| `supabase/migrations/` | Migrationen im Format der Supabase-CLI, laufen später unverändert auf Supabase |
| `db/lokal/supabase-nachbau.sql` | Nachbau der Supabase-Grundausstattung, nur lokal und in der Prüfkette |
| `scripts/db-vorbereiten.ts` | legt die Datenbank `hometurf` an, wendet Nachbau und Migrationen an und setzt lokal das Passwort von `hometurf_server` |

Tests legen je Testdatei eine eigene, frische Datenbank an und entfernen sie danach. Was ein abgebrochener Lauf liegen lässt, räumt ein späterer Lauf nach einer Stunde auf. `TEST_DATABASE_URL` aus `.env.local` gilt für Tests und Skripte. Tests und Skripte verbinden nur mit `localhost` oder `127.0.0.1` und brechen bei `APP_UMGEBUNG=produktion` ab (Regel 8, `src/lib/db/ziel.ts`). Die Adresse wird streng zerlegt, der Datenbanktreiber bekommt nur die geprüften Einzelangaben.

## Anwendung lokal

- Werte aus `.env.example` nach `.env.local` übernehmen. Die Schlüssel dort sind unkritische Beispielwerte nur für lokal.
- `npm run db:vorbereiten`, danach `npm run dev`.
- Mails landen mit `MAIL_VERSAND=datei` als Dateien im Ordner `.mails/`, der nicht ins Repository kommt.
- Die Anwendung schreibt nur über die Funktionen `intern.anmelden`, `intern.bestaetigen`, `intern.rate_zaehlen`, `intern.abmelden`, `intern.loeschen` und `intern.fristen` (SECURITY DEFINER). Die Auskunft liest sie über `intern.auskunft`, das dabei auch die Links für die Auskunftsmail anlegt. Den Geldzähler liest sie nur über `intern.geldzaehler`, das eine Zahl zurückgibt. Sie setzen voraus, dass die Eigentümerin der Migrationen BYPASSRLS hat (lokal `nachbau_postgres`, auf Supabase `postgres`). Die Migration bricht ab, wenn das nicht so ist. Beim Einrichten von Supabase trotzdem prüfen: `select rolbypassrls from pg_roles where rolname = 'postgres'`.
- Vereine (Bauschritt 3, A2): `npm run verein:einladen` legt lokal einen erfundenen Verein mit Ansprechperson an, wahlweise zu einer bestehenden Aktion (`-- --aktion <uuid>`), sonst mit neuer Aktion im Entwurf. Fehlt lokal die Betriebseinstellung, legt das Skript sie mit den Testwerten der Pläne an. Die Einladung mit dem Link liegt danach in `.mails/`, das Token steht nie auf der Konsole. Der Link führt nach `/verein/login#<token>`, später fordert die Ansprechperson unter `/verein/anmelden` einen neuen Link an. Das Skript verbindet wie `db:vorbereiten` nur mit localhost und bricht in Produktion ab. Die Testumgebung kann bis Schritt 4 keine Vereine einladen.
- Ansprechperson ersetzen oder löschen (Bauschritt 3, A3): `npm run verein:ersetzen -- --ansprechperson <uuid> --neu-email <adresse>` ersetzt die Person und legt die Einladung der neuen in `.mails/`. Mit `--loeschen` gehen Name, Mail, Links und Sitzungen der bisherigen Person sofort, auch bei einer schon ersetzten. Ohne `--neu-email` wird die Person nur beendet. Ersetzen beendet immer alle Sitzungen sofort und löscht offene Links.
- Auskunft für eine frühere Ansprechperson ohne Zugang: `npm run verein:auskunft -- --ansprechperson <uuid>` schreibt die Auskunft in `.auskunft/` (nicht im Repository). Auf der Konsole steht nur der Dateiname. Die angemeldete Ansprechperson sieht dieselben Daten selbst im Bereich `/verein`.
- Aktion freischalten (Bauschritt 3, B2): `npm run aktion:freischalten -- --aktion <uuid>`. Das Skript schaltet die Aktion frei und übernimmt dabei gültige Zusagen der Vereine aus einer früheren freigeschalteten Aktion desselben Kampagnentyps mit derselben Version des Zusagetextes. Für jede Übernahme liegt eine Mail an die aktive Ansprechperson in `.mails/`. Auf der Konsole stehen nur Kennungen und Zahlen.
- Freischalten geht nur über `intern.aktion_freischalten`, auch beim Anlegen einer Aktion. Der Trigger `aktion_freigabeweg_pruefen` lehnt sonst den Status `freigeschaltet` ab. Die Funktion setzt dafür `hometurf.freischaltung` mit `set_config(..., true)` zu Beginn und nach dem Freischalten wieder zurück; bei einem Fehler nimmt Postgres die Einstellung mit zurück. Eine SET-Klausel an der Funktion geht nicht, weil die Migrationsrolle eine eigene Einstellung so nicht setzen darf. Gegen die Eigentümerin der Tabellen, die die Einstellung selbst setzen könnte, schützt nur die Prüfung der Migrationen. Die Funktion ist für keine Rolle der Anwendung freigegeben, bis Schritt 4 ruft nur das lokale Skript sie auf.
- Die Funktionen für Ersetzen, Löschen und die Auskunft per Kennung (`intern.ansprechperson_*`) sind für keine Rolle der Anwendung freigegeben. Die Skripte rufen sie lokal mit dem Verwaltungszugang auf. Bis Schritt 4 gehen Ersetzen, Löschen und Auskunft einer früheren Person deshalb nur lokal. Schritt 4 muss dafür eine Funktion für den Betreiber liefern, bevor echte Daten kommen.
- Wappen und Farbe (Bauschritt 3, C): Das Wappen geht über den Route Handler `POST /verein/wappen`, nicht über eine Server Action. So bleibt die Grenze der Server Actions bei 1 MB. Der Handler prüft Sperre, `Origin` und Sitzung, zählt den Versuch (je Verein und Kalendertag in Europe/Berlin) und liest erst dann höchstens 2 MB plus 64 KB Spielraum. Angenommen werden nur PNG und JPEG, erkannt an den ersten Bytes. `sharp` (feste Version 0.35.6, wie Next.js sie mitbringt) berechnet das Bild neu: Ausrichtung anwenden, höchstens 1000 × 2000 Pixel, PNG ohne Metadaten, höchstens 50 Millionen Pixel im Eingangsbild (dekodiert bis etwa 200 MB Speicher; die Vercel-Funktion braucht entsprechend Speicher). Das Original wird nie gespeichert. Bis Supabase liegt das Wappen in der Tabelle `vereinsbild`. Ausgeliefert wird es nur über `GET /verein/wappen/<prüfsumme>` mit gültiger Sitzung des eigenen Vereins, mit `nosniff` und `no-store`. Die Farbe setzt eine Server Action; die Schriftfarbe (schwarz oder weiß nach WCAG-Kontrast) berechnet der Server.
- Materialpaket (Bauschritt 3, D): Vorlagen (`vorlage`) und Werbekennzeichnung (`werbekennzeichnung`) sind versioniert und unveränderlich, die ersten Versionen kommen per Migration. Eine Änderung ist eine neue Migration mit höherer Version; es gilt die höchste. Die Vorlagen gelten bis zur Freigabe durch den Sponsor in Schritt 4 als Entwurf, die Kennzeichnung bis zur Prüfung durch den Anwalt. Textvorschläge und Freigaben werden nur angefügt und bleiben beim Ersetzen oder Löschen der Ansprechperson als Nachweis mit ihrer Kennung, ohne Name und Mail. Aushang (1240 × 1754) und Bild (1080 × 1080) erzeugt `ImageResponse` aus `next/og` mit der mitgelieferten Schrift Geist, ausgeliefert über `GET /verein/material/<aktion>/aushang` und `/bild` nur mit gültiger Sitzung des eigenen Vereins, mit `no-store` und dem Zustand in `x-material-fassung`. Texte für Bilder werden vorher gegen die Zeichen der Schrift geprüft (`src/lib/material/zeichen.ts`), damit Satori nichts von fremden Servern nachlädt; ein Name außerhalb der Schrift ergibt 422. Das Einladungsskript weist solche Vereins- und Sponsornamen schon beim Anlegen ab. Der QR-Code kommt aus `qrcode-generator` (feste Version 2.0.4, ohne Abhängigkeiten und ohne Installationsskript).
- Ausnahme bei den Fristen: Der Teil `verein` von `intern.fristen` läuft wie die übrigen Teile über `fan_vorgang`. Er entfernt Name und Mail ersetzter Ansprechpersonen nach der Frist, löscht abgelaufene Links und Sitzungen, ältere Wappen nach der Frist ab ihrem Ersetzen (das geltende bleibt immer) und Upload-Versuche vergangener Tage (Europe/Berlin). Er gibt nur eine Zahl heraus. Die Teile aus Schritt 2 stecken unverändert in `intern.fristen_schritt2`, das nur noch `intern.fristen` aufrufen kann.
- Jede Server Action des Vereinsbereichs prüft den `Origin`-Kopf selbst gegen `APP_BASIS_URL` und lehnt ab, wenn er fehlt oder abweicht. In der Testumgebung funktioniert der Vereinsbereich deshalb nur unter genau der Adresse aus `APP_BASIS_URL`, nicht unter anderen Vorschau-Adressen von Vercel.
- Der Sitzungs-Cookie heißt lokal `hometurf_verein` (ohne `Secure`, weil lokal ohne HTTPS), sonst `__Host-hometurf_verein` mit `Secure`. Immer `HttpOnly`, `SameSite=Lax`, `Path=/`. Die Sitzung läuft fest ab der Anmeldung, ohne Verlängerung.
- In Produktion nimmt die Anwendung bis zur Abnahme keine Anmeldung und keine Bestätigung an (`src/lib/anmeldung/sperre.ts`). Aufheben kann das nur der Inhaber mit einer Änderung im Code. Auf Vercel gilt `VERCEL_ENV=production` immer als Produktion, auch wenn `APP_UMGEBUNG` fehlt.

- Unerwartete Fehler in Seiten, Server Actions (auch fehlende Einstellungen) und beim Mailversand nach der Antwort werden abgefangen. Im Entwicklungsmodus schreibt Next.js die Argumente von Server Actions nicht ins Terminal (`logging.serverFunctions: false`).
  Ins Log kommt nur der SQLSTATE (`src/lib/server/fehler.ts`), nie Meldung oder Detail, denn darin können Name und Adresse stehen (Regel 2). Ausnahme sind Fehler in der Einstellung (`KonfigurationsFehler`): Ihre Meldung nennt nur den Namen der Variable und kommt ganz ins Log.
- Außerhalb von `lokal` weist die Anwendung die Beispielschlüssel aus `.env.example` ab.

Bekannte Grenzen bis zum Einrichten von Vercel und Brevo:

- Die Bestätigungsmail wird nach der Antwort mit `after()` verschickt. Auf Vercel ist das nicht dauerhaft verlässlich: Bricht die Funktion ab, geht die Mail verloren, und der Fan muss sich neu anmelden. Mit Brevo kommt eine Warteschlange oder ein erneuter Versuch.
- `MAIL_VERSAND=datei` schreibt in das Dateisystem und funktioniert auf Vercel nicht. Für die Testumgebung braucht es Brevo oder `speicher`.
- Die neutralen Antworten der Anmeldung lesen in jedem Fall dieselben Daten. Ein kleiner Zeitunterschied bleibt, weil nur eine neue Anmeldung schreibt (lokal etwa 1 ms). Die Ratenbegrenzung von 3 Anfragen je Adresse und Zeitfenster macht das Ausforschen über das Netz praktisch unmöglich.
- Wer eine fremde Adresse dreimal im Zeitfenster absendet, sperrt für sie bis zum Ende des Fensters jede weitere Mail. Der Fan bekommt dann eine neutrale Antwort, aber keine Mail. Das folgt aus P10 und lässt sich ohne Captcha kaum vermeiden.
- Das Zeitfenster der Ratenbegrenzung ist fest. An der Grenze zweier Fenster sind bis zu doppelt so viele Anfragen möglich.
- Die Migration von Abschnitt C setzt das Höchstalter der Formularmarke in schon vorhandenen Betriebseinstellungen auf 60 Minuten. Auf Supabase setzt der Inhaber den Wert bewusst.
- Die Migration `vereinszugang` (Bauschritt 3, A1) setzt in schon vorhandenen Betriebseinstellungen die Gültigkeit der Einladung (168 Stunden) und des Login-Links (30 Minuten), die Dauer der Sitzung (7 Tage) und die Grenzwerte des Logins (3 je Adresse, 20 je IP). Danach gibt es keinen Standardwert mehr. Auf Supabase setzt der Inhaber die Werte bewusst. Die Migration `ansprechperson` (A3) setzt dort die Frist für Name und Mail ersetzter Ansprechpersonen auf 90 Tage (P4), ebenfalls ohne bleibenden Standardwert. Die Migration `wappen_farbe` (C) setzt dort die Uploads je Verein und Tag auf 10 (H7) und die Frist für ältere Wappen auf 30 Tage (H6), ebenfalls ohne bleibenden Standardwert. Die übrigen Betriebseinstellungen aus Plan 3, Abschnitt 2 kommen mit E.
- Das Token eines Links steht im Pfad (`/bestaetigen/<token>`). Hosting-Anbieter wie Vercel schreiben Pfade vermutlich in ihre Zugriffsprotokolle. Personendaten sind das nicht, das Token aber im Klartext außerhalb der Mail. Vor echten Daten prüfen, ob es in ein Fragment (`#…`) wandern soll.
- Login der Vereine: Anfordern, Einlösen und der Bereich `/verein` sind in Produktion gesperrt wie die Fan-Vorgänge. Abmelden geht immer. Die Login-Mail wird wie die Bestätigungsmail mit `after()` verschickt, mit derselben Grenze auf Vercel. Die Ratenbegrenzung zählt je IP und je Adresse ohne Groß- und Kleinschreibung, auch für unbekannte Adressen, damit sich bekannte und unbekannte nicht unterscheiden.
- Die Formularmarke gilt höchstens so lange wie in `betrieb_einstellung` eingestellt (60 Minuten) und frühestens nach der Mindestzeit. Wer die Seite länger offen lässt oder schneller absendet, etwa per Autofill, bekommt die neutrale Antwort, aber keine Mail. Vor echten Daten entscheiden, ob die Seite die Marke erneuert oder einen Hinweis zeigt.
- Eine unbekannte Kennung zeigt auf `/aktion/<kennung>` die Seite „nicht gefunden“, aber mit Status 200 und nur mit JavaScript: Die Seite wird gestreamt, bevor die Kennung geprüft ist. Ohne JavaScript bleibt der Ladehinweis stehen, das gilt für jede Aktionsseite: Ihr Inhalt samt Formular wird gestreamt und braucht JavaScript. Ob das so bleiben darf, entscheidest du. Suchmaschinen sind für die ganze Anwendung ausgeschlossen (`robots: noindex`).
- Die IP für Ratenbegrenzung und Prüfmerkmale kommt aus `x-forwarded-for`. Das ist nur hinter Vercel vertrauenswürdig, weil Vercel den Kopf setzt. Lokal kann jeder ihn fälschen.

| Variable | Zweck |
|---|---|
| `DATABASE_URL` | Verbindung als `hometurf_server` |
| `PRUEFWERT_SCHLUESSEL` | Prüfwert der Adresse je Aktion. Wechsel erst nach dem Ende aller laufenden Aktionen |
| `TOKEN_SCHLUESSEL` | Prüfwerte der Links aus Mails und Marke des Formulars. Ein Wechsel macht offene Links ungültig |
| `RATEN_SCHLUESSEL` | Ratenbegrenzung und Prüfmerkmale |
| `SITZUNG_SCHLUESSEL` | Prüfwerte der Login-Links und Sitzungen der Vereine. Nur der Vereinsbereich liest ihn, ein Fehler hier legt die Fan-Seiten nicht lahm. Mindestens 32 Zeichen, verschieden von den anderen Schlüsseln. Ein Wechsel beendet alle Sitzungen und macht offene Links ungültig |
| `MAIL_VERSAND` | `datei` oder `speicher`, später `brevo` |
| `APP_BASIS_URL` | Herkunft für Links in Mails, ohne Pfad |

## Stand

Eingerichtet: lokal mit eigener Datenbank, automatische Prüfkette mit Postgres, Region `fra1` in `vercel.json`.

Offen, weil dafür Konten des Inhabers nötig sind:

1. Vercel-Projekt mit diesem Repository verbinden. Vorschau je Pull Request ist die Testumgebung, `main` ist Produktion.
2. In Vercel `APP_UMGEBUNG=test` für Preview und `APP_UMGEBUNG=produktion` für Production setzen.
3. In GitHub für `main` einen Schutz einrichten: Änderungen nur über Pull Request, Prüfkette muss grün sein.
4. Supabase: zwei Projekte in Frankfurt, eines für Test, eines für Produktion (Schritt 2).

Geheimnisse stehen nie in diesem Repository, sondern in Vercel und in GitHub Secrets.
