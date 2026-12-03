-- Pointage Benbow — à coller dans Supabase > SQL Editor > Run (une seule fois).

create table if not exists employees (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null default '#64748B',
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists shifts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete restrict,
  start_at timestamptz not null,
  end_at timestamptz,
  pause_minutes integer not null default 0 check (pause_minutes >= 0),
  pause_started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint end_after_start check (end_at is null or end_at > start_at)
);

create index if not exists shifts_start_at_idx on shifts (start_at);
-- Un seul service en cours par employé (évite les doublons en cas de double appui).
create unique index if not exists shifts_one_open_per_employee on shifts (employee_id) where end_at is null;

create table if not exists history (
  id uuid primary key default gen_random_uuid(),
  actor_name text not null,
  action text not null,
  shift_id uuid,
  details jsonb,
  created_at timestamptz not null default now()
);

create index if not exists history_created_at_idx on history (created_at desc);

-- Accès ouvert (le site est protégé par le mot de passe commun, choix assumé).
alter table employees enable row level security;
alter table shifts enable row level security;
alter table history enable row level security;

-- Droits du site (rôle anon) : nécessaires sur les projets Supabase récents.
grant usage on schema public to anon;
grant select, insert, update, delete on public.employees, public.shifts, public.history to anon;

create policy "anon all employees" on employees for all to anon using (true) with check (true);
create policy "anon all shifts" on shifts for all to anon using (true) with check (true);
create policy "anon all history" on history for all to anon using (true) with check (true);

insert into employees (name, color) values
  ('Victor', '#3B82F6'),
  ('Josh', '#F97316'),
  ('Eliot', '#22C55E'),
  ('Noé', '#8B5CF6'),
  ('Geraldine', '#EC4899');

-- ======== Page Didier + signatures (identique à migration-signatures.sql) ========
create extension if not exists pgcrypto with schema extensions;

-- ---- Codes (hachés, illisibles par le site) ----
create table if not exists secret_pins (
  owner text primary key,            -- id de l'employé, ou 'boss' pour Didier
  pin_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists pin_failures (
  owner text not null,
  at timestamptz not null default now()
);
create index if not exists pin_failures_owner_at_idx on pin_failures (owner, at);

-- ---- Demandes de signature (message de Didier) ----
create table if not exists signature_requests (
  id uuid primary key default gen_random_uuid(),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  message text not null,
  created_at timestamptz not null default now()
);

-- ---- Signatures (lecture seule pour le site, écrites par sign_month) ----
create table if not exists signatures (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete restrict,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  snapshot jsonb not null,
  total_hours numeric not null,
  snapshot_hash text not null,
  signature_png text not null,
  user_agent text,
  signed_at timestamptz not null default now()
);
create index if not exists signatures_month_idx on signatures (month, signed_at desc);
create index if not exists signatures_employee_idx on signatures (employee_id, signed_at desc);

-- ---- Droits ----
alter table secret_pins enable row level security;
alter table pin_failures enable row level security;
alter table signature_requests enable row level security;
alter table signatures enable row level security;

revoke all on public.secret_pins, public.pin_failures from anon, authenticated;
revoke all on public.signatures from anon, authenticated;
revoke all on public.signature_requests from anon, authenticated;
grant select on public.signatures to anon;
grant select, insert on public.signature_requests to anon;

drop policy if exists "anon read signatures" on signatures;
create policy "anon read signatures" on signatures for select to anon using (true);
drop policy if exists "anon read requests" on signature_requests;
create policy "anon read requests" on signature_requests for select to anon using (true);
drop policy if exists "anon add requests" on signature_requests;
create policy "anon add requests" on signature_requests for insert to anon with check (true);

-- ---- Vérification d'un code (interne) ----
-- Renvoie null si le code est bon, sinon le message d'erreur. Ne lève jamais d'exception :
-- une exception annulerait l'enregistrement de l'échec, et le blocage ne marcherait pas.
create or replace function _verify_pin(p_owner text, p_pin text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text;
begin
  if p_owner = 'boss' then
    if p_pin is null or length(p_pin) < 6 or length(p_pin) > 64 then return 'Code incorrect.'; end if;
  elsif p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return 'Le code doit faire 4 chiffres.';
  end if;
  if (select count(*) from pin_failures where owner = p_owner and at > now() - interval '15 minutes') >= 5 then
    return 'Trop d''essais, réessaie dans 15 minutes.';
  end if;
  select pin_hash into v_hash from secret_pins where owner = p_owner;
  if v_hash is null or v_hash <> crypt(p_pin, v_hash) then
    insert into pin_failures (owner) values (p_owner);
    return 'Code incorrect.';
  end if;
  delete from pin_failures where owner = p_owner;
  return null;
end $$;
revoke all on function _verify_pin(text, text) from public, anon, authenticated;

-- ---- Fonctions appelées par le site ----
create or replace function pin_status(p_owner text)
returns jsonb language sql security definer set search_path = public, extensions as $$
  select jsonb_build_object('ok', true, 'exists', exists(select 1 from secret_pins where owner = p_owner));
$$;

create or replace function check_boss_pin(p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_err text := _verify_pin('boss', p_pin);
begin
  if v_err is not null then return jsonb_build_object('ok', false, 'error', v_err); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function set_boss_pin(p_old text, p_new text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_err text := _verify_pin('boss', p_old);
begin
  if v_err is not null then return jsonb_build_object('ok', false, 'error', v_err); end if;
  if p_new is null or length(p_new) < 6 or length(p_new) > 64 then
    return jsonb_build_object('ok', false, 'error', 'Le nouveau code doit faire au moins 6 caractères.');
  end if;
  update secret_pins set pin_hash = crypt(p_new, gen_salt('bf')), created_at = now() where owner = 'boss';
  return jsonb_build_object('ok', true);
end $$;

create or replace function reset_employee_pin(p_boss_pin text, p_employee uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_err text := _verify_pin('boss', p_boss_pin);
begin
  if v_err is not null then return jsonb_build_object('ok', false, 'error', v_err); end if;
  delete from secret_pins where owner = p_employee::text;
  delete from pin_failures where owner = p_employee::text;
  insert into history (actor_name, action, details) values ('Didier', 'code', jsonb_build_object('employee_id', p_employee));
  return jsonb_build_object('ok', true);
end $$;

create or replace function sign_month(
  p_employee uuid, p_pin text, p_month text, p_snapshot jsonb,
  p_total numeric, p_hash text, p_png text, p_ua text
) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_name text;
  v_err text;
  v_sig signatures;
begin
  select name into v_name from employees where id = p_employee;
  if v_name is null then return jsonb_build_object('ok', false, 'error', 'Employé introuvable.'); end if;
  if p_month is null or p_month !~ '^\d{4}-\d{2}$' then return jsonb_build_object('ok', false, 'error', 'Mois invalide.'); end if;
  if p_png is null or length(p_png) > 500000 or p_png not like 'data:image/png;base64,%' then
    return jsonb_build_object('ok', false, 'error', 'Signature invalide.');
  end if;
  if exists(select 1 from secret_pins where owner = p_employee::text) then
    v_err := _verify_pin(p_employee::text, p_pin);
    if v_err is not null then return jsonb_build_object('ok', false, 'error', v_err); end if;
  else
    if p_pin is null or p_pin !~ '^[0-9]{4}$' then return jsonb_build_object('ok', false, 'error', 'Le code doit faire 4 chiffres.'); end if;
    insert into secret_pins (owner, pin_hash) values (p_employee::text, crypt(p_pin, gen_salt('bf')));
  end if;
  insert into signatures (employee_id, month, snapshot, total_hours, snapshot_hash, signature_png, user_agent)
    values (p_employee, p_month, p_snapshot, p_total, p_hash, p_png, left(p_ua, 300))
    returning * into v_sig;
  insert into history (actor_name, action, details)
    values (v_name, 'signature', jsonb_build_object('employee_id', p_employee, 'month', p_month));
  return jsonb_build_object('ok', true, 'signature', jsonb_build_object('id', v_sig.id, 'signed_at', v_sig.signed_at));
end $$;

revoke all on function pin_status(text), check_boss_pin(text), set_boss_pin(text, text),
  reset_employee_pin(text, uuid), sign_month(uuid, text, text, jsonb, numeric, text, text, text) from public;
grant execute on function pin_status(text), check_boss_pin(text), set_boss_pin(text, text),
  reset_employee_pin(text, uuid), sign_month(uuid, text, text, jsonb, numeric, text, text, text) to anon;

-- ======== Annulation des demandes (identique à migration-annulation.sql) ========
create or replace function cancel_signature_requests(p_boss_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  v_err text := _verify_pin('boss', p_boss_pin);
  v_month text;
begin
  if v_err is not null then return jsonb_build_object('ok', false, 'error', v_err); end if;
  select month into v_month from signature_requests order by created_at desc limit 1;
  delete from signature_requests where true;
  insert into history (actor_name, action, details) values ('Didier', 'annulation', jsonb_build_object('month', v_month));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function cancel_signature_requests(text) from public;
grant execute on function cancel_signature_requests(text) to anon;
