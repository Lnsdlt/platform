import { KAMPAGNENTYP_NAMEN } from "@/kampagnentypen";
import type { AktionSeite, Auswahl, Textversion } from "@/lib/betrieb/aktionen";
import { berlinAnzeige, centAlsEingabe } from "@/lib/betrieb/eingaben";
import { KAMPAGNENTYP_TEXT } from "./texte";

// Felder einer Aktion (Plan 4a, Abschnitt 4). Kein Feld hat einen Standardwert oder eine
// Vorauswahl: Beim Anlegen ist alles leer, beim Ändern steht der gespeicherte Wert. Gegliedert in
// Abschnitte, damit das lange Formular lesbar bleibt; alle Felder bleiben sichtbar, weil auch ohne
// Verlosung die Kopplung ausdrücklich mit „nein“ gesetzt wird.

/**
 * Erklärung zu einem Feld: ein „?“ rechts über dem Feld, Antippen oder Klicken klappt den Text
 * unter dem Feld auf. Kein Hover, weil es das auf dem Handy nicht gibt; ohne JavaScript bedienbar.
 */
function Info({ feld, children }: { feld: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary
        aria-label={`Erklärung: ${feld}`}
        className="absolute -top-1 right-0 flex size-7 cursor-pointer list-none items-center justify-center rounded-full text-[13px] font-semibold text-grau shadow-[inset_0_0_0_1.5px_var(--color-grau)] group-open:bg-schwarz group-open:text-weiss group-open:shadow-none [&::-webkit-details-marker]:hidden"
      >
        ?
      </summary>
      <p className="m-0! mt-1.5! rounded-lg bg-creme px-3 py-2 text-[13px] leading-snug">{children}</p>
    </details>
  );
}

/** Abschnitt des Formulars mit Überschrift; Felder im Raster, ab sm zweispaltig. */
function Abschnitt({ titel, hinweis, children }: { titel: string; hinweis?: string; children: React.ReactNode }) {
  return (
    <fieldset className="m-0! flex min-w-0 flex-col gap-2 border-0! border-t! border-linie-stark! p-0! pt-5!">
      <legend className="mb-1! p-0 text-[16px]! leading-snug font-semibold">{titel}</legend>
      {hinweis && <p className="m-0! text-[13px] text-grau">{hinweis}</p>}
      <div className="grid gap-x-4 sm:grid-cols-2 [&>div]:my-1.5 [&>fieldset]:my-1.5! [&>p]:my-1.5! [&>p>label]:mr-0! [&>div>label]:mr-0! [&>div>label]:flex [&>div>label]:flex-col [&>div>label]:gap-1">{children}</div>
    </fieldset>
  );
}

function JaNein({ name, wert, text, info }: { name: string; wert?: boolean; text: string; info?: React.ReactNode }) {
  return (
    <fieldset className={info ? "relative" : undefined}>
      <legend className={info ? "float-left w-full pr-9" : undefined}>{text}</legend>
      <label>
        <input type="radio" name={name} value="ja" required defaultChecked={wert === true} /> ja
      </label>{" "}
      <label>
        <input type="radio" name={name} value="nein" required defaultChecked={wert === false} /> nein
      </label>
      {info && <Info feld={text}>{info}</Info>}
    </fieldset>
  );
}

function Zahl({ name, text, wert, min, max, info }: { name: string; text: string; wert?: number; min: number; max?: number; info?: React.ReactNode }) {
  return (
    <div className={info ? "relative" : undefined}>
      <label>
        {info ? <span className="pr-9">{text}</span> : text} <input type="number" name={name} required min={min} max={max} step={1} defaultValue={wert} />
      </label>
      {info && <Info feld={text}>{info}</Info>}
    </div>
  );
}

function Text({ name, text, wert, max, info }: { name: string; text: string; wert?: string; max: number; info?: React.ReactNode }) {
  return (
    <div className={info ? "relative" : undefined}>
      <label>
        {info ? <span className="pr-9">{text}</span> : text} <input type="text" name={name} required maxLength={max} defaultValue={wert} />
      </label>
      {info && <Info feld={text}>{info}</Info>}
    </div>
  );
}

/** Zahl, die nur in einem Fall Pflicht ist; leer bleibt leer. */
function Optional({ name, text, wert, min, max, info }: { name: string; text: string; wert?: number | null; min: number; max?: number; info?: React.ReactNode }) {
  return (
    <div className={info ? "relative" : undefined}>
      <label>
        {info ? <span className="pr-9">{text}</span> : text} <input type="number" name={name} min={min} max={max} step={1} defaultValue={wert ?? undefined} />
      </label>
      {info && <Info feld={text}>{info}</Info>}
    </div>
  );
}

function Zeit({ name, text, wert, info }: { name: string; text: string; wert?: string; info?: React.ReactNode }) {
  return (
    <div className={info ? "relative" : undefined}>
      <label>
        {info ? <span className="pr-9">{text}</span> : text} <input type="datetime-local" name={name} required defaultValue={wert && berlinAnzeige(new Date(wert))} />
      </label>
      {info && <Info feld={text}>{info}</Info>}
    </div>
  );
}

function Euro({ name, text, wert, info }: { name: string; text: string; wert?: number | null; info?: React.ReactNode }) {
  return (
    <div className={info ? "relative" : undefined}>
      <label>
        {info ? <span className="pr-9">{text}</span> : text}{" "}
        <input
          type="text"
          name={name}
          required
          inputMode="decimal"
          aria-describedby={`${name}-hinweis`}
          pattern="\d{1,8}(,\d{1,2})?"
          defaultValue={wert == null ? undefined : centAlsEingabe(wert)}
        />
      </label>
      <span id={`${name}-hinweis`} className="text-[13px] text-grau">Euro, etwa 3 oder 3,50</span>
      {info && <Info feld={text}>{info}</Info>}
    </div>
  );
}

function Textwahl({
  name,
  text,
  versionen,
  wert,
  ohne,
}: {
  name: string;
  text: string;
  versionen: Textversion[];
  wert?: string | null;
  ohne?: string;
}) {
  // Ohne gespeicherten Wert steht die Auswahl leer. Nur der Verlosungstext darf leer bleiben.
  return (
    <p>
      <label>
        {text}{" "}
        <select name={name} required={!ohne} defaultValue={wert ?? ""}>
          <option value="" disabled={!ohne}>
            {ohne ?? "Bitte wählen"}
          </option>
          {versionen.map((t) => (
            <option key={t.id} value={t.id}>
              Version {t.version}
            </option>
          ))}
        </select>
      </label>
    </p>
  );
}

export function AktionFelder({ auswahl, a }: { auswahl: Auswahl; a?: AktionSeite }) {
  return (
    <div className="flex flex-col gap-6">
      <Abschnitt titel="Grunddaten">
        <p>
          <label>
            Sponsor{" "}
            <select name="sponsor" required defaultValue={a?.sponsor_id ?? ""}>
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
            Kampagnentyp{" "}
            <select name="kampagnentyp" required defaultValue={a?.kampagnentyp ?? ""} disabled={!!a}>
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
        <Text name="titel" text="Titel" wert={a?.titel} max={200} />
        <Text name="region" text="Region" wert={a?.region} max={100} />
      </Abschnitt>

      <Abschnitt titel="Geld und Vereine">
        <Euro
          name="betrag"
          text="Betrag je bestätigter Teilnahme"
          wert={a?.betrag_cent}
          info="Fester Betrag, den der Verein für jede bestätigte Teilnahme im Zeitraum bekommt."
        />
        <Euro
          name="obergrenze"
          text="Obergrenze je Verein"
          wert={a?.obergrenze_cent}
          info="Mehr als diesen Grundbetrag bekommt ein Verein in dieser Aktion nicht. Ist sie erreicht, können Fans weiter mitmachen, der Zähler bleibt stehen."
        />
        <Zahl
          name="hoechstzahl"
          text="Höchstzahl der Vereine"
          wert={a?.hoechstzahl_vereine}
          min={1}
          max={1000}
          info="So viele Vereine können höchstens mitmachen. Mal die Obergrenze ergibt das die Höchstkosten, die der Sponsor freigibt."
        />
      </Abschnitt>

      <Abschnitt titel="Zeitraum und Fristen" hinweis="Zeiten in Ortszeit Berlin.">
        <Zeit name="beginn" text="Beginn" wert={a?.beginn} />
        <Zeit name="ende" text="Ende" wert={a?.ende} />
        <Zahl
          name="nachfrist"
          text="Nachfrist für Bestätigungen in Stunden"
          wert={a?.nachfrist_stunden}
          min={0}
          info="Wer sich vor dem Ende anmeldet, kann die Bestätigungs-Mail noch so viele Stunden danach anklicken. Die Teilnahme zählt dann noch."
        />
        <Zahl
          name="pruefFrist"
          text="Prüffrist nach dem Ende in Tagen"
          wert={a?.pruef_frist_tage}
          min={1}
          info="Zeit nach dem Ende, um auffällige Teilnahmen zu prüfen und zu streichen. Spätestens dann wird die Abrechnung eingefroren. Danach werden die Prüfmerkmale gelöscht."
        />
        <Zahl
          name="fristFreigabeName"
          text="Frist für den Namen in der Freigabe in Tagen"
          wert={a?.frist_freigabe_name_tage}
          min={0}
          info="So viele Tage nach dem Ende der Aktion wird der Name gelöscht, den die Person beim Sponsor bei der Freigabe eintippt. Die Freigabe selbst bleibt bestehen."
        />
      </Abschnitt>

      <Abschnitt titel="Einwilligung und Datenschutz">
        <fieldset className="relative">
          <legend className="float-left w-full pr-9">Werbe-Einwilligung</legend>
          <label>
            <input type="radio" name="werbeEinwilligung" value="pflicht" required defaultChecked={a?.werbe_einwilligung === "pflicht"} />{" "}
            Pflicht
          </label>{" "}
          <label>
            <input type="radio" name="werbeEinwilligung" value="kuer" required defaultChecked={a?.werbe_einwilligung === "kuer"} />{" "}
            Kür
          </label>
          <Info feld="Werbe-Einwilligung">
            Pflicht: Mitmachen geht nur mit Einwilligung in Werbung. Kür: Fans können auch ohne sie mitmachen.
          </Info>
        </fieldset>
        <Textwahl name="textWerbung" text="Text der Werbe-Einwilligung" versionen={auswahl.texte.werbung} wert={a?.text_werbung_id} />
        <Textwahl name="textDatenschutz" text="Datenschutzhinweis" versionen={auswahl.texte.datenschutz} wert={a?.text_datenschutz_id} />
        <JaNein
          name="altersabfrage"
          text="Altersabfrage"
          wert={a?.altersabfrage}
          info="Mit ja bestätigen Fans, dass sie das Mindestalter erreicht haben. Das Mindestalter steht im Feld daneben."
        />
        <p>
          <label>
            Mindestalter, nur mit Altersabfrage{" "}
            <input type="number" name="mindestalter" min={1} max={99} step={1} defaultValue={a?.mindestalter ?? undefined} />
          </label>
        </p>
        <Zahl
          name="fristUnbestaetigt"
          text="Löschfrist unbestätigter Anmeldungen in Tagen"
          wert={a?.frist_unbestaetigt_tage}
          min={1}
          info="Anmeldungen ohne Bestätigung per Mail werden so viele Tage nach der Anmeldung gelöscht, spätestens zum Ende der Nachfrist."
        />
        <Zahl
          name="loeschfristOhneWerbung"
          text="Löschfrist ohne Werbe-Einwilligung in Tagen"
          wert={a?.loeschfrist_ohne_werbung_tage}
          min={0}
          info="Name und Adresse von Fans ohne Werbe-Einwilligung werden so viele Tage nach dem Ende gelöscht. Mindestens so lang wie die Prüffrist, mit Verlosung mindestens Prüffrist plus 14 Tage. Fans mit offenen Losen bleiben bis zum Ende der Frist für gezogene Lose."
        />
      </Abschnitt>

      <Abschnitt titel="Verlosung" hinweis="Ohne Verlosung: Kopplung „nein“, die übrigen Felder leer lassen.">
        <JaNein name="verlosung" text="Verlosung unter den Teilnehmern" wert={a?.verlosung} />
        <JaNein
          name="gekoppelt"
          text="Verlosung an die Werbe-Einwilligung gekoppelt"
          wert={a?.verlosung_an_werbung_gekoppelt}
          info="Ja: Nur wer der Werbung zustimmt, nimmt an der Verlosung teil. Nein: Alle, die mitmachen, sind dabei. Ohne Verlosung immer nein. Bei echten Aktionen bis zur Klärung durch den Anwalt: nein."
        />
        <Textwahl
          name="textVerlosung"
          text="Text der Verlosung"
          versionen={auswahl.texte.verlosung}
          wert={a?.text_verlosung_id}
          ohne="Keiner, nur ohne Verlosung"
        />
        <p>
          <label>
            Preis der Verlosung, ohne Namen von Personen{" "}
            <input type="text" name="verlosungPreis" maxLength={200} defaultValue={a?.verlosung_preis ?? undefined} />
          </label>
        </p>
        <Optional name="verlosungGewinner" text="Zahl der Gewinner" wert={a?.verlosung_gewinner} min={1} max={10} />
        <Optional
          name="verlosungAntwortTage"
          text="Antwortfrist der Gewinner in Tagen"
          wert={a?.verlosung_antwort_tage}
          min={1}
          info="So lange hat ein Gewinner Zeit, auf die Gewinner-Mail zu antworten. Danach kann das Los verfallen und es rückt jemand nach."
        />
        <Optional
          name="fristGewinnerTage"
          text="Löschfrist für gezogene Lose in Tagen, ab der Ziehung"
          wert={a?.frist_gewinner_tage}
          min={1}
          info="So lange nach der Ziehung rückt noch jemand nach, und gezogene Fans bleiben von der Löschfrist ohne Werbe-Einwilligung ausgenommen. Danach gelten wieder die normalen Fristen."
        />
      </Abschnitt>
    </div>
  );
}
