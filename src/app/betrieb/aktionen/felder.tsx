import { KAMPAGNENTYP_NAMEN } from "@/kampagnentypen";
import type { AktionSeite, Auswahl, Textversion } from "@/lib/betrieb/aktionen";
import { berlinAnzeige, centAlsEingabe } from "@/lib/betrieb/eingaben";
import { KAMPAGNENTYP_TEXT } from "./texte";

// Felder einer Aktion (Plan 4a, Abschnitt 4). Kein Feld hat einen Standardwert oder eine
// Vorauswahl: Beim Anlegen ist alles leer, beim Ändern steht der gespeicherte Wert. Einzige
// Ausnahme: Wählt der Betreiber ausdrücklich eine frühere Aktion als Vorlage, stehen deren Regeln
// vorausgefüllt (docs/plan-pilot.md, Entscheidung 2). Pflicht sind nur die Felder des Einstiegs
// (mit * gekennzeichnet); Felder, die nur mit „ja“ gelten, erscheinen erst dann.

/** Sichtbare Kennzeichnung eines Pflichtfelds; für Bildschirmleser genügt `required`. */
const Stern = () => (
  <span aria-hidden="true" className="text-grau">
    {" "}*
  </span>
);

/** Das „i“ hinter einem Feldnamen. Antippen klappt die Erklärung auf (details/summary, ohne JavaScript). */
function InfoKnopf({ feld }: { feld: string }) {
  return (
    <details className="[&[open]_span]:border-schwarz [&[open]_span]:bg-schwarz [&[open]_span]:text-weiss">
      <summary
        aria-label={`Erklärung zu ${feld}`}
        className="flex size-6 cursor-pointer list-none items-center justify-center rounded-full [&::-webkit-details-marker]:hidden"
      >
        <span
          aria-hidden="true"
          className="flex size-[18px] items-center justify-center rounded-full border-[1.5px] border-grau text-[11px] leading-none font-bold text-grau"
        >
          i
        </span>
      </summary>
    </details>
  );
}

/** Die Erklärung selbst, zwischen Feldname und Feld; sichtbar, solange das „i“ offen ist. */
function InfoText({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} data-info="" className="m-0! mb-1! hidden border-l-2 border-schwarz py-0.5 pl-2.5 text-[13px] leading-snug font-normal">
      {children}
    </p>
  );
}

// Zeigt den InfoText, sobald das „i“ im selben Feld offen ist.
const MIT_INFO = "[&:has(details[open])_[data-info]]:block";

/**
 * Ein Feld mit Namen. Ohne Erklärung umschließt das label das Eingabefeld wie bisher. Mit
 * Erklärung stehen Name und „i“ in einer Zeile, die Erklärung darunter und dann das Feld; das Feld
 * ist über `aria-describedby` immer mit der Erklärung verbunden, auch wenn sie zugeklappt ist.
 */
function Feld({
  id,
  text,
  info,
  pflicht = false,
  children,
}: {
  id: string;
  text: string;
  info?: React.ReactNode;
  pflicht?: boolean;
  children: React.ReactNode;
}) {
  if (!info)
    return (
      <div>
        <label>
          <span>
            {text}
            {pflicht && <Stern />}
          </span>{" "}
          {children}
        </label>
      </div>
    );
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${MIT_INFO}`}>
      <div className="flex items-center gap-0.5">
        <label htmlFor={id}>
          {text}
          {pflicht && <Stern />}
        </label>
        <InfoKnopf feld={text} />
      </div>
      <InfoText id={`${id}-info`}>{info}</InfoText>
      {children}
    </div>
  );
}

const feldId = (name: string) => `feld-${name}`;
const beschrieben = (name: string, info: React.ReactNode, weitere?: string) =>
  [info ? `${feldId(name)}-info` : null, weitere].filter(Boolean).join(" ") || undefined;

/** Gruppe aus Optionsfeldern (ja/nein, Pflicht/Kür), Name als legend, „i“ dahinter. */
function Auswahlgruppe({
  name,
  text,
  info,
  optionen,
  wert,
}: {
  name: string;
  text: string;
  info?: React.ReactNode;
  optionen: { wert: string; text: string }[];
  wert?: string | null;
}) {
  return (
    <fieldset className={info ? MIT_INFO : undefined}>
      <legend className={info ? "float-left leading-6" : undefined}>{text}</legend>
      {info && (
        <div className="float-left ml-0.5">
          <InfoKnopf feld={text} />
        </div>
      )}
      {info && (
        <div className="clear-left pt-1 [&>p]:mb-0!">
          <InfoText id={`${feldId(name)}-info`}>{info}</InfoText>
        </div>
      )}
      <div className="clear-left" aria-describedby={beschrieben(name, info)}>
        {optionen.map((o) => (
          <label key={o.wert}>
            <input type="radio" name={name} value={o.wert} defaultChecked={wert === o.wert} /> {o.text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function JaNein({ name, wert, text, info }: { name: string; wert?: boolean | null; text: string; info?: React.ReactNode }) {
  return (
    <Auswahlgruppe
      name={name}
      text={text}
      info={info}
      optionen={[
        { wert: "ja", text: "ja" },
        { wert: "nein", text: "nein" },
      ]}
      wert={wert == null ? undefined : wert ? "ja" : "nein"}
    />
  );
}

function Zahl({ name, text, wert, min, max, info }: { name: string; text: string; wert?: number | null; min: number; max?: number; info?: React.ReactNode }) {
  return (
    <Feld id={feldId(name)} text={text} info={info}>
      <input
        id={info ? feldId(name) : undefined}
        aria-describedby={beschrieben(name, info)}
        type="number"
        name={name}
        min={min}
        max={max}
        step={1}
        defaultValue={wert ?? undefined}
      />
    </Feld>
  );
}

function Text({ name, text, wert, max, pflicht = true }: { name: string; text: string; wert?: string | null; max: number; pflicht?: boolean }) {
  return (
    <Feld id={feldId(name)} text={text} pflicht={pflicht}>
      <input type="text" name={name} required={pflicht} maxLength={max} defaultValue={wert ?? undefined} />
    </Feld>
  );
}

/** Zahl, die nur in einem Fall Pflicht ist; leer bleibt leer. */
function Optional({ name, text, wert, min, max, info }: { name: string; text: string; wert?: number | null; min: number; max?: number; info?: React.ReactNode }) {
  return (
    <Feld id={feldId(name)} text={text} info={info}>
      <input
        id={info ? feldId(name) : undefined}
        aria-describedby={beschrieben(name, info)}
        type="number"
        name={name}
        min={min}
        max={max}
        step={1}
        defaultValue={wert ?? undefined}
      />
    </Feld>
  );
}

function Zeit({ name, text, wert }: { name: string; text: string; wert?: string }) {
  return (
    <Feld id={feldId(name)} text={text} pflicht>
      <input type="datetime-local" name={name} required defaultValue={wert && berlinAnzeige(new Date(wert))} />
    </Feld>
  );
}

function Euro({ name, text, wert, info }: { name: string; text: string; wert?: number | null; info?: React.ReactNode }) {
  return (
    <div>
      <Feld id={feldId(name)} text={text} info={info} pflicht>
        <input
          id={info ? feldId(name) : undefined}
          type="text"
          name={name}
          required
          inputMode="decimal"
          aria-describedby={beschrieben(name, info, `${name}-hinweis`)}
          pattern="\d{1,8}(,\d{1,2})?"
          defaultValue={wert == null ? undefined : centAlsEingabe(wert)}
        />
      </Feld>
      <span id={`${name}-hinweis`} className="text-[13px] text-grau">
        Euro, etwa 3 oder 3,50
      </span>
    </div>
  );
}

/** Abschnitt des Formulars mit Überschrift; Felder im Raster, ab sm zweispaltig. */
function Abschnitt({ titel, hinweis, zusatz = "", children }: { titel: string; hinweis?: string; zusatz?: string; children: React.ReactNode }) {
  return (
    <fieldset className={`m-0! flex min-w-0 flex-col gap-2 border-0! border-t! border-linie-stark! p-0! pt-5! ${zusatz}`}>
      <legend className="float-left mb-1! w-full p-0 text-[16px]! leading-snug font-semibold">{titel}</legend>
      {hinweis && <p className="clear-left m-0! text-[13px] text-grau">{hinweis}</p>}
      <div className="clear-left grid gap-x-4 sm:grid-cols-2 [&>div]:my-1.5 [&>fieldset]:my-1.5! [&>p]:my-1.5! [&_label:not(:has(input[type=radio]))]:mr-0! [&>div>label]:flex [&>div>label]:flex-col [&>div>label]:gap-1 [&>div>div>label]:flex [&>div>div>label]:flex-col [&>div>div>label]:gap-1">
        {children}
      </div>
    </fieldset>
  );
}

function Textwahl({
  name,
  text,
  versionen,
  wert,
}: {
  name: string;
  text: string;
  versionen: Textversion[];
  wert?: string | null;
}) {
  // Ohne gespeicherten Wert steht die Auswahl leer. Steht eine ältere Version (etwa aus einer
  // Vorlage), weist ein Satz auf die neueste hin; gewählt wird nie von selbst (Regel 6).
  const gewaehlt = versionen.find((t) => t.id === wert);
  const hoechste = Math.max(0, ...versionen.map((t) => t.version));
  const neuer = gewaehlt && gewaehlt.version < hoechste ? hoechste : null;
  return (
    <p>
      <label>
        {text}{" "}
        <select name={name} defaultValue={wert ?? ""}>
          <option value="">Bitte wählen</option>
          {versionen.map((t) => (
            <option key={t.id} value={t.id}>
              Version {t.version}
            </option>
          ))}
        </select>
      </label>
      {neuer && (
        <span className="block text-[13px] text-grau">Neuere Version {neuer} vorhanden. Bitte prüfen, welche gelten soll.</span>
      )}
    </p>
  );
}

/**
 * Regeln, die eine gewählte Vorlage vorbelegt (docs/plan-pilot.md, Entscheidung 2): Fristen,
 * Einwilligung, Texte, Altersabfrage und Verlosung. Nie Grunddaten, Geld, Höchstzahl oder den Preis
 * der Verlosung: Die gehören zum Angebot dieser Aktion und werden jedes Mal neu eingetragen.
 */
export function regelnAusVorlage(v: AktionSeite): Partial<AktionSeite> {
  return {
    nachfrist_stunden: v.nachfrist_stunden,
    pruef_frist_tage: v.pruef_frist_tage,
    frist_freigabe_name_tage: v.frist_freigabe_name_tage,
    werbe_einwilligung: v.werbe_einwilligung,
    text_werbung_id: v.text_werbung_id,
    text_datenschutz_id: v.text_datenschutz_id,
    altersabfrage: v.altersabfrage,
    mindestalter: v.mindestalter,
    frist_unbestaetigt_tage: v.frist_unbestaetigt_tage,
    loeschfrist_ohne_werbung_tage: v.loeschfrist_ohne_werbung_tage,
    verlosung: v.verlosung,
    verlosung_an_werbung_gekoppelt: v.verlosung_an_werbung_gekoppelt,
    text_verlosung_id: v.text_verlosung_id,
    verlosung_gewinner: v.verlosung_gewinner,
    verlosung_antwort_tage: v.verlosung_antwort_tage,
    frist_gewinner_tage: v.frist_gewinner_tage,
  };
}

const VERLOSUNG_JA = "[&:has(input[name=verlosung][value=ja]:checked)_[data-nur-verlosung]]:grid";
const ALTER_JA = "[&:has(input[name=altersabfrage][value=ja]:checked)_[data-nur-alter]]:block";
// Felder, die nur mit „ja“ gelten, stehen in einer eigenen Rasterzeile über beide Spalten.
const NUR_MIT_JA =
  "col-span-full hidden gap-x-4 sm:grid-cols-subgrid [&>div]:my-1.5 [&>fieldset]:my-1.5! [&>p]:my-1.5! [&>div>label]:flex [&>div>label]:flex-col [&>div>label]:gap-1";

/**
 * Felder einer Aktion. `teil="einstieg"`: nur, was ein kurzer Entwurf braucht (Sponsor, Angebot,
 * Vergütung, Zeitraum). `teil="alle"`: dazu alle Regeln; die sind im Entwurf nicht Pflicht und
 * werden vor Freigabe und Vereinen verlangt (docs/plan-pilot.md, Entscheidung 1). Felder, die nur mit
 * Verlosung oder Altersabfrage gelten, erscheinen erst bei „ja“ (CSS, ohne JavaScript).
 */
export function AktionFelder({
  auswahl,
  a,
  vorlage,
  teil = "alle",
}: {
  auswahl: Auswahl;
  a?: AktionSeite;
  vorlage?: AktionSeite;
  teil?: "einstieg" | "alle";
}) {
  // Beim Ändern die gespeicherten Werte; eine ausdrücklich gewählte Vorlage setzt nur Regeln.
  const w: Partial<AktionSeite> = { ...(a ?? {}), ...(vorlage ? regelnAusVorlage(vorlage) : {}) };
  return (
    <div className="flex flex-col gap-6">
      <p className="m-0! text-[13px] text-grau">* Pflichtfeld</p>
      <Abschnitt titel="Sponsor und Angebot">
        <p>
          <label>
            <span>
              Sponsor
              <Stern />
            </span>{" "}
            <select name="sponsor" required defaultValue={w.sponsor_id ?? ""}>
              <option value="" disabled>
                Bitte wählen
              </option>
              {auswahl.sponsoren.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </p>
        <p>
          <label>
            <span>
              Kampagnentyp
              <Stern />
            </span>{" "}
            <select name="kampagnentyp" required defaultValue={w.kampagnentyp ?? ""} disabled={!!a}>
              <option value="" disabled>
                Bitte wählen
              </option>
              {KAMPAGNENTYP_NAMEN.map((n) => (
                <option key={n} value={n}>
                  {KAMPAGNENTYP_TEXT[n]}
                </option>
              ))}
            </select>
          </label>
          {/* Der Kampagnentyp bleibt beim Speichern. Ein gesperrtes Feld wird nicht mitgeschickt. */}
          {a && <input type="hidden" name="kampagnentyp" value={a.kampagnentyp} />}
        </p>
        <Text name="titel" text="Titel" wert={w.titel} max={200} />
        {teil === "alle" && <Text name="region" text="Region" wert={w.region} max={100} pflicht={false} />}
      </Abschnitt>

      <Abschnitt titel="Vergütung">
        <Euro
          name="betrag"
          text="Betrag je bestätigter Teilnahme"
          wert={w.betrag_cent}
          info="Das bekommt der Verein für jede bestätigte Teilnahme."
        />
        <Euro
          name="obergrenze"
          text="Obergrenze je Verein"
          wert={w.obergrenze_cent}
          info="Mehr gibt es pro Verein nicht. Fans können trotzdem weiter mitmachen."
        />
        {teil === "alle" && (
          <Zahl
            name="hoechstzahl"
            text="Höchstzahl der Vereine"
            wert={w.hoechstzahl_vereine}
            min={1}
            max={1000}
            info="So viele Vereine dürfen höchstens mitmachen. Mal Obergrenze ergibt das die Höchstkosten für den Sponsor."
          />
        )}
      </Abschnitt>

      <Abschnitt titel={teil === "alle" ? "Zeitraum und Fristen" : "Zeitraum"} hinweis="Zeiten in Ortszeit Berlin.">
        <Zeit name="beginn" text="Beginn" wert={w.beginn} />
        <Zeit name="ende" text="Ende" wert={w.ende} />
        {teil === "alle" && (
          <>
            <Zahl
              name="nachfrist"
              text="Nachfrist für Bestätigungen in Stunden"
              wert={w.nachfrist_stunden}
              min={0}
              info="So lange zählt eine Bestätigung noch, wenn die Aktion vorbei ist."
            />
            <Zahl
              name="pruefFrist"
              text="Prüffrist nach dem Ende in Tagen"
              wert={w.pruef_frist_tage}
              min={1}
              info="So lange kannst du nach dem Ende verdächtige Teilnahmen streichen. Danach wird abgerechnet."
            />
            <Zahl
              name="fristFreigabeName"
              text="Frist für den Namen in der Freigabe in Tagen"
              wert={w.frist_freigabe_name_tage}
              min={0}
              info="So lange nach dem Ende behalten wir den Namen der Person, die beim Sponsor freigegeben hat."
            />
          </>
        )}
      </Abschnitt>

      {teil === "alle" && (
        <>
          <Abschnitt titel="Einwilligung und Datenschutz" zusatz={ALTER_JA}>
            <Auswahlgruppe
              name="werbeEinwilligung"
              text="Werbe-Einwilligung"
              info="Pflicht: Nur wer Werbung zustimmt, kann mitmachen. Kür: Zustimmen ist freiwillig."
              optionen={[
                { wert: "pflicht", text: "Pflicht" },
                { wert: "kuer", text: "Kür" },
              ]}
              wert={w.werbe_einwilligung}
            />
            <Textwahl name="textWerbung" text="Text der Werbe-Einwilligung" versionen={auswahl.texte.werbung} wert={w.text_werbung_id} />
            <Textwahl name="textDatenschutz" text="Datenschutzhinweis" versionen={auswahl.texte.datenschutz} wert={w.text_datenschutz_id} />
            <JaNein
              name="altersabfrage"
              text="Altersabfrage"
              wert={w.altersabfrage}
              info="Fans bestätigen, dass sie alt genug sind."
            />
            <p data-nur-alter="" className="hidden">
              <label>
                Mindestalter{" "}
                <input type="number" name="mindestalter" min={1} max={99} step={1} defaultValue={w.mindestalter ?? undefined} />
              </label>
            </p>
            <Zahl
              name="fristUnbestaetigt"
              text="Löschfrist unbestätigter Anmeldungen in Tagen"
              wert={w.frist_unbestaetigt_tage}
              min={1}
              info="So lange warten wir auf die Bestätigung per Mail. Danach wird die Anmeldung gelöscht, spätestens am Ende der Nachfrist."
            />
            <Zahl
              name="loeschfristOhneWerbung"
              text="Löschfrist ohne Werbe-Einwilligung in Tagen"
              wert={w.loeschfrist_ohne_werbung_tage}
              min={0}
              info="So lange nach dem Ende behalten wir Name und Mail von Fans ohne Werbe-Zustimmung. Mindestens so lang wie die Prüffrist, mit Verlosung 14 Tage mehr. Gewinner bleiben bis zum Ende der Nachrückfrist."
            />
          </Abschnitt>

          <Abschnitt titel="Verlosung" zusatz={VERLOSUNG_JA}>
            <JaNein name="verlosung" text="Verlosung unter den Teilnehmern" wert={w.verlosung} />
            <div data-nur-verlosung="" className={NUR_MIT_JA}>
              <JaNein
                name="gekoppelt"
                text="Verlosung an die Werbe-Einwilligung gekoppelt"
                wert={w.verlosung_an_werbung_gekoppelt}
                info="Ja: Nur wer Werbung zustimmt, kommt in den Lostopf. Bis der Anwalt das geklärt hat: nein."
              />
              <Textwahl
                name="textVerlosung"
                text="Text der Verlosung"
                versionen={auswahl.texte.verlosung}
                wert={w.text_verlosung_id}
              />
              <p>
                <label>
                  Preis der Verlosung, ohne Namen von Personen{" "}
                  <input type="text" name="verlosungPreis" maxLength={200} defaultValue={w.verlosung_preis ?? undefined} />
                </label>
              </p>
              <Optional name="verlosungGewinner" text="Zahl der Gewinner" wert={w.verlosung_gewinner} min={1} max={10} />
              <Optional
                name="verlosungAntwortTage"
                text="Antwortfrist der Gewinner in Tagen"
                wert={w.verlosung_antwort_tage}
                min={1}
                info="So lange hat ein Gewinner Zeit, sich zu melden. Danach kann jemand nachrücken."
              />
              <Optional
                name="fristGewinnerTage"
                text="Nachrückfrist in Tagen"
                wert={w.frist_gewinner_tage}
                min={1}
                info="So lange nach der Ziehung kann jemand nachrücken. Bis dahin löschen wir die Gewinner nicht."
              />
            </div>
          </Abschnitt>
        </>
      )}
    </div>
  );
}
