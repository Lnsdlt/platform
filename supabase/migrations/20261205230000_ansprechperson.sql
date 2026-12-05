-- Bauschritt 3, Abschnitt A3: Ersetzen, Löschen auf Wunsch, Auskunft und Fristen für die
-- Ansprechperson, ihre Links und Sitzungen (docs/plan-bauschritt-3.md, Abschnitte 1, 2 und 8).
--
-- Ersetzen, Löschen und die Auskunft für frühere Personen laufen bis Schritt 4 nur über lokale
-- Skripte. Ihre Funktionen sind deshalb für keine Rolle der Anwendung freigegeben und nicht
-- SECURITY DEFINER. Schritt 4 liefert die Funktion für den Betreiber.

-- Frist für Name und Mail ersetzter Ansprechpersonen (P4, H9). Der vorläufige Standardwert gilt
-- nur für die bestehende Zeile und wird sofort entfernt, damit kein Wert im Code steht.
alter table public.betrieb_einstellung
  add column frist_ersetzte_ansprechperson_tage integer not null default 90
    check (frist_ersetzte_ansprechperson_tage > 0);
alter table public.betrieb_einstellung
  alter column frist_ersetzte_ansprechperson_tage drop default;

-- Entfernt Name und Mail einer ersetzten Person und löscht ihre Links und Sitzungen. Die Zeile
-- bleibt als Bezug für Nachweise (Zusagen, Freigaben) ohne Personendaten. Nur innerhalb der
-- Funktionen dieser Migration, unter der Sperre der Person.
create or replace function intern.ansprechperson_daten_entfernen(p_id uuid)
returns void
language plpgsql volatile
set search_path = ''
as $$
begin
  delete from public.verein_link l where l.ansprechperson_id = p_id;
  delete from public.verein_sitzung s where s.ansprechperson_id = p_id;
  update public.ansprechperson a
    set vorname = null, nachname = null, email = null, daten_entfernt_am = now()
    where a.id = p_id and a.ersetzt_am is not null and a.daten_entfernt_am is null;
end
$$;

-- Beendet eine Ansprechperson (Plan, Abschnitt 8): ersetzt sie, beendet sofort alle ihre
-- Sitzungen und löscht ihre offenen Links. Mit p_daten_entfernen (Löschen auf Wunsch) gehen Name,
-- Mail, Links und Sitzungen sofort. Das geht auch für eine schon ersetzte Person.
-- Sperrt zuerst die Person (Plan, Abschnitt 1). Login und Einlösen warten so auf das Ende und
-- finden danach keine aktive Person mehr. Ergebnis: ob es die Person gab.
create or replace function intern.ansprechperson_beenden(p_id uuid, p_daten_entfernen boolean)
returns boolean
language plpgsql volatile
set search_path = ''
as $$
begin
  perform 1 from public.ansprechperson a where a.id = p_id for update;
  if not found then
    return false;
  end if;
  update public.ansprechperson a set ersetzt_am = now() where a.id = p_id and a.ersetzt_am is null;
  update public.verein_sitzung s set beendet_am = now()
    where s.ansprechperson_id = p_id and s.beendet_am is null;
  delete from public.verein_link l where l.ansprechperson_id = p_id and l.verbraucht_am is null;
  if p_daten_entfernen then
    perform intern.ansprechperson_daten_entfernen(p_id);
  end if;
  return true;
end
$$;

-- Ersetzt die aktive Ansprechperson eines Vereins durch eine neue. Ergebnis: Kennung der neuen.
-- Die Einladung für die neue Person legt das Skript in derselben Transaktion an.
create or replace function intern.ansprechperson_ersetzen(
  p_alt uuid, p_vorname text, p_nachname text, p_email text, p_alt_daten_entfernen boolean
)
returns uuid
language plpgsql volatile
set search_path = ''
as $$
declare
  v_verein uuid;
  v_neu uuid;
begin
  select a.verein_id into v_verein from public.ansprechperson a
    where a.id = p_alt and a.ersetzt_am is null
    for update;
  if not found then
    raise exception 'Die Ansprechperson ist nicht aktiv.' using errcode = 'no_data_found';
  end if;
  perform intern.ansprechperson_beenden(p_alt, p_alt_daten_entfernen);
  insert into public.ansprechperson (verein_id, vorname, nachname, email)
    values (v_verein, p_vorname, p_nachname, p_email)
    returning id into v_neu;
  return v_neu;
end
$$;

-- Alles, was zu einer Ansprechperson gespeichert ist (Plan, Abschnitt 8, H5): Person, Links
-- und Sitzungen. Zusagen, Freigaben, Wappen und Farben ergänzen B1, C und D. Nur Daten genau
-- dieser Person, nichts von Vorgängern oder Nachfolgern. Null, wenn es sie nicht gibt.
create or replace function intern.ansprechperson_auskunft(p_id uuid)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'person', jsonb_build_object(
      'vorname', a.vorname, 'nachname', a.nachname, 'email', a.email, 'verein', v.name,
      'erstellt_am', a.erstellt_am, 'ersetzt_am', a.ersetzt_am, 'daten_entfernt_am', a.daten_entfernt_am
    ),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'zweck', l.zweck, 'erstellt_am', l.erstellt_am, 'gueltig_bis', l.gueltig_bis,
        'verbraucht_am', l.verbraucht_am
      ) order by l.erstellt_am, l.id)
      from public.verein_link l where l.ansprechperson_id = a.id
    ), '[]'::jsonb),
    'sitzungen', coalesce((
      select jsonb_agg(jsonb_build_object(
        'erstellt_am', s.erstellt_am, 'laeuft_ab', s.laeuft_ab, 'beendet_am', s.beendet_am
      ) order by s.erstellt_am, s.id)
      from public.verein_sitzung s where s.ansprechperson_id = a.id
    ), '[]'::jsonb)
  )
  from public.ansprechperson a
  join public.verein v on v.id = a.verein_id
  where a.id = p_id
$$;

-- Auskunft im Bereich /verein: nur über eine gültige Sitzung und nur für deren Person.
create or replace function intern.verein_auskunft(p_sitzung_pruefwert text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select intern.ansprechperson_auskunft(g.ansprechperson_id)
  from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) g
$$;

revoke all on function intern.ansprechperson_daten_entfernen(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.ansprechperson_beenden(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function intern.ansprechperson_ersetzen(uuid, text, text, text, boolean)
  from public, anon, authenticated, service_role;
revoke all on function intern.ansprechperson_auskunft(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.verein_auskunft(text) from public, anon, authenticated, service_role;

grant execute on function intern.verein_auskunft(text) to verein_zugang;

-- Fristen: neuer Teil "verein" (Plan, Abschnitt 8). Läuft wie die übrigen Teile über
-- fan_vorgang, löscht nur Fälliges und gibt nur eine Zahl heraus (Ausnahme, vermerkt in
-- docs/umgebungen.md). Die bestehenden Teile bleiben unverändert und werden weitergereicht.
alter function intern.fristen(text) rename to fristen_schritt2;
revoke all on function intern.fristen_schritt2(text) from public, anon, authenticated, service_role, fan_vorgang;

create or replace function intern.fristen(p_teil text)
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_frist_tage integer;
  v_r record;
  v_anzahl integer := 0;
  v_geloescht integer;
begin
  if p_teil is distinct from 'verein' then
    return intern.fristen_schritt2(p_teil);
  end if;

  -- a) Name und Mail ersetzter Personen nach der Frist (P4), mit ihren Links und Sitzungen.
  select b.frist_ersetzte_ansprechperson_tage into v_frist_tage from public.betrieb_einstellung b;
  if found then
    for v_r in
      select a.id from public.ansprechperson a
      where a.daten_entfernt_am is null and a.ersetzt_am + make_interval(days => v_frist_tage) <= now()
      order by a.id
    loop
      -- Unter der Sperre noch einmal prüfen, wie bei den Fristen aus Schritt 2.
      perform 1 from public.ansprechperson a
        where a.id = v_r.id and a.daten_entfernt_am is null
          and a.ersetzt_am + make_interval(days => v_frist_tage) <= now()
        for update;
      continue when not found;
      perform intern.ansprechperson_daten_entfernen(v_r.id);
      v_anzahl := v_anzahl + 1;
    end loop;
  end if;

  -- b) Abgelaufene Links und Sitzungen. Sie haben keinen Nachweiszweck.
  delete from public.verein_link l where l.gueltig_bis <= now();
  get diagnostics v_geloescht = row_count;
  v_anzahl := v_anzahl + v_geloescht;
  delete from public.verein_sitzung s where s.laeuft_ab <= now();
  get diagnostics v_geloescht = row_count;
  return v_anzahl + v_geloescht;
end
$$;

revoke all on function intern.fristen(text) from public, anon, authenticated, service_role;
grant execute on function intern.fristen(text) to fan_vorgang;
