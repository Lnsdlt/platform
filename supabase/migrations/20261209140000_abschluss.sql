-- Bauschritt 4b, Pull Request C2: Sicht nach dem Stichtag (docs/plan-bauschritt-4b.md,
-- Abschnitte 2, 5, 6 und 11).
--
-- - Benachrichtigung der neuen Art "abrechnung": je Zeile von abrechnung_verein genau eine, auch
--   für zurückgezogene Vereine. Ein Trigger legt sie an, damit jeder Weg zum Einfrieren es tut.
--   Ohne Ansprechperson wartet sie wie die anderen Arten.
-- - intern.abschluss_verein für fan_vorgang: nach dem Stichtag nur der eingefrorene Grundbetrag
--   des eigenen Vereins.
-- - intern.verein_aktionen: nach dem Stichtag die Abrechnung des angemeldeten Vereins, Streichungen
--   nur als Zahl je Grund.
-- - intern.auskunft: Streichungen der eigenen Teilnahmen.

-- ---- Art "abrechnung" ----

alter table public.benachrichtigung drop constraint benachrichtigung_art_check;
alter table public.benachrichtigung add constraint benachrichtigung_art_check
  check (art in ('neu_zusagen', 'start', 'uebernommen', 'abrechnung'));

-- Je Verein der Abrechnung eine Benachrichtigung. abrechnung_verein ist eindeutig je Abrechnung
-- und Fassung, die Abrechnung je Aktion: also genau eine je AktionJeVerein.
create function intern.abrechnung_benachrichtigen() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.benachrichtigung (aktion_je_verein_id, art)
    values (new.aktion_je_verein_id, 'abrechnung');
  return null;
end
$$;

create trigger abrechnung_verein_benachrichtigen
  after insert on public.abrechnung_verein
  for each row execute function intern.abrechnung_benachrichtigen();

-- Passt die Mail noch? Wie in 4a, dazu "abrechnung": nur die Zusage ist Bedingung, auch nach einem
-- Rückzug, denn der zurückgezogene Verein bekommt sein Geld bis zum Rückzug (Abschnitt 5).
create or replace function intern.benachrichtigung_passt(
  p_art text, p_zugesagt_am timestamptz, p_zurueckgezogen boolean, p_ende timestamptz
)
returns boolean
language sql stable
set search_path = ''
as $$
  select case p_art
    when 'abrechnung' then p_zugesagt_am is not null
    when 'neu_zusagen' then not p_zurueckgezogen and p_zugesagt_am is null and now() < p_ende
    else not p_zurueckgezogen and p_zugesagt_am is not null
  end
$$;

-- Offene Benachrichtigungen zum Versand wie in 4a, dazu bei "abrechnung" die Zahlen der
-- Abrechnung: gezählt, gestrichen je Grund und Grundbetrag. Keine Personendaten der Fans.
create or replace function intern.benachrichtigungen_offen()
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
begin
  update public.benachrichtigung b set zustand = 'ohne_mail', erledigt_am = clock_timestamp()
    from public.aktion_je_verein av join public.aktion a on a.id = av.aktion_id
    where b.zustand = 'offen' and av.id = b.aktion_je_verein_id
      and not intern.benachrichtigung_passt(
        b.art, av.zugesagt_am,
        exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id), a.ende);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id,
      'art', b.art,
      'email', p.email,
      'verein', v.name,
      'aktion', a.titel,
      -- Mit Zusage aus ihrer Momentaufnahme, sonst der aktuelle Name.
      'sponsor', coalesce(z.sponsor_name, s.name),
      'quelle_aktion', qa.titel,
      'betrag_cent', g.betrag_cent,
      'obergrenze_cent', g.obergrenze_cent,
      'beginn', z.beginn,
      'ende', z.ende,
      'nachfrist_stunden', z.nachfrist_stunden,
      'abrechnung', case when b.art = 'abrechnung' then intern.abrechnung_des_vereins(av.id) end
    ) order by b.faellig_seit, b.id)
    from public.benachrichtigung b
    join public.aktion_je_verein av on av.id = b.aktion_je_verein_id
    join public.aktion a on a.id = av.aktion_id
    join public.sponsor s on s.id = a.sponsor_id
    join public.verein v on v.id = av.verein_id
    join public.ansprechperson p on p.verein_id = av.verein_id and p.ersetzt_am is null
    left join public.zusage z on z.aktion_je_verein_id = av.id and z.zeitpunkt = av.zugesagt_am
    left join public.zusage_geld_je_teilnahme g on g.zusage_id = z.id
    left join public.zusage q on q.id = z.quelle_zusage_id
    left join public.aktion qa on qa.id = q.aktion_id
    where b.zustand = 'offen'
  ), '[]'::jsonb);
end
$$;

-- ---- Zahlen der Abrechnung je Verein ----

-- Abrechnung einer Fassung: gezählt, gestrichen, gestrichen je Grund und Grundbetrag, oder null
-- vor dem Einfrieren und für Fassungen ohne Zeile. Die Gründe zählen wie abrechnung_einfrieren
-- (zählende Teilnahmen, Stand der Streichung); danach ändert sich dort nichts mehr (HTF29).
-- Keine Kennungen von Teilnahmen. Für keine Rolle freigegeben, nur in den Hüllen genutzt.
create function intern.abrechnung_des_vereins(p_aktion_je_verein uuid)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'gezaehlt', rv.gezaehlt,
    'gestrichen', rv.gestrichen,
    'grundbetrag_cent', rv.grundbetrag_cent,
    'gestrichen_nach_grund', coalesce((
      select jsonb_object_agg(g.grund, g.n) from (
        select st.grund, count(*)::integer as n
        from intern.zaehlende_teilnahme_ids(p_aktion_je_verein) i
        cross join lateral intern.streichung(i.id) st
        where st.art = 'gestrichen' group by st.grund) g), '{}'::jsonb)
  )
  from public.abrechnung_verein rv
  where rv.aktion_je_verein_id = p_aktion_je_verein
$$;

-- ---- Fan: Abschlussseite ----

-- Nach dem Stichtag der eingefrorene Grundbetrag des eigenen Vereins in Cent, sonst null. Wie
-- intern.geldzaehler nur im Vorgang des Vereins der Fassung (Mandantentrennung), nur eine Zahl.
create function intern.abschluss_verein(p_aktion_je_verein_id uuid)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select rv.grundbetrag_cent
  from public.abrechnung_verein rv
  join public.aktion_je_verein av on av.id = rv.aktion_je_verein_id
  where rv.aktion_je_verein_id = p_aktion_je_verein_id
    and av.verein_id = intern.verein_id()
$$;

-- ---- Verein: eigener Stand ----

-- Aktionen des Vereins wie in 4a (Rückzug), dazu nach dem Stichtag 'abrechnung' nur des
-- angemeldeten Vereins: Die Abfrage geht über die Sitzung, also nur eigene Fassungen.
create or replace function intern.verein_aktionen(p_sitzung_pruefwert text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'aktion_je_verein_id', x.av_id,
    'kennung', x.kennung,
    'titel', x.titel,
    'sponsor', x.sponsor,
    'status', x.status,
    'beginn', x.beginn,
    'ende', x.ende,
    'nachfrist_stunden', x.nachfrist_stunden,
    'betrag_cent', x.betrag_cent,
    'obergrenze_cent', x.obergrenze_cent,
    'jetzt', now(),
    'zugesagt_am', x.zugesagt_am,
    'fruehere_zusage', x.fruehere_zusage,
    'vorgemerkt', x.vorgemerkt,
    'zurueckgezogen', x.zurueckgezogen,
    'teilnahmen', x.teilnahmen,
    'abrechnung', intern.abrechnung_des_vereins(x.av_id),
    'zusagetext', case when x.offen then
      jsonb_build_object('version', x.t_version, 'text', x.t_text, 'pruefsumme', x.t_pruefsumme)
    end,
    'pruefwert', case when x.offen then
      intern.zusage_pruefwert(x.t_version, x.t_pruefsumme, x.betrag_cent, x.obergrenze_cent,
                              x.beginn, x.ende, x.nachfrist_stunden, x.sponsor)
    end
  ) order by x.beginn, x.av_id), '[]'::jsonb)
  from (
    select av.id as av_id, av.kennung, a.titel, s.name as sponsor, a.status, a.beginn, a.ende,
           a.nachfrist_stunden, g.betrag_cent, g.obergrenze_cent, av.zugesagt_am,
           exists (select 1 from public.zusage z where z.aktion_je_verein_id = av.id) as fruehere_zusage,
           v.vorgemerkt,
           r.id is not null as zurueckgezogen,
           intern.zaehlende_teilnahmen(av.id) as teilnahmen,
           t.version as t_version, t.text as t_text, t.pruefsumme as t_pruefsumme,
           (av.zugesagt_am is null and not v.vorgemerkt and r.id is null
            and g.aktion_id is not null and t.id is not null) as offen
    from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) sg
    join public.aktion_je_verein av on av.verein_id = sg.verein_id
    join public.aktion a on a.id = av.aktion_id
    join public.sponsor s on s.id = a.sponsor_id
    left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
    left join lateral (
      select zt.id, zt.version, zt.text, zt.pruefsumme from public.zusagetext zt
      where zt.kampagnentyp = a.kampagnentyp order by zt.version desc limit 1
    ) t on true
    left join public.zusage_rueckzug r on r.aktion_je_verein_id = av.id
    cross join lateral (
      select (av.zugesagt_am is null and a.status = 'entwurf' and r.id is null
              and intern.uebernahme_quelle(av.id) is not null) as vorgemerkt
    ) v
  ) x
$$;

-- ---- Auskunft ----

-- Auskunft wie in Schritt 2 (20261205180000_loeschen.sql), dazu je Teilnahme ihre Streichungen
-- (Abschnitt 11). Rechte bleiben mit create or replace.
create or replace function intern.auskunft(p_email text, p_abmelden text[], p_loeschen text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_fans uuid[];
  v_links integer := coalesce(array_length(p_abmelden, 1), 0);
begin
  select array_agg(x.id order by x.id) into v_fans from (
    select f.id from public.fan f where lower(f.email) = lower(p_email) order by f.id for update
  ) x;
  if v_fans is not null then
    insert into public.link_token (pruefwert, zweck, verein_id, fan_id)
      select p_abmelden[n], 'abmelden', f.verein_id, f.id
      from unnest(v_fans) with ordinality as u (id, n)
      join public.fan f on f.id = u.id
      where n <= v_links;
    if p_loeschen is not null then
      insert into public.link_token (pruefwert, zweck, verein_id, fan_id)
        select p_loeschen, 'loeschen', f.verein_id, f.id from public.fan f where f.id = v_fans[1];
    end if;
  end if;
  return (
  with
  fans as (
    select f.* from public.fan f where f.id = any (coalesce(v_fans, '{}'))
  ),
  -- Nur offene Links. Name nur, wenn er an diesem Link steht. Sonst stimmte er mit dem
  -- gespeicherten Namen des Fans überein, und der gehört zu einer anderen Schreibweise.
  varianten as (
    select l.*
    from public.link_token l join public.fan f on f.id = l.fan_id
    where l.zweck = 'bestaetigen' and l.verbraucht_am is null
      and lower(l.email_neu) = lower(p_email)
      and lower(f.email) <> lower(p_email)
  ),
  ergebnis as (
    select
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'nr', case when array_position(v_fans, f.id) <= v_links then array_position(v_fans, f.id) end,
          'verein', v.name,
          'vorname', f.vorname,
          'nachname', f.nachname,
          'email', f.email,
          'erstellt_am', f.erstellt_am,
          'teilnahmen', coalesce((
            select jsonb_agg(jsonb_build_object(
              'aktion', a.titel,
              'angemeldet_am', t.angemeldet_am,
              'bestaetigt_am', t.bestaetigt_am,
              'pruef_domain', t.pruef_domain,
              'pruef_wegwerf', t.pruef_wegwerf,
              'pruef_ip', t.pruef_ip_wert is not null,
              -- Seit 4b (C2): Streichungen der eigenen Teilnahme mit Grund, in ihrer Reihenfolge.
              'streichungen', coalesce((
                select jsonb_agg(jsonb_build_object('art', s.art, 'grund', s.grund, 'zeitpunkt', s.zeitpunkt)
                  order by s.nr)
                from public.teilnahme_streichung s where s.teilnahme_id = t.id
              ), '[]'::jsonb)
            ) order by t.angemeldet_am)
            from public.teilnahme t join public.aktion a on a.id = t.aktion_id
            where t.fan_id = f.id
          ), '[]'::jsonb),
          'einwilligungen', coalesce((
            select jsonb_agg(jsonb_build_object(
              'aktion', a.titel,
              'text', et.art,
              'fassung', et.version,
              'ereignis', e.art,
              'zeitpunkt', e.zeitpunkt,
              'alter_bestaetigt', e.alter_bestaetigt
            ) order by e.zeitpunkt, e.art, et.art)
            from public.einwilligung_ereignis e
            join public.einwilligungstext et on et.id = e.einwilligungstext_id
            left join public.teilnahme t on t.id = e.teilnahme_id
            left join public.aktion a on a.id = t.aktion_id
            left join public.link_token l on l.id = e.link_token_id
            where e.fan_id = f.id
              and (l.email_neu is null or lower(l.email_neu) = lower(p_email))
          ), '[]'::jsonb),
          'offene_namen', coalesce((
            select jsonb_agg(jsonb_build_object(
              'aktion', a.titel,
              'vorname', l.vorname_neu,
              'nachname', l.nachname_neu,
              'am', l.erstellt_am
            ) order by l.erstellt_am)
            from public.link_token l
            join public.teilnahme t on t.id = l.teilnahme_id
            join public.aktion a on a.id = t.aktion_id
            where l.fan_id = f.id and l.zweck = 'bestaetigen' and l.verbraucht_am is null
              and l.vorname_neu is not null
              and (l.email_neu is null or lower(l.email_neu) = lower(p_email))
          ), '[]'::jsonb)
        ) order by f.id)
        from fans f join public.verein v on v.id = f.verein_id
      ), '[]'::jsonb) as fans,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'verein', ve.name,
          'aktion', a.titel,
          'vorname', x.vorname_neu,
          'nachname', x.nachname_neu,
          'email', x.email_neu,
          'am', x.erstellt_am,
          'einwilligungen', coalesce((
            select jsonb_agg(jsonb_build_object(
              'aktion', a.titel,
              'text', et.art,
              'fassung', et.version,
              'ereignis', e.art,
              'zeitpunkt', e.zeitpunkt,
              'alter_bestaetigt', e.alter_bestaetigt
            ) order by e.zeitpunkt, e.art, et.art)
            from public.einwilligung_ereignis e
            join public.einwilligungstext et on et.id = e.einwilligungstext_id
            where e.link_token_id = x.id
          ), '[]'::jsonb)
        ) order by x.erstellt_am)
        from varianten x
        join public.verein ve on ve.id = x.verein_id
        join public.teilnahme t on t.id = x.teilnahme_id
        join public.aktion a on a.id = t.aktion_id
      ), '[]'::jsonb) as anmeldungen
  )
  select case
    when jsonb_array_length(r.fans) = 0 and jsonb_array_length(r.anmeldungen) = 0 then null
    else jsonb_build_object(
      'fans', r.fans, 'anmeldungen', r.anmeldungen,
      'loeschen', v_fans is not null and p_loeschen is not null
    )
  end
  from ergebnis r
  );
end
$$;

revoke all on function intern.abrechnung_benachrichtigen() from public, anon, authenticated, service_role;
revoke all on function intern.abrechnung_des_vereins(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.abschluss_verein(uuid) from public, anon, authenticated, service_role;
grant execute on function intern.abschluss_verein(uuid) to fan_vorgang;
