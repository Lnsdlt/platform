import { describe, expect, it } from "vitest";
import { leseLokalesZiel, leseTestZiel } from "./ziel";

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

describe("leseTestZiel", () => {
  const GUT = "postgresql://postgres.abcdefghijklmnopqrst:beispielPasswort123@aws-1-eu-central-1.pooler.supabase.com:5432/postgres";

  it("nimmt den Session-Pooler in Frankfurt mit Rolle postgres des Projekts", () => {
    expect(leseTestZiel(GUT, "test")).toEqual({
      host: "aws-1-eu-central-1.pooler.supabase.com",
      port: 5432,
      user: "postgres.abcdefghijklmnopqrst",
      password: "beispielPasswort123",
      database: "postgres",
    });
  });

  it("läuft nur mit APP_UMGEBUNG=test", () => {
    expect(() => leseTestZiel(GUT, "produktion")).toThrow(/nur mit APP_UMGEBUNG=test/);
    expect(() => leseTestZiel(GUT, "lokal")).toThrow(/nur mit APP_UMGEBUNG=test/);
  });

  it("weist andere Regionen, Hosts, Ports und Nutzer ab", () => {
    for (const [url, meldung] of [
      [GUT.replace("eu-central-1", "ap-southeast-1"), /Frankfurt/],
      [GUT.replace("aws-1-eu-central-1.pooler.supabase.com", "db.abcdefghijklmnopqrst.supabase.co"), /Frankfurt/],
      [GUT.replace("aws-1-eu-central-1.pooler.supabase.com", "localhost"), /Frankfurt/],
      [GUT.replace(":5432/", ":6543/"), /Port 5432/],
      [GUT.replace("postgres.abcdefghijklmnopqrst", "postgres"), /Nutzer/],
      [GUT.replace("/postgres", "/hometurf"), /Nutzer/],
      [GUT.replace(":beispielPasswort123", ""), /Nutzer/],
    ] as const) {
      expect(() => leseTestZiel(url, "test")).toThrow(meldung);
    }
  });

  it("weist Adressen mit Zusätzen ab und nennt dabei nie das Passwort", () => {
    for (const url of [`${GUT}?host=beispiel.invalid`, GUT.replace("@aws", "@x@aws"), GUT.replace("beispielPasswort123", "p%40ss")]) {
      expect(() => leseTestZiel(url, "test")).toThrow(/die Form/);
      try {
        leseTestZiel(url, "test");
      } catch (fehler) {
        expect(String(fehler)).not.toContain("beispielPasswort123");
      }
    }
  });
});
