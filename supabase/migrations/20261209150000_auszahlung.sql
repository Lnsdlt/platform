-- Bauschritt 4b, Pull Request D: Korrekturen nach dem Stichtag und Auszahlungsliste
-- (docs/plan-bauschritt-4b.md, Abschnitte 2, 6, 7 und 8, B5, B8, H9).
--
-- - abrechnung_korrektur: je Verein der Abrechnung ein Betrag mit Vorzeichen, nie 0, mit Grund
--   aus fester Liste. Die Summe je Verein fällt nie unter 0 (geprüft unter der Sperre der Zeile).
-- - auszahlung_vermerk: Vermerk mit Datum und Betrag mit Vorzeichen, nie 0. Plus für ausgezahlt,
--   minus für zurückerhalten oder als Gegenbuchung. Keine Zahlung, keine Bankdaten (Regel 13).
-- - Beide nur anfügen (Regel 12), RLS ohne Rechte, nur über SECURITY-DEFINER-Hüllen (Regel 4).
-- - Offen je Verein = Summe minus alle Vermerke, immer aus den Einträgen gerechnet (Regel 10).

create table public.abrechnung_korrektur (
  id uuid primary key default gen_random_uuid(),
  abrechnung_verein_id uuid not null references public.abrechnung_verein (id),
  betrag_cent integer not null check (betrag_cent <> 0),
  grund text not null check (grund in ('nachzahlung', 'rueckforderung', 'fehler_abrechnung', 'sonstiges')),
  betreiber_id uuid not null references public.betreiber (id),
  zeitpunkt timestamptz not null default now()
);

create table public.auszahlung_vermerk (
  id uuid primary key default gen_random_uuid(),
  abrechnung_verein_id uuid not null references public.abrechnung_verein (id),
  betrag_cent integer not null check (betrag_cent <> 0),
  datum date not null,
  betreiber_id uuid not null references public.betreiber (id),
  zeitpunkt timestamptz not null default now()
);

create index abrechnung_korrektur_verein on public.abrechnung_korrektur (abrechnung_verein_id);
create index auszahlung_vermerk_verein on public.auszahlung_vermerk (abrechnung_verein_id);

create trigger abrechnung_korrektur_nur_anfuegen
  before update or delete on public.abrechnung_korrektur
  for each row execute function intern.sperre_abrechnung();
create trigger abrechnung_korrektur_nicht_leeren
  before truncate on public.abrechnung_korrektur
  for each statement execute function intern.sperre_abrechnung();
create trigger auszahlung_vermerk_nur_anfuegen
  before update or delete on public.auszahlung_vermerk
  for each row execute function intern.sperre_abrechnung();
create trigger auszahlung_vermerk_nicht_leeren
  before truncate on public.auszahlung_vermerk
  for each statement execute function intern.sperre_abrechnung();

alter table public.abrechnung_korrektur enable row level security;
alter table public.abrechnung_korrektur force row level security;
revoke all on table public.abrechnung_korrektur from public, anon, authenticated, service_role;
alter table public.auszahlung_vermerk enable row level security;
alter table public.auszahlung_vermerk force row level security;
revoke all on table public.auszahlung_vermerk from public, anon, authenticated, service_role;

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
  'auszahlung_vermerkt'
));

-- ---- Summen je Verein der Abrechnung ----

-- Korrekturen, Summe, Vermerke und offen in Cent, in bigint gerechnet. Eine Definition für Liste,
-- Prüfung beim Eintragen, Vereinsbereich und Startseite.
create function intern.auszahlung_summen(p_abrechnung_verein uuid)
returns table (korrekturen_cent bigint, summe_cent bigint, vermerkt_cent bigint, offen_cent bigint)
language sql stable
set search_path = ''
as $$
  select k.s, rv.grundbetrag_cent + k.s, v.s, rv.grundbetrag_cent + k.s - v.s
  from public.abrechnung_verein rv
  cross join lateral (
    select coalesce(sum(x.betrag_cent), 0)::bigint as s from public.abrechnung_korrektur x
    where x.abrechnung_verein_id = rv.id) k
  cross join lateral (
    select coalesce(sum(x.betrag_cent), 0)::bigint as s from public.auszahlung_vermerk x
    where x.abrechnung_verein_id = rv.id) v
  where rv.id = p_abrechnung_verein
$$;

-- Letzter Vermerk eines Vereins: nach Datum, bei gleichem Datum der zuletzt eingetragene.
create function intern.letzter_vermerk(p_abrechnung_verein uuid)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object('datum', v.datum, 'betrag_cent', v.betrag_cent)
  from public.auszahlung_vermerk v
  where v.abrechnung_verein_id = p_abrechnung_verein
  order by v.datum desc, v.zeitpunkt desc, v.id desc
  limit 1
$$;

-- ---- Hüllen für betreiber_zugang ----

-- Korrektur eintragen. Sperrt die Zeile des Vereins, damit gleichzeitige Korrekturen die Summe
-- nicht gemeinsam unter 0 drücken. Fehlercodes: HTF26 nicht gefunden, HTF31 Summe unter 0.
-- Ohne gültige Sitzung: null.
create function intern.betreiber_korrektur_eintragen(
  p_sitzung_pruefwert text, p_adressen text[], p_abrechnung_verein uuid, p_betrag_cent integer, p_grund text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_rv public.abrechnung_verein%rowtype;
  v_aktion uuid;
  v_id uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select rv.* into v_rv from public.abrechnung_verein rv where rv.id = p_abrechnung_verein for update;
  if not found then
    raise exception 'Diese Zeile der Abrechnung gibt es nicht.' using errcode = 'HTF26';
  end if;
  if (select s.summe_cent from intern.auszahlung_summen(v_rv.id) s) + p_betrag_cent < 0 then
    raise exception 'Die Summe des Vereins darf nicht unter 0 fallen.' using errcode = 'HTF31';
  end if;
  insert into public.abrechnung_korrektur (abrechnung_verein_id, betrag_cent, grund, betreiber_id)
    values (v_rv.id, p_betrag_cent, p_grund, v_betreiber) returning id into v_id;
  select r.aktion_id into v_aktion from public.abrechnung r where r.id = v_rv.abrechnung_id;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'korrektur_eingetragen', array[v_aktion, v_rv.aktion_je_verein_id, v_id]);
  return jsonb_build_object('id', v_id);
end
$$;

-- Vermerk zur Auszahlung. Datum frühestens am Tag des Einfrierens, spätestens heute, beides nach
-- Europe/Berlin. Fehlercodes: HTF26 nicht gefunden, HTF32 Datum außerhalb. Ohne Sitzung: null.
create function intern.betreiber_auszahlung_vermerken(
  p_sitzung_pruefwert text, p_adressen text[], p_abrechnung_verein uuid, p_betrag_cent integer, p_datum date
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_rv public.abrechnung_verein%rowtype;
  v_abrechnung public.abrechnung%rowtype;
  v_id uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select rv.* into v_rv from public.abrechnung_verein rv where rv.id = p_abrechnung_verein for update;
  if not found then
    raise exception 'Diese Zeile der Abrechnung gibt es nicht.' using errcode = 'HTF26';
  end if;
  select r.* into strict v_abrechnung from public.abrechnung r where r.id = v_rv.abrechnung_id;
  if p_datum < (v_abrechnung.zeitpunkt at time zone 'Europe/Berlin')::date
     or p_datum > (now() at time zone 'Europe/Berlin')::date then
    raise exception 'Das Datum liegt vor dem Einfrieren oder in der Zukunft.' using errcode = 'HTF32';
  end if;
  insert into public.auszahlung_vermerk (abrechnung_verein_id, betrag_cent, datum, betreiber_id)
    values (v_rv.id, p_betrag_cent, p_datum, v_betreiber) returning id into v_id;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'auszahlung_vermerkt', array[v_abrechnung.aktion_id, v_rv.aktion_je_verein_id, v_id]);
  return jsonb_build_object('id', v_id);
end
$$;

-- Auszahlungsliste einer Aktion (Abschnitt 8): eine Zeile je Verein der Abrechnung, auch mit 0 €.
-- Nur Zahlen und Namen der Vereine, keine Personendaten. Vor dem Einfrieren 'vereine' null. Ohne
-- gültige Sitzung oder für eine unbekannte Aktion: null.
create function intern.betreiber_auszahlungsliste(p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_aktion public.aktion%rowtype;
  v_abrechnung public.abrechnung%rowtype;
begin
  if intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false) is null then
    return null;
  end if;
  select a.* into v_aktion from public.aktion a where a.id = p_aktion;
  if not found then
    return null;
  end if;
  select r.* into v_abrechnung from public.abrechnung r where r.aktion_id = p_aktion;
  return jsonb_build_object(
    'aktion_id', v_aktion.id,
    'titel', v_aktion.titel,
    'eingefroren_am', v_abrechnung.zeitpunkt,
    'vereine', case when v_abrechnung.id is not null then coalesce((
      select jsonb_agg(jsonb_build_object(
        'abrechnung_verein_id', rv.id,
        'verein', v.name,
        'kennung', av.kennung,
        'gezaehlt', rv.gezaehlt,
        'gestrichen', rv.gestrichen,
        'grundbetrag_cent', rv.grundbetrag_cent,
        'korrekturen_cent', s.korrekturen_cent,
        'summe_cent', s.summe_cent,
        'vermerkt_cent', s.vermerkt_cent,
        'offen_cent', s.offen_cent,
        'letzter_vermerk', intern.letzter_vermerk(rv.id),
        'korrekturen', coalesce((
          select jsonb_agg(jsonb_build_object('betrag_cent', k.betrag_cent, 'grund', k.grund, 'zeitpunkt', k.zeitpunkt)
            order by k.zeitpunkt, k.id)
          from public.abrechnung_korrektur k where k.abrechnung_verein_id = rv.id), '[]'::jsonb),
        'vermerke', coalesce((
          select jsonb_agg(jsonb_build_object('datum', x.datum, 'betrag_cent', x.betrag_cent, 'zeitpunkt', x.zeitpunkt)
            order by x.datum, x.zeitpunkt, x.id)
          from public.auszahlung_vermerk x where x.abrechnung_verein_id = rv.id), '[]'::jsonb)
      ) order by v.name, rv.id)
      from public.abrechnung_verein rv
      join public.aktion_je_verein av on av.id = rv.aktion_je_verein_id
      join public.verein v on v.id = av.verein_id
      cross join lateral intern.auszahlung_summen(rv.id) s
      where rv.abrechnung_id = v_abrechnung.id
    ), '[]'::jsonb) end
  );
end
$$;

-- ---- Verein: eigener Stand mit Korrekturen und Vermerk (Abschnitt 6) ----

-- Wie in C2, dazu Korrekturen mit Grund, Summe, offen und der letzte Vermerk. Weiter nur Zahlen.
create or replace function intern.abrechnung_des_vereins(p_aktion_je_verein uuid)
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
        where st.art = 'gestrichen' group by st.grund) g), '{}'::jsonb),
    'korrekturen', coalesce((
      select jsonb_agg(jsonb_build_object('betrag_cent', k.betrag_cent, 'grund', k.grund, 'zeitpunkt', k.zeitpunkt)
        order by k.zeitpunkt, k.id)
      from public.abrechnung_korrektur k where k.abrechnung_verein_id = rv.id), '[]'::jsonb),
    'summe_cent', s.summe_cent,
    'offen_cent', s.offen_cent,
    'letzter_vermerk', intern.letzter_vermerk(rv.id)
  )
  from public.abrechnung_verein rv
  cross join lateral intern.auszahlung_summen(rv.id) s
  where rv.aktion_je_verein_id = p_aktion_je_verein
$$;

-- ---- Startseite: Zahl der Vereine je Aktion mit offenem Betrag ungleich 0 (Abschnitt 8) ----

-- Wie in C1b (20261209130000_abrechnung_lauf.sql), dazu 'offene_auszahlungen'.
create or replace function intern.betreiber_startseite(p_sitzung_pruefwert text, p_adressen text[])
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_id uuid := intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false);
begin
  if v_id is null then
    return null;
  end if;
  return jsonb_build_object(
    'mail', (select b.mail from public.betreiber b where b.id = v_id),
    'sitzung_laeuft_ab', (select s.laeuft_ab from public.betreiber_sitzung s where s.pruefwert = p_sitzung_pruefwert),
    'ereignisse', coalesce((
      select jsonb_agg(jsonb_build_object(
        'zeitpunkt', p.zeitpunkt, 'handlung', p.handlung, 'betreiber_id', p.betreiber_id, 'objekte', p.objekte)
        order by p.zeitpunkt desc)
      from (
        select * from public.betreiber_protokoll p
        where p.handlung in ('angemeldet', 'totp_eingerichtet', 'entfernt', 'zurueckgesetzt', 'gesperrt_fehlversuche')
        order by p.zeitpunkt desc limit 10
      ) p), '[]'::jsonb),
    'einstellungen', (select to_jsonb(b) - 'id' from public.betrieb_einstellung b),
    'letzter_fristenlauf', (select max(l.zeitpunkt) from public.fristen_lauf l),
    -- Überblick (Plan 4b, Abschnitt 3): freigeschaltete Aktionen ohne Abrechnung mit den zählenden Teilnahmen je
    -- Verein. Betrag und nächste Frist rechnet die Anwendung. Keine Personendaten.
    'aktionen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'titel', a.titel, 'kampagnentyp', a.kampagnentyp,
        'beginn', a.beginn, 'ende', a.ende, 'nachfrist_stunden', a.nachfrist_stunden,
        'pruef_frist_tage', a.pruef_frist_tage,
        'betrag_cent', g.betrag_cent, 'obergrenze_cent', g.obergrenze_cent,
        'teilnahmen', coalesce((
          select jsonb_agg(intern.zaehlende_teilnahmen(av.id) order by av.id)
          from public.aktion_je_verein av where av.aktion_id = a.id), '[]'::jsonb)
      ) order by a.ende, a.id)
      from public.aktion a
      left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
      where a.status = 'freigeschaltet'
        and not exists (select 1 from public.abrechnung r where r.aktion_id = a.id)
    ), '[]'::jsonb),
    -- Abgerechnete Aktionen mit Vereinen, deren offener Betrag nicht 0 ist.
    'offene_auszahlungen', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'titel', x.titel, 'vereine', x.n) order by x.titel, x.id)
      from (
        select a.id, a.titel, count(*)::integer as n
        from public.abrechnung r
        join public.aktion a on a.id = r.aktion_id
        join public.abrechnung_verein rv on rv.abrechnung_id = r.id
        cross join lateral intern.auszahlung_summen(rv.id) s
        where s.offen_cent <> 0
        group by a.id, a.titel
      ) x
    ), '[]'::jsonb)
  );
end
$$;

revoke all on function intern.auszahlung_summen(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.letzter_vermerk(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_korrektur_eintragen(text, text[], uuid, integer, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_auszahlung_vermerken(text, text[], uuid, integer, date)
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_auszahlungsliste(text, text[], uuid)
  from public, anon, authenticated, service_role;

grant execute on function intern.betreiber_korrektur_eintragen(text, text[], uuid, integer, text) to betreiber_zugang;
grant execute on function intern.betreiber_auszahlung_vermerken(text, text[], uuid, integer, date) to betreiber_zugang;
grant execute on function intern.betreiber_auszahlungsliste(text, text[], uuid) to betreiber_zugang;
