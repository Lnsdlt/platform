-- Plan Bauschritt 5, 5-D2: Mail offen. Die Bestätigungsmail geht nach der Antwort hinaus. Bricht
-- die Funktion vorher ab, bliebe sie verloren. Deshalb entsteht mit jeder Anmeldung in derselben
-- Transaktion ein Eintrag "Mail offen", nur mit Verweisen auf die drei Links, ohne Adresse und
-- ohne Namen. Nach dem Versand wird er erledigt. Offene Einträge holt der Betreiber per Knopf nach:
-- Die Links bekommen dabei neue Tokens, weil nur Prüfwerte gespeichert sind.

create table public.mail_offen (
  id uuid primary key default gen_random_uuid(),
  verein_id uuid not null references public.verein (id),
  -- Mit dem Fan verschwinden seine Links und damit der Eintrag.
  link_bestaetigen_id uuid not null unique references public.link_token (id) on delete cascade,
  link_abmelden_id uuid not null references public.link_token (id) on delete cascade,
  link_loeschen_id uuid not null references public.link_token (id) on delete cascade,
  erstellt_am timestamptz not null default now(),
  erledigt_am timestamptz,
  erledigt text check (erledigt in ('versendet', 'nachgeholt', 'ueberholt')),
  check ((erledigt_am is null) = (erledigt is null))
);
create index mail_offen_offen on public.mail_offen (erstellt_am) where erledigt_am is null;

alter table public.mail_offen enable row level security;
alter table public.mail_offen force row level security;
revoke all on table public.mail_offen from public, anon, authenticated, service_role;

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
  v_link uuid;
  v_teilnahme uuid;
begin
  if p_adress_pruefwert is null or p_adress_pruefwert !~ '^[0-9a-f]{64}$' then
    raise exception 'Prüfwert der Adresse fehlt.' using errcode = 'check_violation';
  end if;
  -- Rückzug (Plan 4a, Abschnitt 7): unter FOR KEY SHARE der Zeile prüfen. Der Rückzug sperrt sie
  -- mit FOR UPDATE und wartet so auf laufende Anmeldungen, und umgekehrt.
  perform 1 from public.aktion_je_verein av where av.id = p_aktion_je_verein_id for key share;
  if exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = p_aktion_je_verein_id) then
    return 'nicht_offen';
  end if;
  v_ergebnis := intern.anmelden_kern(
    p_aktion_je_verein_id, p_vorname, p_nachname, p_email, p_email_normalisiert, p_werbung,
    p_alter_bestaetigt, p_pruef_domain, p_pruef_wegwerf, p_pruef_ip_wert, p_link_bestaetigen,
    p_link_abmelden, p_link_loeschen
  );
  if v_ergebnis = 'mail' then
    -- Mail offen (Plan Bauschritt 5, 5-D2): in derselben Transaktion, nur mit Verweisen auf die
    -- Links. Eine neue Anmeldung ersetzt eine noch offene Mail derselben Teilnahme.
    select l.id, l.teilnahme_id into v_link, v_teilnahme
      from public.link_token l where l.pruefwert = p_link_bestaetigen;
    update public.mail_offen m set erledigt_am = now(), erledigt = 'ueberholt'
      from public.link_token l
      where l.id = m.link_bestaetigen_id and l.teilnahme_id = v_teilnahme and m.erledigt_am is null;
    insert into public.mail_offen (verein_id, link_bestaetigen_id, link_abmelden_id, link_loeschen_id)
      select l.verein_id, v_link,
             (select a.id from public.link_token a where a.pruefwert = p_link_abmelden),
             (select x.id from public.link_token x where x.pruefwert = p_link_loeschen)
      from public.link_token l where l.id = v_link;
    update public.einwilligung_ereignis e set adress_pruefwert = p_adress_pruefwert
      where e.link_token_id = (
        select l.id from public.link_token l where l.pruefwert = p_link_bestaetigen
      )
      and e.adress_pruefwert is null;
  end if;
  return v_ergebnis;
end
$$;

-- Nach dem Versand: Nur wer das Token des Bestätigungslinks kennt, also die Anwendung direkt nach
-- der Anmeldung, kann den Eintrag erledigen.
create or replace function intern.mail_versendet(p_link_bestaetigen text)
returns boolean
language sql volatile security definer
set search_path = ''
as $$
  with e as (
    update public.mail_offen m set erledigt_am = now(), erledigt = 'versendet'
      from public.link_token l
      where l.pruefwert = p_link_bestaetigen and m.link_bestaetigen_id = l.id and m.erledigt_am is null
      returning m.id
  )
  select exists (select 1 from e)
$$;
revoke all on function intern.mail_versendet(text) from public, anon, authenticated, service_role;
grant execute on function intern.mail_versendet(text) to fan_vorgang;

-- Offene Einträge für den Betreiber: nur Kennungen und Anzahl. Jünger als 10 Minuten zählen nicht,
-- damit das Nachholen keinem laufenden Versand in die Quere kommt.
create or replace function intern.betreiber_mails_offen(p_sitzung_pruefwert text, p_adressen text[])
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen) is null then
    return null;
  end if;
  return (
    select jsonb_build_object('ids', coalesce(jsonb_agg(m.id order by m.erstellt_am), '[]'::jsonb))
    from public.mail_offen m
    where m.erledigt_am is null and m.erstellt_am < now() - interval '10 minutes'
  );
end
$$;

-- Neue Tokens für einen offenen Eintrag und die Daten der Mail. Ist die Teilnahme schon bestätigt
-- oder der Bestätigungslink verbraucht oder abgelaufen oder der Fan gelöscht, ist der Eintrag
-- überholt: {art: erledigt}.
create or replace function intern.betreiber_mail_erneuern(
  p_sitzung_pruefwert text, p_adressen text[], p_id uuid,
  p_bestaetigen text, p_abmelden text, p_loeschen text
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_m public.mail_offen%rowtype;
  v_l public.link_token%rowtype;
  v_daten jsonb;
begin
  if intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen) is null then
    return null;
  end if;
  select m.* into v_m from public.mail_offen m where m.id = p_id and m.erledigt_am is null for update;
  if not found then
    return jsonb_build_object('art', 'erledigt');
  end if;
  -- Gerade erst erneuert (zweiter Klick, oder Versand klappte und das Erledigen scheiterte):
  -- überspringen, damit die eben verschickten Links nicht gleich wieder verfallen.
  if v_m.erstellt_am > now() - interval '10 minutes' then
    return jsonb_build_object('art', 'spaeter');
  end if;
  select l.* into v_l from public.link_token l where l.id = v_m.link_bestaetigen_id for update;
  if v_l.verbraucht_am is not null or v_l.ablauf <= now() or exists (
    select 1 from public.teilnahme t where t.id = v_l.teilnahme_id and t.bestaetigt_am is not null
  ) then
    update public.mail_offen m set erledigt_am = now(), erledigt = 'ueberholt' where m.id = p_id;
    return jsonb_build_object('art', 'erledigt');
  end if;
  -- Neue Wartezeit von 10 Minuten ab jetzt (siehe oben).
  update public.mail_offen m set erstellt_am = now() where m.id = p_id;
  update public.link_token l set pruefwert = p_bestaetigen where l.id = v_m.link_bestaetigen_id;
  update public.link_token l set pruefwert = p_abmelden where l.id = v_m.link_abmelden_id;
  update public.link_token l set pruefwert = p_loeschen where l.id = v_m.link_loeschen_id;
  -- Wie bei der Anmeldung: abweichende Schreibweise am Link, sonst die Daten des Fans, und genau
  -- die Einwilligungen dieses Bestätigungslinks.
  select jsonb_build_object(
    'art', 'mail',
    'an', coalesce(v_l.email_neu, f.email),
    'vorname', coalesce(v_l.vorname_neu, f.vorname),
    'nachname', coalesce(v_l.nachname_neu, f.nachname),
    'verein', v.name, 'sponsor', s.name, 'aktion', a.titel,
    'arten', coalesce((
      select jsonb_agg(distinct x.art)
      from public.einwilligung_ereignis e
      join public.einwilligungstext x on x.id = e.einwilligungstext_id
      where e.link_token_id = v_l.id and e.art = 'erteilt'
    ), '[]'::jsonb)
  ) into v_daten
  from public.teilnahme t
  join public.fan f on f.id = t.fan_id
  join public.aktion_je_verein av on av.id = t.aktion_je_verein_id
  join public.verein v on v.id = av.verein_id
  join public.aktion a on a.id = av.aktion_id
  join public.sponsor s on s.id = a.sponsor_id
  where t.id = v_l.teilnahme_id;
  if v_daten is null then
    update public.mail_offen m set erledigt_am = now(), erledigt = 'ueberholt' where m.id = p_id;
    return jsonb_build_object('art', 'erledigt');
  end if;
  return v_daten;
end
$$;

-- Nach dem nachgeholten Versand. Protokoll nur mit Kennungen.
create or replace function intern.betreiber_mail_nachgeholt(p_sitzung_pruefwert text, p_adressen text[], p_id uuid)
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
  update public.mail_offen m set erledigt_am = now(), erledigt = 'nachgeholt'
    where m.id = p_id and m.erledigt_am is null
    returning m.verein_id into v_verein;
  if v_verein is null then
    return jsonb_build_object('nachgeholt', false);
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'mail_nachgeholt', array[v_verein, p_id]);
  return jsonb_build_object('nachgeholt', true);
end
$$;

revoke all on function intern.betreiber_mails_offen(text, text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_mail_erneuern(text, text[], uuid, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_mail_nachgeholt(text, text[], uuid) from public, anon, authenticated, service_role;
grant execute on function intern.betreiber_mails_offen(text, text[]) to betreiber_zugang;
grant execute on function intern.betreiber_mail_erneuern(text, text[], uuid, text, text, text) to betreiber_zugang;
grant execute on function intern.betreiber_mail_nachgeholt(text, text[], uuid) to betreiber_zugang;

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
  'sponsor_link_widerrufen',
  -- seit 5-D2
  'mail_nachgeholt'
));
