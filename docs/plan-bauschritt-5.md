# Plan Bauschritt 5: Abnahme vor echten Daten

Stand 7. Dezember 2026. Vom Inhaber am 7. Dezember freigegeben, mit zwei Änderungen: keine Mappe (Spur A), die Anleitung für die Konten erst, wenn er sie umsetzt (Spur B).

Grundlage ist die Liste der blinden Flecken für Bauschritt 5 (21 Punkte, zweimal unabhängig geprüft) und deine Antworten im Interview. Ziel: Die Plattform darf mit echten Daten einer ersten Aktion starten.

---

## 1. Deine Entscheidungen aus dem Interview

| Thema | Entscheidung | Folge |
|---|---|---|
| Regel 5 | Rechenzentrum in Frankfurt, Auftragsverarbeitungsvertrag und Data Privacy Framework genügen. | Vercel und Supabase bleiben. Der Anwalt bestätigt das, ich schreibe einen Umzugsweg zu EU-Firmen auf. Regel 5 in CLAUDE.md wird genauer formuliert (5-J). |
| Sicherheitsprüfung | Mehrere unabhängige KI-Prüfungen und eine externe Stichprobe. | Die Stichprobe umfasst Anmeldung, Zählung, Mandantentrennung, Betreiberbereich (zweiter Faktor, Auszahlungsliste, Verlosung) und die Sponsor-Links. |
| Designsystem | Vor dem Start, vier Entwürfe zur Auswahl. | Die Sicherheitsprüfung läuft auf den gestalteten Seiten. |
| Migrationen in Produktion | Automatisch beim Zusammenführen in `main`. | Sicher umgesetzt in 5-F: feste Abfolge, Zugang nur für `main`, Migrationen verträglich mit dem laufenden Code. |
| Token in Mail-Links | Ins Fragment (`#…`). | 5-B. |
| Aktionsseite ohne JavaScript | Bleibt so, mit Hinweis. | 5-C. |
| Formularmarke | Still erneuern, Hinweis bei zu schnellem Absenden. | 5-C. |
| Konten | Vercel und Supabase vorhanden, Domain und Brevo fehlen. | Anleitung in Spur B, wenn du sie umsetzt. |
| Berater | Anwalt und Steuerberater vorhanden. | Du klärst die Fragen selbst mit ihnen. Spur A ist die Merkliste dafür. |
| Mitstreiter | Ein bis zwei Vertraute. | Probelauf und Gegenprüfung der Auszahlungsliste. |

**Von mir entschieden, weil im Code schon so angelegt. Widersprich beim Go, wenn du es anders willst:**
- Die IP kommt weiter aus `x-forwarded-for`. Hinter Vercel ist der Kopf verlässlich, weil Vercel ihn setzt. Die Sicherheitsprüfung versucht in Test, ihn zu fälschen.
- Die KI-Textvorschläge für Vereine (Bedrock) starten nicht mit. Das Materialpaket nutzt die feste Vorlage, die es schon als Rückfall gibt. Das spart ein AWS-Konto, einen Vertrag und eine Prüfung.
- Mails bleiben schlichter Text, auch nach dem Designsystem.

---

## 2. Reihenfolge

Spur C beginnt sofort mit den Teilen, die keine Konten brauchen. Spur A und Spur B erledigst du, wenn es dir passt. Spur D folgt, wenn A, B und C fertig sind.

### Spur A: Fragen an Anwalt und Steuerberater
Entscheidung des Inhabers: keine Mappe. Er klärt die Fragen selbst mit seinen Beratern. Diese Liste ist die Merkliste dafür.

**Zuerst die drei Fragen, die das Modell stoppen können:**
- R1: Wer ist verantwortlich?
- R2: Gesellschaftsform und Sitz.
- R-A: Ist das Weiterleiten des Geldes ein Zahlungsdienst nach dem ZAG?

**Dann, jede Frage in einem Satz erklärt:**
- **An den Anwalt:**
  - R-D: Streichklausel.
  - R-E: Gewinnspielrecht der Verlosung.
  - R-F: Sponsorenvertrag.
  - V10: Vertrag mit dem Verein.
  - G10: Einwilligung für künftige Sponsoren.
  - Mindestalter für Teilnahme, Werbung und Verlosung. Die Antwort kommt in die Anleitung zum Anlegen einer Aktion. Die Felder `altersabfrage` und `mindestalter` gibt es schon je Aktion.
  - BFSG.
  - Regel 5 und die Übermittlung in die USA.
  - Ist eine Datenschutz-Folgenabschätzung nötig?
  - **Nachrückfrist der Verlosung** (`frist_gewinner_tage`): Bis dahin kann nachgerückt werden, und gezogene Fans sind von der Löschfrist ausgenommen. Reicht eine feste Regel (z. B. Antwortfrist mal Zahl der Gewinner plus Puffer), dann entfällt das Feld im Formular.
  - **Backups:** Nach einer Wiederherstellung kämen gelöschte Fans zurück, weil es außerhalb der Datenbank keinen Vermerk über Löschungen gibt. Soll es einen Vermerk nur mit Kennungen geben, oder nehmen wir das bei 7 Tagen Backup bewusst in Kauf?
- **An den Steuerberater:**
  - R-B: Rechnung oder Gutschrift, Umsatzsteuer.
  - R-C: Aufbewahrungsfrist.

**Anlagen:**
- alle Texte in ihrer aktuellen Fassung: Einwilligungen, Zusage, Hinweise, Mails, Teilnahmebedingungen;
- Entwürfe für Verzeichnis der Verarbeitungen, Schutzmaßnahmen, Löschkonzept und Notfallplan bei Datenpannen.

Ohne Antwort auf R-A, R-B und R-F nimmt Hometurf kein Geld von einem Sponsor an.

### Spur B: Deine Konten
Die Schritt-für-Schritt-Anleitung bekommst du, wenn du die Konten einrichtest. Ich arbeite nie selbst an Produktion. In Test arbeite ich über die GitHub-Umgebung `test`: Ich löse Abläufe aus und sehe die Ergebnisse, aber nie die Schlüssel.

1. **Domain:** Du registrierst sie bei einem Anbieter in der EU, mit einer Unteradresse für Test.
2. **Vercel Pro**, Region bleibt `fra1`:
   - Produktion unter der Domain mit `APP_UMGEBUNG=produktion`.
   - Test als eigene Umgebung unter der Test-Adresse mit `APP_UMGEBUNG=test`.
   - Schutz für Test und Vorschauen über Freigabelinks von Vercel. Damit kommen deine Vertrauten und der externe Prüfer aus der Mail auf die Seite, ohne Vercel-Konto. Vorher prüft die Anleitung, ob ein Freigabelink für die feste Test-Adresse dauerhaft gilt. Sonst ist der Rückfall eine einfache Zugangsprüfung in der Anwendung, nur bei `APP_UMGEBUNG=test`. Den Passwortschutz von Vercel nutzen wir nicht, er ist ein teures Zusatzpaket.
3. **Supabase Pro**, zwei Projekte in Frankfurt (Produktion und Test):
   - Data API aus.
   - Nach dem ersten Migrationslauf vergibst du der Rolle `hometurf_server` ein Passwort.
   - Du setzt die Betriebseinstellungen, die keinen Standardwert haben: Formularmarke, Login-Grenzen, Fristen und weitere laut `docs/umgebungen.md`.
4. **Brevo:**
   - Absenderdomain mit SPF, DKIM und DMARC.
   - Klick- und Öffnungsverfolgung aus. Sonst schreibt Brevo die Links um, und Tokens landen bei Brevo.
   - Ein Postfach in der EU für die Antworten der Gewinner.
5. **Konten:** Alle mit zweitem Faktor und offline verwahrten Wiederherstellungscodes. Du bist überall alleiniger Eigentümer.
6. **GitHub:**
   - `main` schützen: nur über Pull Request, mit grüner Prüfkette, Zusammenführen nur durch dich.
   - Zwei GitHub-Umgebungen anlegen:
     - `test` mit den Zugängen für Test;
     - `produktion` mit den Zugängen für Produktion (Migrationsrolle, Deploy Hook), freigegeben nur für den Branch `main`.
7. **Geheimnisse:** Je Umgebung alle verschieden, verwahrt im Passwortmanager:
   - die acht Schlüssel der Anwendung (sieben heutige und Brevo);
   - das Passwort der Migrationsrolle;
   - je ein Deploy Hook für Test und Produktion.

   Die Anleitung sagt auch, was ein Wechsel jedes Schlüssels auslöst. Dazu kommen die übrigen Variablen: `APP_BASIS_URL`, `MAIL_VERSAND=brevo`, `BETREIBER_ADRESSEN`, `KI_ANBIETER` leer.

### Spur C: Pull Requests
Je Pull Request ein Thema, mit Tests zuerst, grüner Prüfkette, Test im Browser und unabhängiger Prüfung. Die Änderungen an `docs/umgebungen.md` stehen jeweils im selben Pull Request.

**Ohne Konten, sofort:**

| Nr. | Inhalt | Wichtigste Tests |
|---|---|---|
| 5-A | Einwilligungstexte für Fans (Datenschutz, Werbung) als Migration mit dem Kennzeichen ENTWURF. Dazu eine Sperre: Bei `APP_UMGEBUNG=produktion` lässt die Server Action zum Freischalten im Betreiberbereich keine Aktion zu, wenn ein verwendeter Text, eine Vorlage oder ein Mailtext aus `src/lib/mail/*` „ENTWURF“ enthält. Das Skript `aktion:freischalten` bricht in Produktion ohnehin ab. | Eine frische Datenbank kann eine Aktion anlegen. In Produktion scheitert das Freischalten mit einem Entwurf, in Test geht es. |
| 5-B | Token ins Fragment für Bestätigen, Abmelden und Löschen. Betroffen sind die Mail-Bausteine `bestaetigungsmail.ts`, `auskunftsmail.ts` und `gewinnermail.ts`. Das Token wird nur per POST übertragen, mit Ratenbegrenzung je IP wie beim Sponsor. Die alten Routen mit Token im Pfad entfallen ersatzlos, alte Links gibt es nicht. Vereins-, Betreiber- und Sponsor-Links nutzen schon das Fragment und bleiben unberührt. | Kein Token im Pfad, mehrfacher Klick zählt einmal (Regel 11), Ratenbegrenzung, Sicherheitsfilter in Mailprogrammen lösen nichts aus. |
| 5-C | Die Formularmarke wird still erneuert. Bei zu schnellem Absenden kommt ein klarer Hinweis. Ohne JavaScript steht ein Hinweis statt des Ladehinweises. | Nach 60 Minuten geht das Formular noch. Zu schnelles Absenden zeigt den Hinweis und schickt keine Mail. Der Schutz gegen Bots bleibt. |
| 5-E | Impressum und Datenschutzerklärung als versionierte Seiten mit Platzhaltern, auf jeder Seite verlinkt. Die bestehenden Hinweise für Verein und Sponsor werden eingebunden. | Jede Seite verlinkt beide. Platzhalter sind sichtbar markiert. |
| 5-D | Versand über Brevo: <ul><li>In derselben Transaktion wie Anmeldung oder Auskunft entsteht ein Eintrag „Mail offen“, nur mit Kennungen, mit RLS und Test (Regel 4).</li><li>Nach dem Versand wird er erledigt. Wiederholung bei Fehlern, ohne Personendaten im Log.</li><li>Offene Einträge holt zum Start ein Knopf im Betreiberbereich nach, mit neuem Link. Der nächtliche Lauf bleibt frei von Mailversand und meldet nur die Zahl der offenen Einträge an die Überwachung (5-G).</li><li>Dazu eine Antwortadresse für Gewinner.</li></ul> | Mit einem nachgestellten Brevo: Fehler, Wiederholung, eine abgebrochene Funktion hinterlässt einen offenen Eintrag, Nachholen. Kein Log mit Adresse. Die Links in der Mail bleiben unverändert. |

**Nach Spur B (braucht Supabase Test und die GitHub-Umgebungen):**

| Nr. | Inhalt | Wichtigste Tests |
|---|---|---|
| 5-H | Eine nur lesende Prüfung gegen Supabase Test: <ul><li>Keine Rolle der Anwendung (`hometurf_server` und ihre Gruppen) hat BYPASSRLS.</li><li>Die Rollen von Supabase stehen in einer festen Liste, und `service_role` hat keine Rechte an unseren Tabellen.</li><li>Eigentümer der Funktionen stimmen, RLS ist an, die Data API ist aus.</li><li>Die Mandantentrennung funktioniert über den Pooler.</li></ul> | Läuft gegen Test grün und schlägt bei einer absichtlich falschen Einstellung an. |
| 5-F | Migrationen automatisch beim Zusammenführen: <ul><li>Vercel baut `main` nicht mehr von selbst (`git.deploymentEnabled` in `vercel.json`, Region bleibt `fra1`).</li><li>Ein GitHub-Ablauf auf `main` läuft in fester Folge: Migrationen auf Test, Deploy Hook für Test, dann 5-H, dann Migrationen auf Produktion, zuletzt der Deploy Hook für Produktion.</li><li>Nur ein Lauf gleichzeitig (`concurrency`). Steht `main` vor einem Deploy Hook nicht mehr auf dem Commit des Laufs, endet er ohne Deployment, und der nächste Lauf übernimmt.</li><li>Er nutzt den vorhandenen Runner `src/lib/db/migrationen.ts` über den Session-Pooler von Supabase, ohne neue Abhängigkeit.</li><li>Zugang zu Produktion nur über die GitHub-Umgebung `produktion`, die nur für `main` gilt (Regel 8).</li><li>Neue Regel in `docs/umgebungen.md`: Jede Migration ist verträglich mit dem laufenden Code, sonst kommt sie in zwei Schritten. Ein Rollback bei Vercel setzt die Datenbank nicht zurück.</li></ul> | Eine gescheiterte Migration auf Test stoppt alles danach. Zwei schnelle Zusammenführungen bringen keinen Code ohne seine Migration online. Ein Lauf aus einem Pull Request sieht die Geheimnisse von Produktion nicht. |
| 5-G | Überwachung: Der nächtliche Lauf meldet sich am Ende bei einem EU-Dienst für Überwachung. Bleibt die Meldung aus, alarmiert der Dienst dich per Mail, unabhängig von Brevo. Die Meldung enthält nur Zahlen: offene Mails aus 5-D, Ergebnis des Laufs. | Die Meldung enthält keine Personendaten. Bei einem Fehler im Lauf bleibt sie aus oder meldet den Fehler. |

**Danach:**

| Nr. | Inhalt |
|---|---|
| 5-I | Designsystem: vier Entwürfe zur Auswahl. Nach deiner Wahl gestalten eigene kleine Pull Requests Aktionsseite, Bestätigung und Material. Mails bleiben Text. |
| 5-J | Regel 5 in CLAUDE.md genauer formulieren. |

### Spur D: Abnahme
1. **Testumgebung vollständig:** Alle Migrationen auf Supabase Test, 5-H grün.
2. **Geprüfte Texte einspielen:** Sie kommen als neue Versionen, sobald der Anwalt liefert. Dazu gehören:
   - Einwilligungen, Zusage, Hinweise und Teilnahmebedingungen als Migration;
   - die Mailtexte im Code (`src/lib/mail/*`) als eigener Pull Request mit erhöhter Fassung;
   - der Wortlaut für Impressum und Datenschutzerklärung.
3. **Sicherheitsprüfung:** Mehrere unabhängige KI-Prüfungen nach festem Umfang, angelehnt an OWASP ASVS Stufe 2.
   - Geprüft werden Code, die laufende Testumgebung, Konten und Rechte.
   - Dazu Missbrauch: Massenanmeldungen, Alias- und Wegwerf-Adressen, Bots, gefälschter `x-forwarded-for`.
   - Dazu kommt die externe Stichprobe.
   - Funde werden behoben und erneut geprüft.
4. **Probelauf in Test** mit deinen Vertrauten und echten Postfächern bei Gmail, GMX, Web.de, Outlook und T-Online:
   - Zustellung;
   - Anmelden, Bestätigen, Auskunft, Widerruf, Abmelden und Löschen je einmal;
   - eine Probeaktion mit 30 Vereinen bis zur Auszahlungsliste, mit Obergrenze, Korrektur, Streichung und Verlosung.

   Zähler, Bericht und Auszahlungsliste müssen übereinstimmen.
5. **Checkliste der Abnahme:** Jeder Punkt mit Nachweis und dem Namen dessen, der abhakt.
6. **Freigabe:**
   - Du unterschreibst die Checkliste.
   - Danach führst du einen kleinen Pull Request zusammen, der die Sperre in `src/lib/anmeldung/sperre.ts` aufhebt.
   - Sofort danach machst du einen Rauchtest mit einer Probeaktion und deiner eigenen Adresse.
   - Anschließend werden die Probedaten gelöscht und das Löschen geprüft.
7. **Erst danach** bekommen die Vereine Material. Vor jeder echten Überweisung prüft eine zweite Person die Auszahlungsliste gegen die Plattform.

---

## 3. Was du selbst tun musst

- Die Fragen aus Spur A mit Anwalt und Steuerberater klären und die Antworten weitergeben.
- Konten nach Anleitung einrichten: Domain, Vercel Pro mit Test-Umgebung, Supabase Pro mit zwei Projekten, Brevo, zweiter Faktor, Schutz für `main`, GitHub-Umgebungen, Geheimnisse.
- Die Verträge zur Auftragsverarbeitung mit Vercel, Supabase und Brevo abschließen, dazu mit dem Anbieter des Postfachs und dem Dienst für Überwachung.
- Einen externen Prüfer für die Stichprobe beauftragen.
- Einen der vier Entwürfe auswählen.
- Den Probelauf mit deinen Vertrauten durchführen.
- Pull Requests zusammenführen, die Checkliste unterschreiben, die Sperre aufheben und den Rauchtest machen.

---

## 4. Kosten (Schätzung, ohne Gewähr)

| Posten | Grob |
|---|---|
| Vercel Pro | etwa 20 US-Dollar im Monat je Platz. Den Passwortschutz (teures Zusatzpaket) nutzen wir nicht. |
| Supabase Pro | etwa 25 US-Dollar im Monat, dazu etwa 10 US-Dollar für das zweite Projekt (Test) |
| Brevo | kostenlos mit Tageslimit (etwa 300 Mails). Für einen Starttag eher ein bezahlter Tarif ab etwa 10 bis 25 Euro im Monat. |
| Domain | wenige Euro im Monat |
| Postfach in der EU | wenige Euro im Monat |
| Passwortmanager | falls noch keiner da ist, wenige Euro im Monat |
| Überwachung | kostenlos bis wenige Euro im Monat |
| Externe Stichprobe | grob vierstellig, abhängig vom Umfang |
| Anwalt und Steuerberater | nach Vereinbarung |

Laufend sind das etwa 70 bis 100 Euro im Monat, dazu einmalig die Prüfung und die Beratung.

---

## 5. Bewusst nicht in Bauschritt 5

- Keine KI-Textvorschläge zum Start.
- Keine HTML-Mails.
- Kein Vermerk über Löschungen außerhalb der Datenbank, bis der Anwalt antwortet.
- Keine volle Abarbeitung aller ASVS-Anforderungen. Die Liste dient nur als Leitfaden.
- Keine Teil-Freischaltung der Sperre, weil der Probelauf in Test stattfindet.
- Kein neuer Zeitplan (`crons`). Nachholen geht per Knopf, die Überwachung hängt am bestehenden täglichen Lauf.
- Nichts aus Stufe 2 und nichts, was unter „bewusst nie“ steht.

---

## Start

Nach dem Go beginnen die Pull Requests 5-A, 5-B, 5-C, 5-E und 5-D, einer nach dem anderen. 5-H, 5-F und 5-G folgen, sobald die Konten stehen. Die Anleitung dafür kommt, wenn der Inhaber sie umsetzt. Für 5-I bekommst du zuerst die vier Entwürfe zur Auswahl.
