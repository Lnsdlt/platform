import { describe, expect, it } from "vitest";
import { pruefeLokalesZiel } from "./ziel";

describe("pruefeLokalesZiel", () => {
  it("erlaubt Verbindungen zu localhost, 127.0.0.1 und ::1", () => {
    for (const url of [
      "postgres://postgres:postgres@localhost:54322/postgres",
      "postgres://postgres:postgres@127.0.0.1:54322/postgres",
      "postgres://postgres:postgres@[::1]:54322/postgres",
      "postgresql://nutzer@localhost/hometurf",
    ]) {
      expect(() => pruefeLokalesZiel(url, "lokal")).not.toThrow();
      expect(() => pruefeLokalesZiel(url, "test")).not.toThrow();
    }
  });

  it("weist jeden anderen Host ab, auch Supabase", () => {
    for (const url of [
      "postgres://postgres:geheim@db.beispielprojekt.supabase.co:5432/postgres",
      "postgres://postgres.beispiel:geheim@aws-0-eu-central-1.pooler.supabase.com:6543/postgres",
      "postgres://postgres:geheim@10.0.0.5:5432/postgres",
      "postgres://postgres:geheim@localhost.beispiel.de:5432/postgres",
    ]) {
      expect(() => pruefeLokalesZiel(url, "lokal")).toThrow(/nicht erlaubt/);
    }
  });

  it("weist ab, wenn die Umgebung Produktion ist, auch bei localhost", () => {
    expect(() =>
      pruefeLokalesZiel("postgres://postgres:postgres@localhost:54322/postgres", "produktion"),
    ).toThrow(/produktion/i);
  });

  it("weist Adressen ab, über die der Treiber doch zu einem fremden Host verbinden könnte", () => {
    for (const url of [
      "postgres://u:p@localhost#,beispiel.invalid:5432/postgres",
      "postgres://u:p@localhost,beispiel.invalid:5432/postgres",
      "postgres://u:p@localhost:54322/postgres?host=beispiel.invalid",
      "postgres://u:p@localhost:54322/postgres?hostaddr=10.0.0.5",
      "postgres://u:p@localhost:54322/postgres?sslmode=disable",
    ]) {
      expect(() => pruefeLokalesZiel(url, "lokal")).toThrow();
    }
  });

  it("weist Adressen ab, die keine Postgres-Adresse sind", () => {
    expect(() => pruefeLokalesZiel("kein-url", "lokal")).toThrow();
    expect(() => pruefeLokalesZiel("http://localhost:54322/postgres", "lokal")).toThrow();
    expect(() => pruefeLokalesZiel("", "lokal")).toThrow();
  });

  it("nennt in der Fehlermeldung weder Passwort noch Nutzer", () => {
    try {
      pruefeLokalesZiel("postgres://nutzername:sehrgeheim@db.beispiel.supabase.co/postgres", "lokal");
      expect.unreachable();
    } catch (fehler) {
      const text = String((fehler as Error).message);
      expect(text).not.toContain("sehrgeheim");
      expect(text).not.toContain("nutzername");
    }
  });
});
