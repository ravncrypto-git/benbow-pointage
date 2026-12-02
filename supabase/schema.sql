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
