-- Bauschritt 4b, Zeile B: Prüfen und Streichen (docs/plan-bauschritt-4b.md, Abschnitte 2 und 4).
--
-- Streichungen sind Einträge je Teilnahme, nur angefügt (Regel 12). Es gilt der Eintrag mit der
-- höchsten nr je Teilnahme. Gestrichen wird nur eine zählende Teilnahme der Aktion, ab dem Beginn,
-- unter der Sperre der Aktion. Der sichtbare Zähler sinkt nicht: Streichungen wirken erst in der
-- Abrechnung (Zeile C1). Die Prüfansicht zeigt keine Namen und keine Adressen.

create table public.teilnahme_streichung (
  nr bigint generated always as identity primary key,
  teilnahme_id uuid not null references public.teilnahme (id),
  art text not null check (art in ('gestrichen', 'aufgehoben')),
  -- Feste Liste, kein Freitext (Regel 2). Pflicht genau bei gestrichen.
  grund text check (grund in ('wegwerf', 'haeufung', 'muster', 'hinweis')),
  betreiber_id uuid not null references public.betreiber (id),
  zeitpunkt timestamptz not null default now(),
  check ((art = 'gestrichen') = (grund is not null))
);

create index teilnahme_streichung_teilnahme on public.teilnahme_streichung (teilnahme_id, nr desc);

create or replace function intern.sperre_teilnahme_streichung() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Eine Streichung ist ein Nachweis. Sie wird nur angefügt, nie geändert oder gelöscht.'
    using errcode = 'restrict_violation';
end
$$;

revoke all on function intern.sperre_teilnahme_streichung() from public, anon, authenticated, service_role;

create trigger teilnahme_streichung_nur_anfuegen
  before update or delete on public.teilnahme_streichung
  for each row execute function intern.sperre_teilnahme_streichung();
create trigger teilnahme_streichung_nicht_leeren
  before truncate on public.teilnahme_streichung
  for each statement execute function intern.sperre_teilnahme_streichung();

-- RLS an und erzwungen, keine Rechte für irgendeine Rolle der Anwendung (Regel 4).
alter table public.teilnahme_streichung enable row level security;
alter table public.teilnahme_streichung force row level security;
revoke all on table public.teilnahme_streichung from public, anon, authenticated, service_role;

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
  'pruefansicht_angezeigt'
));

-- Stand der Streichung einer Teilnahme: der Eintrag mit der höchsten nr, oder null.
create or replace function intern.streichung(p_teilnahme uuid)
returns table (art text, grund text)
language sql stable
set search_path = ''
as $$
  select s.art, s.grund from public.teilnahme_streichung s
  where s.teilnahme_id = p_teilnahme order by s.nr desc limit 1
$$;

revoke all on function intern.streichung(uuid) from public, anon, authenticated, service_role;

-- Auffälligkeiten der zählenden Teilnahmen einer Fassung (Abschnitt 4, H3). Die Schwellen stehen
-- nur hier: IP-Prüfwert mindestens 3-mal unter den zählenden Teilnahmen der ganzen Aktion,
-- Bestätigung weniger als 10 Sekunden nach der (letzten) Anmeldung, nie davor. Sie entscheiden nichts, sie
-- zeigen nur an. ip_gruppe ist eine Nummer je IP-Prüfwert innerhalb der Aktion, nie der Wert selbst.
create or replace function intern.auffaelligkeiten(p_aktion_je_verein_id uuid)
returns table (
  teilnahme_id uuid, wegwerf boolean, ip_haeufung boolean, schnell boolean,
  ip_gruppe integer, ip_anzahl integer, ip_erste timestamptz, ip_letzte timestamptz,
  streichung text, grund text
)
language sql stable
set search_path = ''
as $$
  with aktion as (
    select av.aktion_id from public.aktion_je_verein av where av.id = p_aktion_je_verein_id
  ),
  alle as (
    select t.id, t.aktion_je_verein_id, t.pruef_ip_wert, t.pruef_wegwerf, t.angemeldet_am, t.bestaetigt_am
    from public.aktion_je_verein av2
    cross join lateral intern.zaehlende_teilnahme_ids(av2.id) i
    join public.teilnahme t on t.id = i.id
    where av2.aktion_id = (select aktion_id from aktion)
  ),
  ip as (
    select a.pruef_ip_wert, count(*)::integer as anzahl, min(a.bestaetigt_am) as erste, max(a.bestaetigt_am) as letzte,
           dense_rank() over (order by min(a.bestaetigt_am), a.pruef_ip_wert)::integer as gruppe
    from alle a where a.pruef_ip_wert is not null
    group by a.pruef_ip_wert having count(*) >= 3
  )
  select a.id,
         coalesce(a.pruef_wegwerf, false),
         ip.pruef_ip_wert is not null,
         a.bestaetigt_am >= a.angemeldet_am and a.bestaetigt_am < a.angemeldet_am + interval '10 seconds',
         ip.gruppe, ip.anzahl, ip.erste, ip.letzte,
         s.art, s.grund
  from alle a
  left join ip on ip.pruef_ip_wert = a.pruef_ip_wert
  left join lateral intern.streichung(a.id) s on true
  where a.aktion_je_verein_id = p_aktion_je_verein_id
$$;

revoke all on function intern.auffaelligkeiten(uuid) from public, anon, authenticated, service_role;

-- Prüfansicht je Aktion und Verein (Abschnitt 4): je zählende Teilnahme Kennung, Kurznummer,
-- Domain, Zeitpunkte, Auffälligkeiten und Stand der Streichung. Nie Vorname, Nachname, Adresse
-- oder IP-Prüfwert. Ein Aufruf ergibt einen Protokolleintrag (wie "angezeigt"), weil sie Domains
-- zeigt. Ohne gültige Sitzung oder für eine unbekannte Fassung: null.
create or replace function intern.betreiber_pruefansicht(p_sitzung_pruefwert text, p_adressen text[], p_aktion_je_verein uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false);
  v_av public.aktion_je_verein%rowtype;
  v_aktion public.aktion%rowtype;
begin
  if v_betreiber is null then
    return null;
  end if;
  select av.* into v_av from public.aktion_je_verein av where av.id = p_aktion_je_verein;
  if not found then
    return null;
  end if;
  select a.* into strict v_aktion from public.aktion a where a.id = v_av.aktion_id;
  -- Next.js rendert eine Seite unter Umständen zweimal: höchstens ein Eintrag je 5 Sekunden.
  perform pg_advisory_xact_lock(hashtextextended('pruefansicht:' || v_betreiber || ':' || v_av.id, 0));
  if not exists (
    select 1 from public.betreiber_protokoll p
    where p.betreiber_id = v_betreiber and p.handlung = 'pruefansicht_angezeigt'
      and p.objekte = array[v_av.verein_id, v_av.id] and p.zeitpunkt > clock_timestamp() - interval '5 seconds'
  ) then
    insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
      values (v_betreiber, 'pruefansicht_angezeigt', array[v_av.verein_id, v_av.id]);
  end if;
  return jsonb_build_object(
    'aktion_id', v_aktion.id,
    'aktion', v_aktion.titel,
    'aktion_je_verein_id', v_av.id,
    'verein', (select v.name from public.verein v where v.id = v_av.verein_id),
    'status', v_aktion.status,
    'beginn', v_aktion.beginn,
    'teilnahmen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id,
        'kurznummer', left(t.id::text, 6),
        'domain', t.pruef_domain,
        'angemeldet_am', t.angemeldet_am,
        'bestaetigt_am', t.bestaetigt_am,
        'wegwerf', x.wegwerf,
        'ip_haeufung', x.ip_haeufung,
        'ip_gruppe', x.ip_gruppe,
        'ip_anzahl', x.ip_anzahl,
        'ip_erste', x.ip_erste,
        'ip_letzte', x.ip_letzte,
        'schnell', x.schnell,
        'streichung', x.streichung,
        'grund', x.grund
      ) order by t.bestaetigt_am, t.id)
      from intern.auffaelligkeiten(v_av.id) x
      join public.teilnahme t on t.id = x.teilnahme_id
    ), '[]'::jsonb)
  );
end
$$;

-- Streichen je Teilnahme oder je Gruppe (Abschnitt 4). Die Kennungen kommen aus dem Formular, so
-- wie die Ansicht sie gezeigt hat; die Gruppe wird nicht neu gerechnet. Unter der Sperre der
-- Aktion: nur freigeschaltet und ab dem Beginn, jede Kennung eine zählende Teilnahme dieser
-- Fassung und nicht schon gestrichen. Sonst scheitert alles. Eigene Fehlercodes: HTF26 nicht
-- gefunden, HTF27 vor dem Beginn oder nicht freigeschaltet, HTF28 Teilnahme passt nicht oder ist
-- schon gestrichen. Ergebnis: Zahl der Streichungen, oder null ohne gültige Sitzung.
create or replace function intern.betreiber_streichen(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion_je_verein uuid, p_teilnahmen uuid[], p_grund text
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
    raise exception 'Streichen geht erst ab dem Beginn einer freigeschalteten Aktion.' using errcode = 'HTF27';
  end if;
  select array_agg(distinct x order by x) into v_ids from unnest(p_teilnahmen) x;
  if v_ids is null or exists (
    select 1 from unnest(v_ids) x
    where x not in (select i.id from intern.zaehlende_teilnahme_ids(v_av.id) i)
       or (select s.art from intern.streichung(x) s) = 'gestrichen'
  ) then
    raise exception 'Mindestens eine Teilnahme ist keine zählende Teilnahme dieses Vereins oder schon gestrichen.'
      using errcode = 'HTF28';
  end if;
  insert into public.teilnahme_streichung (teilnahme_id, art, grund, betreiber_id)
    select x, 'gestrichen', p_grund, v_betreiber from unnest(v_ids) x;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'teilnahme_gestrichen', array[v_av.verein_id, v_av.id] || v_ids);
  return jsonb_build_object('gestrichen', cardinality(v_ids));
end
$$;

-- Aufheben nur je Teilnahme, nur wenn sie gerade gestrichen ist, unter denselben Bedingungen.
create or replace function intern.betreiber_streichung_aufheben(
  p_sitzung_pruefwert text, p_adressen text[], p_teilnahme uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_aktion public.aktion%rowtype;
  v_t public.teilnahme%rowtype;
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.* into v_aktion from public.aktion a
    where a.id = (select t.aktion_id from public.teilnahme t where t.id = p_teilnahme)
    for no key update;
  if not found then
    raise exception 'Diese Teilnahme gibt es nicht.' using errcode = 'HTF26';
  end if;
  select t.* into strict v_t from public.teilnahme t where t.id = p_teilnahme;
  if v_aktion.status <> 'freigeschaltet' or now() < v_aktion.beginn then
    raise exception 'Aufheben geht erst ab dem Beginn einer freigeschalteten Aktion.' using errcode = 'HTF27';
  end if;
  if (select s.art from intern.streichung(v_t.id) s) is distinct from 'gestrichen' then
    raise exception 'Diese Teilnahme ist nicht gestrichen.' using errcode = 'HTF28';
  end if;
  insert into public.teilnahme_streichung (teilnahme_id, art, betreiber_id) values (v_t.id, 'aufgehoben', v_betreiber);
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'streichung_aufgehoben', array[v_t.verein_id, v_t.aktion_je_verein_id, v_t.id]);
  return jsonb_build_object('aktion_je_verein_id', v_t.aktion_je_verein_id);
end
$$;

revoke all on function intern.betreiber_pruefansicht(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_streichen(text, text[], uuid, uuid[], text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_streichung_aufheben(text, text[], uuid) from public, anon, authenticated, service_role;
grant execute on function intern.betreiber_pruefansicht(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_streichen(text, text[], uuid, uuid[], text) to betreiber_zugang;
grant execute on function intern.betreiber_streichung_aufheben(text, text[], uuid) to betreiber_zugang;

-- Aktion im Betreiberbereich: je Verein dazu die Zahl offener Auffälligkeiten (auffällig und noch
-- ohne Entscheidung; eine aufgehobene Streichung gilt als geprüft). Sonst unverändert gegenüber 20261209100000_ueberblick.sql; die Rechte bleiben.
create or replace function intern.betreiber_aktion(p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_seite jsonb;
begin
  if intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false) is null then
    return null;
  end if;
  select jsonb_build_object(
    'id', a.id,
    'sponsor_id', a.sponsor_id,
    'sponsor', s.name,
    'titel', a.titel,
    'region', a.region,
    'kampagnentyp', a.kampagnentyp,
    'status', a.status,
    'zustand', intern.aktion_zustand(a.status, a.beginn, a.ende),
    'hoechstzahl_vereine', a.hoechstzahl_vereine,
    'frist_freigabe_name_tage', a.frist_freigabe_name_tage,
    'beginn', a.beginn,
    'ende', a.ende,
    'nachfrist_stunden', a.nachfrist_stunden,
    'frist_unbestaetigt_tage', a.frist_unbestaetigt_tage,
    'pruef_frist_tage', a.pruef_frist_tage,
    'loeschfrist_ohne_werbung_tage', a.loeschfrist_ohne_werbung_tage,
    'werbe_einwilligung', a.werbe_einwilligung,
    'altersabfrage', a.altersabfrage,
    'mindestalter', a.mindestalter,
    'verlosung', a.verlosung,
    'verlosung_an_werbung_gekoppelt', a.verlosung_an_werbung_gekoppelt,
    'text_datenschutz_id', a.text_datenschutz_id,
    'text_werbung_id', a.text_werbung_id,
    'text_verlosung_id', a.text_verlosung_id,
    'betrag_cent', g.betrag_cent,
    'obergrenze_cent', g.obergrenze_cent,
    -- Für die Höchstzahl zählen alle außer den im Entwurf zurückgezogenen (Abschnitt 4).
    'vereine_gezaehlt', intern.vereine_gezaehlt(a.id),
    'vereine', coalesce((
      select jsonb_agg(jsonb_build_object(
        'aktion_je_verein_id', av.id,
        'verein_id', v.id,
        'name', v.name,
        'kennung', av.kennung,
        'zugesagt', av.zugesagt_am is not null,
        'zurueckgezogen', exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id),
        -- Noch nicht eingeladen: kein Protokolleintrag mit dieser aktion_je_verein (Abschnitt 3).
        'eingeladen', exists (
          select 1 from public.betreiber_protokoll p where p.handlung = 'eingeladen' and av.id = any(p.objekte)),
        'ansprechperson', exists (
          select 1 from public.ansprechperson ap where ap.verein_id = v.id and ap.ersetzt_am is null),
        'teilnahmen', z.n,
        'teilnahmen_7_tage', z.sieben,
        'letzte_teilnahme', z.letzte,
        'auffaellig', (select count(*)::integer from intern.auffaelligkeiten(av.id) x
                       where (x.wegwerf or x.ip_haeufung or x.schnell) and x.streichung is null)
      ) order by v.name, av.id)
      from public.aktion_je_verein av join public.verein v on v.id = av.verein_id
      -- Alle Zahlen aus der einen Menge der zählenden Teilnahmen (Regel 10).
      cross join lateral (
        select count(*)::integer as n,
               count(*) filter (where t.bestaetigt_am >= now() - interval '7 days')::integer as sieben,
               max(t.bestaetigt_am) as letzte
        from intern.zaehlende_teilnahme_ids(av.id) i
        join public.teilnahme t on t.id = i.id
      ) z
      where av.aktion_id = a.id
    ), '[]'::jsonb),
    'verfuegbar', coalesce((
      select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'kurzname', v.kurzname) order by v.name, v.id)
      from public.verein v
      where not exists (select 1 from public.aktion_je_verein av where av.aktion_id = a.id and av.verein_id = v.id)
    ), '[]'::jsonb)
  ) || intern.betreiber_auswahl()
  into v_seite
  from public.aktion a
  join public.sponsor s on s.id = a.sponsor_id
  left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
  where a.id = p_aktion;
  return v_seite;
end
$$;
