# Hometurf Plattform

Arbeitsname. Sponsoring-Plattform für kleine Sportvereine, erste Ausbaustufe.

## Lokal starten

Voraussetzung: Node.js 22.18 oder neuer.

Voraussetzung für die Datenbank: Docker.

```bash
npm ci
cp .env.example .env.local
docker compose up -d
npm run db:vorbereiten
npm run dev
```

Danach http://localhost:3000 öffnen.

## Prüfen

```bash
npm run lint        # Code-Regeln
npm run typecheck   # Typen
npm test            # Tests, brauchen die lokale Datenbank
npm run build       # Produktions-Build
```

Dieselben Schritte laufen bei jedem Pull Request automatisch (`.github/workflows/ci.yml`), dazu eine Suche nach Geheimnissen.

## Regeln

Die verbindlichen Regeln für die Arbeit an diesem Repository stehen in `CLAUDE.md`.
