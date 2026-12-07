"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

// Seiten hinter den Links aus Mails an Fans (Plan Bauschritt 5, 5-B): bestätigen, abmelden,
// löschen. Das Token steht im Fragment (#…), also in keinem Zugriffsprotokoll und in keinem
// Referrer. Es wird gelesen, aus der Adresszeile entfernt und nur per POST übertragen, wie beim
// Link für den Sponsor. Ohne JavaScript erscheint ein Hinweis.

export type LinkStand = "gueltig" | "ungueltig" | "gesperrt" | "ohne_datenbank" | "fehler";

export const LINK_TEXT = {
  unvollstaendig: "Dieser Link ist unvollständig. Bitte öffne den Link aus deiner Mail.",
  ohne_datenbank: "Die Datenbank ist noch nicht eingerichtet.",
  laden: "Einen Moment …",
  ohne_javascript: "Diese Seite braucht JavaScript. Bitte schalte es ein und öffne den Link aus deiner Mail erneut.",
} as const;

// Gemerkt mit dem Pfad, damit ein Token nie auf einer anderen Seite gilt.
let gemerkt = { pfad: "", token: "" };

function lies(): string {
  const fragment = window.location.hash.slice(1);
  if (fragment) gemerkt = { pfad: window.location.pathname, token: fragment };
  return gemerkt.pfad === window.location.pathname ? gemerkt.token : "";
}

// Entfernt das Fragment aus der Adresszeile. replaceState löst kein hashchange aus.
function entferne(): void {
  if (window.location.hash) {
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }
}

// Öffnet jemand im selben Tab einen weiteren Link, ändert sich nur das Fragment. Erst merken,
// dann entfernen, auch wenn es derselbe Link ist und React deshalb nicht neu zeichnet.
function abonniere(neu: () => void): () => void {
  const wechsel = () => {
    lies();
    entferne();
    neu();
  };
  window.addEventListener("hashchange", wechsel);
  return () => window.removeEventListener("hashchange", wechsel);
}

export function FragmentLink({
  pruefen,
  texte,
  children,
}: {
  /** Server Action: prüft das Token, ohne etwas zu ändern [P1]. */
  pruefen: (token: string) => Promise<LinkStand>;
  texte: Record<"ungueltig" | "gesperrt" | "fehler", string>;
  /** Inhalt bei gültigem Link, meist ein Knopf (POST). */
  children: (token: string) => ReactNode;
}) {
  // Auf dem Server gibt es kein Fragment: null heißt "noch nicht gelesen".
  const token = useSyncExternalStore<string | null>(abonniere, lies, () => null);
  // Das Ergebnis gilt nur für das Token, für das es geprüft wurde. So erscheint nach einem
  // Wechsel nie ein Knopf für ein ungeprüftes Token.
  const [ergebnis, setErgebnis] = useState<{ token: string; stand: LinkStand } | null>(null);
  const stand = ergebnis && ergebnis.token === token ? ergebnis.stand : null;

  // Beim ersten Laden hat getSnapshot das Token schon gemerkt.
  useEffect(entferne, []);

  useEffect(() => {
    if (!token) return;
    let aktiv = true;
    pruefen(token)
      .then((s) => aktiv && setErgebnis({ token, stand: s }))
      .catch(() => aktiv && setErgebnis({ token, stand: "fehler" }));
    return () => {
      aktiv = false;
    };
  }, [token, pruefen]);

  return (
    <>
      <noscript>
        <p>{LINK_TEXT.ohne_javascript}</p>
      </noscript>
      {inhalt()}
    </>
  );

  function inhalt(): ReactNode {
    if (token === null) return <p role="status">{LINK_TEXT.laden}</p>;
    if (token === "") return <p role="alert">{LINK_TEXT.unvollstaendig}</p>;
    if (stand === null) return <p role="status">{LINK_TEXT.laden}</p>;
    // Nach einem Wechsel ist stand erst null: Der Inhalt wird ausgehängt und neu aufgebaut.
    if (stand === "gueltig") return children(token);
    if (stand === "ohne_datenbank") return <p role="status">{LINK_TEXT.ohne_datenbank}</p>;
    return <p role="alert">{texte[stand]}</p>;
  }
}
