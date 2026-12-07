"use client";

import { useActionState, useEffect, useState, useSyncExternalStore } from "react";
import { Laeuft } from "@/app/aktion/[kennung]/ansicht";
import { absaetze } from "@/app/aktion/[kennung]/texte";
import { Danach } from "@/app/bestaetigen/[token]/danach";
import type { FreigabeAntwort, SponsorVorschau } from "@/lib/sponsor/freigabe";
import type { VorschauAntwort } from "./aktionen";
import { FELD, FREIGABE_TEXT, VORSCHAU_FEHLER_TEXT } from "./texte";

// Vorschau und Freigeben für den Sponsor (Plan 4a, Abschnitt 5). Schlichtes HTML ohne eigene
// Gestaltung. Das Token steht im Fragment des Links, also in keinem Zugriffsprotokoll. Es wird
// einmal gelesen und gemerkt, dann aus der Adresszeile entfernt, und nur per POST übertragen.
// Das Ansehen verbraucht den Link nicht, erst der Knopf „Freigeben“.

type FreigabeZustand = FreigabeAntwort | "fehler" | null;

let gemerkt = "";

function lies(): string {
  const fragment = window.location.hash.slice(1);
  if (fragment) gemerkt = fragment;
  return gemerkt;
}

function nieAendern(): () => void {
  return () => {};
}

export function Freigabe({
  vorschauLaden,
  freigeben,
}: {
  vorschauLaden: (f: FormData) => Promise<VorschauAntwort>;
  freigeben: (vorher: FreigabeZustand, f: FormData) => Promise<FreigabeZustand>;
}) {
  // Auf dem Server gibt es kein Fragment: null heißt "noch nicht gelesen".
  const token = useSyncExternalStore<string | null>(nieAendern, lies, () => null);
  const [vorschau, setVorschau] = useState<VorschauAntwort | null>(null);
  // Nach einem geänderten Stand lädt die Vorschau neu, damit der neue Stand zu sehen ist.
  const [runde, setRunde] = useState(0);
  const [antwort, absenden, laeuft] = useActionState(async (vorher: FreigabeZustand, f: FormData) => {
    const r = await freigeben(vorher, f);
    if (r === "stand_geaendert") setRunde((x) => x + 1);
    return r;
  }, null);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, [token]);

  // Laden beim Öffnen und nach einem geänderten Stand. Ansehen verbraucht den Link nicht.
  useEffect(() => {
    if (!token) return;
    let aktiv = true;
    const f = new FormData();
    f.set(FELD.token, token);
    vorschauLaden(f)
      .then((v) => aktiv && setVorschau(v))
      .catch(() => aktiv && setVorschau({ art: "fehler" }));
    return () => {
      aktiv = false;
    };
  }, [token, vorschauLaden, runde]);

  if (token === null) return <p>Einen Moment …</p>;
  if (token === "") return <p>Dieser Link ist unvollständig. Bitte öffne den Link aus der Mail.</p>;
  if (antwort === "freigegeben") return <p role="status">{FREIGABE_TEXT.freigegeben}</p>;
  if (vorschau === null) return <p>Die Vorschau wird geladen …</p>;
  if (vorschau.art !== "vorschau") return <p role="alert">{VORSCHAU_FEHLER_TEXT[vorschau.art]}</p>;
  const v = vorschau.vorschau;

  return (
    <>
      <Vorschau v={v} />
      <h2>Freigeben</h2>
      <p>
        Wenn Seite und Texte so stimmen, tippe deinen Namen ein und gib frei. Damit gibst du genau diesen Stand frei.
        Ändert Hometurf danach etwas, braucht es eine neue Freigabe.
      </p>
      <form action={absenden}>
        <input type="hidden" name={FELD.token} value={token} />
        <input type="hidden" name={FELD.stand} value={v.stand} />
        {antwort && <p role="alert">{FREIGABE_TEXT[antwort]}</p>}
        <p>
          <label>
            Dein Name <input type="text" name={FELD.name} required maxLength={200} autoComplete="name" />
          </label>
        </p>
        <p>
          <button type="submit" disabled={laeuft}>
            Freigeben
          </button>
        </p>
      </form>
      <h2>Datenschutzhinweis, Version {v.hinweis.version}</h2>
      {absaetze(v.hinweis.text).map((a, i) => (
        <p key={i}>{a}</p>
      ))}
    </>
  );
}

function Vorschau({ v }: { v: SponsorVorschau }) {
  return (
    <>
      <p>
        Hier siehst du die Aktion „{v.titel}“ für {v.sponsor} so, wie Fans und Vereine sie sehen werden. Statt eines
        echten Vereins steht hier der „Musterverein“, Zahlen und Namen sind erfunden.
        Links in der Vorschau führen nirgendwohin. Der Link gilt bis{" "}
        {v.gueltigBis.toLocaleString("de-DE", {
          timeZone: "Europe/Berlin",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })}{" "}
        Uhr.
      </p>

      <h2>Eckdaten</h2>
      <table>
        <tbody>
          {v.eckdaten.map((e) => (
            <tr key={e.name}>
              <th scope="row">{e.name}</th>
              <td>{e.wert}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Aktionsseite</h2>
      <p>Das Formular ist hier nur zur Ansicht und sendet nichts ab.</p>
      <section aria-label="Vorschau der Aktionsseite">
        <Laeuft seite={v.seite} />
      </section>

      <h2>Seite nach der Bestätigung</h2>
      <section aria-label="Vorschau der Seite nach der Bestätigung">
        <Danach danach={v.danach} />
      </section>

      <h2>Bestätigungsmail</h2>
      <p>
        Absender: {v.mail.absender}
        <br />
        Betreff: {v.mail.betreff}
      </p>
      <pre>{v.mail.text}</pre>

      <h2>Texte für die Vereine</h2>
      <p>
        Jeder Verein wählt je Kanal eine Tonlage. Vor jedem Text steht die Kennzeichnung als Werbung. Sie ist eine
        rechtliche Angabe, die der Anwalt festlegt, und kann sich deshalb ohne neue Freigabe ändern.
      </p>
      {v.kanaele.map((k) => (
        <section key={k.kanal} aria-label={k.name}>
          <h3>{k.name}</h3>
          {k.texte.map((t) => (
            <div key={t.tonlage}>
              <h4>
                Tonlage {t.tonlage}, Version {t.version}
              </h4>
              <pre>{t.text}</pre>
            </div>
          ))}
        </section>
      ))}

      <h2>Aushang und Bild</h2>
      <p>Vorschau mit dem Musterverein ohne Wappen und ohne Vereinsfarbe.</p>
      {v.bilder.aushang.map((a) => (
        // Daten-URL aus der Antwort, kein Abruf mit Token. next/image passt hier nicht.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={a.tonlage} src={a.datenUrl} alt={`Aushang, Tonlage ${a.tonlage}`} width={620} height={877} />
      ))}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={v.bilder.bild} alt="Bild für soziale Medien" width={540} height={540} />
    </>
  );
}
