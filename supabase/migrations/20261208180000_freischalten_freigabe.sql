-- Bauschritt 4a, Pull Request D2a: Freischalten nur mit gültiger Freigabe des Sponsors
-- (docs/plan-bauschritt-4a.md, Abschnitt 5 „Freischalten nur mit gültiger Freigabe“ und
-- Abschnitt 6).
--
-- intern.aktion_freischalten bekommt beide Fassungen und prüft unter der Sperre der Aktion in
-- dieser Reihenfolge: Entwurf, vor dem Ende, Betrag und Obergrenze, mindestens ein Verein, nicht
-- mehr Vereine als die Höchstzahl, gültige Freigabe. Die erste nicht erfüllte bestimmt den
-- Fehlercode. Sie setzt Status und sponsor_freigabe_id im selben UPDATE, widerruft offene
-- Anfragen, übernimmt Zusagen wie bisher und legt Benachrichtigungen an: "uebernommen" je
-- Übernahme, "start" je weiterer gültigen Zusage. Sie gibt nur noch Kennungen zurück, keine
-- Mail-Daten.
--
-- Sperrreihenfolge wie bisher: zusagetext, sponsor, Geld-Zeile, aktion, danach die offenen
-- Anfragen und aktion_je_verein. intern.sponsor_freigeben sperrt sponsor, Geld-Zeile und aktion in derselben
-- Reihenfolge, die Anfrage danach. Kein Zyklus.

drop function intern.aktion_freischalten(uuid);

create function intern.aktion_freischalten(p_aktion uuid, p_fassung_seite integer, p_fassung_material integer)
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
  v_zahl integer;
  v_freigabe uuid;
  v_stand text;
  v_av record;
  v_eine jsonb;
  v_uebernommen jsonb := '[]'::jsonb;
  v_uebernommen_av uuid[] := '{}';
  v_start uuid[] := '{}';
begin
  -- Sperren in der festen Reihenfolge, danach alles unter den Sperren neu lesen.
  lock table public.zusagetext in share mode;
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

  -- Voraussetzungen in der Reihenfolge aus Abschnitt 6.
  if v_aktion.status = 'freigeschaltet' then
    raise exception 'Die Aktion ist schon freigeschaltet.' using errcode = 'HTF02';
  end if;
  if now() >= v_aktion.ende then
    raise exception 'Die Aktion ist beendet.' using errcode = 'HTF16';
  end if;
  if v_geld.aktion_id is null then
    raise exception 'Ohne Betrag und Obergrenze lässt sich die Aktion nicht freischalten.' using errcode = 'HTF03';
  end if;
  v_zahl := intern.vereine_gezaehlt(p_aktion);
  if v_zahl = 0 then
    raise exception 'Ohne Verein lässt sich die Aktion nicht freischalten.' using errcode = 'HTF24';
  end if;
  if v_zahl > v_aktion.hoechstzahl_vereine then
    raise exception 'Die Aktion hat mehr Vereine als die Höchstzahl.' using errcode = 'HTF17';
  end if;
  -- Die jüngste Freigabe genau dieses Stands, einmal unter der Sperre berechnet.
  v_stand := intern.aktion_stand(p_aktion, p_fassung_seite, p_fassung_material) ->> 'pruefwert';
  select f.id into v_freigabe from public.sponsor_freigabe f
    where f.aktion_id = p_aktion and f.stand_pruefwert = v_stand
    order by f.zeitpunkt desc, f.id desc limit 1;
  if v_freigabe is null then
    raise exception 'Ohne gültige Freigabe des Sponsors lässt sich die Aktion nicht freischalten.' using errcode = 'HTF25';
  end if;

  perform set_config('hometurf.freischaltung', 'an', true);
  update public.aktion a set status = 'freigeschaltet', sponsor_freigabe_id = v_freigabe where a.id = p_aktion;
  perform set_config('hometurf.freischaltung', 'aus', true);
  -- Offene Anfragen gelten nicht mehr. Name und Mail gehen sofort.
  update public.sponsor_freigabe_anfrage r
    set widerrufen_am = clock_timestamp(), name = null, mail = null
    where r.aktion_id = p_aktion and r.verbraucht_am is null and r.widerrufen_am is null;

  select zt.* into v_text from public.zusagetext zt
    where zt.kampagnentyp = v_aktion.kampagnentyp order by zt.version desc limit 1;

  -- Übernahme je Verein ohne gültige Zusage, nach id geordnet.
  for v_av in
    select av.id from public.aktion_je_verein av
    where av.aktion_id = p_aktion order by av.id for no key update
  loop
    v_eine := intern.zusage_uebernehmen(v_av.id, v_aktion, v_geld, v_text, v_sponsor_name);
    if v_eine is not null then
      v_uebernommen := v_uebernommen || v_eine;
      v_uebernommen_av := v_uebernommen_av || v_av.id;
    end if;
  end loop;

  -- Benachrichtigungen: übernommene Zusagen mit "uebernommen", alle übrigen gültigen mit
  -- "start". Zurückgezogene Vereine bekommen keine.
  insert into public.benachrichtigung (aktion_je_verein_id, art)
    select u, 'uebernommen' from unnest(v_uebernommen_av) u;
  with start as (
    insert into public.benachrichtigung (aktion_je_verein_id, art)
      select av.id, 'start' from public.aktion_je_verein av
      where av.aktion_id = p_aktion and av.zugesagt_am is not null
        and av.id <> all (v_uebernommen_av)
        and not exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id)
      order by av.id
    returning aktion_je_verein_id
  )
  select coalesce(array_agg(aktion_je_verein_id order by aktion_je_verein_id), '{}') into v_start from start;

  return jsonb_build_object(
    'sponsor_freigabe_id', v_freigabe,
    'uebernommen', v_uebernommen,
    'start', to_jsonb(v_start));
end
$$;

revoke all on function intern.aktion_freischalten(uuid, integer, integer) from public, anon, authenticated, service_role;
