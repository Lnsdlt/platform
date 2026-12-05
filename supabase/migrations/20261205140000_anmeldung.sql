-- Anmeldung und Bestätigung (Abschnitt C).
--
-- Die Anwendung schreibt nicht mehr selbst in die Tabellen, sondern nur über die Funktionen
-- dieser Migration. Sie laufen mit den Rechten ihrer Eigentümerin (SECURITY DEFINER), sperren
-- die betroffenen Zeilen und prüfen Verein, Zeitraum und Einstellungen selbst.
-- Voraussetzung: Die Eigentümerin (lokal nachbau_postgres, auf Supabase postgres) hat
-- BYPASSRLS. Deshalb filtert jede Funktion ausdrücklich nach Verein oder Token.

-- Merkt, ob der Fan für diese Teilnahme neu angelegt wurde. Nur dann wird er gelöscht,
-- wenn die Adresse in der Aktion schon bei einem anderen Verein bestätigt ist [P5].
alter table public.teilnahme add column fan_neu boolean not null default false;

-- Jede erteilte Einwilligung gehört zu dem Bestätigungslink ihrer Anmeldung. Bestätigt wird
-- nur, was zu dem angeklickten Link gehört.
alter table public.link_token add constraint link_token_id_verein_key unique (id, verein_id);
alter table public.einwilligung_ereignis add column link_token_id uuid;
alter table public.einwilligung_ereignis
  add constraint einwilligung_ereignis_link_token_fkey
  foreign key (link_token_id, verein_id) references public.link_token (id, verein_id)
  on delete set null (link_token_id);

-- fan_vorgang schreibt nur noch über die Funktionen.
revoke insert on public.fan, public.teilnahme, public.link_token, public.einwilligung_ereignis
  from fan_vorgang;
drop policy fan_anlegen on public.fan;
drop policy teilnahme_anlegen on public.teilnahme;
drop policy link_token_anlegen on public.link_token;
drop policy einwilligung_ereignis_anfuegen on public.einwilligung_ereignis;

-- Kennung einer Aktionsseite auflösen. Gibt nur Verein und Fassung heraus, danach setzt
-- der Server den Verein für den Vorgang.
create or replace function intern.aktionsseite(p_kennung text)
returns table (aktion_je_verein_id uuid, verein_id uuid)
language sql stable security definer
set search_path = ''
as $$
  select av.id, av.verein_id from public.aktion_je_verein av where av.kennung = p_kennung
$$;

-- Verein eines Bestätigungslinks. Nur für Links zum Bestätigen, sonst leer.
create or replace function intern.bestaetigungslink_verein(p_link text)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select l.verein_id from public.link_token l
  where l.pruefwert = p_link and l.zweck = 'bestaetigen'
$$;

-- Anmeldung für den Verein des laufenden Vorgangs.
-- Ergebnis: 'mail' (Bestätigungsmail senden), 'still' (schon bestätigt, nichts senden),
-- 'nicht_offen', 'werbung_fehlt', 'alter_fehlt'.
-- Die Links kommen als Prüfwerte, im Klartext stehen sie nur in der Mail.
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
  p_link_loeschen text
) returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_verein uuid := intern.verein_id();
  v_aktion uuid;
  v_werbe_einwilligung text;
  v_altersabfrage boolean;
  v_verlosung boolean;
  v_gekoppelt boolean;
  v_text_datenschutz uuid;
  v_text_werbung uuid;
  v_text_verlosung uuid;
  v_frist_tage integer;
  v_ende timestamptz;
  v_nachfrist_stunden integer;
  v_fan uuid;
  v_fan_neu boolean := false;
  v_fan_vorname text;
  v_fan_nachname text;
  v_teilnahme uuid;
  v_bestaetigt timestamptz;
  v_angemeldet timestamptz;
  v_link uuid;
  v_alter boolean;
begin
  if v_verein is null then
    return 'nicht_offen';
  end if;

  select a.id, a.werbe_einwilligung, a.altersabfrage, a.verlosung, a.verlosung_an_werbung_gekoppelt,
         a.text_datenschutz_id, a.text_werbung_id, a.text_verlosung_id,
         a.frist_unbestaetigt_tage, a.ende, a.nachfrist_stunden
    into v_aktion, v_werbe_einwilligung, v_altersabfrage, v_verlosung, v_gekoppelt,
         v_text_datenschutz, v_text_werbung, v_text_verlosung,
         v_frist_tage, v_ende, v_nachfrist_stunden
    from public.aktion_je_verein av
    join public.aktion a on a.id = av.aktion_id
    where av.id = p_aktion_je_verein_id
      and av.verein_id = v_verein
      and av.zugesagt_am is not null
      and a.status = 'freigeschaltet'
      and now() >= a.beginn and now() < a.ende;
  if not found then
    return 'nicht_offen';
  end if;

  if v_werbe_einwilligung = 'pflicht' and not coalesce(p_werbung, false) then
    return 'werbung_fehlt';
  end if;
  if v_altersabfrage and not coalesce(p_alter_bestaetigt, false) then
    return 'alter_fehlt';
  end if;
  v_alter := case when v_altersabfrage then true end;

  -- Fan: neu anlegen oder den bekannten sperren. Bekannte Daten werden nie überschrieben.
  insert into public.fan (verein_id, vorname, nachname, email, email_normalisiert)
    values (v_verein, p_vorname, p_nachname, p_email, p_email_normalisiert)
    on conflict (verein_id, email_normalisiert) do nothing
    returning id into v_fan;
  if v_fan is null then
    select f.id, f.vorname, f.nachname into v_fan, v_fan_vorname, v_fan_nachname
      from public.fan f
      where f.verein_id = v_verein and f.email_normalisiert = p_email_normalisiert
      for update;
  else
    v_fan_neu := true;
  end if;

  -- Teilnahme: eine je Fassung und Fan. Nach der Bestätigung entsteht nichts Neues mehr.
  select t.id, t.bestaetigt_am, t.angemeldet_am into v_teilnahme, v_bestaetigt, v_angemeldet
    from public.teilnahme t
    where t.aktion_je_verein_id = p_aktion_je_verein_id and t.fan_id = v_fan
    for update;
  if found and v_bestaetigt is not null then
    return 'still';
  end if;
  if not found then
    insert into public.teilnahme (
      aktion_je_verein_id, aktion_id, verein_id, fan_id, fan_neu,
      pruef_domain, pruef_wegwerf, pruef_ip_wert
    ) values (
      p_aktion_je_verein_id, v_aktion, v_verein, v_fan, v_fan_neu,
      p_pruef_domain, p_pruef_wegwerf, p_pruef_ip_wert
    )
    returning id, angemeldet_am into v_teilnahme, v_angemeldet;
  end if;

  -- Abweichender Name eines bekannten Fans gilt erst nach der Bestätigung.
  if not v_fan_neu then
    update public.teilnahme t
      set vorname_vorlaeufig = case when (p_vorname, p_nachname) is distinct from (v_fan_vorname, v_fan_nachname)
                                    then p_vorname end,
          nachname_vorlaeufig = case when (p_vorname, p_nachname) is distinct from (v_fan_vorname, v_fan_nachname)
                                     then p_nachname end
      where t.id = v_teilnahme;
  end if;

  -- Links dieser Anmeldung. Der Bestätigungslink läuft zum Früheren aus Frist und
  -- Ende plus Nachfrist ab (Plan 4.3).
  insert into public.link_token (pruefwert, zweck, verein_id, teilnahme_id, fan_id, ablauf)
    values (
      p_link_bestaetigen, 'bestaetigen', v_verein, v_teilnahme, v_fan,
      least(v_angemeldet + make_interval(days => v_frist_tage),
            v_ende + make_interval(hours => v_nachfrist_stunden))
    )
    returning id into v_link;
  insert into public.link_token (pruefwert, zweck, verein_id, fan_id)
    values (p_link_abmelden, 'abmelden', v_verein, v_fan),
           (p_link_loeschen, 'loeschen', v_verein, v_fan);

  -- Erteilte Einwilligungen dieser Anmeldung, gebunden an ihren Bestätigungslink.
  insert into public.einwilligung_ereignis (
    verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, alter_bestaetigt, link_token_id
  )
  select v_verein, v_fan, v_teilnahme, x.text_id, 'erteilt', v_alter, v_link
  from (values
    (v_text_datenschutz, true),
    (v_text_werbung, coalesce(p_werbung, false)),
    (v_text_verlosung, v_verlosung and (not v_gekoppelt or coalesce(p_werbung, false)))
  ) as x (text_id, gilt)
  where x.gilt and x.text_id is not null;

  return 'mail';
end
$$;

-- Bestätigung über den Link aus der Mail, für den Verein des laufenden Vorgangs.
-- Ergebnis: 'bestaetigt', 'schon_dabei' (Adresse in der Aktion schon bei einem anderen
-- Verein bestätigt), 'abgelaufen', 'ungueltig'.
-- Zählt genau einmal (Regel 11): Link, Fan und Teilnahme werden in dieser Reihenfolge
-- gesperrt, der Prüfwert der Adresse ist je Aktion eindeutig (Regel 15).
create or replace function intern.bestaetigen(p_link text, p_adress_pruefwert text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_link uuid;
  v_verein uuid;
  v_teilnahme uuid;
  v_fan uuid;
  v_ablauf timestamptz;
  v_verbraucht timestamptz;
  v_aktion uuid;
  v_bestaetigt timestamptz;
  v_vorname text;
  v_nachname text;
  v_fan_neu boolean;
begin
  select l.id, l.verein_id, l.teilnahme_id, l.fan_id, l.ablauf, l.verbraucht_am
    into v_link, v_verein, v_teilnahme, v_fan, v_ablauf, v_verbraucht
    from public.link_token l
    where l.pruefwert = p_link and l.zweck = 'bestaetigen'
    for update;
  if not found or v_verein is distinct from intern.verein_id() then
    return 'ungueltig';
  end if;

  if v_verbraucht is not null then
    if exists (select 1 from public.teilnahme t where t.id = v_teilnahme and t.bestaetigt_am is not null) then
      return 'bestaetigt';
    end if;
    return 'ungueltig';
  end if;
  if v_ablauf <= now() then
    return 'abgelaufen';
  end if;

  perform 1 from public.fan f where f.id = v_fan for update;
  select t.aktion_id, t.bestaetigt_am, t.vorname_vorlaeufig, t.nachname_vorlaeufig, t.fan_neu
    into v_aktion, v_bestaetigt, v_vorname, v_nachname, v_fan_neu
    from public.teilnahme t
    where t.id = v_teilnahme
    for update;
  if not found then
    return 'ungueltig';
  end if;
  if v_bestaetigt is not null then
    update public.link_token set verbraucht_am = now() where id = v_link;
    return 'bestaetigt';
  end if;

  insert into public.adress_pruefwert (aktion_id, pruefwert, teilnahme_id)
    values (v_aktion, p_adress_pruefwert, v_teilnahme)
    on conflict (aktion_id, pruefwert) do nothing;
  if not found then
    -- Die Adresse zählt in dieser Aktion schon bei einem anderen Verein. Was nur für diese
    -- Anmeldung neu angelegt wurde, wird gelöscht [P5]. Ein schon bekannter Fan bleibt.
    delete from public.einwilligung_ereignis e where e.teilnahme_id = v_teilnahme;
    delete from public.teilnahme t where t.id = v_teilnahme;
    if v_fan_neu and not exists (select 1 from public.teilnahme t where t.fan_id = v_fan) then
      delete from public.fan f where f.id = v_fan;
    end if;
    return 'schon_dabei';
  end if;

  update public.teilnahme t
    set bestaetigt_am = now(), vorname_vorlaeufig = null, nachname_vorlaeufig = null
    where t.id = v_teilnahme;
  if v_vorname is not null then
    update public.fan f set vorname = v_vorname, nachname = v_nachname where f.id = v_fan;
  end if;

  -- Alle offenen Bestätigungslinks der Teilnahme sind damit verbraucht. Bestätigt werden nur
  -- die Einwilligungen der Anmeldung, zu der der angeklickte Link gehört.
  update public.link_token l set verbraucht_am = now()
    where l.teilnahme_id = v_teilnahme and l.zweck = 'bestaetigen' and l.verbraucht_am is null;
  insert into public.einwilligung_ereignis (
    verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, alter_bestaetigt, link_token_id
  )
  select e.verein_id, e.fan_id, e.teilnahme_id, e.einwilligungstext_id, 'bestaetigt',
         e.alter_bestaetigt, e.link_token_id
  from public.einwilligung_ereignis e
  where e.link_token_id = v_link and e.art = 'erteilt';

  return 'bestaetigt';
end
$$;

-- Ratenbegrenzung [P10]: zählt eine Anfrage je Art und Prüfwert im Zeitfenster der
-- Betriebseinstellung. Ergebnis: erlaubt oder nicht. Ohne Betriebseinstellung nie erlaubt.
create or replace function intern.rate_zaehlen(p_art text, p_schluessel text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_fenster_minuten integer;
  v_je_adresse integer;
  v_je_ip integer;
  v_fenster timestamptz;
  v_anzahl integer;
begin
  select b.raten_fenster_minuten, b.raten_mails_je_adresse, b.raten_anmeldungen_je_ip
    into v_fenster_minuten, v_je_adresse, v_je_ip
    from public.betrieb_einstellung b;
  if not found then
    return false;
  end if;
  v_fenster := to_timestamp(
    floor(extract(epoch from now()) / (v_fenster_minuten * 60)) * (v_fenster_minuten * 60)
  );
  insert into public.anfrage_zaehler as z (art, schluessel, fenster_beginn, anzahl)
    values (p_art, p_schluessel, v_fenster, 1)
    on conflict (art, schluessel, fenster_beginn) do update set anzahl = z.anzahl + 1
    returning z.anzahl into v_anzahl;
  return v_anzahl <= case p_art when 'adresse' then v_je_adresse when 'ip' then v_je_ip end;
end
$$;

-- Mindestzeit zum Ausfüllen des Formulars aus der Betriebseinstellung. Leer ohne Einstellung.
create or replace function intern.mindestzeit_sekunden()
returns integer
language sql stable security definer
set search_path = ''
as $$
  select b.mindestzeit_ausfuellen_sekunden from public.betrieb_einstellung b
$$;

revoke all on function intern.aktionsseite(text) from public, anon, authenticated, service_role;
revoke all on function intern.bestaetigungslink_verein(text) from public, anon, authenticated, service_role;
revoke all on function intern.anmelden(uuid, text, text, text, text, boolean, boolean, text, boolean, text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.bestaetigen(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.rate_zaehlen(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.mindestzeit_sekunden() from public, anon, authenticated, service_role;

grant execute on function intern.aktionsseite(text) to fan_vorgang;
grant execute on function intern.bestaetigungslink_verein(text) to fan_vorgang;
grant execute on function intern.anmelden(uuid, text, text, text, text, boolean, boolean, text, boolean, text, text, text, text)
  to fan_vorgang;
grant execute on function intern.bestaetigen(text, text) to fan_vorgang;
grant execute on function intern.rate_zaehlen(text, text) to fan_vorgang;
grant execute on function intern.mindestzeit_sekunden() to fan_vorgang;
