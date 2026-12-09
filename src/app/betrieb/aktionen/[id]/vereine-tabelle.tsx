import { fehlendeRegeln } from "@/lib/betrieb/aktionen";
import { Chip, META } from "@/app/_bausteine/kennzeichen";
import { Nebenknopf } from "@/app/_bausteine/knoepfe";
import { Menue, MENUEPUNKT } from "@/app/_bausteine/menue";
import { Filter as FilterNavigation } from "@/app/_bausteine/navigation";
import { KOPF, NamensLink, RECHTS, TABELLE, Textlink, ZEILENKOPF, ZELLE } from "@/app/_bausteine/tabelle";
import type { AktionSeite } from "@/lib/betrieb/aktionen";
import {
  brauchtAufmerksamkeit,
  vereinsHinweise,
  vereinsZeilen,
  type Filter,
  type Sortierung,
  type VereinsHinweis,
  type VereinsZeile,
} from "@/lib/betrieb/ueberblick";
import { euro } from "@/lib/geld";
import Link from "next/link";
import { Fragment } from "react";
import { Formular } from "../../vereine/formular";
import { einladenAktion, kennungAendernAktion, vereinEntfernenAktion, vereineHinzufuegenAktion } from "../handlungen";
import { EINGELADEN, ENTFERNT, FELD, HINZUGEFUEGT, KENNUNG_GEAENDERT } from "../texte";

// Vereine einer Aktion nach Entwurf BV5: Filter „Braucht Aufmerksamkeit“ | „Alle“, Spalte
// „Hinweise“, Kennung in der Namenszelle, am Laptop eine Tabelle, am Handy Zeilen von 64 px mit
// ⋯-Menü. Filter, Sortierung, „Kennung ändern“ und „Vereine hinzufügen“ sind Parameter in der
// Adresse, damit alles ohne JavaScript geht.

export interface VereineParameter {
  sortierung: Sortierung;
  filter: Filter;
  /** aktion_je_verein_id, deren Feld „Neue Kennung“ offen ist. */
  kennung?: string;
  hinzufuegen: boolean;
}

/** Alle Spaltenköpfe gleich hoch wie die Sortierlinks (44 px), damit die Texte auf einer Linie stehen. */
const KOPFTEXT = "inline-flex min-h-11 items-center";

const HINWEIS_TEXT: Record<VereinsHinweis, string> = {
  ohne_ansprechperson: "Ohne Ansprechperson",
  nicht_eingeladen: "Nicht eingeladen",
  keine_zusage: "Keine Zusage",
  zurueckgezogen: "Zurückgezogen",
  obergrenze: "Obergrenze erreicht",
};

function adresse(a: AktionSeite, p: VereineParameter, aenderung: Partial<VereineParameter>): string {
  const x = { ...p, ...aenderung };
  const q = new URLSearchParams();
  if (x.sortierung !== "name") q.set("sortierung", x.sortierung);
  if (x.filter !== "alle") q.set("filter", x.filter);
  if (x.kennung) q.set("kennung", x.kennung);
  if (x.hinzufuegen) q.set("hinzufuegen", "1");
  const s = q.toString();
  return `/betrieb/aktionen/${a.id}${s ? `?${s}` : ""}#vereine`;
}

function Hinweise({ z }: { z: VereinsZeile }) {
  const h = vereinsHinweise(z);
  if (h.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {h.map((x) => (
        <Chip key={x} art={x === "obergrenze" ? "erledigt" : x === "ohne_ansprechperson" ? "achtung" : "neutral"}>
          {HINWEIS_TEXT[x]}
        </Chip>
      ))}
    </span>
  );
}

function Pruefen({ a, z }: { a: AktionSeite; z: VereinsZeile }) {
  return (
    <Textlink href={`/betrieb/aktionen/${a.id}/pruefung/${z.v.aktion_je_verein_id}`} leise={z.v.auffaellig === 0}>
      {`${z.v.auffaellig} prüfen`}
    </Textlink>
  );
}

/** Handlungen im ⋯-Menü. amHandy: am Handy steht auch „Einladen“ im Menü. */
function Menuepunkte({ a, z, p, amHandy }: { a: AktionSeite; z: VereinsZeile; p: VereineParameter; amHandy: boolean }) {
  const v = z.v;
  const entwurf = a.status === "entwurf";
  const av = <input type="hidden" name={FELD.aktionJeVerein} value={v.aktion_je_verein_id} />;
  const einladbar = !v.zurueckgezogen && v.ansprechperson;
  const punkte = [
    einladbar && (v.eingeladen || amHandy) && (
      <Formular key="einladen" aktion={einladenAktion} knopf={v.eingeladen ? "Erneut einladen" : "Einladen"} texte={EINGELADEN} art="menue">
        <input type="hidden" name={FELD.verein} value={v.verein_id} />
        {av}
      </Formular>
    ),
    amHandy && a.status === "freigeschaltet" && !a.abrechnung && (
      <Link key="pruefen" href={`/betrieb/aktionen/${a.id}/pruefung/${v.aktion_je_verein_id}`} prefetch={false} className={MENUEPUNKT}>
        {`${v.auffaellig} prüfen`}
      </Link>
    ),
    entwurf && (
      <Link key="kennung" href={adresse(a, p, { kennung: v.aktion_je_verein_id })} prefetch={false} className={MENUEPUNKT}>
        Kennung ändern
      </Link>
    ),
    entwurf && (
      <Formular key="entfernen" aktion={vereinEntfernenAktion} knopf="Entfernen" texte={ENTFERNT} art="menue-zerstoerend">
        {av}
      </Formular>
    ),
  ].filter(Boolean);
  if (punkte.length === 0) return null;
  return <Menue label={`Weitere Handlungen für ${v.name}`}>{punkte}</Menue>;
}

function KennungAendern({ z, p, a }: { z: VereinsZeile; p: VereineParameter; a: AktionSeite }) {
  return (
    <div className="mt-2 rounded-xl bg-creme px-4 py-1">
      <p className="m-0 flex justify-end">
        <Textlink href={adresse(a, p, { kennung: undefined })} leise>
          Schließen
        </Textlink>
      </p>
      <Formular aktion={kennungAendernAktion} knopf="Kennung ändern" texte={KENNUNG_GEAENDERT} art="neben">
        <input type="hidden" name={FELD.aktionJeVerein} value={z.v.aktion_je_verein_id} />
        <p>
          <label>
            Neue Kennung{" "}
            <input
              type="text"
              name={FELD.kennung}
              required
              maxLength={60}
              pattern="[a-z0-9][a-z0-9\-]{1,58}[a-z0-9]"
              defaultValue={z.v.kennung}
            />
          </label>
        </p>
      </Formular>
    </div>
  );
}

function Sortierkopf({
  a,
  p,
  s,
  rechts,
  children,
}: {
  a: AktionSeite;
  p: VereineParameter;
  s: Sortierung;
  rechts?: boolean;
  children: string;
}) {
  const aktiv = p.sortierung === s;
  return (
    <th scope="col" aria-sort={aktiv ? (s === "name" ? "ascending" : "descending") : undefined} className={`${KOPF} ${rechts ? RECHTS : ""}`}>
      <Link
        href={adresse(a, p, { sortierung: s })}
        prefetch={false}
        className={`inline-flex min-h-11 items-center gap-1 no-underline ${aktiv ? "text-schwarz" : "text-grau"}`}
      >
        {children}
        {aktiv && <span aria-hidden="true">{s === "name" ? "↑" : "↓"}</span>}
      </Link>
    </th>
  );
}

const SORTIERUNG_TEXT: Record<Sortierung, string> = {
  name: "Verein",
  teilnahmen: "Teilnahmen",
  sieben_tage: "Letzte 7 Tage",
  letzte: "Letzte Teilnahme",
};

export function VereineDerAktion({ a, p }: { a: AktionSeite; p: VereineParameter }) {
  const alle = vereinsZeilen(a, a.abrechnung !== null && p.sortierung !== "name" ? "name" : p.sortierung, new Date());
  const offen = alle.filter(brauchtAufmerksamkeit);
  const zeilen = p.filter === "aufmerksamkeit" ? offen : alle;
  const zahlen = a.status === "freigeschaltet";
  const voll = a.hoechstzahl_vereine !== null && a.vereine_gezaehlt >= a.hoechstzahl_vereine;
  // Kurzer Entwurf: Vereine erst mit allen Regeln (HTF45).
  const ohneRegeln = fehlendeRegeln(a).length > 0;
  const obergrenze = a.obergrenze_cent == null ? null : euro(a.obergrenze_cent);
  // Nach dem Einfrieren gelten nur die eingefrorenen Zahlen (Regel 12), nie die laufenden Teilnahmen.
  const eingefroren = a.abrechnung !== null;
  const betragVon = (z: VereinsZeile) => (eingefroren ? (z.v.abrechnung?.grundbetrag_cent ?? 0) : z.betragCent);
  const teilnahmenVon = (z: VereinsZeile) => (eingefroren ? (z.v.abrechnung?.gezaehlt ?? 0) : z.v.teilnahmen);
  // Nach dem Einfrieren: Obergrenze aus dem eingefrorenen Grundbetrag; Spalten, die nur laufend Sinn haben, entfallen.
  const zeile = (z: VereinsZeile): VereinsZeile =>
    eingefroren ? { ...z, obergrenzeErreicht: a.obergrenze_cent != null && (z.v.abrechnung?.grundbetrag_cent ?? 0) >= a.obergrenze_cent } : z;
  const laufend = zahlen && !eingefroren;
  return (
    <section aria-labelledby="vereine" className="flex min-w-0 scroll-mt-4 flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex flex-col gap-0.5">
          <h2 id="vereine" className="m-0 text-[16px] leading-snug font-semibold">
            Vereine
          </h2>
          <p className={`m-0 ${META} text-[14px]`}>
            {a.vereine_gezaehlt} von höchstens {a.hoechstzahl_vereine ?? "–"}. Im Entwurf zurückgezogene Vereine zählen nicht mit.
          </p>
        </div>
        {a.zustand !== "beendet" &&
          (ohneRegeln ? (
            <span className="text-[14px] text-grau">Vereine erst mit allen Regeln</span>
          ) : voll ? (
            <span className="text-[14px] text-grau">Höchstzahl erreicht</span>
          ) : (
            !p.hinzufuegen && <Nebenknopf href={adresse(a, p, { hinzufuegen: true })}>Vereine hinzufügen</Nebenknopf>
          ))}
      </div>
      {p.hinzufuegen && !voll && !ohneRegeln && a.zustand !== "beendet" && (
        <div className="rounded-xl bg-creme px-5 py-2">
          <p className="m-0 flex justify-end">
            <Textlink href={adresse(a, p, { hinzufuegen: false })} leise>
              Schließen
            </Textlink>
          </p>
          {a.verfuegbar.length === 0 ? (
            <p className="text-[14px]">Alle bekannten Vereine sind schon in dieser Aktion.</p>
          ) : (
            <Formular aktion={vereineHinzufuegenAktion} knopf="Hinzufügen" texte={HINZUGEFUEGT} art="neben">
              <input type="hidden" name={FELD.aktion} value={a.id} />
              <fieldset>
                <legend>Vereine hinzufügen</legend>
                <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
                  {a.verfuegbar.map((v) => (
                    <label key={v.id}>
                      <input type="checkbox" name={FELD.verein} value={v.id} /> {v.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            </Formular>
          )}
        </div>
      )}
      {a.vereine.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <FilterNavigation
            label="Filter"
            ziele={[
              { href: adresse(a, p, { filter: "aufmerksamkeit" }), text: `Braucht Aufmerksamkeit (${offen.length})`, aktiv: p.filter === "aufmerksamkeit" },
              { href: adresse(a, p, { filter: "alle" }), text: `Alle (${alle.length})`, aktiv: p.filter === "alle" },
            ]}
          />
          <span className="text-[14px] text-grau lg:hidden">Sortiert nach {SORTIERUNG_TEXT[p.sortierung]}</span>
        </div>
      )}
      {a.vereine.length === 0 ? (
        <p className="m-0 text-[14px]">Noch keine Vereine.</p>
      ) : zeilen.length === 0 ? (
        <p className="m-0 text-[14px] text-grau">Kein Verein braucht gerade Aufmerksamkeit.</p>
      ) : (
        <>
          <div className="hidden lg:block">
            <table className={TABELLE}>
              <thead>
                <tr>
                  <Sortierkopf a={a} p={p} s="name">
                    Verein
                  </Sortierkopf>
                  {zahlen && (
                    <>
                      <th scope="col" className={`${KOPF} ${RECHTS}`}>
                        <span className={KOPFTEXT}>
                          <span>
                            {eingefroren ? "Grundbetrag" : "Betrag bis jetzt"}
                            {obergrenze && <span className="block font-normal">von {obergrenze}</span>}
                          </span>
                        </span>
                      </th>
                      {eingefroren ? (
                        <th scope="col" className={`${KOPF} ${RECHTS}`}>
                          <span className={KOPFTEXT}>Gezählt</span>
                        </th>
                      ) : (
                        <>
                          <Sortierkopf a={a} p={p} s="teilnahmen" rechts>
                            Teilnahmen
                          </Sortierkopf>
                          <Sortierkopf a={a} p={p} s="sieben_tage" rechts>
                            Letzte 7 Tage
                          </Sortierkopf>
                          <Sortierkopf a={a} p={p} s="letzte" rechts>
                            Letzte Teilnahme vor Tagen
                          </Sortierkopf>
                        </>
                      )}
                    </>
                  )}
                  <th scope="col" className={KOPF}>
                    <span className={KOPFTEXT}>Hinweise</span>
                  </th>
                  {laufend && (
                    <th scope="col" className={KOPF}>
                      <span className={KOPFTEXT}>Offen auffällig</span>
                    </th>
                  )}
                  <th scope="col" className={`${KOPF} ${RECHTS}`}>
                    <span className={KOPFTEXT}>Handlungen</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {zeilen.map((z) => {
                  const v = z.v;
                  const einladen = !v.zurueckgezogen && v.ansprechperson && !v.eingeladen;
                  const kennungOffen = p.kennung === v.aktion_je_verein_id && a.status === "entwurf";
                  return (
                    <Fragment key={v.aktion_je_verein_id}>
                      <tr>
                        <th scope="row" className={ZEILENKOPF}>
                          <span className="flex flex-col">
                            <span>
                              <NamensLink href={`/betrieb/vereine/${v.verein_id}`}>{v.name}</NamensLink>
                            </span>
                            <span className={`${META} font-normal`}>{v.kennung}</span>
                          </span>
                        </th>
                        {zahlen && (
                          <>
                            <td className={`${ZELLE} ${RECHTS} whitespace-nowrap`}>{euro(betragVon(z))}</td>
                            <td className={`${ZELLE} ${RECHTS}`}>{teilnahmenVon(z)}</td>
                            {!eingefroren && (
                              <>
                                <td className={`${ZELLE} ${RECHTS}`}>{v.teilnahmen_7_tage}</td>
                                <td className={`${ZELLE} ${RECHTS}`}>{z.tageSeitLetzter ?? "–"}</td>
                              </>
                            )}
                          </>
                        )}
                        <td className={ZELLE}>
                          <Hinweise z={zeile(z)} />
                        </td>
                        {laufend && (
                          <td className={ZELLE}>
                            <Pruefen a={a} z={z} />
                          </td>
                        )}
                        <td className={`${ZELLE} ${RECHTS}`}>
                          <span className="inline-flex items-center justify-end gap-1 [&_p]:my-0">
                            {einladen && (
                              <Formular aktion={einladenAktion} knopf="Einladen" texte={EINGELADEN} art="neben" knopfZusatz={v.name}>
                                <input type="hidden" name={FELD.verein} value={v.verein_id} />
                                <input type="hidden" name={FELD.aktionJeVerein} value={v.aktion_je_verein_id} />
                              </Formular>
                            )}
                            <Menuepunkte a={a} z={z} p={p} amHandy={false} />
                          </span>
                        </td>
                      </tr>
                      {kennungOffen && (
                        <tr>
                          <td colSpan={3} className="border-b border-linie pb-3">
                            <KennungAendern z={z} p={p} a={a} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul role="list" className="m-0 list-none p-0 lg:hidden">
            {zeilen.map((z) => {
              const v = z.v;
              return (
                <li key={v.aktion_je_verein_id} className="border-t border-linie py-2 last:border-b">
                  <div className="grid min-h-16 grid-cols-[minmax(0,1fr)_44px] items-center gap-x-2 gap-y-1">
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="font-semibold [overflow-wrap:anywhere]">
                        <NamensLink href={`/betrieb/vereine/${v.verein_id}`}>{v.name}</NamensLink>
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[14px]">
                        {zahlen ? (
                          <span className="tabular-nums">
                            {euro(betragVon(z))}
                            {obergrenze && <span className="text-grau"> von {obergrenze}</span>}
                          </span>
                        ) : (
                          <span className={META}>{v.kennung}</span>
                        )}
                        {laufend && v.auffaellig > 0 && <Chip art="achtung">{`${v.auffaellig} offen auffällig`}</Chip>}
                        <Hinweise z={zeile(z)} />
                      </span>
                    </span>
                    <Menuepunkte a={a} z={z} p={p} amHandy />
                  </div>
                  {p.kennung === v.aktion_je_verein_id && a.status === "entwurf" && <KennungAendern z={z} p={p} a={a} />}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
