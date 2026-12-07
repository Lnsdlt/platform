-- Bauschritt 5, Pull Request 5-A (docs/plan-bauschritt-5.md, Spur C):
-- 1. Erste Einwilligungstexte für Fans zu Datenschutz und Werbung. Bisher gab es sie nur als
--    Testdaten, eine neue Datenbank konnte also keine Aktion anlegen. Sie sind als ENTWURF
--    gekennzeichnet. Die geprüften Wortlaute kommen als neue Versionen (Regel 6).
-- 2. Sperre gegen Entwürfe: intern.betreiber_aktion_freischalten bekommt p_ohne_entwurf. Ist er
--    gesetzt (die Anwendung setzt ihn in Produktion), scheitert das Freischalten mit HTF44, solange
--    ein Text der Aktion "ENTWURF" enthält. Die Mailtexte im Code prüft die Anwendung selbst.

-- ---- 1. Texte ----

insert into public.einwilligungstext (art, version, text)
select 'datenschutz', coalesce(max(t.version), 0) + 1,
'ENTWURF, nicht rechtsgeprüft.

Datenschutzhinweis zur Aktion

Hometurf betreibt diese Aktion für die teilnehmenden Vereine und speichert dazu deinen Vornamen, Nachnamen und deine E-Mail-Adresse, den Verein, für den du mitmachst, die Zeitpunkte von Anmeldung und Bestätigung und die Einwilligungen, die du gibst.

Zweck: deine Teilnahme bestätigen und zählen, damit dein Verein den Betrag je Teilnahme erhält, und doppelte Teilnahmen erkennen. Dafür speichert Hometurf je Aktion einen Prüfwert deiner Adresse.

Der Sponsor und die Vereine bekommen nur Zahlen, keine Namen und keine Adressen.

Die Daten liegen bei Dienstleistern mit Rechenzentrum in der EU, mit denen Hometurf einen Vertrag zur Auftragsverarbeitung hat.

Eine Anmeldung, die du nicht bestätigst, wird nach kurzer Frist gelöscht. Ohne Einwilligung in Werbung werden Name und Adresse nach dem Ende der Aktion und einer Frist gelöscht, mit Einwilligung erst, wenn du sie widerrufst oder deine Daten löschst.

Über den Link in der Bestätigungsmail kannst du deine Daten jederzeit löschen. Name und Adresse sind dann sofort weg. Der Prüfwert deiner Adresse und die Teilnahme ohne Namen bleiben bis zum Ende einer Prüffrist nach der Aktion, damit die Zählung prüfbar bleibt.

Auskunft über deine Daten bekommst du über die Seite „Auskunft“ dieser Website per Mail. Du kannst dich bei einer Aufsichtsbehörde für Datenschutz beschweren.'
from public.einwilligungstext t where t.art = 'datenschutz';

insert into public.einwilligungstext (art, version, text)
select 'werbung', coalesce(max(t.version), 0) + 1,
'ENTWURF, nicht rechtsgeprüft.

Ich bin einverstanden, dass mein Verein mir über Hometurf per E-Mail Neuigkeiten zum Verein und zu Aktionen seiner Sponsoren schickt. Meine Adresse bekommt kein Sponsor. Ich kann die Einwilligung jederzeit über den Link in jeder Mail widerrufen.'
from public.einwilligungstext t where t.art = 'werbung';

-- ---- 2. Sperre gegen Entwürfe ----

-- Welche Texte einer Aktion noch als Entwurf gekennzeichnet sind: ihre Einwilligungstexte (der
-- zur Verlosung gibt es nur mit Verlosung), der geltende Zusagetext ihres Kampagnentyps (nur mit ihm kann
-- freigeschaltet werden) und die geltenden Datenschutzhinweise für Verein und Sponsor. Ergebnis:
-- nur Namen der Texte, leer ohne Entwurf. Ohne SECURITY DEFINER: nur die Hülle ruft sie auf.
create function intern.entwurfstexte(p_aktion uuid)
returns text[]
language sql stable
set search_path = ''
as $$
  select coalesce(array_agg(name order by name), '{}')
  from (
    select 'einwilligung_' || t.art as name
    from public.aktion a
    join public.einwilligungstext t
      on t.id in (a.text_datenschutz_id, a.text_werbung_id, a.text_verlosung_id)
    where a.id = p_aktion and position('ENTWURF' in t.text) > 0
    union all
    select 'zusagetext'
    from public.aktion a
    join lateral (
      select z.text from public.zusagetext z
      where z.kampagnentyp = a.kampagnentyp order by z.version desc limit 1
    ) z on true
    where a.id = p_aktion and position('ENTWURF' in z.text) > 0
    union all
    select 'datenschutzhinweis_verein'
    from (select h.text from public.datenschutzhinweis_verein h order by h.version desc limit 1) h
    where position('ENTWURF' in h.text) > 0
    union all
    select 'datenschutzhinweis_sponsor'
    from (select h.text from public.datenschutzhinweis_sponsor h order by h.version desc limit 1) h
    where position('ENTWURF' in h.text) > 0
  ) e
$$;

revoke all on function intern.entwurfstexte(uuid) from public, anon, authenticated, service_role;

drop function intern.betreiber_aktion_freischalten(text, text[], uuid, integer, integer);

create function intern.betreiber_aktion_freischalten(
  p_sitzung_pruefwert text, p_adressen text[], p_aktion uuid, p_fassung_seite integer, p_fassung_material integer,
  p_ohne_entwurf boolean default true
)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_betreiber uuid := intern.betreiber_handelnder(p_sitzung_pruefwert, p_adressen);
  v_entwurf text[];
  v_e jsonb;
begin
  if v_betreiber is null then
    return null;
  end if;
  v_e := intern.aktion_freischalten(p_aktion, p_fassung_seite, p_fassung_material);
  -- Erst nach der Freischaltung unter der Sperre der Aktion geprüft: Die Texte können sich dann
  -- nicht mehr ändern. Ein Fehler rollt die ganze Freischaltung zurück. Null gilt wie true.
  if coalesce(p_ohne_entwurf, true) then
    v_entwurf := intern.entwurfstexte(p_aktion);
    if cardinality(v_entwurf) > 0 then
      raise exception 'Texte im Entwurf: %', array_to_string(v_entwurf, ', ') using errcode = 'HTF44';
    end if;
  end if;
  insert into public.betreiber_protokoll (betreiber_id, handlung, objekte)
    values (v_betreiber, 'aktion_freigeschaltet', array[p_aktion, (v_e ->> 'sponsor_freigabe_id')::uuid]);
  return jsonb_build_object(
    'uebernommen', jsonb_array_length(v_e -> 'uebernommen'),
    'start', jsonb_array_length(v_e -> 'start'));
end
$$;

revoke all on function intern.betreiber_aktion_freischalten(text, text[], uuid, integer, integer, boolean)
  from public, anon, authenticated, service_role;
grant execute on function intern.betreiber_aktion_freischalten(text, text[], uuid, integer, integer, boolean)
  to betreiber_zugang;
