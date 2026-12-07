import { Fragment, type ReactNode } from "react";
import { ENTWURF_ZEILE } from "@/lib/mail/entwurf";
import { PLATZHALTER, type Rechtstext } from "@/lib/rechtstexte/texte";

// Darstellung von Impressum und Datenschutzerklärung (Plan Bauschritt 5, 5-E). Schlichtes HTML
// ohne eigene Gestaltung [P4]. Platzhalter sind mit <mark> sichtbar markiert.

/** Text mit markierten Platzhaltern. */
export function MitPlatzhaltern({ text }: { text: string }): ReactNode {
  const teile: ReactNode[] = [];
  let rest = 0;
  for (const treffer of text.matchAll(PLATZHALTER)) {
    teile.push(text.slice(rest, treffer.index), <mark key={treffer.index}>{treffer[0]}</mark>);
    rest = treffer.index + treffer[0].length;
  }
  teile.push(text.slice(rest));
  return <Fragment>{teile}</Fragment>;
}

/** Fassung als Satz, etwa "Fassung 1 vom 07.12.2026". */
export function fassungSatz(t: Rechtstext): string {
  const [jahr, monat, tag] = t.stand.split("-");
  return `Fassung ${t.fassung} vom ${tag}.${monat}.${jahr}`;
}

export function RechtstextKopf({ text }: { text: Rechtstext }) {
  return (
    <>
      <h1>{text.titel}</h1>
      {text.entwurf && <p>{ENTWURF_ZEILE}</p>}
      <p>{fassungSatz(text)}</p>
    </>
  );
}

export function RechtstextAbschnitte({ text }: { text: Rechtstext }) {
  return text.abschnitte.map((a) => (
    <section key={a.ueberschrift}>
      <h2>{a.ueberschrift}</h2>
      {a.absaetze.map((absatz, i) => (
        <p key={i}>
          <MitPlatzhaltern text={absatz} />
        </p>
      ))}
    </section>
  ));
}
