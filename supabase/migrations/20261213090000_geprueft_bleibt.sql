-- Prüfvermerk "Geprüft, bleibt" (Entscheidung des Inhabers zum Entwurf BV5 des Betreiberbereichs).
--
-- Eine auffällige Teilnahme kann nach der Prüfung bewusst behalten werden. Der Vermerk ist ein
-- weiterer, nur angefügter Eintrag in teilnahme_streichung (Regel 12) mit der Art "behalten",
-- ohne Grund. Er ändert nichts an Zählung und Geld (Regel 10): Die Abrechnung zählt alles, was
-- nicht "gestrichen" ist, und streicht nur "gestrichen". Er nimmt die Teilnahme nur aus den
-- offenen Auffälligkeiten (intern.betreiber_aktion zählt dort nur Teilnahmen ohne Eintrag), wie
-- schon eine aufgehobene Streichung. Vermerkt wird nur eine offene Teilnahme (ohne Eintrag);
-- danach kann sie weiter gestrichen werden. Zurücknehmen gibt es nicht: Wer es sich anders
-- überlegt, streicht.

alter table public.teilnahme_streichung drop constraint teilnahme_streichung_art_check;
alter table public.teilnahme_streichung add constraint teilnahme_streichung_art_check
  check (art in ('gestrichen', 'aufgehoben', 'behalten'));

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
  'aktion_freigeschaltet',
  -- seit 4b B
  'teilnahme_gestrichen',
  'streichung_aufgehoben',
  'pruefansicht_angezeigt',
  -- seit 4b C1
  'abrechnung_eingefroren',
  -- seit 4b D
  'korrektur_eingetragen',
  'auszahlung_vermerkt',
  -- seit 4b Eb
  'ausgelost',
  'gewinner_benachrichtigt',
  'los_verfallen',
  'preis_uebergeben',
  -- seit 4b F
  'sponsor_link_erzeugt',
  'sponsor_link_widerrufen',
  -- seit 5-D2
  'mail_nachgeholt',
  -- seit Prüfvermerk
  'teilnahme_behalten'
));

-- Wie intern.betreiber_streichen (20261209120000_abrechnung.sql): ab dem Beginn einer
-- freigeschalteten Aktion, bis zum Einfrieren, nur zählende Teilnahmen dieser Fassung, unter der
-- Sperre der Aktion. Dazu: nur Teilnahmen ohne Eintrag (offen).
create or replace function intern.betreiber_behalten(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion_je_verein uuid, p_teilnahmen uuid[]
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_aktion public.aktion%rowtype;
  v_av public.aktion_je_verein%rowtype;
  v_ids uuid[];
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.* into v_aktion from public.aktion a
    where a.id = (select av.aktion_id from public.aktion_je_verein av where av.id = p_aktion_je_verein)
    for no key update;
  if not found then
    raise exception 'Diese Aktion des Vereins gibt es nicht.' using errcode = 'HTF26';
  end if;
  select av.* into strict v_av from public.aktion_je_verein av where av.id = p_aktion_je_verein;
  if v_aktion.status <> 'freigeschaltet' or now() < v_aktion.beginn then
    raise exception 'Vermerken geht erst ab dem Beginn einer freigeschalteten Aktion.' using errcode = 'HTF27';
  end if;
  if exists (select 1 from public.abrechnung r where r.aktion_id = v_aktion.id) then
    raise exception 'Die Abrechnung dieser Aktion ist eingefroren.' using errcode = 'HTF29';
  end if;
  select array_agg(distinct x order by x) into v_ids from unnest(p_teilnahmen) x;
  if v_ids is null or exists (
    select 1 from unnest(v_ids) x
    where x not in (select i.id from intern.zaehlende_teilnahme_ids(v_av.id) i)
       or exists (select 1 from intern.streichung(x))
  ) then
    raise exception 'Mindestens eine Teilnahme ist keine offene zählende Teilnahme dieses Vereins.'
      using errcode = 'HTF28';
  end if;
  insert into public.teilnahme_streichung (teilnahme_id, art, betreiber_id)
    select x, 'behalten', v_betreiber from unnest(v_ids) x;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'teilnahme_behalten', array[v_av.verein_id, v_av.id] || v_ids);
  return jsonb_build_object('behalten', cardinality(v_ids));
end
$$;

revoke all on function intern.betreiber_behalten(text, text[], uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function intern.betreiber_behalten(text, text[], uuid, uuid[]) to betreiber_zugang;
