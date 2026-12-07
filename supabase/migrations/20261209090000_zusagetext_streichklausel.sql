-- Bauschritt 4b, Zeile T: zweite Version des Zusagetextes mit Streichklausel
-- (docs/plan-bauschritt-4b.md, Abschnitt 12).
--
-- Neue Version statt Änderung (Regel 6). Der Trigger ruecksetzen_zusagetext setzt dabei die
-- Zusagen aller Aktionen im Entwurf zurück und erzeugt Benachrichtigungen neu_zusagen.
-- Freigeschaltete Aktionen behalten ihre Zusage zur Version 1. Entwurf, bis der Anwalt ihn in
-- Schritt 5 freigibt. Sprache nach Abschnitt 13: Vergütung je Teilnahme, Abrechnung,
-- Auszahlung; nie Guthaben, Weiterleitung oder Treuhand.
insert into public.zusagetext (kampagnentyp, version, text) values ('geld_je_teilnahme', 2,
'ENTWURF, nicht rechtsgeprüft.

Zusage zur Aktion von {sponsor}

Unser Verein macht bei der Aktion mit. Für jede bestätigte Teilnahme erhält der Verein eine Vergütung von {betrag}, insgesamt höchstens {obergrenze}. Es zählen Anmeldungen vom {beginn} bis zum {ende}, die spätestens {nachfrist} Stunden nach dem Ende bestätigt sind.

Hometurf darf ungültige Teilnahmen vor der Abrechnung streichen. Der Verein erfährt dann die Anzahl und den Grund.

Spätestens nach dem Ende der Prüffrist erstellt Hometurf die Abrechnung und zahlt den Betrag an den Verein aus.

Der Verein sieht nur Zahlen, keine Namen und keine Adressen der Teilnehmenden.

Der Verein verteilt das Material der Aktion und meldet keine erfundenen Teilnahmen an.

Deine Bankverbindung schickst du per Mail an Hometurf. In der Plattform wird sie nicht gespeichert.');
