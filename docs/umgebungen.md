# Umgebungen

| Umgebung | Zweck | Daten | Wer darf ändern |
|---|---|---|---|
| lokal | Entwicklung auf dem eigenen Rechner | erfundene Testdaten | Entwickler und Agenten |
| test | Kopie des Produkts zum Ausprobieren | erfundene Testdaten | Agenten über Pull Requests |
| produktion | Echtbetrieb | echte Daten | nur über zusammengeführten Code auf `main` |

Die Umgebung steht in der Variable `APP_UMGEBUNG` (`lokal`, `test`, `produktion`). Fehlt sie, gilt `lokal`. Die Prüfung liegt in `src/lib/umgebung.ts` und weist unbekannte Werte ab. Beim Start jeder Server-Instanz ruft `src/instrumentation.ts` sie auf. Ein unbekannter Wert bricht den Start ab.

## Lokale Datenbank

Lokal und in der Prüfkette läuft Postgres 17 ohne Supabase. Was Supabase von sich aus mitbringt (Rollen `anon`, `authenticated`, `service_role`, Schema `auth`, Voreinstellungen für Rechte), bildet `db/lokal/supabase-nachbau.sql` nach. Diese Datei läuft nie gegen Supabase. Weil `postgres` auf Supabase kein Superuser ist, laufen die Migrationen lokal unter der nachgebauten Rolle `nachbau_postgres` (ohne Superuser, mit CREATEROLE, CREATEDB und BYPASSRLS).

| Pfad | Inhalt |
|---|---|
| `docker-compose.yml` | lokaler Postgres auf `localhost:54322` |
| `supabase/migrations/` | Migrationen im Format der Supabase-CLI, laufen später unverändert auf Supabase |
| `db/lokal/supabase-nachbau.sql` | Nachbau der Supabase-Grundausstattung, nur lokal und in der Prüfkette |
| `scripts/db-vorbereiten.ts` | legt die Datenbank `hometurf` an und wendet Nachbau und Migrationen an |

Tests legen je Testdatei eine eigene, frische Datenbank an und entfernen sie danach. Was ein abgebrochener Lauf liegen lässt, räumt ein späterer Lauf nach einer Stunde auf. `TEST_DATABASE_URL` aus `.env.local` gilt für Tests und Skripte. Tests und Skripte verbinden nur mit `localhost` oder `127.0.0.1` und brechen bei `APP_UMGEBUNG=produktion` ab (Regel 8, `src/lib/db/ziel.ts`). Die Adresse wird streng zerlegt, der Datenbanktreiber bekommt nur die geprüften Einzelangaben.

## Stand

Eingerichtet: lokal mit eigener Datenbank, automatische Prüfkette mit Postgres, Region `fra1` in `vercel.json`.

Offen, weil dafür Konten des Inhabers nötig sind:

1. Vercel-Projekt mit diesem Repository verbinden. Vorschau je Pull Request ist die Testumgebung, `main` ist Produktion.
2. In Vercel `APP_UMGEBUNG=test` für Preview und `APP_UMGEBUNG=produktion` für Production setzen.
3. In GitHub für `main` einen Schutz einrichten: Änderungen nur über Pull Request, Prüfkette muss grün sein.
4. Supabase: zwei Projekte in Frankfurt, eines für Test, eines für Produktion (Schritt 2).

Geheimnisse stehen nie in diesem Repository, sondern in Vercel und in GitHub Secrets.
