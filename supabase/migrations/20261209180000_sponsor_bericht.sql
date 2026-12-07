-- Bauschritt 4b, Pull Request F: Link für den Sponsor mit Zwischenstand und Abschlussbericht
-- (docs/plan-bauschritt-4b.md, Abschnitte 2, 6 und 10; B7).
--
-- Ein Link je Aktion, erzeugt vom Betreiber nach der Freischaltung. Gespeichert wird nur der
-- Prüfwert des Tokens. Ein neuer Link widerruft den alten unter der Sperre der Aktion; der
-- Teilindex sichert, dass höchstens einer gültig ist. Vor dem Stichtag zeigt der Link den
-- Zwischenstand, danach den Abschlussbericht, gültig bis 90 Tage nach dem Stichtag.
--
-- Der Bericht enthält nur Zahlen je Verein, nie Namen, Adressen, Domains oder Zeitpunkte einzelner
-- Teilnahmen und keine Gründe von Korrekturen (Regel 7).
--
-- Eigene Fehlercodes: HTF42 Aktion nicht freigeschaltet, HTF43 Bericht nicht mehr abrufbar.

create table public.sponsor_stand_link (
  id uuid primary key default gen_random_uuid(),
  aktion_id uuid not null references public.aktion (id),
  pruefwert text not null unique check (pruefwert ~ '^[0-9a-f]{64}$'),
  erstellt_am timestamptz not null default clock_timestamp(),
  widerrufen_am timestamptz,
  betreiber_id uuid not null references public.betreiber (id),
  constraint sponsor_stand_link_zeit check (widerrufen_am is null or widerrufen_am >= erstellt_am)
);

-- Höchstens ein gültiger Link je Aktion.
create unique index sponsor_stand_link_gueltig on public.sponsor_stand_link (aktion_id) where widerrufen_am is null;

-- Nur anfügen. Ausnahme: widerrufen_am genau einmal setzen.
create or replace function intern.sperre_sponsor_stand_link() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.widerrufen_am is null and new.widerrufen_am is not null
     and new.id = old.id and new.aktion_id = old.aktion_id and new.pruefwert = old.pruefwert
     and new.erstellt_am = old.erstellt_am and new.betreiber_id = old.betreiber_id then
    return new;
  end if;
  raise exception 'Ein Sponsor-Link wird nur angefügt und einmal widerrufen.' using errcode = 'restrict_violation';
end
$$;

create trigger sponsor_stand_link_schutz
  before update or delete on public.sponsor_stand_link
  for each row execute function intern.sperre_sponsor_stand_link();
create trigger sponsor_stand_link_nicht_leeren
  before truncate on public.sponsor_stand_link
  for each statement execute function intern.sperre_sponsor_stand_link();

alter table public.sponsor_stand_link enable row level security;
alter table public.sponsor_stand_link force row level security;
revoke all on table public.sponsor_stand_link from public, anon, authenticated, service_role;

-- ---- Protokoll ----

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
  'sponsor_link_widerrufen'
));

-- ---- Bericht ----

-- Gültigkeit des Links nach dem Stichtag (B7). Vor dem Stichtag läuft er nicht ab.
create function intern.sponsor_link_gueltig_bis(p_aktion uuid)
returns timestamptz
language sql stable
set search_path = ''
as $$
  select r.zeitpunkt + interval '90 days' from public.abrechnung r where r.aktion_id = p_aktion
$$;

-- Gemeinsamer Bericht für Sponsor und Betreiber (Abschnitt 10). Vor dem Stichtag der Zwischenstand
-- aus der Menge der zählenden Teilnahmen (Regel 10) je Verein mit Zusage, ohne die im Entwurf
-- zurückgezogenen, also dieselben Vereine wie in der Abrechnung. Danach die eingefrorenen Zahlen
-- und je Verein die Summe der Korrekturen ohne Grund. Bei Verlosung nur Zeitpunkte, keine Lose.
create function intern.aktion_bericht(p_aktion uuid)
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
        where l.ziehung_id = zi.id), '[]'::jsonb)) end
  )
  from public.aktion a
  join public.sponsor s on s.id = a.sponsor_id
  left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
  left join public.abrechnung r on r.aktion_id = a.id
  left join public.verlosung_ziehung zi on zi.aktion_id = a.id
  where a.id = p_aktion
$$;

-- ---- Für sponsor_zugang ----

-- Bericht zum Link, oder null, wenn der Link unbekannt, widerrufen oder abgelaufen ist.
create function intern.sponsor_stand(p_link_pruefwert text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_aktion uuid;
  v_bis timestamptz;
begin
  select l.aktion_id into v_aktion from public.sponsor_stand_link l
    join public.aktion a on a.id = l.aktion_id
    where l.pruefwert = p_link_pruefwert and l.widerrufen_am is null and a.status = 'freigeschaltet';
  if not found then
    return null;
  end if;
  v_bis := intern.sponsor_link_gueltig_bis(v_aktion);
  if v_bis is not null and now() >= v_bis then
    return null;
  end if;
  return intern.aktion_bericht(v_aktion) || jsonb_build_object('gueltig_bis', v_bis);
end
$$;

-- ---- Hüllen für betreiber_zugang ----

-- Neuer Link: nur freigeschaltet und solange der Bericht abrufbar ist. Widerruft den alten in
-- derselben Transaktion unter der Sperre der Aktion. Ergebnis: Kennung, oder null ohne Sitzung.
create function intern.betreiber_sponsor_link_erzeugen(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid, p_link_pruefwert text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_aktion public.aktion%rowtype;
  v_bis timestamptz;
  v_link uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.* into v_aktion from public.aktion a where a.id = p_aktion for no key update;
  if not found then
    raise exception 'Diese Aktion gibt es nicht.' using errcode = 'HTF26';
  end if;
  if v_aktion.status <> 'freigeschaltet' then
    raise exception 'Einen Sponsor-Link gibt es erst nach der Freischaltung.' using errcode = 'HTF42';
  end if;
  v_bis := intern.sponsor_link_gueltig_bis(p_aktion);
  if v_bis is not null and now() >= v_bis then
    raise exception 'Der Bericht ist für den Sponsor nicht mehr abrufbar.' using errcode = 'HTF43';
  end if;
  -- Der alte Link endet still; das Protokoll nennt den neuen, der Widerruf steht in der Tabelle.
  update public.sponsor_stand_link l set widerrufen_am = clock_timestamp()
    where l.aktion_id = p_aktion and l.widerrufen_am is null;
  insert into public.sponsor_stand_link (aktion_id, pruefwert, betreiber_id)
    values (p_aktion, p_link_pruefwert, v_betreiber) returning id into v_link;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'sponsor_link_erzeugt', array[p_aktion, v_link]);
  return jsonb_build_object('id', v_link);
end
$$;

-- Gültigen Link der Aktion widerrufen. Ergebnis: ob einer widerrufen wurde, oder null ohne Sitzung.
-- Ohne Sperre der Aktion: Läuft gleichzeitig ein Erzeugen, zeigt die Seite danach den neuen Stand.
create function intern.betreiber_sponsor_link_widerrufen(p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_link uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  update public.sponsor_stand_link l set widerrufen_am = clock_timestamp()
    where l.aktion_id = p_aktion and l.widerrufen_am is null
    returning l.id into v_link;
  if v_link is null then
    return jsonb_build_object('widerrufen', false);
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'sponsor_link_widerrufen', array[p_aktion, v_link]);
  return jsonb_build_object('widerrufen', true);
end
$$;

-- Bericht im Betreiberbereich, auch ohne Sponsor-Link (Abschnitt 6), mit dem Stand des Links.
-- Vor der Freischaltung nur das. Null ohne gültige Sitzung oder für eine unbekannte Aktion.
create function intern.betreiber_bericht(p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_status text;
  v_bis timestamptz;
begin
  if intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false) is null then
    return null;
  end if;
  select a.status into v_status from public.aktion a where a.id = p_aktion;
  if not found then
    return null;
  end if;
  if v_status <> 'freigeschaltet' then
    return jsonb_build_object('aktion_id', p_aktion, 'freigeschaltet', false);
  end if;
  v_bis := intern.sponsor_link_gueltig_bis(p_aktion);
  return intern.aktion_bericht(p_aktion) || jsonb_build_object(
    'aktion_id', p_aktion,
    'freigeschaltet', true,
    'gueltig_bis', v_bis,
    'abrufbar', v_bis is null or now() < v_bis,
    'link', (select jsonb_build_object('erstellt_am', l.erstellt_am)
             from public.sponsor_stand_link l where l.aktion_id = p_aktion and l.widerrufen_am is null),
    -- Zeitpunkt des zuletzt erzeugten Links, auch widerrufen: Schlüssel für die Meldungen der Seite.
    'letzter_link_am', (select max(l.erstellt_am) from public.sponsor_stand_link l where l.aktion_id = p_aktion));
end
$$;

revoke all on function intern.sperre_sponsor_stand_link() from public, anon, authenticated, service_role;
revoke all on function intern.sponsor_link_gueltig_bis(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.aktion_bericht(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.sponsor_stand(text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_sponsor_link_erzeugen(text, text[], uuid, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_sponsor_link_widerrufen(text, text[], uuid)
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_bericht(text, text[], uuid) from public, anon, authenticated, service_role;

grant execute on function intern.sponsor_stand(text) to sponsor_zugang;
grant execute on function intern.betreiber_sponsor_link_erzeugen(text, text[], uuid, text) to betreiber_zugang;
grant execute on function intern.betreiber_sponsor_link_widerrufen(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_bericht(text, text[], uuid) to betreiber_zugang;
