-- Bauschritt 3, Abschnitt B2: Freischaltung mit Übernahme der Zusage, Stand in Zahlen
-- (docs/plan-bauschritt-3.md, Abschnitte 2, 3 und 7).
--
-- Freischalten geht nur noch über intern.aktion_freischalten. Sie ist für keine Rolle der
-- Anwendung freigegeben und nicht SECURITY DEFINER. Bis Schritt 4 ruft das lokale Skript
-- aktion:freischalten sie mit dem Verwaltungszugang auf, Schritt 4 nutzt sie wieder.
--
-- Sperrreihenfolge wie bei intern.zusagen (Migration zusage): Tabelle zusagetext im Modus
-- SHARE, dann sponsor, aktion_geld_je_teilnahme, aktion, je Verein aktion_je_verein und
-- zuletzt dessen ansprechperson.

-- Zählende Teilnahmen einer Fassung, wie der Geldzähler aus Schritt 2 (Regel 10): bestätigt
-- im Zeitraum, spätestens bis Ende plus Nachfrist. Ein Baustein für Geldzähler und Bereich des
-- Vereins, damit beide immer gleich zählen. Filtert nicht nach Verein, das tun die Aufrufer.
create or replace function intern.zaehlende_teilnahmen(p_aktion_je_verein_id uuid)
returns integer
language sql stable
set search_path = ''
as $$
  select count(*)::integer
  from public.aktion_je_verein av
  join public.aktion a on a.id = av.aktion_id
  join public.teilnahme t on t.aktion_je_verein_id = av.id and t.verein_id = av.verein_id
  where av.id = p_aktion_je_verein_id
    and t.bestaetigt_am is not null
    and t.bestaetigt_am >= a.beginn
    and t.bestaetigt_am < a.ende + make_interval(hours => a.nachfrist_stunden)
$$;

-- Geldzähler aus Schritt 2, unverändert im Verhalten, jetzt über den gemeinsamen Baustein.
create or replace function intern.geldzaehler(p_aktion_je_verein_id uuid)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select intern.zaehlende_teilnahmen(av.id)
  from public.aktion_je_verein av
  where av.id = p_aktion_je_verein_id
    and av.verein_id = intern.verein_id()
$$;

-- Quelle einer Übernahme (Plan, Abschnitt 3): die jüngste gültige Zusage desselben Vereins an
-- einer anderen Fassung, deren Aktion freigeschaltet ist, mit demselben Kampagnentyp und der
-- geltenden Version des Zusagetextes. Gültig heißt: zugesagt_am ist gesetzt und gehört zu genau
-- dieser Zusage. Eine zurückgesetzte Zusage und eine Zusage zu einer Aktion im Entwurf kommen
-- nie in Frage. Vorschau ("vorgemerkt") und Freischaltung nutzen beide diese Funktion.
create or replace function intern.uebernahme_quelle(p_aktion_je_verein_id uuid)
returns uuid
language sql stable
set search_path = ''
as $$
  select z.id
  from public.aktion_je_verein ziel
  join public.aktion za on za.id = ziel.aktion_id
  join public.aktion_je_verein av
    on av.verein_id = ziel.verein_id and av.id <> ziel.id and av.zugesagt_am is not null
  join public.aktion a on a.id = av.aktion_id and a.status = 'freigeschaltet' and a.kampagnentyp = za.kampagnentyp
  join public.zusage z on z.aktion_je_verein_id = av.id and z.zeitpunkt = av.zugesagt_am
  where ziel.id = p_aktion_je_verein_id
    and z.zusagetext_id = (
      select zt.id from public.zusagetext zt
      where zt.kampagnentyp = za.kampagnentyp order by zt.version desc limit 1
    )
  order by z.zeitpunkt desc, z.id desc
  limit 1
$$;

-- Den Status "freigeschaltet" gibt es nur über intern.aktion_freischalten, auch beim Anlegen
-- (Plan, Abschnitt 3). Die Funktion setzt hometurf.freischaltung zu Beginn und am Ende wieder
-- zurück. Bricht sie ab, nimmt Postgres die Einstellung mit der (Teil-)Transaktion zurück. Sie
-- gilt also nur während des Aufrufs, nicht für den Rest der Transaktion (Test). Die SET-Klausel
-- einer Funktion, wie im Plan vorgesehen, darf die Migrationsrolle für eine eigene Einstellung
-- nicht setzen, auf Supabase so wenig wie lokal. Gegen die Eigentümerin der Tabellen, die die
-- Einstellung selbst setzen könnte, schützt nur die Prüfung der Migrationen.
create or replace function intern.pruefe_freischaltweg() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'freigeschaltet'
     and (tg_op = 'INSERT' or old.status is distinct from 'freigeschaltet')
     and current_setting('hometurf.freischaltung', true) is distinct from 'an' then
    raise exception 'Eine Aktion wird nur über intern.aktion_freischalten freigeschaltet.'
      using errcode = 'restrict_violation';
  end if;
  return new;
end
$$;

-- Trigger laufen nach Namen geordnet. Der Name sorgt dafür, dass diese Prüfung vor
-- aktion_freischaltung_pruefen (Schritt 2) und aktion_gesperrt läuft.
create trigger aktion_freigabeweg_pruefen
  before insert or update on public.aktion
  for each row execute function intern.pruefe_freischaltweg();

-- Freischalten mit Übernahme (Plan, Abschnitt 3). Ergebnis: die übernommenen Zusagen mit den
-- Kennungen, die das Skript für die Mail an die Ansprechperson braucht (P5).
-- Fehler mit eigenen Codes, ohne Werte in der Meldung:
--   HTF01 Aktion unbekannt, HTF02 schon freigeschaltet, HTF03 ohne Betrag und Obergrenze,
--   HTF04 Sponsor der Aktion hat gerade gewechselt (neu versuchen).
create or replace function intern.aktion_freischalten(p_aktion uuid)
returns jsonb
language plpgsql volatile
set search_path = ''
as $$
declare
  v_sponsor uuid;
  v_sponsor_name text;
  v_geld public.aktion_geld_je_teilnahme%rowtype;
  v_aktion public.aktion%rowtype;
  v_text public.zusagetext%rowtype;
  v_av record;
  v_quelle uuid;
  v_person uuid;
  v_versuch integer;
  v_zusage uuid;
  v_uebernommen jsonb := '[]'::jsonb;
begin
  -- Sperren in der festen Reihenfolge, danach alles unter den Sperren neu lesen.
  lock table public.zusagetext in share mode;
  perform set_config('hometurf.freischaltung', 'an', true);
  select a.sponsor_id into v_sponsor from public.aktion a where a.id = p_aktion;
  if not found then
    raise exception 'Eine Aktion mit dieser Kennung gibt es nicht.' using errcode = 'HTF01';
  end if;
  select s.name into v_sponsor_name from public.sponsor s where s.id = v_sponsor for share;
  select g.* into v_geld from public.aktion_geld_je_teilnahme g where g.aktion_id = p_aktion for share;
  select a.* into v_aktion from public.aktion a where a.id = p_aktion for no key update;
  if v_aktion.sponsor_id is distinct from v_sponsor then
    raise exception 'Der Sponsor der Aktion hat sich gerade geändert. Bitte neu versuchen.' using errcode = 'HTF04';
  end if;
  if v_aktion.status = 'freigeschaltet' then
    raise exception 'Die Aktion ist schon freigeschaltet.' using errcode = 'HTF02';
  end if;
  if v_geld.aktion_id is null then
    raise exception 'Ohne Betrag und Obergrenze lässt sich die Aktion nicht freischalten.' using errcode = 'HTF03';
  end if;

  update public.aktion a set status = 'freigeschaltet' where a.id = p_aktion;
  perform set_config('hometurf.freischaltung', 'aus', true);

  select zt.* into v_text from public.zusagetext zt
    where zt.kampagnentyp = v_aktion.kampagnentyp order by zt.version desc limit 1;

  -- Übernahme je Verein ohne gültige Zusage, nach id geordnet.
  for v_av in
    select av.id, av.verein_id, av.zugesagt_am from public.aktion_je_verein av
    where av.aktion_id = p_aktion order by av.id for no key update
  loop
    -- Nach dem Ende ist keine Zusage mehr möglich, also auch keine Übernahme (wie intern.zusagen).
    continue when v_av.zugesagt_am is not null or v_text.id is null or now() >= v_aktion.ende;
    v_quelle := intern.uebernahme_quelle(v_av.id);
    continue when v_quelle is null;
    -- Die zur Freischaltung aktive Ansprechperson, als Letztes gesperrt und unter der Sperre
    -- geprüft. Wurde sie gerade ersetzt, sieht erst ein neuer Lesevorgang die Nachfolgerin.
    v_person := null;
    for v_versuch in 1..2 loop
      select p.id into v_person from public.ansprechperson p
        where p.verein_id = v_av.verein_id and p.ersetzt_am is null
        for share;
      exit when found;
    end loop;
    -- Ohne aktive Person entfällt die Übernahme (Plan, Abschnitt 3).
    continue when v_person is null;

    insert into public.zusage (
      aktion_je_verein_id, aktion_id, verein_id, zusagetext_id, ansprechperson_id, art, quelle_zusage_id,
      pruefwert, sponsor_name, beginn, ende, nachfrist_stunden
    ) values (
      v_av.id, p_aktion, v_av.verein_id, v_text.id, v_person, 'uebernommen', v_quelle,
      intern.zusage_pruefwert(v_text.version, v_text.pruefsumme, v_geld.betrag_cent, v_geld.obergrenze_cent,
                              v_aktion.beginn, v_aktion.ende, v_aktion.nachfrist_stunden, v_sponsor_name),
      v_sponsor_name, v_aktion.beginn, v_aktion.ende, v_aktion.nachfrist_stunden
    ) returning id into v_zusage;
    insert into public.zusage_geld_je_teilnahme (zusage_id, betrag_cent, obergrenze_cent)
      values (v_zusage, v_geld.betrag_cent, v_geld.obergrenze_cent);
    update public.aktion_je_verein av set zugesagt_am = now() where av.id = v_av.id;
    v_uebernommen := v_uebernommen || jsonb_build_object(
      'aktion_je_verein_id', v_av.id, 'zusage_id', v_zusage, 'ansprechperson_id', v_person);
  end loop;

  return jsonb_build_object('uebernommen', v_uebernommen);
end
$$;

-- Aktionen des eigenen Vereins (Bereich /verein), ergänzt um den Stand in Zahlen und die
-- vorgemerkte Übernahme. Keine Namen, keine Adressen, keine Listen (Regel 7): ein Test prüft
-- die Felder gegen eine Liste erlaubter Felder.
create or replace function intern.verein_aktionen(p_sitzung_pruefwert text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'aktion_je_verein_id', x.av_id,
    'kennung', x.kennung,
    'titel', x.titel,
    'sponsor', x.sponsor,
    'status', x.status,
    'beginn', x.beginn,
    'ende', x.ende,
    'nachfrist_stunden', x.nachfrist_stunden,
    'betrag_cent', x.betrag_cent,
    'obergrenze_cent', x.obergrenze_cent,
    'jetzt', now(),
    'zugesagt_am', x.zugesagt_am,
    'fruehere_zusage', x.fruehere_zusage,
    'vorgemerkt', x.vorgemerkt,
    'teilnahmen', x.teilnahmen,
    'zusagetext', case when x.offen then
      jsonb_build_object('version', x.t_version, 'text', x.t_text, 'pruefsumme', x.t_pruefsumme)
    end,
    'pruefwert', case when x.offen then
      intern.zusage_pruefwert(x.t_version, x.t_pruefsumme, x.betrag_cent, x.obergrenze_cent,
                              x.beginn, x.ende, x.nachfrist_stunden, x.sponsor)
    end
  ) order by x.beginn, x.av_id), '[]'::jsonb)
  from (
    select av.id as av_id, av.kennung, a.titel, s.name as sponsor, a.status, a.beginn, a.ende,
           a.nachfrist_stunden, g.betrag_cent, g.obergrenze_cent, av.zugesagt_am,
           exists (select 1 from public.zusage z where z.aktion_je_verein_id = av.id) as fruehere_zusage,
           v.vorgemerkt,
           intern.zaehlende_teilnahmen(av.id) as teilnahmen,
           t.version as t_version, t.text as t_text, t.pruefsumme as t_pruefsumme,
           (av.zugesagt_am is null and not v.vorgemerkt and g.aktion_id is not null and t.id is not null) as offen
    from intern.verein_sitzung_gueltig(p_sitzung_pruefwert) sg
    join public.aktion_je_verein av on av.verein_id = sg.verein_id
    join public.aktion a on a.id = av.aktion_id
    join public.sponsor s on s.id = a.sponsor_id
    left join public.aktion_geld_je_teilnahme g on g.aktion_id = a.id
    left join lateral (
      select zt.id, zt.version, zt.text, zt.pruefsumme from public.zusagetext zt
      where zt.kampagnentyp = a.kampagnentyp order by zt.version desc limit 1
    ) t on true
    cross join lateral (
      select (av.zugesagt_am is null and a.status = 'entwurf'
              and intern.uebernahme_quelle(av.id) is not null) as vorgemerkt
    ) v
  ) x
$$;

revoke all on function intern.zaehlende_teilnahmen(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.geldzaehler(uuid) from public, anon, authenticated, service_role;
grant execute on function intern.geldzaehler(uuid) to fan_vorgang;
revoke all on function intern.uebernahme_quelle(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.pruefe_freischaltweg() from public, anon, authenticated, service_role;
revoke all on function intern.aktion_freischalten(uuid) from public, anon, authenticated, service_role;
revoke all on function intern.verein_aktionen(text) from public, anon, authenticated, service_role;
grant execute on function intern.verein_aktionen(text) to verein_zugang;
