-- Bauschritt 4b, Zeile C1b: Einfrieren im täglichen Lauf, Prüfmerkmale erst nach dem Einfrieren
-- löschen, Warnung zur Prüffrist auf der Startseite (docs/plan-bauschritt-4b.md, Abschnitte 1,
-- 3 und 11).
--
-- Der neue Teil abrechnung läuft als erster Teil des Laufs (src/lib/fan/fristen.ts). Der Teil
-- pruefung liegt in intern.fristen_schritt2; er bekommt an allen vier Stellen, die fällige
-- Aktionen auswählen, die Bedingung "mit Abrechnung". Die Kette der Fassungen bleibt.

-- Teil pruefung: sonst unverändert gegenüber 20261205180000_loeschen.sql; die Rechte bleiben.
create or replace function intern.fristen_schritt2(p_teil text)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_r record;
  v_anzahl integer := 0;
  v_loeschfrist_stunden integer;
begin
  if p_teil = 'unbestaetigt' then
  -- a) Unbestätigte Teilnahmen nach ihrer Frist oder nach Ende plus Nachfrist. Danach kann
  -- kein Link sie mehr bestätigen. Ein Fan ohne weitere Teilnahme wurde nur für sie angelegt.
  for v_r in
    select t.id, t.fan_id from public.teilnahme t join public.aktion a on a.id = t.aktion_id
    where t.bestaetigt_am is null
      and (t.angemeldet_am + make_interval(days => a.frist_unbestaetigt_tage) <= now()
           or a.ende + make_interval(hours => a.nachfrist_stunden) <= now())
    order by t.fan_id nulls last, t.id
  loop
    if v_r.fan_id is not null then
      perform 1 from public.fan f where f.id = v_r.fan_id for update;
    end if;
    -- Unter der Sperre noch einmal prüfen: Eine erneute Anmeldung beginnt die Frist neu.
    perform 1 from public.teilnahme t join public.aktion a on a.id = t.aktion_id
      where t.id = v_r.id and t.bestaetigt_am is null
        and (t.angemeldet_am + make_interval(days => a.frist_unbestaetigt_tage) <= now()
             or a.ende + make_interval(hours => a.nachfrist_stunden) <= now())
      for update of t;
    continue when not found;
    delete from public.einwilligung_ereignis e where e.teilnahme_id = v_r.id;
    delete from public.teilnahme t where t.id = v_r.id;
    v_anzahl := v_anzahl + 1;
    if v_r.fan_id is not null
       and not exists (select 1 from public.teilnahme t where t.fan_id = v_r.fan_id) then
      delete from public.fan f where f.id = v_r.fan_id;
    end if;
  end loop;
  return v_anzahl;
  end if;

  if p_teil = 'fans' then
  -- d) Name und Adresse von Fans ohne geltende Werbe-Einwilligung, wenn für jede ihrer
  -- Teilnahmen Ende plus Löschfrist vorbei ist [P9], frühestens nach Ende plus Nachfrist.
  for v_r in
    select f.id from public.fan f
    where not intern.werbung_aktiv(f.id) and not intern.fan_in_frist(f.id)
    order by f.id
  loop
    -- Unter der Sperre noch einmal prüfen: Inzwischen kann eine Einwilligung bestätigt sein.
    perform 1 from public.fan f where f.id = v_r.id for update;
    continue when not found or intern.werbung_aktiv(v_r.id) or intern.fan_in_frist(v_r.id);
    -- Ein Ereignis ohne Prüfwert (nur aus Daten vor dieser Migration) hält nur diesen Fan auf,
    -- nicht die übrigen Löschungen. Er bleibt stehen, bis das geklärt ist.
    begin
      perform intern.fan_entfernen(v_r.id);
      v_anzahl := v_anzahl + 1;
    exception when check_violation then
      null;
    end;
  end loop;
  return v_anzahl;
  end if;

  if p_teil = 'pruefung' then
  -- c) Nach Ende plus Prüffrist, frühestens nach Ende plus Nachfrist, damit die Doppelprüfung
  -- bis zur letzten möglichen Bestätigung greift (Regel 15): Prüfwerte der Adressen,
  -- Prüfmerkmale und die Nachweise gelöschter Fans [P6, P7]. Die Teilnahmen bleiben.
  -- Seit Plan 4b (C1b) nur für Aktionen mit Abrechnung; ohne sie bleiben die Merkmale liegen.
  -- Zuerst die Fans der betroffenen Teilnahmen sperren, aufsteigend, dann die Teilnahmen.
  perform 1 from public.fan f
    where f.id in (
      select t.fan_id from public.teilnahme t join public.aktion a on a.id = t.aktion_id
      where now() >= a.ende + make_interval(days => a.pruef_frist_tage)
        and now() >= a.ende + make_interval(hours => a.nachfrist_stunden)
        and exists (select 1 from public.abrechnung r where r.aktion_id = a.id)
        and (t.pruef_domain is not null or t.pruef_wegwerf is not null
             or t.pruef_ip_wert is not null or t.fan_neu is not null)
    )
    order by f.id for update;
  with faellig as (
    select a.id from public.aktion a
    where now() >= a.ende + make_interval(days => a.pruef_frist_tage)
      and now() >= a.ende + make_interval(hours => a.nachfrist_stunden)
      and exists (select 1 from public.abrechnung r where r.aktion_id = a.id)
  ), weg as (
    delete from public.adress_pruefwert p where p.aktion_id in (select id from faellig) returning 1
  )
  select count(*) into v_anzahl from weg;

  with faellig as (
    select a.id from public.aktion a
    where now() >= a.ende + make_interval(days => a.pruef_frist_tage)
      and now() >= a.ende + make_interval(hours => a.nachfrist_stunden)
      and exists (select 1 from public.abrechnung r where r.aktion_id = a.id)
  ), geaendert as (
    update public.teilnahme t
      set pruef_domain = null, pruef_wegwerf = null, pruef_ip_wert = null, fan_neu = null
      where t.aktion_id in (select id from faellig)
        and (t.pruef_domain is not null or t.pruef_wegwerf is not null
             or t.pruef_ip_wert is not null or t.fan_neu is not null)
      returning 1
  )
  select v_anzahl + count(*) into v_anzahl from geaendert;

  with faellig as (
    select a.id from public.aktion a
    where now() >= a.ende + make_interval(days => a.pruef_frist_tage)
      and now() >= a.ende + make_interval(hours => a.nachfrist_stunden)
      and exists (select 1 from public.abrechnung r where r.aktion_id = a.id)
  ), weg as (
    delete from public.einwilligung_ereignis e
      using public.teilnahme t
      where e.teilnahme_id = t.id and e.fan_id is null and t.aktion_id in (select id from faellig)
      returning 1
  )
  select v_anzahl + count(*) into v_anzahl from weg;
  return v_anzahl;
  end if;

  if p_teil = 'zaehler' then
  -- b) Zähler der Ratenbegrenzung nach ihrer Löschfrist [P10].
  select b.raten_loeschfrist_stunden into v_loeschfrist_stunden from public.betrieb_einstellung b;
  if found then
    with weg as (
      delete from public.anfrage_zaehler z
        where z.fenster_beginn <= now() - make_interval(hours => v_loeschfrist_stunden)
        returning 1
    )
    select count(*) into v_anzahl from weg;
  end if;
  return v_anzahl;
  end if;

  raise exception 'Unbekannter Teil der Fristen.' using errcode = 'invalid_parameter_value';
end
$$;

-- Äußerste Fassung: dazu der Teil abrechnung. Sonst unverändert gegenüber
-- 20261208120000_sponsor_freigabe.sql; die Rechte bleiben.
create or replace function intern.fristen(p_teil text)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_anzahl integer := 0;
  v_namen integer;
  v_aktion uuid;
begin
  if p_teil = 'abrechnung' then
    -- Netz (Plan 4b, Abschnitt 1): freigeschaltete Aktionen ohne Abrechnung nach dem Ende der
    -- Prüffrist. Je Aktion ein eigener Block: Scheitert eine, bleibt sie ohne Abrechnung, die
    -- Startseite warnt, und der Rest läuft weiter. Gezählt werden nur eingefrorene.
    for v_aktion in
      select a.id from public.aktion a
      where a.status = 'freigeschaltet' and intern.pruef_ende(a.id) <= now()
        and not exists (select 1 from public.abrechnung r where r.aktion_id = a.id)
      order by a.id
    loop
      begin
        perform intern.abrechnung_einfrieren(v_aktion, 'automatisch', null);
        v_anzahl := v_anzahl + 1;
      exception when others then
        -- Nur Kennung und Fehlercode, keine Meldung, damit keine Daten ins Log geraten.
        raise warning 'Einfrieren gescheitert: aktion %, sqlstate %', v_aktion, sqlstate;
      end;
    end loop;
    return v_anzahl;
  end if;
  if p_teil is distinct from 'sponsor' then
    return intern.fristen_bis_d1(p_teil);
  end if;
  update public.sponsor_freigabe_anfrage r
    set name = null, mail = null
    where r.name is not null
      and (r.verbraucht_am is not null or r.widerrufen_am is not null or r.gueltig_bis <= now());
  get diagnostics v_anzahl = row_count;
  update public.sponsor_freigabe f set name = null, name_entfernt_am = clock_timestamp()
    from public.aktion a
    where a.id = f.aktion_id and f.name is not null
      and a.ende + make_interval(days => a.frist_freigabe_name_tage) <= now();
  get diagnostics v_namen = row_count;
  return v_anzahl + v_namen;
end
$$;

-- Startseite: freigeschaltete Aktionen nur noch ohne Abrechnung. Die Warnung zur Prüffrist rechnet
-- die Anwendung aus Ende und Prüffrist. Offene Verlosungen und offene Beträge kommen mit D und E.
-- Sonst unverändert gegenüber 20261209100000_ueberblick.sql; die Rechte bleiben.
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
    ), '[]'::jsonb)
  );
end
$$;

-- Ende der Prüffrist in Tagen zu 24 Stunden, unabhängig von der Zeitzone der Sitzung: Ein
-- make_interval(days => n) auf timestamptz hätte unter Europe/Berlin über die Zeitumstellung
-- 23 oder 25 Stunden. So rechnen Warnung, Lauf und Startseite gleich. Rechte bleiben.
create or replace function intern.pruef_ende(p_aktion uuid)
returns timestamptz
language sql stable
set search_path = ''
as $$
  select a.ende + make_interval(hours => 24 * a.pruef_frist_tage) from public.aktion a where a.id = p_aktion
$$;
