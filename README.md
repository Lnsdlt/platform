# Hometurf Plattform

Arbeitsname. Sponsoring-Plattform für kleine Sportvereine, erste Ausbaustufe.

## Lokal starten

Voraussetzung: Node.js 22 oder neuer.

```bash
npm ci
npm run dev
```

Danach http://localhost:3000 öffnen.

## Prüfen

```bash
npm run lint        # Code-Regeln
npm run typecheck   # Typen
npm test            # Tests
npm run build       # Produktions-Build
```

Dieselben Schritte laufen bei jedem Pull Request automatisch (`.github/workflows/ci.yml`), dazu eine Suche nach Geheimnissen.

## Regeln

Die verbindlichen Regeln für die Arbeit an diesem Repository stehen in `CLAUDE.md`.
