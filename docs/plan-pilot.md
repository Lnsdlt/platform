# Plan Pilot: Betreiberbereich schärfen

Freigegeben vom Inhaber am 09.12.2026. Gestaltung nach `docs/design.md`.

## Entscheidungen aus dem Interview

1. Kurzer Entwurf: Eine Aktion lässt sich mit Sponsor, Angebot, Vergütung und Zeitraum als Entwurf speichern. Die übrigen Regeln sind erst Pflicht für Freigabe anfragen, Vereine einladen und Freischalten.
2. Vorlage: Wählt der Betreiber ausdrücklich eine frühere Aktion, werden ihre Regeln (Fristen, Texte, Einwilligung, Verlosung) übernommen. Grunddaten und Vergütung nie. Ohne Wahl bleibt alles leer. Das ändert Plan 4a, Abschnitt 4 („kein Standardwert und keine Vorauswahl“) für diesen einen Fall.
3. „Anspruch kürzen“ in der Auszahlung ist eine Korrektur mit Grund, als neuer Eintrag (Regel 12).
4. Sponsorbericht: nur die Gesamtzahl der Werbe-Einwilligungen und ihr Anteil, ohne Aufteilung je Verein. Stufe 2 (Folgeaktionen, Reaktionen) bleibt draußen.

Ohne Rückfrage entschieden: Vorschauen (Einladen, Auszahlung) laufen über den Server und gehen ohne JavaScript.

## Pull Requests

1. Startseite: je Punkt was hängt und die Handlung, die es löst; beim Fristenlauf zuerst die Folgen
2. Daten: kurzer Entwurf (Migration, Prüfung auf Vollständigkeit vor Freigabe, Einladen, Freischalten) — Einzelprüfung
3. Vorlage aus früherer Aktion — Einzelprüfung
4. Formular in zwei Schritten, Verlosungsfelder nur bei Verlosung — **Halt zur Sichtprüfung**
5. Einladen mit Vorschau: wer bekommt die Mail, wer hat schon zugesagt, wozu
6. Auszahlung am Handy: Anspruch · ausgezahlt · offen, zwei Handlungen ohne Vorzeichen, Restbetrag vor dem Speichern — Einzelprüfung
7. Sponsorbericht: Werbe-Einwilligungen gesamt — Einzelprüfung
8. Test: Betrag nach der Freigabe geändert, durchgespielt bis zur Auszahlung — Einzelprüfung

Gebündelte Prüfung: 1, 4, 5.
