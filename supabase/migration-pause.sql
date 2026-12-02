-- À coller une fois dans Supabase > SQL Editor > Run : ajoute la pause aux services.
alter table public.shifts add column if not exists pause_minutes integer not null default 0 check (pause_minutes >= 0);
