import { describe, expect, it } from "vitest";
import { leseLokalesZiel } from "./ziel";

describe("leseLokalesZiel", () => {
  it("zerlegt eine lokale Adresse in einzeln geprüfte Angaben", () => {
    expect(
      leseLokalesZiel("postgres://postgres:postgres@localhost:54322/postgres", "lokal"),
    ).toEqual({
      host: "localhost",
      port: 54322,
      user: "postgres",
      password: "postgres",
      database: "postgres",
    });
    expect(leseLokalesZiel("postgresql://nutzer@127.0.0.1/hometurf", "test")).toEqual({
      host: "127.0.0.1",
      port: 5432,
      user: "nutzer",
      password: undefined,
      database: "hometurf",
    });
  });

  it("weist jeden anderen Host ab, auch Supabase", () => {
    for (const url of [
      "postgres://postgres:geheim@db.beispielprojekt.supabase.co:5432/postgres",
      "postgres://postgres.beispiel:geheim@aws-0-eu-central-1.pooler.supabase.com:6543/postgres",
      "postgres://postgres:geheim@10.0.0.5:5432/postgres",
      "postgres://postgres:geheim@localhost.beispiel.de:5432/postgres",
    ]) {
      expect(() => leseLokalesZiel(url, "lokal")).toThrow(/nicht erlaubt/);
    }
  });

  it("weist Adressen ab, über die der Treiber doch zu einem fremden Host verbinden könnte", () => {
    for (const url of [
      "postgres://u:p@localhost#,beispiel.invalid:5432/postgres",
      "postgres://u:p@localhost,beispiel.invalid:5432/postgres",
      "postgres://u:p@localhost:54322/postgres?host=beispiel.invalid",
      "postgres://u:p@localhost:54322/postgres?hostaddr=10.0.0.5",
      "postgres://u@beispiel.invalid%2Clocalhost@localhost:54322/postgres",
      "postgres://u:p%40beispiel.invalid@localhost:54322/postgres",
      "postgres://u:p@localhost:54322/postgres/zusatz",
      "postgres://u:p@[::1]:54322/postgres",
    ]) {
      expect(() => leseLokalesZiel(url, "lokal")).toThrow();
    }
  });

  it("weist ab, wenn die Umgebung Produktion ist, auch bei localhost", () => {
    expect(() =>
      leseLokalesZiel("postgres://postgres:postgres@localhost:54322/postgres", "produktion"),
    ).toThrow(/produktion/i);
  });

  it("weist Adressen ab, die keine Postgres-Adresse sind", () => {
    expect(() => leseLokalesZiel("kein-url", "lokal")).toThrow();
    expect(() => leseLokalesZiel("http://localhost:54322/postgres", "lokal")).toThrow();
    expect(() => leseLokalesZiel("", "lokal")).toThrow();
  });

  it("nennt in der Fehlermeldung weder Passwort noch Nutzer", () => {
    for (const url of [
      "postgres://nutzername:sehrgeheim@db.beispiel.supabase.co/postgres",
      "postgres://nutzername:sehrgeheim@localhost:54322/postgres?x=1",
    ]) {
      try {
        leseLokalesZiel(url, "lokal");
        expect.unreachable();
      } catch (fehler) {
        const text = String((fehler as Error).message);
        expect(text).not.toContain("sehrgeheim");
        expect(text).not.toContain("nutzername");
      }
    }
  });
});
