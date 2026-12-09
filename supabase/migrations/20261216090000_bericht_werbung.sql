-- Pilot, Pull Request 7: Werbe-Einwilligungen im Sponsorbericht (docs/plan-pilot.md, Entscheidung 4).
--
-- Der Bericht bekommt eine Gesamtzahl: Wie viele der gezählten Teilnahmen haben bei der Teilnahme
-- eine Werbe-Einwilligung bestätigt. Nur über alle Vereine zusammen, keine Aufteilung je Verein,
-- keine Namen, Adressen oder Zeitpunkte (Regel 7). Grundlage ist dieselbe Menge wie die Zahlen
-- des Berichts: vor dem Stichtag die zählenden Teilnahmen der Vereine mit Zusage, danach die
-- gezählten der Abrechnung ohne gestrichene (Regel 10). Gezählt wird die Bestätigung bei der
-- Teilnahme; eine spätere Abmeldung zieht nichts ab, damit der Bericht nach dem Stichtag fest
-- bleibt. 'pflicht' sagt, ob die Einwilligung in dieser Aktion Voraussetzung war.
-- Sonst unverändert gegenüber 20261209180000_sponsor_bericht.sql; die Rechte bleiben.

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
    'werbung', (
      select jsonb_build_object(
        'pflicht', a.werbe_einwilligung = 'pflicht',
        'teilnahmen', count(*)::integer,
        'einwilligungen', count(*) filter (where exists (
          select 1 from public.einwilligung_ereignis e
          join public.einwilligungstext t on t.id = e.einwilligungstext_id
          where e.teilnahme_id = i.id and t.art = 'werbung' and e.art = 'bestaetigt'))::integer)
      from public.aktion_je_verein av
      cross join lateral intern.zaehlende_teilnahme_ids(av.id) i
      where av.aktion_id = a.id
        and case when r.id is null then
              av.zugesagt_am is not null
              and not exists (
                select 1 from public.zusage_rueckzug z where z.aktion_je_verein_id = av.id and not z.nach_freischaltung)
            else
              exists (select 1 from public.abrechnung_verein rv where rv.abrechnung_id = r.id and rv.aktion_je_verein_id = av.id)
              and (select s.art from intern.streichung(i.id) s) is distinct from 'gestrichen'
            end)
  )
  from public.aktion a
  join public.sponsor s on s.id = a.sponsor_id
  left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
  left join public.abrechnung r on r.aktion_id = a.id
  left join public.verlosung_ziehung zi on zi.aktion_id = a.id
  where a.id = p_aktion
$$;
