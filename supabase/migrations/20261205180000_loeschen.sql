-- Abmelden, Löschen, Auskunft und Fristen (Abschnitt E). Siehe docs/plan-bauschritt-2.md 4.7 bis 4.9.
--
-- Wie in Abschnitt C schreibt die Anwendung nur über SECURITY-DEFINER-Funktionen mit leerem
-- search_path. Löschen, Auskunft und Fristen greifen absichtlich über alle Vereine (Plan 1).

do $$
begin
  if not (select r.rolbypassrls from pg_catalog.pg_roles r where r.rolname = current_user) then
    raise exception 'Die Rolle der Migrationen braucht BYPASSRLS (siehe docs/umgebungen.md).';
  end if;
end
$$;

-- Prüfwert der Adresse an jedem Einwilligungs-Ereignis [P6]. Den Prüfwert kann nur die
-- Anwendung bilden. Sie gibt ihn deshalb schon bei Anmeldung und Bestätigung mit. So bleibt
-- der Nachweis beim Löschen erhalten, ohne dass Löschen oder Fristen die Adresse brauchen.
-- Die Funktionen aus Abschnitt C bleiben als Kern erhalten und laufen nur noch über die neuen
-- Hüllen, mit den Rechten der Hülle.
alter function intern.anmelden(uuid, text, text, text, text, boolean, boolean, text, boolean, text, text, text, text)
  rename to anmelden_kern;
alter function intern.anmelden_kern(uuid, text, text, text, text, boolean, boolean, text, boolean, text, text, text, text)
  security invoker;
revoke all on function intern.anmelden_kern(uuid, text, text, text, text, boolean, boolean, text, boolean, text, text, text, text)
  from public, anon, authenticated, service_role, fan_vorgang;

alter function intern.bestaetigen(text, text) rename to bestaetigen_kern;
alter function intern.bestaetigen_kern(text, text) security invoker;
revoke all on function intern.bestaetigen_kern(text, text)
  from public, anon, authenticated, service_role, fan_vorgang;

-- Anmeldung wie in Abschnitt C, dazu der Prüfwert der Adresse für die Ereignisse dieser
-- Anmeldung. Ergebnis wie intern.anmelden_kern.
create or replace function intern.anmelden(
  p_aktion_je_verein_id uuid,
  p_vorname text,
  p_nachname text,
  p_email text,
  p_email_normalisiert text,
  p_werbung boolean,
  p_alter_bestaetigt boolean,
  p_pruef_domain text,
  p_pruef_wegwerf boolean,
  p_pruef_ip_wert text,
  p_link_bestaetigen text,
  p_link_abmelden text,
  p_link_loeschen text,
  p_adress_pruefwert text
) returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_ergebnis text;
begin
  if p_adress_pruefwert is null or p_adress_pruefwert !~ '^[0-9a-f]{64}$' then
    raise exception 'Prüfwert der Adresse fehlt.' using errcode = 'check_violation';
  end if;
  v_ergebnis := intern.anmelden_kern(
    p_aktion_je_verein_id, p_vorname, p_nachname, p_email, p_email_normalisiert, p_werbung,
    p_alter_bestaetigt, p_pruef_domain, p_pruef_wegwerf, p_pruef_ip_wert, p_link_bestaetigen,
    p_link_abmelden, p_link_loeschen
  );
  if v_ergebnis = 'mail' then
    update public.einwilligung_ereignis e set adress_pruefwert = p_adress_pruefwert
      where e.link_token_id = (
        select l.id from public.link_token l where l.pruefwert = p_link_bestaetigen
      )
      and e.adress_pruefwert is null;
  end if;
  return v_ergebnis;
end
$$;

-- Bestätigung wie in Abschnitt C. Die neuen Ereignisse "bestaetigt" bekommen den Prüfwert.
create or replace function intern.bestaetigen(p_link text, p_adress_pruefwert text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_teilnahme uuid;
  v_ergebnis text;
begin
  select l.teilnahme_id into v_teilnahme
    from public.link_token l where l.pruefwert = p_link and l.zweck = 'bestaetigen';
  v_ergebnis := intern.bestaetigen_kern(p_link, p_adress_pruefwert);
  if v_ergebnis = 'bestaetigt' then
    update public.einwilligung_ereignis e set adress_pruefwert = p_adress_pruefwert
      where e.teilnahme_id = v_teilnahme and e.adress_pruefwert is null;
  end if;
  return v_ergebnis;
end
$$;

-- Ob die Werbe-Einwilligung eines Fans gilt: Es gibt eine Bestätigung einer Werbe-Einwilligung,
-- nach der kein Widerruf kam (bei gleichem Zeitpunkt gilt der Widerruf). Ein Widerruf zu einem
-- noch unbestätigten Link (Abmelden vor dem Bestätigen) hebt auch dessen spätere Bestätigung
-- auf. Nur für die Funktionen dieser Migration, nicht für die Anwendung.
create or replace function intern.werbung_aktiv(p_fan uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.einwilligung_ereignis b
    join public.einwilligungstext t on t.id = b.einwilligungstext_id
    where b.fan_id = p_fan and t.art = 'werbung' and b.art = 'bestaetigt'
      and not exists (
        select 1
        from public.einwilligung_ereignis w
        join public.einwilligungstext tw on tw.id = w.einwilligungstext_id
        where w.fan_id = p_fan and tw.art = 'werbung' and w.art = 'widerrufen'
          and (w.zeitpunkt >= b.zeitpunkt
               or (w.link_token_id is not null and w.link_token_id = b.link_token_id))
      )
  )
$$;

-- Verein eines Abmelde- oder Löschlinks, sonst leer. Wie intern.bestaetigungslink_verein.
create or replace function intern.fan_link_verein(p_link text, p_zweck text)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select l.verein_id from public.link_token l
  where l.pruefwert = p_link and l.zweck = p_zweck and p_zweck in ('abmelden', 'loeschen')
$$;

-- Abmelden für den Verein des laufenden Vorgangs (Plan 4.7): widerruft jede bestätigte
-- Werbe-Einwilligung des Fans, auch eine erteilte, noch nicht bestätigte. Die Teilnahme und
-- damit der Zähler bleiben. Ohne Einwilligung entsteht nichts Neues, die Antwort ist dieselbe.
-- Der Link bleibt gültig.
-- Ergebnis: 'abgemeldet' oder 'ungueltig'.
create or replace function intern.abmelden(p_link text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_fan uuid;
  v_zeit timestamptz;
  v_aktiv boolean;
begin
  select l.fan_id into v_fan from public.link_token l
    where l.pruefwert = p_link and l.zweck = 'abmelden' and l.verein_id = intern.verein_id();
  if not found then
    return 'ungueltig';
  end if;
  -- Sperre wie bei Anmeldung und Bestätigung zuerst auf den Fan.
  perform 1 from public.fan f where f.id = v_fan for update;
  if not found then
    return 'ungueltig';
  end if;
  -- Vor dem ersten Eintrag merken, ob eine bestätigte Einwilligung gilt. Der Widerruf zu ihr
  -- wird immer ausdrücklich geschrieben: Ihre Teilnahme bleibt, ein Widerruf an einer
  -- unbestätigten Teilnahme kann dagegen mit ihr gelöscht werden (Fristen, "schon dabei").
  v_aktiv := intern.werbung_aktiv(v_fan);
  -- Der Widerruf liegt immer nach jedem schon gespeicherten Ereignis des Fans, auch wenn
  -- diese Transaktion begann, bevor eine andere Bestätigung festgeschrieben wurde.
  select greatest(clock_timestamp(), max(e.zeitpunkt) + interval '1 microsecond') into v_zeit
    from public.einwilligung_ereignis e where e.fan_id = v_fan;
  -- Noch unbestätigte Werbe-Einwilligungen offener Links: Ein späterer Klick auf den
  -- Bestätigungslink lässt sie nicht mehr gelten (intern.werbung_aktiv).
  insert into public.einwilligung_ereignis (
    verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, adress_pruefwert, zeitpunkt,
    link_token_id
  )
  select e.verein_id, e.fan_id, e.teilnahme_id, e.einwilligungstext_id, 'widerrufen',
         e.adress_pruefwert, v_zeit, e.link_token_id
  from public.einwilligung_ereignis e
  join public.einwilligungstext t on t.id = e.einwilligungstext_id
  join public.link_token l on l.id = e.link_token_id
  where e.fan_id = v_fan and t.art = 'werbung' and e.art = 'erteilt' and l.verbraucht_am is null
    and not exists (
      select 1 from public.einwilligung_ereignis x
      where x.link_token_id = e.link_token_id and x.einwilligungstext_id = e.einwilligungstext_id
        and x.art = 'widerrufen'
    );
  if v_aktiv then
    insert into public.einwilligung_ereignis (
      verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, adress_pruefwert, zeitpunkt
    )
    select distinct e.verein_id, e.fan_id, e.teilnahme_id, e.einwilligungstext_id, 'widerrufen',
           e.adress_pruefwert, v_zeit
    from public.einwilligung_ereignis e
    join public.einwilligungstext t on t.id = e.einwilligungstext_id
    where e.fan_id = v_fan and t.art = 'werbung' and e.art = 'bestaetigt';
  end if;
  return 'abgemeldet';
end
$$;

-- Entfernt einen Fan [P5, P6]. Der Aufrufer hat den Fan gesperrt. Unbestätigte Teilnahmen
-- zählen nie und gehen samt Ereignissen. Bestätigte bleiben als Zahl, ohne Fan und Domain.
-- Die Ereignisse bleiben mit ihrem Prüfwert. Fehlt einem Ereignis der Prüfwert, bricht das
-- Löschen an der Prüfbedingung der Tabelle ab, statt den Nachweis zu verlieren.
-- Links, auch mit abweichendem Namen oder abweichender Schreibweise, fallen mit dem Fan weg.
create or replace function intern.fan_entfernen(p_fan uuid)
returns void
language plpgsql volatile
set search_path = ''
as $$
begin
  perform 1 from public.teilnahme t where t.fan_id = p_fan order by t.id for update;
  delete from public.einwilligung_ereignis e
    using public.teilnahme t
    where e.teilnahme_id = t.id and t.fan_id = p_fan and t.bestaetigt_am is null;
  delete from public.teilnahme t where t.fan_id = p_fan and t.bestaetigt_am is null;
  update public.teilnahme t set pruef_domain = null where t.fan_id = p_fan;
  delete from public.fan f where f.id = p_fan;
end
$$;

-- Löschen über den Link aus einer Mail (Plan 4.7): entfernt die Adresse bei allen Vereinen,
-- über die normalisierte Adresse. Gesperrt wird in der Reihenfolge der Fans (id), damit sich zwei
-- gleichzeitige Löschungen nicht verklemmen. Ergebnis: 'geloescht' oder 'ungueltig'.
create or replace function intern.loeschen(p_link text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_email text;
  v_fan record;
begin
  select f.email_normalisiert into v_email
    from public.link_token l join public.fan f on f.id = l.fan_id
    where l.pruefwert = p_link and l.zweck = 'loeschen';
  if not found then
    return 'ungueltig';
  end if;
  for v_fan in
    select f.id from public.fan f where f.email_normalisiert = v_email order by f.id for update
  loop
    perform intern.fan_entfernen(v_fan.id);
  end loop;
  return 'geloescht';
end
$$;

-- Auskunft an die betroffene Person (Plan 4.8, P11). Nur Fans, deren gespeicherte Adresse
-- genau der eingegebenen entspricht (ohne Groß- und Kleinschreibung), und Anmeldungen, die mit
-- genau dieser Schreibweise noch unbestätigt an einem Bestätigungslink hängen. Was eine andere
-- Schreibweise eingegeben hat, gehört nicht dazu (Grenze aus P2). Ohne Treffer: null.
-- Ohne Prüfwerte, Tokens und Kennungen der Datenbank.
-- Jede Mail enthält Links zum Abmelden und Löschen (Plan 4.7): Die Anwendung gibt dafür die
-- Prüfwerte neuer Links mit, einen zum Abmelden je Fan (Anzahl aus intern.auskunft_anzahl) und
-- einen zum Löschen. 'nr' im Ergebnis nennt den Abmeldelink des Fans, 'loeschen' ob es einen
-- Löschlink gibt. Gesperrt werden die Fans aufsteigend nach id wie beim Löschen.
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
              'pruef_ip', t.pruef_ip_wert is not null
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

-- Anzahl der Fans mit genau dieser Adresse, für die Zahl der Abmeldelinks der Auskunft.
create or replace function intern.auskunft_anzahl(p_email text)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select count(*)::integer from public.fan f where lower(f.email) = lower(p_email)
$$;

-- Ob für eine Teilnahme des Fans Ende plus Löschfrist [P9] oder Ende plus Nachfrist noch
-- nicht vorbei ist. Nur für intern.fristen.
create or replace function intern.fan_in_frist(p_fan uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.teilnahme t join public.aktion a on a.id = t.aktion_id
    where t.fan_id = p_fan
      and now() < greatest(a.ende + make_interval(days => a.loeschfrist_ohne_werbung_tage),
                           a.ende + make_interval(hours => a.nachfrist_stunden))
  )
$$;

-- Fristen (Plan 4.9) über alle Vereine, je Teil in einer eigenen Transaktion der Anwendung
-- ('unbestaetigt', 'fans', 'pruefung', 'zaehler'). So hält kein Teil Sperren aus einem
-- anderen, und jeder Teil sperrt Fans aufsteigend nach id wie intern.loeschen. Fan vor
-- Teilnahme wie überall. Zurück kommt nur eine Zahl.
create or replace function intern.fristen(p_teil text)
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
  -- Zuerst die Fans der betroffenen Teilnahmen sperren, aufsteigend, dann die Teilnahmen.
  perform 1 from public.fan f
    where f.id in (
      select t.fan_id from public.teilnahme t join public.aktion a on a.id = t.aktion_id
      where now() >= a.ende + make_interval(days => a.pruef_frist_tage)
        and now() >= a.ende + make_interval(hours => a.nachfrist_stunden)
        and (t.pruef_domain is not null or t.pruef_wegwerf is not null
             or t.pruef_ip_wert is not null or t.fan_neu is not null)
    )
    order by f.id for update;
  with faellig as (
    select a.id from public.aktion a
    where now() >= a.ende + make_interval(days => a.pruef_frist_tage)
      and now() >= a.ende + make_interval(hours => a.nachfrist_stunden)
  ), weg as (
    delete from public.adress_pruefwert p where p.aktion_id in (select id from faellig) returning 1
  )
  select count(*) into v_anzahl from weg;

  with faellig as (
    select a.id from public.aktion a
    where now() >= a.ende + make_interval(days => a.pruef_frist_tage)
      and now() >= a.ende + make_interval(hours => a.nachfrist_stunden)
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

revoke all on function intern.anmelden(uuid, text, text, text, text, boolean, boolean, text, boolean, text, text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.bestaetigen(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.werbung_aktiv(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.fan_link_verein(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.abmelden(text) from public, anon, authenticated, service_role;
revoke all on function intern.fan_in_frist(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.fan_entfernen(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.loeschen(text) from public, anon, authenticated, service_role;
revoke all on function intern.auskunft(text, text[], text) from public, anon, authenticated, service_role;
revoke all on function intern.auskunft_anzahl(text) from public, anon, authenticated, service_role;
revoke all on function intern.fristen(text) from public, anon, authenticated, service_role;

grant execute on function intern.anmelden(uuid, text, text, text, text, boolean, boolean, text, boolean, text, text, text, text, text)
  to fan_vorgang;
grant execute on function intern.bestaetigen(text, text) to fan_vorgang;
grant execute on function intern.fan_link_verein(text, text) to fan_vorgang;
grant execute on function intern.abmelden(text) to fan_vorgang;
grant execute on function intern.loeschen(text) to fan_vorgang;
grant execute on function intern.auskunft(text, text[], text) to fan_vorgang;
grant execute on function intern.auskunft_anzahl(text) to fan_vorgang;
grant execute on function intern.fristen(text) to fan_vorgang;
