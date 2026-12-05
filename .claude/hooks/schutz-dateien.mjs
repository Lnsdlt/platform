#!/usr/bin/env node
// Hook für Claude Code (PreToolUse, Edit|Write).
// Blockiert das Schreiben in Dateien mit Geheimnissen. Exit-Code 2 = blockieren.
import { basename } from "node:path";

let eingabe = "";
for await (const teil of process.stdin) eingabe += teil;

let pfad = "";
try {
  pfad = JSON.parse(eingabe)?.tool_input?.file_path ?? "";
} catch {
  process.exit(0);
}

const name = basename(pfad);
const gesperrt =
  (name.startsWith(".env") && name !== ".env.example") ||
  /\.(pem|key|p12|pfx)$/i.test(name);

if (gesperrt) {
  console.error(
    `Blockiert: ${name} kann Geheimnisse enthalten. Geheimnisse gehören in GitHub Secrets oder Vercel, nie ins Repository.`,
  );
  process.exit(2);
}
process.exit(0);
