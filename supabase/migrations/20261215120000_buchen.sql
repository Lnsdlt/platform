-- Pilot, Pull Request 6: Buchen ohne Vorzeichen, gegen doppeltes Speichern gesichert
-- (docs/plan-pilot.md, Entscheidung 3).
--
-- Die Oberfläche zeigt vor dem Speichern eine Vorschau. Gespeichert wird nur, wenn der Stand des
-- Vereins noch der aus der Vorschau ist: Die Zahl seiner Korrekturen und Vermerke muss gleich sein.
-- So legt weder ein Doppelklick noch „Zurück“ zur alten Vorschau noch eine gleichzeitige Buchung
-- einen zweiten Eintrag an, der so nicht gezeigt wurde (HTF47). Danach rufen die bestehenden
-- Funktionen das Eintragen auf, mit ihren Prüfungen (HTF26, HTF31, HTF32) und Protokoll.
-- Die inneren Funktionen liefern die Aktion nicht; sie wird hier einmal nachgeschlagen.
-- Beträge kommen positiv in ganzen Cent (Regel 14); das Vorzeichen folgt aus der Art. Jede
-- Buchung ist ein neuer Eintrag (Regel 12).

create function intern.betreiber_buchen(
  p_sitzung_pruefwert text, p_adressen text[], p_abrechnung_verein uuid, p_art text, p_betrag_cent integer,
  p_grund text, p_datum date, p_stand integer
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_rv public.abrechnung_verein%rowtype;
  v_stand integer;
  v_aktion uuid;
  v_x jsonb;
begin
  if v_betreiber is null then
    return null;
  end if;
  if p_art not in ('auszahlung', 'rueckzahlung', 'kuerzen', 'erhoehen') or p_betrag_cent is null or p_betrag_cent <= 0 then
    raise exception 'Art oder Betrag der Buchung ist ungültig.' using errcode = 'HTF48';
  end if;
  -- Dieselbe Sperre wie beim Eintragen, vor dem Zählen: Gleichzeitige Buchungen warten aufeinander.
  select rv.* into v_rv from public.abrechnung_verein rv where rv.id = p_abrechnung_verein for update;
  if not found then
    raise exception 'Diese Zeile der Abrechnung gibt es nicht.' using errcode = 'HTF26';
  end if;
  select (select count(*) from public.abrechnung_korrektur k where k.abrechnung_verein_id = v_rv.id)
       + (select count(*) from public.auszahlung_vermerk v where v.abrechnung_verein_id = v_rv.id)
    into v_stand;
  if p_stand is distinct from v_stand then
    raise exception 'Der Stand des Vereins hat sich seit der Vorschau geändert.' using errcode = 'HTF47';
  end if;
  if p_art in ('kuerzen', 'erhoehen') then
    v_x := intern.betreiber_korrektur_eintragen(p_sitzung_pruefwert, p_adressen, v_rv.id,
      case when p_art = 'kuerzen' then -p_betrag_cent else p_betrag_cent end, p_grund);
  else
    v_x := intern.betreiber_auszahlung_vermerken(p_sitzung_pruefwert, p_adressen, v_rv.id,
      case when p_art = 'rueckzahlung' then -p_betrag_cent else p_betrag_cent end, p_datum);
  end if;
  select r.aktion_id into v_aktion from public.abrechnung r where r.id = v_rv.abrechnung_id;
  return v_x || jsonb_build_object('aktion_id', v_aktion);
end
$$;

revoke all on function intern.betreiber_buchen(text, text[], uuid, text, integer, text, date, integer)
  from public, anon, authenticated, service_role;
grant execute on function intern.betreiber_buchen(text, text[], uuid, text, integer, text, date, integer) to betreiber_zugang;

-- Die beiden alten Wege ohne Stand-Prüfung sind nur noch Bausteine dieser Funktion. Die
-- Oberfläche darf sie nicht mehr direkt aufrufen.
revoke execute on function intern.betreiber_korrektur_eintragen(text, text[], uuid, integer, text) from betreiber_zugang;
revoke execute on function intern.betreiber_auszahlung_vermerken(text, text[], uuid, integer, date) from betreiber_zugang;
