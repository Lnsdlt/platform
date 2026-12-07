-- Bauschritt 4b, Zeile C1a: Einfrieren am Stichtag (docs/plan-bauschritt-4b.md, Abschnitte 1, 2
-- und 5).
--
-- Bedingungen an die Aktion als CHECK, damit vor dem Einfrieren ein Fenster zum Prüfen bleibt
-- und der Teil fans nicht vor dem Einfrieren löscht [H1]. Die Abrechnung hält je Verein gezählt,
-- gestrichen und Grundbetrag fest, nur angefügt (Regel 12). Gerechnet wird aus teilnahme und
-- teilnahme_streichung (Regel 10), in ganzen Cent (Regel 14). Nach dem Einfrieren lehnen
-- Streichen und Aufheben ab. Der Teil abrechnung im täglichen Lauf kommt mit C1b.

-- Bestehende Aktionen sind Testdaten; ein Verstoß bricht die Migration ab.
alter table public.aktion add constraint aktion_pruef_frist_check
  check (pruef_frist_tage::bigint * 24 > nachfrist_stunden::bigint + 1);
alter table public.aktion add constraint aktion_loeschfrist_check
  check (loeschfrist_ohne_werbung_tage >= pruef_frist_tage);

-- Ende der Prüffrist: die eine Definition (Abschnitt 1).
create function intern.pruef_ende(p_aktion uuid)
returns timestamptz
language sql stable
set search_path = ''
as $$
  select a.ende + make_interval(days => a.pruef_frist_tage) from public.aktion a where a.id = p_aktion
$$;

-- Frühester Zeitpunkt zum Einfrieren: Ende plus Nachfrist plus 1 Stunde Abstand [H4].
create function intern.einfrieren_ab(p_aktion uuid)
returns timestamptz
language sql stable
set search_path = ''
as $$
  select a.ende + make_interval(hours => a.nachfrist_stunden + 1) from public.aktion a where a.id = p_aktion
$$;

revoke all on function intern.pruef_ende(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.einfrieren_ab(uuid) from public, anon, authenticated, service_role;

create table public.abrechnung (
  id uuid primary key default gen_random_uuid(),
  aktion_id uuid not null unique references public.aktion (id),
  zeitpunkt timestamptz not null default now(),
  art text not null check (art in ('hand', 'automatisch')),
  betreiber_id uuid references public.betreiber (id),
  check ((art = 'hand') = (betreiber_id is not null))
);

create table public.abrechnung_verein (
  id uuid primary key default gen_random_uuid(),
  abrechnung_id uuid not null references public.abrechnung (id),
  aktion_je_verein_id uuid not null references public.aktion_je_verein (id),
  gezaehlt integer not null check (gezaehlt >= 0),
  gestrichen integer not null check (gestrichen >= 0),
  grundbetrag_cent integer not null check (grundbetrag_cent >= 0),
  unique (abrechnung_id, aktion_je_verein_id)
);

create or replace function intern.sperre_abrechnung() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Eine Abrechnung ist eingefroren. Sie wird nur angefügt, nie geändert oder gelöscht.'
    using errcode = 'restrict_violation';
end
$$;

revoke all on function intern.sperre_abrechnung() from public, anon, authenticated, service_role;

create trigger abrechnung_nur_anfuegen
  before update or delete on public.abrechnung
  for each row execute function intern.sperre_abrechnung();
create trigger abrechnung_nicht_leeren
  before truncate on public.abrechnung
  for each statement execute function intern.sperre_abrechnung();
create trigger abrechnung_verein_nur_anfuegen
  before update or delete on public.abrechnung_verein
  for each row execute function intern.sperre_abrechnung();
create trigger abrechnung_verein_nicht_leeren
  before truncate on public.abrechnung_verein
  for each statement execute function intern.sperre_abrechnung();

-- RLS an und erzwungen, keine Rechte für irgendeine Rolle der Anwendung (Regel 4).
alter table public.abrechnung enable row level security;
alter table public.abrechnung force row level security;
revoke all on table public.abrechnung from public, anon, authenticated, service_role;
alter table public.abrechnung_verein enable row level security;
alter table public.abrechnung_verein force row level security;
revoke all on table public.abrechnung_verein from public, anon, authenticated, service_role;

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
  'abrechnung_eingefroren'
));

-- Grundbetrag des Kampagnentyps "Geld je Teilnahme": gezählt mal Betrag, höchstens die Obergrenze.
-- Das Produkt in bigint, das Ergebnis passt wegen der Obergrenze in integer. Dieselbe Rechnung wie
-- src/kampagnentypen/geld-je-teilnahme.ts; ein Test vergleicht beide für viele Fälle (Regel 10).
create function intern.abrechnung_geld_je_teilnahme(p_gezaehlt integer, p_betrag_cent integer, p_obergrenze_cent integer)
returns integer
language sql immutable strict
set search_path = ''
as $$
  select least(p_gezaehlt::bigint * p_betrag_cent, p_obergrenze_cent::bigint)::integer
$$;

revoke all on function intern.abrechnung_geld_je_teilnahme(integer, integer, integer) from public, anon, authenticated, service_role;

-- Einfrieren (Abschnitt 5) unter der Sperre der Aktion: nur freigeschaltet, ab einfrieren_ab, nur
-- ohne Abrechnung. Je Verein mit Zusage, ohne die im Entwurf zurückgezogenen, mit den nach der
-- Freischaltung zurückgezogenen. Fehlercodes: HTF26 nicht gefunden, HTF29 schon eingefroren,
-- HTF30 zu früh oder nicht freigeschaltet. Protokoll mit leerer betreiber_id beim Lauf.
create function intern.abrechnung_einfrieren(p_aktion uuid, p_art text, p_betreiber uuid)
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
  insert into public.abrechnung_verein (abrechnung_id, aktion_je_verein_id, gezaehlt, gestrichen, grundbetrag_cent)
    select v_abrechnung, av.id, z.gezaehlt, z.gestrichen,
           intern.abrechnung_geld_je_teilnahme(z.gezaehlt, v_geld.betrag_cent, v_geld.obergrenze_cent)
    from public.aktion_je_verein av
    cross join lateral (
      select count(*) filter (where s.art is distinct from 'gestrichen')::integer as gezaehlt,
             count(*) filter (where s.art = 'gestrichen')::integer as gestrichen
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

revoke all on function intern.abrechnung_einfrieren(uuid, text, uuid) from public, anon, authenticated, service_role;

-- Einfrieren von Hand im Betreiberbereich. Ohne gültige Sitzung: null.
create function intern.betreiber_abrechnung_einfrieren(p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
begin
  if v_betreiber is null then
    return null;
  end if;
  return intern.abrechnung_einfrieren(p_aktion, 'hand', v_betreiber);
end
$$;

revoke all on function intern.betreiber_abrechnung_einfrieren(text, text[], uuid) from public, anon, authenticated, service_role;
grant execute on function intern.betreiber_abrechnung_einfrieren(text, text[], uuid) to betreiber_zugang;

-- Streichen und Aufheben: dazu die Sperre durch die Abrechnung (HTF29). Sonst unverändert gegenüber
-- 20261209110000_streichen.sql; die Rechte bleiben.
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
  if exists (select 1 from public.abrechnung r where r.aktion_id = v_aktion.id) then
    raise exception 'Die Abrechnung dieser Aktion ist eingefroren.' using errcode = 'HTF29';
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
  if exists (select 1 from public.abrechnung r where r.aktion_id = v_aktion.id) then
    raise exception 'Die Abrechnung dieser Aktion ist eingefroren.' using errcode = 'HTF29';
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


-- Prüfansicht: dazu abgerechnet und die gestrichenen Teilnahmen je Grund; nach dem Einfrieren ohne
-- Teilnahmen. Sonst unverändert gegenüber 20261209110000_streichen.sql; die Rechte bleiben.
create or replace function intern.betreiber_pruefansicht(p_sitzung_pruefwert text, p_adressen text[], p_aktion_je_verein uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false);
  v_av public.aktion_je_verein%rowtype;
  v_aktion public.aktion%rowtype;
  v_abgerechnet boolean;
begin
  if v_betreiber is null then
    return null;
  end if;
  select av.* into v_av from public.aktion_je_verein av where av.id = p_aktion_je_verein;
  if not found then
    return null;
  end if;
  select a.* into strict v_aktion from public.aktion a where a.id = v_av.aktion_id;
  v_abgerechnet := exists (select 1 from public.abrechnung r where r.aktion_id = v_aktion.id);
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
    'abgerechnet', v_abgerechnet,
    -- Gestrichene zählende Teilnahmen je Grund, vor und nach dem Einfrieren.
    'gestrichen_nach_grund', coalesce((
      select jsonb_object_agg(g.grund, g.n) from (
        select x.grund, count(*)::integer as n from intern.auffaelligkeiten(v_av.id) x
        where x.streichung = 'gestrichen' group by x.grund) g), '{}'::jsonb),
    -- Nach dem Einfrieren keine Teilnahmen mehr, nur noch Zahlen (Abschnitt 4).
    'teilnahmen', case when v_abgerechnet then '[]'::jsonb else coalesce((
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
    ), '[]'::jsonb) end
  );
end
$$;


-- Aktion im Betreiberbereich: dazu Zeitpunkt zum Einfrieren, Ende der Prüffrist, Abrechnung und je
-- Verein ihre Zahlen. Sonst unverändert gegenüber 20261209110000_streichen.sql; die Rechte bleiben.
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
    'einfrieren_ab', intern.einfrieren_ab(a.id),
    'pruef_ende', intern.pruef_ende(a.id),
    'abrechnung', (select jsonb_build_object('zeitpunkt', r.zeitpunkt, 'art', r.art)
                   from public.abrechnung r where r.aktion_id = a.id),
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
                       where (x.wegwerf or x.ip_haeufung or x.schnell) and x.streichung is null),
        'abrechnung', (select jsonb_build_object(
                         'gezaehlt', rv.gezaehlt, 'gestrichen', rv.gestrichen, 'grundbetrag_cent', rv.grundbetrag_cent)
                       from public.abrechnung_verein rv where rv.aktion_je_verein_id = av.id)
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
