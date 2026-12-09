-- Pilot, Pull Request 2: kurzer Entwurf (docs/plan-pilot.md, Entscheidung 1).
--
-- Eine Aktion lässt sich im Entwurf schon mit Sponsor, Titel, Kampagnentyp, Betrag, Obergrenze,
-- Beginn und Ende speichern. Die Regeln (Region, Höchstzahl, Fristen, Einwilligung, Altersabfrage,
-- Verlosung, Texte) dürfen im Entwurf leer sein. Kein Standardwert: leer heißt null.
--
-- Vollständig müssen sie sein, bevor etwas von ihnen abhängt:
-- - Freischalten: CHECK auf aktion (status = 'entwurf' oder alle Regeln gesetzt).
-- - Vereine hinzufügen (und damit Einladen und Übernahme einer Zusage, die die Nachfrist enthält)
--   und Freigabe anfragen: Trigger vor dem Einfügen, Fehler HTF45.
-- - Hängt schon ein Verein oder eine Freigabe-Anfrage an der Aktion, lässt sich keine Regel mehr
--   leeren: Trigger vor dem Ändern der Aktion, Fehler HTF46.
--
-- Die bestehenden CHECK-Bedingungen bleiben. Mit null ergeben sie „unbekannt“ und lassen den
-- Entwurf durch; sobald beide Seiten gesetzt sind, prüfen sie wie bisher.
--
-- Sperren: Die Trigger auf aktion_je_verein und sponsor_freigabe_anfrage lesen die Aktion mit
-- FOR SHARE. Ein gleichzeitiges Speichern hält FOR NO KEY UPDATE; der Trigger wartet und liest
-- danach den gespeicherten Stand. Umgekehrt wartet das Speichern auf das Einfügen und sieht danach
-- den neuen Verein. Die Funktionen, die einfügen, sperren die Aktion schon vorher; die Reihenfolge
-- aus Plan 4a, Abschnitt 4 bleibt.

alter table public.aktion
  alter column region drop not null,
  alter column hoechstzahl_vereine drop not null,
  alter column frist_freigabe_name_tage drop not null,
  alter column nachfrist_stunden drop not null,
  alter column frist_unbestaetigt_tage drop not null,
  alter column pruef_frist_tage drop not null,
  alter column loeschfrist_ohne_werbung_tage drop not null,
  alter column werbe_einwilligung drop not null,
  alter column altersabfrage drop not null,
  alter column verlosung drop not null,
  alter column verlosung_an_werbung_gekoppelt drop not null,
  alter column text_datenschutz_id drop not null,
  alter column text_werbung_id drop not null;

-- Ob alle Regeln gesetzt sind. Mindestalter, Verlosungstext und die Werte der Verlosung prüfen die
-- bestehenden CHECK-Bedingungen, sobald Altersabfrage und Verlosung gesetzt sind.
create function intern.regeln_vollstaendig(a public.aktion) returns boolean
language sql immutable
set search_path = ''
as $$
  select a.region is not null and a.hoechstzahl_vereine is not null
    and a.frist_freigabe_name_tage is not null and a.nachfrist_stunden is not null
    and a.frist_unbestaetigt_tage is not null and a.pruef_frist_tage is not null
    and a.loeschfrist_ohne_werbung_tage is not null and a.werbe_einwilligung is not null
    and a.altersabfrage is not null and a.verlosung is not null
    and a.verlosung_an_werbung_gekoppelt is not null and a.text_datenschutz_id is not null
    and a.text_werbung_id is not null
$$;

-- Dieselbe Bedingung wie intern.regeln_vollstaendig, hier ausgeschrieben: Eine CHECK-Bedingung
-- soll keine Funktion brauchen, deren Recht nur der Eigentümer hat.
alter table public.aktion add constraint aktion_frei_nur_vollstaendig
  check (status = 'entwurf' or (
    region is not null and hoechstzahl_vereine is not null
    and frist_freigabe_name_tage is not null and nachfrist_stunden is not null
    and frist_unbestaetigt_tage is not null and pruef_frist_tage is not null
    and loeschfrist_ohne_werbung_tage is not null and werbe_einwilligung is not null
    and altersabfrage is not null and verlosung is not null
    and verlosung_an_werbung_gekoppelt is not null and text_datenschutz_id is not null
    and text_werbung_id is not null));

create function intern.abhaengige_pruefen() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_aktion public.aktion;
begin
  select a.* into v_aktion from public.aktion a where a.id = new.aktion_id for share;
  if found and not intern.regeln_vollstaendig(v_aktion) then
    raise exception 'Die Aktion braucht zuerst alle Regeln.' using errcode = 'HTF45';
  end if;
  return new;
end
$$;

create trigger aktion_je_verein_regeln_pruefen
  before insert on public.aktion_je_verein
  for each row execute function intern.abhaengige_pruefen();

create trigger sponsor_freigabe_anfrage_regeln_pruefen
  before insert on public.sponsor_freigabe_anfrage
  for each row execute function intern.abhaengige_pruefen();

create function intern.regeln_nicht_leeren() returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if intern.regeln_vollstaendig(new) then
    return new;
  end if;
  if exists (select 1 from public.aktion_je_verein v where v.aktion_id = new.id)
    or exists (select 1 from public.sponsor_freigabe_anfrage f where f.aktion_id = new.id) then
    raise exception 'Vereine oder eine Freigabe hängen an der Aktion. Ihre Regeln lassen sich nicht mehr leeren.'
      using errcode = 'HTF46';
  end if;
  return new;
end
$$;

create trigger aktion_regeln_nicht_leeren
  before update on public.aktion
  for each row execute function intern.regeln_nicht_leeren();

revoke all on function intern.regeln_vollstaendig(public.aktion) from public, anon, authenticated, service_role;
revoke all on function intern.abhaengige_pruefen() from public, anon, authenticated, service_role;
revoke all on function intern.regeln_nicht_leeren() from public, anon, authenticated, service_role;

-- Startseite und Aktionsliste: Ein unvollständiger Entwurf hat den nächsten Schritt „Regeln
-- ergänzen“ (Freigabe-Zustand 'regeln'); sonst wie 20261214090000_betrieb_offen.sql.
create or replace function intern.betreiber_entwuerfe(
  p_sitzung_pruefwert text, p_adressen text[], p_fassung_seite integer, p_fassung_material integer
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_ergebnis jsonb := '[]'::jsonb;
  v_aktion public.aktion;
  v_stand text;
  v_freigabe text;
begin
  if intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen) is null then
    return null;
  end if;
  for v_aktion in
    select a.* from public.aktion a where a.status = 'entwurf' order by a.beginn, a.id
  loop
    begin
      v_stand := intern.aktion_stand(v_aktion.id, p_fassung_seite, p_fassung_material) ->> 'pruefwert';
    exception when sqlstate 'HTF03' then
      v_stand := null;
    end;
    v_freigabe := case
      when not intern.regeln_vollstaendig(v_aktion) then 'regeln'
      when exists (
        select 1 from public.sponsor_freigabe f where f.aktion_id = v_aktion.id and f.stand_pruefwert = v_stand)
        then 'freigegeben'
      when exists (
        select 1 from public.sponsor_freigabe_anfrage r
        where r.aktion_id = v_aktion.id and r.verbraucht_am is null and r.widerrufen_am is null and r.gueltig_bis > now())
        then 'angefragt'
      when exists (select 1 from public.sponsor_freigabe f where f.aktion_id = v_aktion.id)
        then 'veraltet'
      else 'keine' end;
    v_ergebnis := v_ergebnis || jsonb_build_object(
      'id', v_aktion.id, 'titel', v_aktion.titel, 'beginn', v_aktion.beginn, 'ende', v_aktion.ende,
      'freigabe', v_freigabe);
  end loop;
  return v_ergebnis;
end
$$;
