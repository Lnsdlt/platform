-- Bauschritt 4a, Pull Request D2c: Freischalten im Betreiberbereich (docs/plan-bauschritt-4a.md,
-- Abschnitt 6 „Knopf im Betreiberbereich“).
--
-- intern.betreiber_aktion_freischalten ist die Hülle um intern.aktion_freischalten: Sitzung und
-- zweiter Faktor über intern.betreiber_handelnder, dann die Freischaltung mit allen Prüfungen und
-- der Protokolleintrag "aktion_freigeschaltet" in derselben Transaktion. Scheitert eine Prüfung,
-- bricht alles mit dem Fehlercode der inneren Funktion ab, ein Eintrag entsteht nicht.
-- Ergebnis: nur Zahlen, keine Mail-Daten. Die Mails verschickt danach der Versand der offenen
-- Benachrichtigungen. Ohne gültige Sitzung: null.

alter table public.betreiber_protokoll drop constraint betreiber_protokoll_handlung_check;
alter table public.betreiber_protokoll add constraint betreiber_protokoll_handlung_check check (handlung in (
  'link_eingeloest',
  'totp_eingerichtet',
  'angemeldet',
  'vorsitzung_beendet_fehlversuche',
  'gesperrt_fehlversuche',
  'entschluesseln_gescheitert',
  'abgemeldet',
  'entfernt',
  'zurueckgesetzt',
  -- seit B
  'verein_angelegt',
  'verein_geaendert',
  'eingeladen',
  'ansprechperson_eingesetzt',
  'ansprechperson_ersetzt',
  'ansprechperson_geloescht',
  'auskunft',
  'angezeigt',
  -- seit E
  'zusage_zurueckgezogen',
  -- seit C1
  'sponsor_angelegt',
  'sponsor_geaendert',
  'aktion_angelegt',
  'aktion_geaendert',
  'verein_hinzugefuegt',
  'verein_entfernt',
  'kennung_geaendert',
  -- seit C2
  'benachrichtigt',
  -- seit D1
  'freigabe_angefragt',
  'freigabe_widerrufen',
  'freigabe_name_entfernt',
  -- seit D2
  'aktion_freigeschaltet'
));

create function intern.betreiber_aktion_freischalten(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid, p_fassung_seite integer, p_fassung_material integer
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_e jsonb;
begin
  if v_betreiber is null then
    return null;
  end if;
  v_e := intern.aktion_freischalten(p_aktion, p_fassung_seite, p_fassung_material);
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'aktion_freigeschaltet', array[p_aktion, (v_e ->> 'sponsor_freigabe_id')::uuid]);
  return jsonb_build_object(
    'uebernommen', jsonb_array_length(v_e -> 'uebernommen'),
    'start', jsonb_array_length(v_e -> 'start'));
end
$$;

revoke all on function intern.betreiber_aktion_freischalten(text, text[], uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function intern.betreiber_aktion_freischalten(text, text[], uuid, integer, integer) to betreiber_zugang;
