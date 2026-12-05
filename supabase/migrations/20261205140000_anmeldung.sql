-- Anmeldung und Bestätigung (Abschnitt C).
--
-- Die Anwendung schreibt nicht mehr selbst in die Tabellen, sondern nur über die Funktionen
-- dieser Migration. Sie laufen mit den Rechten ihrer Eigentümerin (SECURITY DEFINER), sperren
-- die betroffenen Zeilen und prüfen Verein, Zeitraum und Einstellungen selbst.
-- Voraussetzung: Die Eigentümerin (lokal nachbau_postgres, auf Supabase postgres) hat
-- BYPASSRLS. Deshalb filtert jede Funktion ausdrücklich nach Verein oder Token.

-- Ohne BYPASSRLS der Eigentümerin würden die Funktionen an RLS scheitern. Dann lieber gar
-- nicht erst anlegen.
do $$
begin
  if not (select r.rolbypassrls from pg_catalog.pg_roles r where r.rolname = current_user) then
    raise exception 'Die Rolle der Migrationen braucht BYPASSRLS (siehe docs/umgebungen.md).';
  end if;
end
$$;

-- Merkt, ob der Fan für diese Teilnahme neu angelegt wurde. Das ist ein Prüfmerkmal und wird
-- wie die anderen zur Prüffrist entfernt (dann null). Ob ein Fan gelöscht wird, entscheidet
-- dagegen nur, ob er danach noch eine Teilnahme hat [P5].
alter table public.teilnahme add column fan_neu boolean default false;

-- Jede erteilte Einwilligung gehört zu dem Bestätigungslink ihrer Anmeldung. Bestätigt wird
-- nur, was zu dem angeklickten Link gehört.
alter table public.link_token add constraint link_token_id_verein_key unique (id, verein_id);
alter table public.einwilligung_ereignis add column link_token_id uuid;
alter table public.einwilligung_ereignis
  add constraint einwilligung_ereignis_link_token_fkey
  foreign key (link_token_id, verein_id) references public.link_token (id, verein_id)
  on delete set null (link_token_id);

-- Ein abweichender Name aus einer erneuten Anmeldung gehört zu deren Bestätigungslink, nicht
-- zur Teilnahme. So übernimmt ein Klick nur den Namen, der mit genau diesem Link angemeldet
-- wurde, und eine fremde Anmeldung kann den Namen nicht unterschieben.
alter table public.teilnahme drop column vorname_vorlaeufig, drop column nachname_vorlaeufig;
alter table public.link_token
  add column vorname_neu text check (length(vorname_neu) between 1 and 100),
  add column nachname_neu text check (length(nachname_neu) between 1 and 100);

-- Ebenso eine abweichende Schreibweise der Adresse bei einem noch unbestätigten Fan: An sie
-- geht die Mail, und erst der Klick auf genau diesen Link macht sie zur Adresse des Fans. So
-- kann niemand mit einer Variante (etwa "+zusatz") festlegen, wohin die Mails eines anderen
-- gehen. Bei einem bestätigten Fan bleibt die bestätigte Adresse.
alter table public.link_token
  add column email_neu text check (length(email_neu) between 3 and 254);

-- Höchstalter der Formularmarke: Eine Marke gilt nur begrenzte Zeit [P3]. Bestehende Zeilen
-- erhalten 60 Minuten, danach muss der Wert beim Anlegen angegeben werden.
alter table public.betrieb_einstellung
  add column formular_hoechstalter_minuten integer not null default 60
  check (formular_hoechstalter_minuten > 0);
alter table public.betrieb_einstellung alter column formular_hoechstalter_minuten drop default;

-- Die Prüfung der Bestätigungslinks läuft nur, wenn sich Ablauf oder Bezüge ändern. Das
-- Markieren als verbraucht darf nie an ihr scheitern, sonst ließe sich eine Teilnahme nicht
-- mehr bestätigen.
drop trigger link_token_pruefen on public.link_token;
create trigger link_token_pruefen
  before insert or update of ablauf, teilnahme_id, fan_id, zweck on public.link_token
  for each row execute function intern.pruefe_link_token();

-- fan_vorgang schreibt nur noch über die Funktionen.
revoke insert on public.fan, public.teilnahme, public.link_token, public.einwilligung_ereignis
  from fan_vorgang;
drop policy fan_anlegen on public.fan;
drop policy teilnahme_anlegen on public.teilnahme;
drop policy link_token_anlegen on public.link_token;
drop policy einwilligung_ereignis_anfuegen on public.einwilligung_ereignis;

-- Kennung einer Aktionsseite auflösen. Gibt nur Verein, Fassung und die Pflichtangaben des
-- Formulars heraus, danach setzt der Server den Verein für den Vorgang. Mit den
-- Pflichtangaben prüft der Server Eingabefehler vor der Ratenbegrenzung.
create or replace function intern.aktionsseite(p_kennung text)
returns table (aktion_je_verein_id uuid, verein_id uuid, werbung_pflicht boolean, altersabfrage boolean)
language sql stable security definer
set search_path = ''
as $$
  select av.id, av.verein_id, a.werbe_einwilligung = 'pflicht', a.altersabfrage
  from public.aktion_je_verein av
  join public.aktion a on a.id = av.aktion_id
  where av.kennung = p_kennung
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
  v_fan_email text;
  v_email_neu text;
  v_versuch integer := 0;
  v_abgelaufen boolean;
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
  -- Wird der bekannte Fan zwischen Einfügen und Sperren gelöscht (etwa durch eine Bestätigung
  -- mit "schon_dabei"), wird es noch einmal versucht.
  loop
    v_versuch := v_versuch + 1;
    insert into public.fan (verein_id, vorname, nachname, email, email_normalisiert)
      values (v_verein, p_vorname, p_nachname, p_email, p_email_normalisiert)
      on conflict (verein_id, email_normalisiert) do nothing
      returning id into v_fan;
    if v_fan is not null then
      v_fan_neu := true;
      exit;
    end if;
    select f.id, f.vorname, f.nachname, f.email into v_fan, v_fan_vorname, v_fan_nachname, v_fan_email
      from public.fan f
      where f.verein_id = v_verein and f.email_normalisiert = p_email_normalisiert
      for update;
    exit when found;
    if v_versuch >= 3 then
      return 'still';
    end if;
  end loop;

  -- Abweichende Schreibweise der Adresse nur bei einem Fan ohne bestätigte Teilnahme.
  if not v_fan_neu and p_email is distinct from v_fan_email and not exists (
    select 1 from public.teilnahme t where t.fan_id = v_fan and t.bestaetigt_am is not null
  ) then
    v_email_neu := p_email;
  end if;

  -- Teilnahme: eine je Fassung und Fan. Nach der Bestätigung entsteht nichts Neues mehr.
  select t.id, t.bestaetigt_am, t.angemeldet_am into v_teilnahme, v_bestaetigt, v_angemeldet
    from public.teilnahme t
    where t.aktion_je_verein_id = p_aktion_je_verein_id and t.fan_id = v_fan
    for update;
  if found and v_bestaetigt is not null then
    return 'still';
  end if;
  if found then
    -- Jede erneute Anmeldung beginnt die Frist der unbestätigten Teilnahme neu. War sie schon
    -- abgelaufen, gelten die alten Bestätigungslinks nicht mehr, ihre Einwilligungen bleiben
    -- unbestätigt.
    v_abgelaufen := v_angemeldet + make_interval(days => v_frist_tage) <= now();
    -- Nie zurück: Eine früher begonnene Transaktion, die erst nach einer anderen schreibt, hat
    -- ein früheres now(). Sonst lägen die Links der anderen nach der Frist.
    update public.teilnahme t set angemeldet_am = greatest(t.angemeldet_am, now())
      where t.id = v_teilnahme
      returning t.angemeldet_am into v_angemeldet;
    if v_abgelaufen then
      update public.link_token l set verbraucht_am = now()
        where l.teilnahme_id = v_teilnahme and l.zweck = 'bestaetigen' and l.verbraucht_am is null;
    end if;
  end if;
  if v_teilnahme is null then
    insert into public.teilnahme (
      aktion_je_verein_id, aktion_id, verein_id, fan_id, fan_neu,
      pruef_domain, pruef_wegwerf, pruef_ip_wert
    ) values (
      p_aktion_je_verein_id, v_aktion, v_verein, v_fan, v_fan_neu,
      p_pruef_domain, p_pruef_wegwerf, p_pruef_ip_wert
    )
    returning id, angemeldet_am into v_teilnahme, v_angemeldet;
  end if;

  -- Links dieser Anmeldung. Der Bestätigungslink läuft zum Früheren aus Frist und
  -- Ende plus Nachfrist ab (Plan 4.3).
  -- Ein abweichender Name eines bekannten Fans hängt nur an diesem Link und gilt erst,
  -- wenn genau dieser Link bestätigt wird.
  insert into public.link_token (
    pruefwert, zweck, verein_id, teilnahme_id, fan_id, ablauf, vorname_neu, nachname_neu, email_neu
  )
    values (
      p_link_bestaetigen, 'bestaetigen', v_verein, v_teilnahme, v_fan,
      least(v_angemeldet + make_interval(days => v_frist_tage),
            v_ende + make_interval(hours => v_nachfrist_stunden)),
      case when not v_fan_neu and (p_vorname, p_nachname) is distinct from (v_fan_vorname, v_fan_nachname)
           then p_vorname end,
      case when not v_fan_neu and (p_vorname, p_nachname) is distinct from (v_fan_vorname, v_fan_nachname)
           then p_nachname end,
      v_email_neu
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
-- Zählt genau einmal (Regel 11): gesperrt wird immer in derselben Reihenfolge wie bei der
-- Anmeldung, also Fan, Teilnahme, dann alle Bestätigungslinks der Teilnahme nach id. So
-- warten zwei gleichzeitige Klicks aufeinander statt sich zu verklemmen. Der Prüfwert der
-- Adresse ist je Aktion eindeutig (Regel 15).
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
  v_email_neu text;
begin
  -- Link zuerst nur lesen, um Fan und Teilnahme zu finden.
  select l.id, l.verein_id, l.teilnahme_id, l.fan_id
    into v_link, v_verein, v_teilnahme, v_fan
    from public.link_token l
    where l.pruefwert = p_link and l.zweck = 'bestaetigen';
  if not found or v_verein is distinct from intern.verein_id() then
    return 'ungueltig';
  end if;

  perform 1 from public.fan f where f.id = v_fan for update;
  select t.aktion_id, t.bestaetigt_am
    into v_aktion, v_bestaetigt
    from public.teilnahme t
    where t.id = v_teilnahme
    for update;
  if not found then
    return 'ungueltig';
  end if;
  perform 1 from public.link_token l
    where l.teilnahme_id = v_teilnahme and l.zweck = 'bestaetigen'
    order by l.id
    for update;

  -- Zustand des Links erst unter der Sperre prüfen.
  select l.ablauf, l.verbraucht_am, l.vorname_neu, l.nachname_neu, l.email_neu
    into v_ablauf, v_verbraucht, v_vorname, v_nachname, v_email_neu
    from public.link_token l
    where l.id = v_link;
  if not found then
    return 'ungueltig';
  end if;
  if v_bestaetigt is not null then
    if v_verbraucht is null then
      update public.link_token set verbraucht_am = now() where id = v_link;
    end if;
    return 'bestaetigt';
  end if;
  if v_verbraucht is not null then
    -- Von einer erneuten Anmeldung nach Ablauf der Frist ersetzt: als abgelaufen melden, damit
    -- der Fan zum neuen Link greift.
    return case when v_ablauf <= now() then 'abgelaufen' else 'ungueltig' end;
  end if;
  if v_ablauf <= now() then
    return 'abgelaufen';
  end if;

  insert into public.adress_pruefwert (aktion_id, pruefwert, teilnahme_id)
    values (v_aktion, p_adress_pruefwert, v_teilnahme)
    on conflict (aktion_id, pruefwert) do nothing;
  if not found then
    -- Die Adresse zählt in dieser Aktion schon bei einem anderen Verein. Was nur für diese
    -- Anmeldung neu angelegt wurde, wird gelöscht [P5]. Ein schon bekannter Fan bleibt.
    delete from public.einwilligung_ereignis e where e.teilnahme_id = v_teilnahme;
    delete from public.teilnahme t where t.id = v_teilnahme;
    -- Gelöscht wird der Fan, sobald er keine Teilnahme mehr hat, gleich über wie viele
    -- Aktionen er angelegt wurde. Wer je bestätigt hat, hat immer eine Teilnahme und bleibt.
    if not exists (select 1 from public.teilnahme t where t.fan_id = v_fan) then
      delete from public.fan f where f.id = v_fan;
    end if;
    return 'schon_dabei';
  end if;

  update public.teilnahme t
    set bestaetigt_am = now()
    where t.id = v_teilnahme;
  if v_vorname is not null then
    update public.fan f set vorname = v_vorname, nachname = v_nachname where f.id = v_fan;
  end if;
  -- Die Adresse, an die dieser Link ging, ist mit dem Klick nachgewiesen. Sie wird zur Adresse
  -- des Fans, solange er sonst keine bestätigte Teilnahme hat.
  if v_email_neu is not null and not exists (
    select 1 from public.teilnahme t
    where t.fan_id = v_fan and t.id <> v_teilnahme and t.bestaetigt_am is not null
  ) then
    update public.fan f set email = v_email_neu where f.id = v_fan;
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

-- Zeiten der Formularmarke aus der Betriebseinstellung [P3]. Leer ohne Einstellung.
create or replace function intern.formular_zeiten()
returns table (mindest_sekunden integer, hoechstalter_minuten integer)
language sql stable security definer
set search_path = ''
as $$
  select b.mindestzeit_ausfuellen_sekunden, b.formular_hoechstalter_minuten
  from public.betrieb_einstellung b
$$;

revoke all on function intern.aktionsseite(text) from public, anon, authenticated, service_role;
revoke all on function intern.bestaetigungslink_verein(text) from public, anon, authenticated, service_role;
revoke all on function intern.anmelden(uuid, text, text, text, text, boolean, boolean, text, boolean, text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.bestaetigen(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.rate_zaehlen(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.formular_zeiten() from public, anon, authenticated, service_role;

grant execute on function intern.aktionsseite(text) to fan_vorgang;
grant execute on function intern.bestaetigungslink_verein(text) to fan_vorgang;
grant execute on function intern.anmelden(uuid, text, text, text, text, boolean, boolean, text, boolean, text, text, text, text)
  to fan_vorgang;
grant execute on function intern.bestaetigen(text, text) to fan_vorgang;
grant execute on function intern.rate_zaehlen(text, text) to fan_vorgang;
grant execute on function intern.formular_zeiten() to fan_vorgang;
