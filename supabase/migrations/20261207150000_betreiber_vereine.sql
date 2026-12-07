-- Bauschritt 4a, Abschnitt B: Vereine und Ansprechpersonen im Betreiberbereich
-- (docs/plan-bauschritt-4a.md, Abschnitte 1, 2, 3 und 8).
--
-- Jede Hülle prüft Sitzung und zweiten Faktor über intern.betreiber_sitzung_gueltig mit Sperre,
-- schreibt den Protokolleintrag in derselben Transaktion und handelt erst dann. Ohne gültige
-- Sitzung ist das Ergebnis null und nichts geschieht. Die Datenbank kennt weder
-- BETREIBER_ADRESSEN noch SITZUNG_SCHLUESSEL: Die Anwendung übergibt die geprüfte Liste und den
-- Prüfwert des Einladungslinks, das Token steht nur in der Mail.
--
-- Sperrreihenfolge: betreiber (FOR SHARE über die Sitzungsprüfung), betreiber_sitzung, dann
-- verein und ansprechperson. Der Vereinszugang sperrt nie betreiber, deshalb kein Zyklus.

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
  'angezeigt'
));

-- Handelnder Betreiber oder null. Sperrt betreiber und Sitzung mit FOR SHARE: Abgleich und
-- Zurücksetzen warten auf eine laufende Handlung und umgekehrt.
create or replace function intern.betreiber_handelnder(p_sitzung_pruefwert text, p_adressen text[])
returns uuid
language sql volatile
set search_path = ''
as $$
  select intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, true)
$$;

-- Keine Adresse aus BETREIBER_ADRESSEN als Ansprechperson (Abschnitt 1). Eigener Code HTF06.
create or replace function intern.betreiber_adresse_ausschliessen(p_email text, p_adressen text[])
returns void
language plpgsql stable
set search_path = ''
as $$
begin
  if lower(btrim(p_email)) = any(intern.betreiber_adressen(p_adressen)) then
    raise exception 'Diese Adresse ist als Betreiber eingetragen.' using errcode = 'HTF06';
  end if;
end
$$;

-- Einladungslink für die aktive Ansprechperson eines Vereins mit denselben Regeln wie
-- einladungAnlegen aus Plan 3. Ergebnis: die Daten für die Mail. Innerer Baustein, für keine
-- Rolle freigegeben.
create or replace function intern.betreiber_einladung_anlegen(p_ansprechperson uuid, p_link_pruefwert text)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  v_person public.ansprechperson%rowtype;
  v_verein text;
  v_stunden integer;
  v_hinweis public.datenschutzhinweis_verein%rowtype;
begin
  select a.* into v_person from public.ansprechperson a where a.id = p_ansprechperson and a.ersetzt_am is null;
  if not found then
    raise exception 'Der Verein hat keine aktive Ansprechperson.' using errcode = 'HTF07';
  end if;
  select v.name into v_verein from public.verein v where v.id = v_person.verein_id;
  select b.verein_einladung_gueltig_stunden into v_stunden from public.betrieb_einstellung b;
  if v_stunden is null then
    raise exception 'Es gibt keine Betriebseinstellung.';
  end if;
  select h.* into v_hinweis from public.datenschutzhinweis_verein h order by h.version desc limit 1;
  if not found then
    raise exception 'Es gibt keinen Datenschutzhinweis für Vereine.';
  end if;
  insert into public.verein_link (pruefwert, zweck, ansprechperson_id, verein_id, gueltig_bis)
    values (p_link_pruefwert, 'einladung', v_person.id, v_person.verein_id,
            now() + make_interval(hours => v_stunden));
  return jsonb_build_object(
    'ansprechperson_id', v_person.id,
    'email', v_person.email,
    'verein', v_verein,
    'gueltig_stunden', v_stunden,
    'hinweis_version', v_hinweis.version,
    'hinweis_text', v_hinweis.text
  );
end
$$;

-- Liste bekannter Vereine (Abschnitt 8): ohne Name und Mail der Ansprechperson.
create or replace function intern.betreiber_vereine(p_sitzung_pruefwert text, p_adressen text[])
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert, p_adressen, false) is null then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', v.id,
      'name', v.name,
      'kurzname', v.kurzname,
      'wappen', exists (select 1 from public.vereinsbild b where b.verein_id = v.id),
      'farbe', exists (select 1 from public.vereinsfarbe f where f.verein_id = v.id),
      'aktionen', (select count(*) from public.aktion_je_verein j where j.verein_id = v.id),
      'ansprechperson', exists (
        select 1 from public.ansprechperson a where a.verein_id = v.id and a.ersetzt_am is null)
    ) order by v.name, v.id)
    from public.verein v
  ), '[]'::jsonb);
end
$$;

-- Seite eines Vereins: mit Name und Mail der aktiven Ansprechperson, deshalb mit Eintrag
-- "angezeigt" (Abschnitt 1). Frühere Personen nur mit Kennung und Zeiten. Null ohne Sitzung
-- oder ohne diesen Verein.
create or replace function intern.betreiber_verein(p_sitzung_pruefwert text, p_adressen text[], p_verein uuid)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_verein public.verein%rowtype;
  v_person public.ansprechperson%rowtype;
begin
  if v_betreiber is null then
    return null;
  end if;
  select v.* into v_verein from public.verein v where v.id = p_verein;
  if not found then
    return null;
  end if;
  select a.* into v_person from public.ansprechperson a where a.verein_id = p_verein and a.ersetzt_am is null;
  -- Next.js rendert eine Seite je Anfrage unter Umständen zweimal. Ein Aufruf soll genau einen
  -- Eintrag ergeben: Unter einer Sperre je Betreiber und Person entsteht innerhalb von 5 Sekunden
  -- nur einer. Die zweite Transaktion wartet und sieht danach den Eintrag der ersten.
  if v_person.id is not null then
    perform pg_advisory_xact_lock(hashtextextended('angezeigt:' || v_betreiber || ':' || v_person.id, 0));
    if not exists (
      select 1 from public.betreiber_protokoll p
      where p.betreiber_id = v_betreiber and p.handlung = 'angezeigt'
        and p.objekte = array[p_verein, v_person.id] and p.zeitpunkt > clock_timestamp() - interval '5 seconds'
    ) then
      insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
        values (v_betreiber, 'angezeigt', array[p_verein, v_person.id]);
    end if;
  end if;
  return jsonb_build_object(
    'id', v_verein.id,
    'name', v_verein.name,
    'kurzname', v_verein.kurzname,
    'ansprechperson', case when v_person.id is null then null else jsonb_build_object(
      'id', v_person.id, 'vorname', v_person.vorname, 'nachname', v_person.nachname,
      'email', v_person.email, 'erstellt_am', v_person.erstellt_am) end,
    'fruehere', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'erstellt_am', a.erstellt_am, 'ersetzt_am', a.ersetzt_am,
        'daten_entfernt_am', a.daten_entfernt_am) order by a.ersetzt_am desc, a.id)
      from public.ansprechperson a where a.verein_id = p_verein and a.ersetzt_am is not null
    ), '[]'::jsonb)
  );
end
$$;

-- Verein mit erster Ansprechperson anlegen (Abschnitt 3). Die Einladung folgt erst per Knopf.
create or replace function intern.betreiber_verein_anlegen(
  p_sitzung_pruefwert text, p_adressen text[],
  p_name text, p_kurzname text, p_vorname text, p_nachname text, p_email text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_verein uuid;
  v_person uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  perform intern.betreiber_adresse_ausschliessen(p_email, p_adressen);
  insert into public.verein (name, kurzname) values (p_name, p_kurzname) returning id into v_verein;
  insert into public.ansprechperson (verein_id, vorname, nachname, email)
    values (v_verein, p_vorname, p_nachname, p_email) returning id into v_person;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'verein_angelegt', array[v_verein, v_person]);
  return jsonb_build_object('verein_id', v_verein, 'ansprechperson_id', v_person);
end
$$;

-- Name und Kurzname korrigieren (Abschnitt 3). Ergebnis: ob es den Verein gab.
create or replace function intern.betreiber_verein_aendern(
  p_sitzung_pruefwert text, p_adressen text[], p_verein uuid, p_name text, p_kurzname text
)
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
  update public.verein v set name = p_name, kurzname = p_kurzname where v.id = p_verein;
  if not found then
    raise exception 'Einen Verein mit dieser Kennung gibt es nicht.' using errcode = 'HTF08';
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'verein_geaendert', array[p_verein]);
  return jsonb_build_object('verein_id', p_verein);
end
$$;

-- Einladen per Knopf (Abschnitt 3). Erneutes Einladen erzeugt einen neuen Link.
create or replace function intern.betreiber_einladen(
  p_sitzung_pruefwert text, p_adressen text[], p_verein uuid, p_link_pruefwert text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_person uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.id into v_person from public.ansprechperson a
    where a.verein_id = p_verein and a.ersetzt_am is null
    for key share;
  if not found then
    raise exception 'Der Verein hat keine aktive Ansprechperson.' using errcode = 'HTF07';
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'eingeladen', array[p_verein, v_person]);
  return intern.betreiber_einladung_anlegen(v_person, p_link_pruefwert);
end
$$;

-- Neue Ansprechperson einsetzen, nur wenn der Verein keine aktive hat (Abschnitt 3). Die
-- Einladung folgt in derselben Handlung.
create or replace function intern.betreiber_ansprechperson_einsetzen(
  p_sitzung_pruefwert text, p_adressen text[], p_verein uuid,
  p_vorname text, p_nachname text, p_email text, p_link_pruefwert text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_person uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  perform intern.betreiber_adresse_ausschliessen(p_email, p_adressen);
  -- Sperrt den Verein, damit zwei Einsetzen nacheinander laufen. Der eindeutige Index auf die
  -- aktive Person je Verein sichert dasselbe zusätzlich.
  perform 1 from public.verein v where v.id = p_verein for no key update;
  if not found then
    raise exception 'Einen Verein mit dieser Kennung gibt es nicht.' using errcode = 'HTF08';
  end if;
  if exists (select 1 from public.ansprechperson a where a.verein_id = p_verein and a.ersetzt_am is null) then
    raise exception 'Der Verein hat schon eine aktive Ansprechperson.' using errcode = 'HTF09';
  end if;
  insert into public.ansprechperson (verein_id, vorname, nachname, email)
    values (p_verein, p_vorname, p_nachname, p_email) returning id into v_person;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'ansprechperson_eingesetzt', array[p_verein, v_person]),
           (v_betreiber, 'eingeladen', array[p_verein, v_person]);
  return intern.betreiber_einladung_anlegen(v_person, p_link_pruefwert);
end
$$;

-- Ersetzen über intern.ansprechperson_ersetzen (Plan 3, Abschnitt 8): beendet Sitzungen und
-- offene Links der bisherigen Person sofort, mit p_daten_entfernen auch Name und Mail. Die
-- Einladung der neuen Person folgt in derselben Handlung.
create or replace function intern.betreiber_ansprechperson_ersetzen(
  p_sitzung_pruefwert text, p_adressen text[], p_alt uuid,
  p_vorname text, p_nachname text, p_email text, p_daten_entfernen boolean, p_link_pruefwert text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_neu uuid;
  v_verein uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  perform intern.betreiber_adresse_ausschliessen(p_email, p_adressen);
  v_neu := intern.ansprechperson_ersetzen(p_alt, p_vorname, p_nachname, p_email, p_daten_entfernen);
  select a.verein_id into v_verein from public.ansprechperson a where a.id = v_neu;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'ansprechperson_ersetzt', array[v_verein, p_alt, v_neu]),
           (v_betreiber, 'eingeladen', array[v_verein, v_neu]);
  return intern.betreiber_einladung_anlegen(v_neu, p_link_pruefwert);
end
$$;

-- Löschen auf Wunsch: beendet die Person und entfernt Name, Mail, Links und Sitzungen sofort,
-- auch bei einer schon ersetzten. Zusagen und Freigaben bleiben mit ihrer Kennung.
create or replace function intern.betreiber_ansprechperson_loeschen(
  p_sitzung_pruefwert text, p_adressen text[], p_ansprechperson uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_verein uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.verein_id into v_verein from public.ansprechperson a where a.id = p_ansprechperson;
  if not found or not intern.ansprechperson_beenden(p_ansprechperson, true) then
    raise exception 'Eine Ansprechperson mit dieser Kennung gibt es nicht.' using errcode = 'HTF10';
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'ansprechperson_geloescht', array[v_verein, p_ansprechperson]);
  return jsonb_build_object('ansprechperson_id', p_ansprechperson);
end
$$;

-- Auskunft einer aktuellen oder früheren Ansprechperson (Abschnitt 3, P1). Die Anwendung gibt
-- sie nur per POST als Datei heraus.
create or replace function intern.betreiber_ansprechperson_auskunft(
  p_sitzung_pruefwert text, p_adressen text[], p_ansprechperson uuid
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_verein uuid;
begin
  if v_betreiber is null then
    return null;
  end if;
  select a.verein_id into v_verein from public.ansprechperson a where a.id = p_ansprechperson;
  if not found then
    raise exception 'Eine Ansprechperson mit dieser Kennung gibt es nicht.' using errcode = 'HTF10';
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'auskunft', array[v_verein, p_ansprechperson]);
  return intern.ansprechperson_auskunft(p_ansprechperson);
end
$$;

revoke all on function intern.betreiber_handelnder(text, text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_adresse_ausschliessen(text, text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_einladung_anlegen(uuid, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_vereine(text, text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_verein(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_verein_anlegen(text, text[], text, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_verein_aendern(text, text[], uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_einladen(text, text[], uuid, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_ansprechperson_einsetzen(text, text[], uuid, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_ansprechperson_ersetzen(text, text[], uuid, text, text, text, boolean, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_ansprechperson_loeschen(text, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_ansprechperson_auskunft(text, text[], uuid) from public, anon, authenticated, service_role;

grant execute on function intern.betreiber_vereine(text, text[]) to betreiber_zugang;
grant execute on function intern.betreiber_verein(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_verein_anlegen(text, text[], text, text, text, text, text) to betreiber_zugang;
grant execute on function intern.betreiber_verein_aendern(text, text[], uuid, text, text) to betreiber_zugang;
grant execute on function intern.betreiber_einladen(text, text[], uuid, text) to betreiber_zugang;
grant execute on function intern.betreiber_ansprechperson_einsetzen(text, text[], uuid, text, text, text, text) to betreiber_zugang;
grant execute on function intern.betreiber_ansprechperson_ersetzen(text, text[], uuid, text, text, text, boolean, text) to betreiber_zugang;
grant execute on function intern.betreiber_ansprechperson_loeschen(text, text[], uuid) to betreiber_zugang;
grant execute on function intern.betreiber_ansprechperson_auskunft(text, text[], uuid) to betreiber_zugang;
