import { KAMPAGNENTYP_NAMEN } from "@/kampagnentypen";
import type { AktionSeite, Auswahl, Textversion } from "@/lib/betrieb/aktionen";
import { berlinAnzeige, centAlsEingabe } from "@/lib/betrieb/eingaben";
import { KAMPAGNENTYP_TEXT } from "./texte";

// Felder einer Aktion (Plan 4a, Abschnitt 4). Kein Feld hat einen Standardwert oder eine
// Vorauswahl: Beim Anlegen ist alles leer, beim Ändern steht der gespeicherte Wert. Schlichtes
// HTML ohne eigene Gestaltung.

function JaNein({ name, wert, text }: { name: string; wert?: boolean; text: string }) {
  return (
    <fieldset>
      <legend>{text}</legend>
      <label>
        <input type="radio" name={name} value="ja" required defaultChecked={wert === true} /> ja
      </label>{" "}
      <label>
        <input type="radio" name={name} value="nein" required defaultChecked={wert === false} /> nein
      </label>
    </fieldset>
  );
}

function Zahl({ name, text, wert, min, max }: { name: string; text: string; wert?: number; min: number; max?: number }) {
  return (
    <p>
      <label>
        {text} <input type="number" name={name} required min={min} max={max} step={1} defaultValue={wert} />
      </label>
    </p>
  );
}

function Text({ name, text, wert, max }: { name: string; text: string; wert?: string; max: number }) {
  return (
    <p>
      <label>
        {text} <input type="text" name={name} required maxLength={max} defaultValue={wert} />
      </label>
    </p>
  );
}

/** Zahl, die nur in einem Fall Pflicht ist; leer bleibt leer. */
function Optional({ name, text, wert, min, max }: { name: string; text: string; wert?: number | null; min: number; max?: number }) {
  return (
    <p>
      <label>
        {text} <input type="number" name={name} min={min} max={max} step={1} defaultValue={wert ?? undefined} />
      </label>
    </p>
  );
}

function Zeit({ name, text, wert }: { name: string; text: string; wert?: string }) {
  return (
    <p>
      <label>
        {text} <input type="datetime-local" name={name} required defaultValue={wert && berlinAnzeige(new Date(wert))} />
      </label>{" "}
      (Ortszeit Berlin)
    </p>
  );
}

function Euro({ name, text, wert }: { name: string; text: string; wert?: number | null }) {
  return (
    <p>
      <label>
        {text}{" "}
        <input
          type="text"
          name={name}
          required
          inputMode="decimal"
          pattern="\d{1,8}(,\d{1,2})?"
          defaultValue={wert == null ? undefined : centAlsEingabe(wert)}
        />
      </label>{" "}
      Euro, etwa 3 oder 3,50
    </p>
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
    <>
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
      <Text name="titel" text="Titel" wert={a?.titel} max={200} />
      <Text name="region" text="Region" wert={a?.region} max={100} />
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
      <Euro name="betrag" text="Betrag je bestätigter Teilnahme" wert={a?.betrag_cent} />
      <Euro name="obergrenze" text="Obergrenze je Verein" wert={a?.obergrenze_cent} />
      <Zahl name="hoechstzahl" text="Höchstzahl der Vereine" wert={a?.hoechstzahl_vereine} min={1} max={1000} />
      <Zeit name="beginn" text="Beginn" wert={a?.beginn} />
      <Zeit name="ende" text="Ende" wert={a?.ende} />
      <Zahl name="nachfrist" text="Nachfrist für Bestätigungen in Stunden" wert={a?.nachfrist_stunden} min={0} />
      <Zahl
        name="fristUnbestaetigt"
        text="Löschfrist unbestätigter Anmeldungen in Tagen"
        wert={a?.frist_unbestaetigt_tage}
        min={1}
      />
      <Zahl name="pruefFrist" text="Prüffrist nach dem Ende in Tagen" wert={a?.pruef_frist_tage} min={1} />
      <Zahl
        name="loeschfristOhneWerbung"
        text="Löschfrist ohne Werbe-Einwilligung in Tagen"
        wert={a?.loeschfrist_ohne_werbung_tage}
        min={0}
      />
      <Zahl
        name="fristFreigabeName"
        text="Frist für den Namen in der Freigabe in Tagen"
        wert={a?.frist_freigabe_name_tage}
        min={0}
      />
      <fieldset>
        <legend>Werbe-Einwilligung</legend>
        <label>
          <input type="radio" name="werbeEinwilligung" value="pflicht" required defaultChecked={a?.werbe_einwilligung === "pflicht"} />{" "}
          Pflicht
        </label>{" "}
        <label>
          <input type="radio" name="werbeEinwilligung" value="kuer" required defaultChecked={a?.werbe_einwilligung === "kuer"} />{" "}
          Kür
        </label>
      </fieldset>
      <JaNein name="altersabfrage" text="Altersabfrage" wert={a?.altersabfrage} />
      <p>
        <label>
          Mindestalter, nur mit Altersabfrage{" "}
          <input type="number" name="mindestalter" min={1} max={99} step={1} defaultValue={a?.mindestalter ?? undefined} />
        </label>
      </p>
      <JaNein name="verlosung" text="Verlosung unter den Teilnehmern" wert={a?.verlosung} />
      <JaNein name="gekoppelt" text="Verlosung an die Werbe-Einwilligung gekoppelt" wert={a?.verlosung_an_werbung_gekoppelt} />
      <Textwahl name="textDatenschutz" text="Datenschutzhinweis" versionen={auswahl.texte.datenschutz} wert={a?.text_datenschutz_id} />
      <Textwahl name="textWerbung" text="Text der Werbe-Einwilligung" versionen={auswahl.texte.werbung} wert={a?.text_werbung_id} />
      <Textwahl
        name="textVerlosung"
        text="Text der Verlosung"
        versionen={auswahl.texte.verlosung}
        wert={a?.text_verlosung_id}
        ohne="Keiner, nur ohne Verlosung"
      />
      <p>Nur mit Verlosung, sonst leer lassen:</p>
      <p>
        <label>
          Preis der Verlosung, ohne Namen von Personen{" "}
          <input type="text" name="verlosungPreis" maxLength={200} defaultValue={a?.verlosung_preis ?? undefined} />
        </label>
      </p>
      <Optional name="verlosungGewinner" text="Zahl der Gewinner" wert={a?.verlosung_gewinner} min={1} max={10} />
      <Optional name="verlosungAntwortTage" text="Antwortfrist der Gewinner in Tagen" wert={a?.verlosung_antwort_tage} min={1} />
      <Optional
        name="fristGewinnerTage"
        text="Löschfrist für gezogene Lose in Tagen, ab der Ziehung"
        wert={a?.frist_gewinner_tage}
        min={1}
      />
    </>
  );
}
