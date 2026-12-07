-- Bauschritt 4a, Abschnitt A2: Login des Betreibers mit Mail-Link und zweitem Faktor (TOTP)
-- (docs/plan-bauschritt-4a.md, Abschnitte 1, 2 und 9).
--
-- Die Datenbank kennt weder BETREIBER_ADRESSEN noch BETREIBER_SCHLUESSEL. Die Anwendung gibt
-- die geprüfte Liste der Adressen mit, entschlüsselt den TOTP-Schlüssel und prüft den Code. Die
-- Datenbank entscheidet: unter Sperren, ob die Vorsitzung noch gilt, ob das Chiffrat unverändert
-- ist, ob der Zeitschritt neu ist, und zählt Fehlversuche.
--
-- Sperrreihenfolge für jede schreibende Funktion: betreiber, dann betreiber_sitzung, dann
-- betreiber_link. Abgleich, Zurücksetzen, Code-Prüfung und Einrichtung sperren betreiber mit
-- FOR NO KEY UPDATE; Login, Einlösen, Vorsitzungsschlüssel und Abmelden mit FOR KEY SHARE.

-- Liste der Adressen in einheitlicher Form: klein geschrieben, ohne leere Einträge. Leer, wenn
-- keine Liste kommt. Die Anwendung prüft die Form der Adressen; hier zählt nur der Vergleich.
create or replace function intern.betreiber_adressen(p_adressen text[])
returns text[]
language sql immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct lower(a)) filter (where a is not null and a <> ''), '{}')
  from unnest(coalesce(p_adressen, '{}')) as x(a)
$$;

-- Fehlversuche je Vorsitzung (Plan, Abschnitt 1, H2). Im Code heißt die Zahl
-- FEHLVERSUCHE_JE_VORSITZUNG (src/lib/betrieb/totp.ts); ein Test hält beide gleich. Sie steht
-- hier fest, damit die Anwendung sie nicht hochsetzen kann.
create or replace function intern.betreiber_fehlversuche_je_vorsitzung()
returns integer
language sql immutable
set search_path = ''
as $$ select 5 $$;

-- Formularmarke der Seite /betrieb/anmelden: dieselben Zeiten wie beim Verein.
create or replace function intern.betreiber_formular_zeiten()
returns table (mindest_sekunden integer, hoechstalter_minuten integer)
language sql stable security definer
set search_path = ''
as $$
  select b.mindestzeit_ausfuellen_sekunden, b.formular_hoechstalter_minuten
  from public.betrieb_einstellung b
$$;

-- Abgleich mit BETREIBER_ADRESSEN (Abschnitt 1). Steht eine Adresse nicht mehr in der Liste,
-- wird sie entfernt: Schlüssel, Einrichtung, Fehlversuche und Sperre leer, Sitzungen beendet,
-- offene Links verbraucht, Protokolleintrag. Steht eine entfernte Adresse wieder in der Liste,
-- wird entfernt_am geleert; sie richtet den zweiten Faktor neu ein. Eine leere Liste weist die
-- Funktion ab: Ein Fehler beim Deployment löscht so nie die Schlüssel.
-- Läuft immer in einer eigenen, kurzen Transaktion. Sperrt nur die Zeilen, die sich ändern, in
-- fester Reihenfolge, und prüft unter der Sperre erneut.
create or replace function intern.betreiber_abgleichen(p_adressen text[])
returns integer
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_liste text[] := intern.betreiber_adressen(p_adressen);
  v_r record;
  v_entfernt integer := 0;
begin
  if cardinality(v_liste) = 0 then
    raise exception 'Der Abgleich braucht eine nicht leere Liste von Adressen.' using errcode = 'invalid_parameter_value';
  end if;
  for v_r in
    select b.id from public.betreiber b
    where b.mail is not null
      and ((b.entfernt_am is null and not lower(b.mail) = any(v_liste))
        or (b.entfernt_am is not null and lower(b.mail) = any(v_liste)))
    order by b.id
    for no key update
  loop
    -- Unter der Sperre neu prüfen: Ein gleichzeitiger Abgleich kann die Zeile schon geändert haben.
    update public.betreiber b
      set entfernt_am = now(), totp_schluessel = null, eingerichtet_am = null, fehlversuche = 0, gesperrt_am = null
      where b.id = v_r.id and b.mail is not null and b.entfernt_am is null and not lower(b.mail) = any(v_liste);
    if found then
      -- now() ist der Beginn dieser Transaktion, nicht der Zeitpunkt der Sperre. Sitzungen und
      -- Links aus Transaktionen, die später begonnen, aber vorher committet haben (Einlösen ohne
      -- Warten, Code-Eingabe nach Warten auf die Sperre), sind jünger. greatest hält die
      -- Prüfregeln beendet_am >= erstellt_am und verbraucht_am >= erstellt_am, wie beim Zurücksetzen.
      update public.betreiber_sitzung s set beendet_am = greatest(now(), s.erstellt_am), vorlaeufiger_schluessel = null
        where s.betreiber_id = v_r.id and s.beendet_am is null;
      update public.betreiber_link l set verbraucht_am = greatest(now(), l.erstellt_am)
        where l.betreiber_id = v_r.id and l.verbraucht_am is null;
      insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
        values (null, 'entfernt', array[v_r.id]);
      v_entfernt := v_entfernt + 1;
    else
      update public.betreiber b set entfernt_am = null
        where b.id = v_r.id and b.mail is not null and b.entfernt_am is not null and lower(b.mail) = any(v_liste);
    end if;
  end loop;
  return v_entfernt;
end
$$;

-- Login anfordern (Abschnitt 1). Nur für Adressen aus der Liste, nie für eine aktive
-- Ansprechperson. Legt die Zeile in betreiber bei der ersten Anfrage an. Kein Link für eine
-- entfernte oder gesperrte Adresse. Ergebnis: die gespeicherte Adresse und die Gültigkeit,
-- oder keine Zeile. Die Antwort an den Browser hängt nie davon ab.
create or replace function intern.betreiber_login_anfordern(p_mail text, p_adressen text[], p_link_pruefwert text)
returns table (mail text, gueltig_minuten integer)
language plpgsql volatile security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_minuten integer;
  v_betreiber public.betreiber%rowtype;
begin
  if p_mail is null or p_link_pruefwert is null or p_link_pruefwert !~ '^[0-9a-f]{64}$'
     or not lower(p_mail) = any(intern.betreiber_adressen(p_adressen)) then
    return;
  end if;
  select b.betreiber_login_gueltig_minuten into v_minuten from public.betrieb_einstellung b;
  if not found then
    return;
  end if;
  -- Betreiber und Ansprechperson schließen sich aus (Abschnitt 1).
  if exists (select 1 from public.ansprechperson a where lower(a.email) = lower(p_mail) and a.ersetzt_am is null) then
    return;
  end if;
  insert into public.betreiber (mail) values (p_mail)
    on conflict (lower(mail)) where mail is not null do nothing;
  select b.* into v_betreiber from public.betreiber b
    where lower(b.mail) = lower(p_mail)
    for key share;
  if not found or v_betreiber.entfernt_am is not null or v_betreiber.gesperrt_am is not null then
    return;
  end if;
  insert into public.betreiber_link (pruefwert, betreiber_id, gueltig_bis)
    values (p_link_pruefwert, v_betreiber.id, now() + make_interval(mins => v_minuten));
  return query select v_betreiber.mail, v_minuten;
end
$$;

-- Link einlösen (Abschnitt 1): genau einmal, dann eine Vorsitzung. Sie erlaubt nur die Eingabe
-- des Codes oder die Einrichtung. Ergebnis: Kennung des Betreibers (für das AAD), ob schon ein
-- TOTP-Schlüssel eingerichtet ist, und das Ende der Vorsitzung; oder keine Zeile.
create or replace function intern.betreiber_link_einloesen(
  p_link_pruefwert text, p_vorsitzung_pruefwert text, p_adressen text[]
)
returns table (betreiber_id uuid, eingerichtet boolean, laeuft_ab timestamptz)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_link public.betreiber_link%rowtype;
  v_betreiber public.betreiber%rowtype;
  v_minuten integer;
  v_ablauf timestamptz;
begin
  if p_link_pruefwert is null or p_vorsitzung_pruefwert is null
     or p_vorsitzung_pruefwert !~ '^[0-9a-f]{64}$' then
    return;
  end if;
  select b.betreiber_vorsitzung_minuten into v_minuten from public.betrieb_einstellung b;
  if not found then
    return;
  end if;
  select l.* into v_link from public.betreiber_link l where l.pruefwert = p_link_pruefwert;
  if not found then
    return;
  end if;
  -- Sperrreihenfolge: erst betreiber, dann der Link.
  select b.* into v_betreiber from public.betreiber b where b.id = v_link.betreiber_id for key share;
  select l.* into v_link from public.betreiber_link l where l.id = v_link.id for update;
  if v_link.verbraucht_am is not null or v_link.gueltig_bis <= now()
     or v_betreiber.mail is null or v_betreiber.entfernt_am is not null or v_betreiber.gesperrt_am is not null
     or not lower(v_betreiber.mail) = any(intern.betreiber_adressen(p_adressen)) then
    return;
  end if;
  update public.betreiber_link l set verbraucht_am = now() where l.id = v_link.id;
  v_ablauf := now() + make_interval(mins => v_minuten);
  insert into public.betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (p_vorsitzung_pruefwert, v_betreiber.id, 'vorsitzung', v_ablauf);
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber.id, 'link_eingeloest', array[v_betreiber.id]);
  return query select v_betreiber.id, v_betreiber.totp_schluessel is not null, v_ablauf;
end
$$;

-- Schlüssel für die Code-Eingabe (Abschnitt 1, Schritt 2). Gibt das Chiffrat zurück, gegen das
-- der Code geprüft wird: das eingerichtete aus betreiber, sonst das vorläufige der Vorsitzung.
-- Ohne beides legt sie p_neuer_schluessel an der Vorsitzung ab, nur wenn dort noch keiner liegt.
-- Dazu der Prüfwert des Chiffrats und der letzte Zeitschritt. Sie sperrt nichts über ihre
-- Transaktion hinaus. Keine Zeile ohne gültige Vorsitzung.
create or replace function intern.betreiber_vorsitzung_schluessel(p_vorsitzung_pruefwert text, p_neuer_schluessel text)
returns table (
  betreiber_id uuid, einrichtung boolean, chiffrat text, chiffrat_pruefwert text, letzter_zeitschritt bigint
)
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_sitzung public.betreiber_sitzung%rowtype;
  v_betreiber public.betreiber%rowtype;
  v_chiffrat text;
begin
  select s.* into v_sitzung from public.betreiber_sitzung s where s.pruefwert = p_vorsitzung_pruefwert;
  if not found then
    return;
  end if;
  select b.* into v_betreiber from public.betreiber b where b.id = v_sitzung.betreiber_id for key share;
  select s.* into v_sitzung from public.betreiber_sitzung s where s.id = v_sitzung.id for update;
  if v_sitzung.art <> 'vorsitzung' or v_sitzung.beendet_am is not null or v_sitzung.laeuft_ab <= now()
     or v_betreiber.entfernt_am is not null or v_betreiber.gesperrt_am is not null then
    return;
  end if;
  if v_betreiber.totp_schluessel is not null then
    v_chiffrat := v_betreiber.totp_schluessel;
  else
    if v_sitzung.vorlaeufiger_schluessel is null and p_neuer_schluessel is not null then
      update public.betreiber_sitzung s set vorlaeufiger_schluessel = p_neuer_schluessel where s.id = v_sitzung.id;
      v_sitzung.vorlaeufiger_schluessel := p_neuer_schluessel;
    end if;
    v_chiffrat := v_sitzung.vorlaeufiger_schluessel;
  end if;
  return query select
    v_betreiber.id,
    v_betreiber.totp_schluessel is null,
    v_chiffrat,
    case when v_chiffrat is null then null else encode(extensions.digest(v_chiffrat, 'sha256'), 'hex') end,
    v_betreiber.letzter_zeitschritt;
end
$$;

-- Entscheidung über einen Code (Abschnitt 1, Schritte 3 und 4). Innerer Baustein für
-- betreiber_code_pruefen und betreiber_einrichten, für keine Rolle freigegeben.
-- p_ergebnis kommt aus der Anwendung: 'richtig' mit Zeitschritt, 'falsch' oder
-- 'nicht_entschluesselbar'. Unter FOR NO KEY UPDATE auf betreiber und FOR UPDATE auf die
-- Vorsitzung wird geprüft: Vorsitzung aktiv, Adresse in der Liste und weder entfernt noch
-- gesperrt, Art passt (Einrichtung oder Code), Chiffrat unverändert, Zeitschritt neu.
-- Ergebnisse: angemeldet, falsch, vorsitzung_beendet, gesperrt, nicht_entschluesselbar,
-- veraltet (Chiffrat oder Art geändert: kein Fehlversuch, die Seite lädt neu) und ungueltig.
create or replace function intern.betreiber_code_entscheiden(
  p_einrichtung boolean, p_vorsitzung_pruefwert text, p_chiffrat_pruefwert text, p_ergebnis text,
  p_zeitschritt bigint, p_sitzung_pruefwert text, p_adressen text[]
)
returns table (ergebnis text, laeuft_ab timestamptz)
language plpgsql volatile
set search_path = ''
as $$
declare
  v_sitzung public.betreiber_sitzung%rowtype;
  v_betreiber public.betreiber%rowtype;
  v_einstellung public.betrieb_einstellung%rowtype;
  v_chiffrat text;
  v_ablauf timestamptz;
begin
  if p_ergebnis is null or p_ergebnis not in ('richtig', 'falsch', 'nicht_entschluesselbar')
     or p_sitzung_pruefwert is null or p_sitzung_pruefwert !~ '^[0-9a-f]{64}$' then
    return query select 'ungueltig'::text, null::timestamptz;
    return;
  end if;
  select b.* into v_einstellung from public.betrieb_einstellung b;
  if not found then
    return query select 'ungueltig'::text, null::timestamptz;
    return;
  end if;
  select s.* into v_sitzung from public.betreiber_sitzung s where s.pruefwert = p_vorsitzung_pruefwert;
  if not found then
    return query select 'ungueltig'::text, null::timestamptz;
    return;
  end if;
  select b.* into v_betreiber from public.betreiber b where b.id = v_sitzung.betreiber_id for no key update;
  select s.* into v_sitzung from public.betreiber_sitzung s where s.id = v_sitzung.id for update;
  if v_sitzung.art <> 'vorsitzung' or v_sitzung.beendet_am is not null or v_sitzung.laeuft_ab <= now()
     or v_betreiber.mail is null or v_betreiber.entfernt_am is not null
     or not lower(v_betreiber.mail) = any(intern.betreiber_adressen(p_adressen)) then
    return query select 'ungueltig'::text, null::timestamptz;
    return;
  end if;
  if v_betreiber.gesperrt_am is not null then
    return query select 'gesperrt'::text, null::timestamptz;
    return;
  end if;

  -- Gegen welches Chiffrat gilt der Code? Passt es nicht mehr, lehnt die Funktion ohne
  -- Fehlversuch ab. So gilt ein Code nie gegen einen inzwischen geänderten Schlüssel, und von
  -- zwei gleichzeitigen Einrichtungen gewinnt nur die erste.
  if p_einrichtung then
    v_chiffrat := case when v_betreiber.totp_schluessel is null then v_sitzung.vorlaeufiger_schluessel end;
  else
    v_chiffrat := v_betreiber.totp_schluessel;
  end if;
  if v_chiffrat is null or p_chiffrat_pruefwert is null
     or encode(extensions.digest(v_chiffrat, 'sha256'), 'hex') <> p_chiffrat_pruefwert then
    return query select 'veraltet'::text, null::timestamptz;
    return;
  end if;

  if p_ergebnis = 'nicht_entschluesselbar' then
    -- Etwa nach einem Wechsel von BETREIBER_SCHLUESSEL. Keine neue Einrichtung: Neu einrichten
    -- geht nur über betreiber_zuruecksetzen.
    insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
      values (v_betreiber.id, 'entschluesseln_gescheitert', array[v_betreiber.id]);
    return query select 'nicht_entschluesselbar'::text, null::timestamptz;
    return;
  end if;

  -- Ein Zeitschritt, der nicht größer ist als der zuletzt verwendete, gilt als falscher Code.
  if p_ergebnis = 'falsch' or p_zeitschritt is null or p_zeitschritt < 0
     or p_zeitschritt <= coalesce(v_betreiber.letzter_zeitschritt, -1) then
    update public.betreiber b set fehlversuche = b.fehlversuche + 1 where b.id = v_betreiber.id
      returning b.fehlversuche into v_betreiber.fehlversuche;
    update public.betreiber_sitzung s set fehlversuche = s.fehlversuche + 1 where s.id = v_sitzung.id
      returning s.fehlversuche into v_sitzung.fehlversuche;
    if v_betreiber.fehlversuche >= v_einstellung.betreiber_totp_fehlversuche then
      update public.betreiber b set gesperrt_am = now() where b.id = v_betreiber.id;
      update public.betreiber_sitzung s set beendet_am = now(), vorlaeufiger_schluessel = null where s.id = v_sitzung.id;
      insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
        values (v_betreiber.id, 'gesperrt_fehlversuche', array[v_betreiber.id]);
      return query select 'gesperrt'::text, null::timestamptz;
      return;
    end if;
    if v_sitzung.fehlversuche >= intern.betreiber_fehlversuche_je_vorsitzung() then
      update public.betreiber_sitzung s set beendet_am = now(), vorlaeufiger_schluessel = null where s.id = v_sitzung.id;
      insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
        values (v_betreiber.id, 'vorsitzung_beendet_fehlversuche', array[v_betreiber.id, v_sitzung.id]);
      return query select 'vorsitzung_beendet'::text, null::timestamptz;
      return;
    end if;
    return query select 'falsch'::text, null::timestamptz;
    return;
  end if;

  -- Richtiger Code mit neuem Zeitschritt.
  if p_einrichtung then
    update public.betreiber b set totp_schluessel = v_chiffrat, eingerichtet_am = now() where b.id = v_betreiber.id;
    insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
      values (v_betreiber.id, 'totp_eingerichtet', array[v_betreiber.id]);
  end if;
  update public.betreiber b set letzter_zeitschritt = p_zeitschritt, fehlversuche = 0 where b.id = v_betreiber.id;
  update public.betreiber_sitzung s set beendet_am = now(), vorlaeufiger_schluessel = null where s.id = v_sitzung.id;
  v_ablauf := now() + make_interval(hours => v_einstellung.betreiber_sitzung_stunden);
  insert into public.betreiber_sitzung (pruefwert, betreiber_id, art, laeuft_ab)
    values (p_sitzung_pruefwert, v_betreiber.id, 'sitzung', v_ablauf);
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber.id, 'angemeldet', array[v_betreiber.id]);
  return query select 'angemeldet'::text, v_ablauf;
end
$$;

create or replace function intern.betreiber_code_pruefen(
  p_vorsitzung_pruefwert text, p_chiffrat_pruefwert text, p_ergebnis text, p_zeitschritt bigint,
  p_sitzung_pruefwert text, p_adressen text[]
)
returns table (ergebnis text, laeuft_ab timestamptz)
language sql volatile security definer
set search_path = ''
as $$
  select * from intern.betreiber_code_entscheiden(
    false, p_vorsitzung_pruefwert, p_chiffrat_pruefwert, p_ergebnis, p_zeitschritt, p_sitzung_pruefwert, p_adressen)
$$;

create or replace function intern.betreiber_einrichten(
  p_vorsitzung_pruefwert text, p_chiffrat_pruefwert text, p_ergebnis text, p_zeitschritt bigint,
  p_sitzung_pruefwert text, p_adressen text[]
)
returns table (ergebnis text, laeuft_ab timestamptz)
language sql volatile security definer
set search_path = ''
as $$
  select * from intern.betreiber_code_entscheiden(
    true, p_vorsitzung_pruefwert, p_chiffrat_pruefwert, p_ergebnis, p_zeitschritt, p_sitzung_pruefwert, p_adressen)
$$;

-- Prüft eine Sitzung mit bestätigtem zweitem Faktor (Abschnitt 1). Innerer Baustein, für keine
-- Rolle freigegeben. Eine Vorsitzung gilt hier nie. Eine Adresse, die nicht in der mitgegebenen
-- Liste steht, wird sofort abgelehnt, ohne dass etwas geschrieben wird. Mit p_sperren nimmt
-- sie FOR SHARE auf betreiber und Sitzung, damit keine Handlung mit einer Sitzung weiterläuft,
-- die der Abgleich gerade beendet. Ergebnis: Kennung des Betreibers oder null.
create or replace function intern.betreiber_sitzung_gueltig(p_sitzung_pruefwert text, p_adressen text[], p_sperren boolean)
returns uuid
language plpgsql volatile
set search_path = ''
as $$
declare
  v_sitzung public.betreiber_sitzung%rowtype;
  v_betreiber public.betreiber%rowtype;
begin
  select s.* into v_sitzung from public.betreiber_sitzung s where s.pruefwert = p_sitzung_pruefwert;
  if not found then
    return null;
  end if;
  if p_sperren then
    select b.* into v_betreiber from public.betreiber b where b.id = v_sitzung.betreiber_id for share;
    select s.* into v_sitzung from public.betreiber_sitzung s where s.id = v_sitzung.id for share;
  else
    select b.* into v_betreiber from public.betreiber b where b.id = v_sitzung.betreiber_id;
  end if;
  if v_sitzung.art <> 'sitzung' or v_sitzung.beendet_am is not null or v_sitzung.laeuft_ab <= now()
     or v_betreiber.mail is null or v_betreiber.entfernt_am is not null or v_betreiber.gesperrt_am is not null
     or v_betreiber.totp_schluessel is null
     or not lower(v_betreiber.mail) = any(intern.betreiber_adressen(p_adressen)) then
    return null;
  end if;
  return v_betreiber.id;
end
$$;

-- Abmelden: beendet Sitzung oder Vorsitzung sofort. Sperrt zuerst betreiber (FOR KEY SHARE).
create or replace function intern.betreiber_abmelden(p_pruefwert text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_sitzung public.betreiber_sitzung%rowtype;
begin
  select s.* into v_sitzung from public.betreiber_sitzung s where s.pruefwert = p_pruefwert;
  if not found then
    return false;
  end if;
  perform 1 from public.betreiber b where b.id = v_sitzung.betreiber_id for key share;
  update public.betreiber_sitzung s set beendet_am = now(), vorlaeufiger_schluessel = null
    where s.id = v_sitzung.id and s.beendet_am is null;
  if not found then
    return false;
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_sitzung.betreiber_id, 'abgemeldet', array[v_sitzung.betreiber_id]);
  return true;
end
$$;

-- Startseite des Betreiberbereichs (Abschnitt 8): eigene Adresse, Ende der Sitzung, die letzten
-- 10 Zugangsereignisse (Anmeldungen, Einrichtungen, Entfernungen, Zurücksetzungen, Sperren)
-- und die Betriebseinstellungen zum Lesen. Liest ohne Sperre. Null ohne gültige Sitzung.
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
    'einstellungen', (select to_jsonb(b) - 'id' from public.betrieb_einstellung b)
  );
end
$$;

-- Protokoll lesen (Abschnitt 1): die jüngsten Einträge mit Kennungen und Zeiten, höchstens
-- p_anzahl (1 bis 500). Null ohne gültige Sitzung.
create or replace function intern.betreiber_protokoll_lesen(p_sitzung_pruefwert text, p_adressen text[], p_anzahl integer)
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
      'zeitpunkt', p.zeitpunkt, 'handlung', p.handlung, 'betreiber_id', p.betreiber_id, 'objekte', p.objekte)
      order by p.zeitpunkt desc)
    from (
      select * from public.betreiber_protokoll p
      order by p.zeitpunkt desc limit least(greatest(coalesce(p_anzahl, 100), 1), 500)
    ) p), '[]'::jsonb);
end
$$;

-- Zurücksetzen (Abschnitt 1, E9 mit P5): leert TOTP-Schlüssel, Einrichtung, Fehlversuche und
-- Sperre und beendet Sitzungen und Links dieser Adresse, mit Protokolleintrag. Für keine Rolle
-- der Anwendung freigegeben. Der Inhaber ruft sie in Test und Produktion im SQL-Editor von
-- Supabase auf, lokal das Skript betreiber:zuruecksetzen. Eine unbekannte Adresse ergibt eine
-- klare Meldung und ändert nichts.
create or replace function intern.betreiber_zuruecksetzen(p_mail text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select b.id into v_id from public.betreiber b
    where b.mail is not null and lower(b.mail) = lower(btrim(p_mail))
    for no key update;
  if not found then
    raise exception 'Zu dieser Adresse gibt es keinen Betreiber.' using errcode = 'HTF05';
  end if;
  update public.betreiber b
    set totp_schluessel = null, eingerichtet_am = null, fehlversuche = 0, gesperrt_am = null
    where b.id = v_id;
  update public.betreiber_sitzung s set beendet_am = greatest(now(), s.erstellt_am), vorlaeufiger_schluessel = null
    where s.betreiber_id = v_id and s.beendet_am is null;
  update public.betreiber_link l set verbraucht_am = greatest(now(), l.erstellt_am)
    where l.betreiber_id = v_id and l.verbraucht_am is null;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (null, 'zurueckgesetzt', array[v_id]);
  return 'Zurückgesetzt. Beim nächsten Login wird der zweite Faktor neu eingerichtet.';
end
$$;

-- Fristen, neuer Teil "betreiber" (Abschnitt 9): Mail entfernter Betreiber nach der Frist
-- leeren (die Zeile bleibt), dann abgelaufene oder beendete Sitzungen und Links löschen. Damit
-- gehen auch die vorläufigen Schlüssel. Reihenfolge der Sperren wie überall: betreiber, Sitzung,
-- Link. Alle übrigen Teile bleiben unverändert.
alter function intern.fristen(text) rename to fristen_schritt3;
revoke all on function intern.fristen_schritt3(text) from public, anon, authenticated, service_role, fristen_zugang;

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
  if p_teil is distinct from 'betreiber' then
    return intern.fristen_schritt3(p_teil);
  end if;
  select b.frist_entfernter_betreiber_tage into v_frist_tage from public.betrieb_einstellung b;
  if found then
    for v_r in
      select b.id from public.betreiber b
      where b.mail is not null and b.entfernt_am + make_interval(days => v_frist_tage) <= now()
      order by b.id
      for no key update
    loop
      update public.betreiber b set mail = null
        where b.id = v_r.id and b.mail is not null and b.entfernt_am + make_interval(days => v_frist_tage) <= now();
      get diagnostics v_geloescht = row_count;
      v_anzahl := v_anzahl + v_geloescht;
    end loop;
  end if;
  delete from public.betreiber_sitzung s where s.laeuft_ab <= now() or s.beendet_am is not null;
  get diagnostics v_geloescht = row_count;
  v_anzahl := v_anzahl + v_geloescht;
  delete from public.betreiber_link l where l.gueltig_bis <= now() or l.verbraucht_am is not null;
  get diagnostics v_geloescht = row_count;
  return v_anzahl + v_geloescht;
end
$$;

revoke all on function intern.betreiber_adressen(text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_fehlversuche_je_vorsitzung() from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_formular_zeiten() from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_abgleichen(text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_login_anfordern(text, text[], text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_link_einloesen(text, text, text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_vorsitzung_schluessel(text, text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_code_entscheiden(boolean, text, text, text, bigint, text, text[])
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_code_pruefen(text, text, text, bigint, text, text[])
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_einrichten(text, text, text, bigint, text, text[])
  from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_sitzung_gueltig(text, text[], boolean) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_abmelden(text) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_startseite(text, text[]) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_protokoll_lesen(text, text[], integer) from public, anon, authenticated, service_role;
revoke all on function intern.betreiber_zuruecksetzen(text) from public, anon, authenticated, service_role;
revoke all on function intern.fristen(text) from public, anon, authenticated, service_role;

grant execute on function intern.betreiber_formular_zeiten() to betreiber_zugang;
grant execute on function intern.betreiber_abgleichen(text[]) to betreiber_zugang, fristen_zugang;
grant execute on function intern.betreiber_login_anfordern(text, text[], text) to betreiber_zugang;
grant execute on function intern.betreiber_link_einloesen(text, text, text[]) to betreiber_zugang;
grant execute on function intern.betreiber_vorsitzung_schluessel(text, text) to betreiber_zugang;
grant execute on function intern.betreiber_code_pruefen(text, text, text, bigint, text, text[]) to betreiber_zugang;
grant execute on function intern.betreiber_einrichten(text, text, text, bigint, text, text[]) to betreiber_zugang;
grant execute on function intern.betreiber_abmelden(text) to betreiber_zugang;
grant execute on function intern.betreiber_startseite(text, text[]) to betreiber_zugang;
grant execute on function intern.betreiber_protokoll_lesen(text, text[], integer) to betreiber_zugang;
grant execute on function intern.fristen(text) to fristen_zugang;
