# Umgebungen

| Umgebung | Zweck | Daten | Wer darf ändern |
|---|---|---|---|
| lokal | Entwicklung auf dem eigenen Rechner | erfundene Testdaten | Entwickler und Agenten |
| test | Kopie des Produkts zum Ausprobieren | erfundene Testdaten | Agenten über Pull Requests |
| produktion | Echtbetrieb | echte Daten | nur über zusammengeführten Code auf `main` |

Die Umgebung steht in der Variable `APP_UMGEBUNG` (`lokal`, `test`, `produktion`). Fehlt sie, gilt `lokal`. Die Prüfung liegt in `src/lib/umgebung.ts` und weist unbekannte Werte ab. Beim Start der Anwendung wird sie ab Schritt 2 aufgerufen, bisher läuft sie nur im Test.

## Stand

Eingerichtet: lokal, automatische Prüfkette, Region `fra1` in `vercel.json`.

Offen, weil dafür Konten des Inhabers nötig sind:

1. Vercel-Projekt mit diesem Repository verbinden. Vorschau je Pull Request ist die Testumgebung, `main` ist Produktion.
2. In Vercel `APP_UMGEBUNG=test` für Preview und `APP_UMGEBUNG=produktion` für Production setzen.
3. In GitHub für `main` einen Schutz einrichten: Änderungen nur über Pull Request, Prüfkette muss grün sein.
4. Supabase: zwei Projekte in Frankfurt, eines für Test, eines für Produktion (Schritt 2).

Geheimnisse stehen nie in diesem Repository, sondern in Vercel und in GitHub Secrets.
