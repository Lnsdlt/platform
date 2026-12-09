-- Daten für die Startseite „Offen“ des Betreiberbereichs (Entwurf BV5, docs/plan-designsystem.md, PR 6).
--
-- 1. Offene Benachrichtigungen tragen die Kennung des Vereins, damit die Zeile „Wartet auf eine
--    aktive Ansprechperson“ direkt zum Verein führt („Zum Verein“). Sonst unverändert.
-- 2. Entwürfe mit dem Zustand ihrer Freigabe durch den Sponsor, für „Nächster Schritt“ in der
--    Liste der Aktionen auf der Startseite. Keine Personendaten: kein Name, keine Mail.
--    Reihenfolge der Zustände: Eine Freigabe zum aktuellen Stand geht vor, dann eine offene
--    Anfrage, dann eine Freigabe zu einem älteren Stand, sonst keine.

create or replace function intern.betreiber_benachrichtigungen(p_sitzung_pruefwert text, p_adressen text[])
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen) is null then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id,
      'art', b.art,
      'verein_id', av.verein_id,
      'verein', v.name,
      'aktion_id', a.id,
      'aktion', a.titel,
      'faellig_seit', b.faellig_seit,
      'wartet_auf_person', not exists (
        select 1 from public.ansprechperson p where p.verein_id = av.verein_id and p.ersetzt_am is null)
    ) order by b.faellig_seit, b.id)
    from public.benachrichtigung b
    join public.aktion_je_verein av on av.id = b.aktion_je_verein_id
    join public.aktion a on a.id = av.aktion_id
    join public.verein v on v.id = av.verein_id
    where b.zustand = 'offen'
      and intern.benachrichtigung_passt(
        b.art, av.zugesagt_am,
        exists (select 1 from public.zusage_rueckzug r where r.aktion_je_verein_id = av.id), a.ende)
  ), '[]'::jsonb);
end
$$;

-- Entwürfe mit Freigabe-Zustand: 'freigegeben' (Freigabe zum aktuellen Stand), 'angefragt'
-- (offene Anfrage), 'veraltet' (nur Freigaben zu einem älteren Stand), 'keine'. Ohne Betrag und
-- Obergrenze gibt es keinen Stand (HTF03), dann passt keine Freigabe. Oder null ohne gültige Sitzung.
create or replace function intern.betreiber_entwuerfe(
  p_sitzung_pruefwert text, p_adressen text[], p_fassung_seite integer, p_fassung_material integer
)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_ergebnis jsonb := '[]'::jsonb;
  v_aktion record;
  v_stand text;
  v_freigabe text;
begin
  if intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen) is null then
    return null;
  end if;
  for v_aktion in
    select a.id, a.titel, a.beginn, a.ende from public.aktion a where a.status = 'entwurf' order by a.beginn, a.id
  loop
    begin
      v_stand := intern.aktion_stand(v_aktion.id, p_fassung_seite, p_fassung_material) ->> 'pruefwert';
    exception when sqlstate 'HTF03' then
      v_stand := null;
    end;
    v_freigabe := case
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

revoke all on function intern.betreiber_entwuerfe(text, text[], integer, integer) from public, anon, authenticated, service_role;
grant execute on function intern.betreiber_entwuerfe(text, text[], integer, integer) to betreiber_zugang;
