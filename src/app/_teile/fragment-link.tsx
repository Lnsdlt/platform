"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

// Seiten hinter den Links aus Mails an Fans (Plan Bauschritt 5, 5-B): bestätigen, abmelden,
// löschen. Das Token steht im Fragment (#…), also in keinem Zugriffsprotokoll und in keinem
// Referrer. Es wird einmal gelesen, aus der Adresszeile entfernt und nur per POST übertragen, wie
// beim Link für den Sponsor. Ohne JavaScript bleibt der Hinweis stehen.

export type LinkStand = "gueltig" | "ungueltig" | "gesperrt" | "ohne_datenbank" | "fehler";

export const LINK_TEXT = {
  unvollstaendig: "Dieser Link ist unvollständig. Bitte öffne den Link aus deiner Mail.",
  ohne_datenbank: "Die Datenbank ist noch nicht eingerichtet.",
  laden: "Einen Moment …",
} as const;

// Gemerkt mit dem Pfad, damit ein Token nie auf einer anderen Seite gilt.
let gemerkt = { pfad: "", token: "" };

function lies(): string {
  const fragment = window.location.hash.slice(1);
  if (fragment) gemerkt = { pfad: window.location.pathname, token: fragment };
  return gemerkt.pfad === window.location.pathname ? gemerkt.token : "";
}

function nieAendern(): () => void {
  return () => {};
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
  const token = useSyncExternalStore<string | null>(nieAendern, lies, () => null);
  const [stand, setStand] = useState<LinkStand | null>(null);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    let aktiv = true;
    pruefen(token)
      .then((s) => aktiv && setStand(s))
      .catch(() => aktiv && setStand("fehler"));
    return () => {
      aktiv = false;
    };
  }, [token, pruefen]);

  if (token === null) return <p>{LINK_TEXT.laden}</p>;
  if (token === "") return <p>{LINK_TEXT.unvollstaendig}</p>;
  if (stand === null) return <p>{LINK_TEXT.laden}</p>;
  if (stand === "gueltig") return children(token);
  if (stand === "ohne_datenbank") return <p>{LINK_TEXT.ohne_datenbank}</p>;
  return <p role="alert">{texte[stand]}</p>;
}
