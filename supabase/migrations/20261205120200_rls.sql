-- Row Level Security für alle Tabellen (Regel 4).
--
-- Jede Tabelle: RLS an und erzwungen, keine Rechte für anon, authenticated, service_role
-- und public. Die Anwendung arbeitet nur in der Rolle fan_vorgang und nur im Verein,
-- den der Server je Transaktion setzt (intern.verein_id()).
--
-- Was über Vereine hinweg geht (Prüfwert der Adresse, Ratenbegrenzung, Löschen über alle
-- Vereine, Auskunft, Auflösen von Kennung und Token), läuft nur über benannte
-- SECURITY-DEFINER-Funktionen. Diese kommen mit den Abschnitten C bis E.

do $$
declare
  tabelle text;
begin
  foreach tabelle in array array[
    'sponsor', 'verein', 'einwilligungstext', 'aktion', 'aktion_geld_je_teilnahme',
    'aktion_je_verein', 'fan', 'teilnahme', 'adress_pruefwert', 'einwilligung_ereignis',
    'link_token', 'anfrage_zaehler', 'betrieb_einstellung'
  ] loop
    execute format('alter table public.%I enable row level security', tabelle);
    execute format('alter table public.%I force row level security', tabelle);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', tabelle);
  end loop;
end
$$;

-- Lesen: was die Aktionsseite des eigenen Vereins zeigt.

grant select on public.verein to fan_vorgang;
create policy verein_eigener on public.verein
  for select to fan_vorgang
  using (id = intern.verein_id());

grant select on public.aktion_je_verein to fan_vorgang;
create policy aktion_je_verein_eigene on public.aktion_je_verein
  for select to fan_vorgang
  using (verein_id = intern.verein_id());

grant select on public.aktion to fan_vorgang;
create policy aktion_des_vereins on public.aktion
  for select to fan_vorgang
  using (exists (
    select 1 from public.aktion_je_verein av
    where av.aktion_id = aktion.id and av.verein_id = intern.verein_id()
  ));

grant select on public.aktion_geld_je_teilnahme to fan_vorgang;
create policy geld_je_teilnahme_des_vereins on public.aktion_geld_je_teilnahme
  for select to fan_vorgang
  using (exists (
    select 1 from public.aktion_je_verein av
    where av.aktion_id = aktion_geld_je_teilnahme.aktion_id and av.verein_id = intern.verein_id()
  ));

grant select on public.sponsor to fan_vorgang;
create policy sponsor_des_vereins on public.sponsor
  for select to fan_vorgang
  using (exists (
    select 1 from public.aktion a
    join public.aktion_je_verein av on av.aktion_id = a.id
    where a.sponsor_id = sponsor.id and av.verein_id = intern.verein_id()
  ));

-- Einwilligungstexte sind öffentlich, aber nur der Anwendung lesbar. Nur in einem Vorgang.
grant select on public.einwilligungstext to fan_vorgang;
create policy einwilligungstext_im_vorgang on public.einwilligungstext
  for select to fan_vorgang
  using (intern.verein_id() is not null);

-- Schreiben: Anmeldung im eigenen Verein. Ändern und Löschen gibt es für fan_vorgang nicht.
-- Bestätigen, Abmelden und Löschen laufen über Funktionen, die mit C bis E kommen.
-- Angelegt werden dürfen nur die Spalten einer neuen Anmeldung. Zeitpunkte, Bestätigung
-- und Verbrauch setzt die Datenbank oder später eine geprüfte Funktion, nie der Vorgang.

grant select on public.fan to fan_vorgang;
grant insert (verein_id, vorname, nachname, email, email_normalisiert) on public.fan to fan_vorgang;
create policy fan_lesen on public.fan
  for select to fan_vorgang
  using (verein_id = intern.verein_id());
create policy fan_anlegen on public.fan
  for insert to fan_vorgang
  with check (verein_id = intern.verein_id());

-- Eine Teilnahme entsteht nur mit Fan, unbestätigt und nur an einer freigeschalteten,
-- vom Verein zugesagten Aktion in ihrem Zeitraum.
grant select on public.teilnahme to fan_vorgang;
grant insert (
  aktion_je_verein_id, aktion_id, verein_id, fan_id,
  vorname_vorlaeufig, nachname_vorlaeufig, pruef_domain, pruef_wegwerf, pruef_ip_wert
) on public.teilnahme to fan_vorgang;
create policy teilnahme_lesen on public.teilnahme
  for select to fan_vorgang
  using (verein_id = intern.verein_id());
create policy teilnahme_anlegen on public.teilnahme
  for insert to fan_vorgang
  with check (
    verein_id = intern.verein_id()
    and fan_id is not null
    and exists (
      select 1 from public.aktion_je_verein av
      join public.aktion a on a.id = av.aktion_id
      where av.id = teilnahme.aktion_je_verein_id
        and av.zugesagt_am is not null
        and a.status = 'freigeschaltet'
        and now() >= a.beginn and now() < a.ende
    )
  );

grant select on public.link_token to fan_vorgang;
grant insert (pruefwert, zweck, verein_id, teilnahme_id, fan_id, ablauf)
  on public.link_token to fan_vorgang;
create policy link_token_lesen on public.link_token
  for select to fan_vorgang
  using (verein_id = intern.verein_id());
-- Bestätigungslinks nur für eine noch unbestätigte Teilnahme.
create policy link_token_anlegen on public.link_token
  for insert to fan_vorgang
  with check (
    verein_id = intern.verein_id()
    and (
      zweck <> 'bestaetigen'
      or exists (
        select 1 from public.teilnahme t
        where t.id = link_token.teilnahme_id and t.bestaetigt_am is null
      )
    )
  );

-- Einwilligungen: nur anfügen und lesen, nie ändern oder löschen. Der Vorgang darf nur
-- eine erteilte Einwilligung anfügen, mit dem Zeitpunkt der Datenbank. Bestätigt und
-- widerrufen kommen über geprüfte Funktionen (Abschnitte C bis E).
grant select on public.einwilligung_ereignis to fan_vorgang;
-- adress_pruefwert setzt nur das Löschen (Abschnitt E), sonst sähe ein erfundener
-- Nachweis aus wie der eines gelöschten Fans [P6].
grant insert (
  verein_id, fan_id, teilnahme_id, einwilligungstext_id, art, alter_bestaetigt
) on public.einwilligung_ereignis to fan_vorgang;
create policy einwilligung_ereignis_lesen on public.einwilligung_ereignis
  for select to fan_vorgang
  using (verein_id = intern.verein_id());
create policy einwilligung_ereignis_anfuegen on public.einwilligung_ereignis
  for insert to fan_vorgang
  with check (
    verein_id = intern.verein_id()
    and art = 'erteilt'
    and fan_id is not null
    and teilnahme_id is not null
    -- Nur bei der Anmeldung, also an einer noch unbestätigten Teilnahme. Eine neue
    -- Einwilligung braucht eine neue Anmeldung mit Bestätigung.
    and exists (
      select 1 from public.teilnahme t
      where t.id = einwilligung_ereignis.teilnahme_id and t.bestaetigt_am is null
    )
  );

-- adress_pruefwert, anfrage_zaehler und betrieb_einstellung: keine Rechte und keine Regel
-- für fan_vorgang. Zugriff nur über SECURITY-DEFINER-Funktionen (Abschnitte C bis E).
