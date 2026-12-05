-- Abschnitt D: Geldzähler. Siehe docs/plan-bauschritt-2.md, Abschnitte 2 und 4.5.
-- Die Anwendung liest den Zähler nur über diese Funktion. Sie gibt nur eine Zahl zurück, nie
-- einzelne Teilnahmen, und nur für eine Aktionsseite des Vereins im laufenden Vorgang.
-- Gezählt wird immer aus den Teilnahmen (Regel 10): bestätigt, mit Bestätigung ab dem Beginn
-- und vor dem Ende der Nachfrist. Fremder Verein oder kein Verein: null.

create or replace function intern.geldzaehler(p_aktion_je_verein_id uuid)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select (
    select count(*)::integer
    from public.teilnahme t
    where t.aktion_je_verein_id = av.id
      and t.verein_id = av.verein_id
      and t.bestaetigt_am is not null
      and t.bestaetigt_am >= a.beginn
      and t.bestaetigt_am < a.ende + make_interval(hours => a.nachfrist_stunden)
  )
  from public.aktion_je_verein av
  join public.aktion a on a.id = av.aktion_id
  where av.id = p_aktion_je_verein_id
    and av.verein_id = intern.verein_id()
$$;

revoke all on function intern.geldzaehler(uuid) from public, anon, authenticated, service_role;
grant execute on function intern.geldzaehler(uuid) to fan_vorgang;
