import type { ReactNode } from "react";
import { Chip, META, Schluesselzahl, Seitentitel } from "@/app/_bausteine/kennzeichen";
import { Brotkrume, Reiter } from "@/app/_bausteine/navigation";
import { aktuellerSchritt, type Schritt } from "@/lib/betrieb/ablauf";
import type { AktionSeite } from "@/lib/betrieb/aktionen";
import { betriebZustand, datum } from "../../texte";

// Kopf einer Aktion nach Entwurf BV5: Brotkrume, Titel mit Zustand, Kennzahlen, Ablaufzeile und
// Reiter. Gemeinsam für die Übersicht und die Seiten unter den Reitern.

export type ReiterName = "uebersicht" | "einstellungen" | "bericht" | "auszahlung" | "verlosung";

/** Reiter erscheinen nur, wo es den Bereich gibt (BV5, Bauhinweise). */
export function reiterZiele(a: AktionSeite, aktiv: ReiterName) {
  const basis = `/betrieb/aktionen/${a.id}`;
  const frei = a.status === "freigeschaltet";
  return [
    { href: basis, text: "Übersicht", aktiv: aktiv === "uebersicht" },
    { href: `${basis}/einstellungen`, text: "Einstellungen", aktiv: aktiv === "einstellungen" },
    ...(frei ? [{ href: `${basis}/bericht`, text: "Bericht & Sponsor-Link", aktiv: aktiv === "bericht" }] : []),
    ...(a.abrechnung ? [{ href: `${basis}/auszahlung`, text: "Auszahlung", aktiv: aktiv === "auszahlung" }] : []),
    ...(frei && a.verlosung ? [{ href: `${basis}/verlosung`, text: "Verlosung", aktiv: aktiv === "verlosung" }] : []),
  ];
}

function zeitraum(a: AktionSeite): string {
  const b = datum(new Date(a.beginn));
  return `${b.slice(0, 6)}–${datum(new Date(a.ende))}`;
}

/** Kennzahl als Paar aus Beschriftung und Wert; die erste darf die Schlüsselzahl sein. */
export function Kennzahlen({ zahlen }: { zahlen: { name: string; wert: ReactNode; schluessel?: boolean }[] }) {
  return (
    <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap sm:items-end">
      {zahlen.map((z) => (
        <div key={z.name} className={`flex min-w-0 flex-col gap-0.5 ${z.schluessel ? "col-span-2 sm:col-span-1" : ""}`}>
          <dt className="text-[12px] leading-tight text-grau">{z.name}</dt>
          <dd className="m-0 min-w-0 [overflow-wrap:anywhere]">
            {z.schluessel ? <Schluesselzahl>{z.wert}</Schluesselzahl> : <span className="text-[17px] leading-tight font-bold tabular-nums">{z.wert}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Marke({ zustand }: { zustand: Schritt["zustand"] }) {
  if (zustand === "erledigt")
    return (
      <span aria-hidden="true" className="relative z-[1] grid size-6 place-items-center rounded-full bg-schwarz text-creme">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2.5 6.2 5 8.5l4.5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    );
  if (zustand === "jetzt")
    return (
      <span aria-hidden="true" className="relative z-[1] grid size-6 place-items-center rounded-full bg-grund shadow-[inset_0_0_0_2px_var(--color-schwarz)]">
        <span className="size-2.5 rounded-full bg-schwarz" />
      </span>
    );
  return <span aria-hidden="true" className="relative z-[1] block size-6 rounded-full bg-grund shadow-[inset_0_0_0_2px_var(--color-grau)]" />;
}

/** Ablaufzeile: am Laptop fünf Schritte nebeneinander, am Handy ein Balken mit einer Zeile Text. */
export function Ablaufzeile({ schritte }: { schritte: Schritt[] }) {
  const { nummer, erledigt } = aktuellerSchritt(schritte);
  const aktuell = schritte[nummer - 1];
  const danach = schritte[nummer];
  return (
    <section aria-label="Ablauf der Aktion">
      <ol role="list" className="m-0 hidden list-none grid-cols-5 p-0 lg:grid">
        {schritte.map((s, i) => (
          <li
            key={s.name}
            className={`relative flex min-w-0 flex-col gap-1.5 pr-3 ${
              i < schritte.length - 1
                ? `before:absolute before:top-[11px] before:right-1 before:left-7 before:h-0.5 before:content-[''] ${
                    s.zustand === "erledigt" ? "before:bg-schwarz" : "before:bg-grau"
                  }`
                : ""
            }`}
          >
            <Marke zustand={s.zustand} />
            <span className={`text-[14px] leading-tight ${s.zustand === "jetzt" ? "font-bold" : "font-semibold"}`}>
              {s.name}
              <span className="sr-only">: {s.zustand}</span>
            </span>
            {s.unterzeile && <span className={`${META} [overflow-wrap:anywhere]`}>{s.unterzeile}</span>}
          </li>
        ))}
      </ol>
      <div className="flex flex-col gap-2 lg:hidden">
        <ol className="m-0 grid list-none grid-cols-5 gap-1 p-0" aria-hidden="true">
          {schritte.map((s) => (
            <li
              key={s.name}
              className={`h-1.5 rounded-[3px] ${
                s.zustand === "erledigt"
                  ? "bg-schwarz"
                  : s.zustand === "jetzt"
                    ? "bg-schwarz shadow-[0_0_0_2px_var(--color-grund),0_0_0_3.5px_var(--color-schwarz)]"
                    : "bg-linie-stark"
              }`}
            />
          ))}
        </ol>
        <ul className="sr-only">
          {schritte.map((s) => (
            <li key={s.name}>{`${s.name}: ${s.zustand}`}</li>
          ))}
        </ul>
        <p className="m-0 text-[14px] leading-snug">
          <span className="font-semibold">
            {erledigt ? `Schritt ${nummer} von 5 erledigt` : `Schritt ${nummer} von 5: ${aktuell.name}`}
          </span>
          {!erledigt && aktuell.unterzeile && <span className="text-grau"> · {aktuell.unterzeile}</span>}
        </p>
        {danach && (
          <p className={`m-0 ${META}`}>
            Danach: {danach.name}
            {danach.unterzeile && ` · ${danach.unterzeile}`}
          </p>
        )}
      </div>
    </section>
  );
}

export function AktionsKopf({
  a,
  zahlen,
  schritte,
  aktiv,
}: {
  a: AktionSeite;
  zahlen: { name: string; wert: ReactNode; schluessel?: boolean }[];
  schritte?: Schritt[];
  aktiv: ReiterName;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Brotkrume
        ziele={[
          { href: "/betrieb/aktionen", text: "Aktionen" },
          { href: `/betrieb/aktionen/${a.id}`, text: a.titel },
        ]}
      />
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Seitentitel>{a.titel}</Seitentitel>
          <Chip>{betriebZustand(a.zustand, new Date(a.beginn), a.abrechnung !== null)}</Chip>
        </div>
        <p className={`m-0 text-[14px] text-grau [overflow-wrap:anywhere]`}>
          {[a.sponsor, a.region, zeitraum(a)].filter(Boolean).join(" · ")}
        </p>
      </div>
      {zahlen.length > 0 && <Kennzahlen zahlen={zahlen} />}
      {schritte && <Ablaufzeile schritte={schritte} />}
      <Reiter label="Bereiche der Aktion" ziele={reiterZiele(a, aktiv)} />
    </div>
  );
}

export type PruefZeile = { text: ReactNode; stand?: "erledigt" | "fehlt"; handlung?: ReactNode };

/** Prüfliste mit Präfix für Bildschirmleser: „Erledigt:“ (✓), „Fehlt:“ (!), neutrale Zeilen ohne. */
export function Pruefliste({ titel, zeilen }: { titel: string; zeilen: PruefZeile[] }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="m-0 text-[13px] leading-snug font-semibold text-grau">{titel}</h3>
      <ul role="list" className="m-0 list-none p-0">
        {zeilen.map((z, i) => (
          <li key={i} className="grid grid-cols-[22px_minmax(0,1fr)] items-center gap-x-2.5 py-[7px]">
            {z.stand === "erledigt" ? (
              <span aria-hidden="true" className="grid size-[22px] place-items-center rounded-full bg-schwarz text-[12px] font-extrabold text-creme">
                ✓
              </span>
            ) : z.stand === "fehlt" ? (
              <span aria-hidden="true" className="grid size-[22px] place-items-center rounded-full bg-orange text-[13px] font-extrabold text-schwarz">
                !
              </span>
            ) : (
              <span aria-hidden="true" className="block size-[22px] rounded-full shadow-[inset_0_0_0_2px_var(--color-grau)]" />
            )}
            <span className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="text-[14px]">
                {z.stand === "erledigt" && <span className="sr-only">Erledigt: </span>}
                {z.stand === "fehlt" && <span className="sr-only">Fehlt: </span>}
                {z.text}
              </span>
              {z.handlung}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
