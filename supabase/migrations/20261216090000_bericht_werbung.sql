-- Pilot, Pull Request 7: Werbe-Einwilligungen im Sponsorbericht (docs/plan-pilot.md, Entscheidung 4).
--
-- Der Bericht bekommt eine Gesamtzahl: Wie viele der gezählten Teilnahmen haben bei der Teilnahme
-- eine Werbe-Einwilligung bestätigt. Nur über alle Vereine zusammen, keine Aufteilung je Verein,
-- keine Namen, Adressen oder Zeitpunkte (Regel 7). Grundlage ist dieselbe Menge wie die Zahlen
-- des Berichts (Regel 10). Vor dem Stichtag wird live gezählt. Am Stichtag friert die Abrechnung
-- die Zahl je Verein ein (abrechnung_verein.werbung), wie die gezählten Teilnahmen (Regel 12).
-- Danach ändern weder Abmeldungen noch Löschungen noch der Lauf zur Prüffrist den Bericht.
-- 'pflicht' sagt, ob die Einwilligung in dieser Aktion Voraussetzung war.

-- Hat die Teilnahme eine Werbe-Einwilligung bestätigt? Nicht, wenn die Einwilligung vor der
-- Bestätigung über den Abmeldelink widerrufen wurde (dann gilt sie nie, wie bei intern.werbung_aktiv).
create function intern.werbung_bestaetigt(p_teilnahme uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.einwilligung_ereignis e
    join public.einwilligungstext t on t.id = e.einwilligungstext_id
    where e.teilnahme_id = p_teilnahme and t.art = 'werbung' and e.art = 'bestaetigt'
      and not exists (
        select 1 from public.einwilligung_ereignis w
        where w.einwilligungstext_id = e.einwilligungstext_id and w.art = 'widerrufen'
          -- Über den Link, oder über die Teilnahme, falls der Link mit dem Fan gelöscht wurde.
          and (w.link_token_id = e.link_token_id
               or (w.teilnahme_id = e.teilnahme_id and w.zeitpunkt < e.zeitpunkt))))
$$;

revoke all on function intern.werbung_bestaetigt(uuid) from public, anon, authenticated, service_role;

-- Eingefrorene Zahl je Verein. Bestehende Abrechnungen (nur Test- und Entwicklungsdaten, vor der
-- Abnahme gibt es keine echten) bekommen einmalig den heutigen Wert; dafür ist der Schutz der
-- Tabelle nur in dieser Migration kurz aus.
alter table public.abrechnung_verein add column werbung integer check (werbung >= 0);
alter table public.abrechnung_verein disable trigger abrechnung_verein_nur_anfuegen;
update public.abrechnung_verein rv set werbung = (
  select count(*)::integer from intern.zaehlende_teilnahme_ids(rv.aktion_je_verein_id) i
  where (select s.art from intern.streichung(i.id) s) is distinct from 'gestrichen'
    and intern.werbung_bestaetigt(i.id));
alter table public.abrechnung_verein enable trigger abrechnung_verein_nur_anfuegen;
alter table public.abrechnung_verein alter column werbung set not null;
alter table public.abrechnung_verein add constraint abrechnung_verein_werbung_hoechstens check (werbung <= gezaehlt);

-- Einfrieren schreibt die Zahl mit. Sonst unverändert gegenüber 20261209120000_abrechnung.sql.
create or replace function intern.abrechnung_einfrieren(p_aktion uuid, p_art text, p_betreiber uuid)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  v_aktion public.aktion%rowtype;
  v_geld public.aktion_geld_je_teilnahme%rowtype;
  v_abrechnung uuid;
  v_vereine integer;
begin
  select a.* into v_aktion from public.aktion a where a.id = p_aktion for no key update;
  if not found then
    raise exception 'Diese Aktion gibt es nicht.' using errcode = 'HTF26';
  end if;
  if exists (select 1 from public.abrechnung r where r.aktion_id = p_aktion) then
    raise exception 'Die Abrechnung dieser Aktion ist schon eingefroren.' using errcode = 'HTF29';
  end if;
  if v_aktion.status <> 'freigeschaltet' or now() < intern.einfrieren_ab(p_aktion) then
    raise exception 'Einfrieren geht erst eine Stunde nach Ende und Nachfrist einer freigeschalteten Aktion.'
      using errcode = 'HTF30';
  end if;
  if v_aktion.kampagnentyp <> 'geld_je_teilnahme' then
    raise exception 'Für diesen Kampagnentyp gibt es keine Abrechnung.' using errcode = 'invalid_parameter_value';
  end if;
  select g.* into strict v_geld from public.aktion_geld_je_teilnahme g where g.aktion_id = p_aktion;
  insert into public.abrechnung (aktion_id, art, betreiber_id) values (p_aktion, p_art, p_betreiber)
    returning id into v_abrechnung;
  insert into public.abrechnung_verein (abrechnung_id, aktion_je_verein_id, gezaehlt, gestrichen, grundbetrag_cent, werbung)
    select v_abrechnung, av.id, z.gezaehlt, z.gestrichen,
           intern.abrechnung_geld_je_teilnahme(z.gezaehlt, v_geld.betrag_cent, v_geld.obergrenze_cent), z.werbung
    from public.aktion_je_verein av
    cross join lateral (
      select count(*) filter (where s.art is distinct from 'gestrichen')::integer as gezaehlt,
             count(*) filter (where s.art = 'gestrichen')::integer as gestrichen,
             count(*) filter (where s.art is distinct from 'gestrichen' and intern.werbung_bestaetigt(i.id))::integer as werbung
      from intern.zaehlende_teilnahme_ids(av.id) i
      left join lateral intern.streichung(i.id) s on true
    ) z
    where av.aktion_id = p_aktion
      and av.zugesagt_am is not null
      and not exists (
        select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id and not r.nach_freischaltung);
  get diagnostics v_vereine = row_count;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (p_betreiber, 'abrechnung_eingefroren', array[p_aktion, v_abrechnung]);
  return jsonb_build_object('abrechnung_id', v_abrechnung, 'vereine', v_vereine);
end
$$;

-- Bericht. Sonst unverändert gegenüber 20261209180000_sponsor_bericht.sql; die Rechte bleiben.
create or replace function intern.aktion_bericht(p_aktion uuid)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'titel', a.titel,
    'sponsor', s.name,
    'beginn', a.beginn,
    'ende', a.ende,
    'zaehlt_bis', a.ende + make_interval(hours => a.nachfrist_stunden),
    'stichtag', r.zeitpunkt,
    'vereine', case when r.id is null then coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', v.name,
        'zurueckgezogen', exists (select 1 from public.zusage_rueckzug z where z.aktion_je_verein_id = av.id),
        'bestaetigt', n.n,
        'betrag_cent', intern.abrechnung_geld_je_teilnahme(n.n, g.betrag_cent, g.obergrenze_cent)
      ) order by v.name, av.id)
      from public.aktion_je_verein av
      join public.verein v on v.id = av.verein_id
      cross join lateral (select count(*)::integer as n from intern.zaehlende_teilnahme_ids(av.id)) n
      where av.aktion_id = a.id
        and av.zugesagt_am is not null
        and not exists (
          select 1 from public.zusage_rueckzug z where z.aktion_je_verein_id = av.id and not z.nach_freischaltung)
    ), '[]'::jsonb) else coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', v.name,
        'zurueckgezogen', exists (select 1 from public.zusage_rueckzug z where z.aktion_je_verein_id = av.id),
        'gezaehlt', rv.gezaehlt,
        'gestrichen', rv.gestrichen,
        'grundbetrag_cent', rv.grundbetrag_cent,
        'korrekturen_cent', su.korrekturen_cent
      ) order by v.name, av.id)
      from public.abrechnung_verein rv
      join public.aktion_je_verein av on av.id = rv.aktion_je_verein_id
      join public.verein v on v.id = av.verein_id
      cross join lateral intern.auszahlung_summen(rv.id) su
      where rv.abrechnung_id = r.id
    ), '[]'::jsonb) end,
    'verlosung', case when a.verlosung then jsonb_build_object(
      -- Nur der Tag, wie ihn die Seite zeigt.
      'ausgelost_am', (zi.zeitpunkt at time zone 'Europe/Berlin')::date,
      'uebergeben_am', coalesce((
        select jsonb_agg((e.zeitpunkt at time zone 'Europe/Berlin')::date order by e.zeitpunkt, e.id)
        from public.verlosung_los l
        join public.verlosung_ereignis e on e.los_id = l.id and e.art = 'uebergeben'
        where l.ziehung_id = zi.id), '[]'::jsonb)) end,
    'werbung', jsonb_build_object(
      'pflicht', a.werbe_einwilligung = 'pflicht',
      'teilnahmen', case when r.id is null then coalesce((
          select count(*)::integer from public.aktion_je_verein av
          cross join lateral intern.zaehlende_teilnahme_ids(av.id) i
          where av.aktion_id = a.id and av.zugesagt_am is not null
            and not exists (
              select 1 from public.zusage_rueckzug z where z.aktion_je_verein_id = av.id and not z.nach_freischaltung)
        ), 0) else coalesce((select sum(rv.gezaehlt)::integer from public.abrechnung_verein rv where rv.abrechnung_id = r.id), 0) end,
      'einwilligungen', case when r.id is null then coalesce((
          select count(*)::integer from public.aktion_je_verein av
          cross join lateral intern.zaehlende_teilnahme_ids(av.id) i
          where av.aktion_id = a.id and av.zugesagt_am is not null
            and not exists (
              select 1 from public.zusage_rueckzug z where z.aktion_je_verein_id = av.id and not z.nach_freischaltung)
            and intern.werbung_bestaetigt(i.id)
        ), 0) else coalesce((select sum(rv.werbung)::integer from public.abrechnung_verein rv where rv.abrechnung_id = r.id), 0) end)
  )
  from public.aktion a
  join public.sponsor s on s.id = a.sponsor_id
  left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
  left join public.abrechnung r on r.aktion_id = a.id
  left join public.verlosung_ziehung zi on zi.aktion_id = a.id
  where a.id = p_aktion
$$;
