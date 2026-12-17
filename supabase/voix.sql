-- Enregistrement des questions avec la voix Hélène (voir supabase/functions/voix).
create extension if not exists pg_net;
create extension if not exists pg_cron;

insert into storage.buckets (id, name, public, allowed_mime_types)
values ('voix', 'voix', true, array['audio/mpeg']) on conflict (id) do nothing;

create table if not exists public.voice_clips (
  id text primary key,
  text text not null,
  rank int not null,
  status text not null default 'pending' check (status in ('pending','working','done','error')),
  tries int not null default 0,
  claimed_at timestamptz,
  seconds real,
  error text
);
create index if not exists voice_clips_todo on public.voice_clips (status, rank);
create table if not exists public.voice_job (
  one boolean primary key default true check (one),
  token text not null default gen_random_uuid()::text || gen_random_uuid()::text,
  stopped text,
  max_clips int not null default 4,
  max_chars int not null default 220
);
insert into public.voice_job default values on conflict do nothing;

-- Tables internes : fermées aux visiteurs et aux comptes de l'appli.
alter table public.voice_clips enable row level security;
alter table public.voice_job enable row level security;
revoke all on public.voice_clips, public.voice_job from anon, authenticated;
grant select, insert, update on public.voice_clips to service_role;
grant select, update on public.voice_job to service_role;

create or replace function public.voice_claim(n int) returns setof public.voice_clips
language sql security invoker set search_path = '' as $$
  update public.voice_clips c set status = 'working', tries = c.tries + 1, claimed_at = now()
  where c.id in (
    select id from public.voice_clips
    where status = 'pending' or (status = 'working' and claimed_at < now() - interval '6 minutes' and tries < 4)
    order by rank limit n for update skip locked)
  returning c.*;
$$;

create or replace function public.voice_stop(reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.voice_job set stopped = reason;
  update public.voice_clips set status = 'pending' where status = 'working';
  perform cron.unschedule(jobid) from cron.job where jobname = 'voix';
end $$;

create or replace function public.voice_call(action text) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://ijzdxvbifultchalnrps.supabase.co/functions/v1/voix',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-voix-token', (select token from public.voice_job)),
    body := jsonb_build_object('action', action),
    timeout_milliseconds := 140000);
$$;

-- Lancée toutes les 10 secondes : 8 petits lots à la fois, puis s'arrête quand il ne reste rien.
create or replace function public.voice_tick() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.voice_clips where status in ('pending', 'working')) then
    perform public.voice_call('run') from generate_series(1, 8);
  elsif exists (select 1 from public.voice_clips) then
    perform public.voice_stop('terminé');
  end if;
end $$;

revoke all on function public.voice_claim(int), public.voice_stop(text), public.voice_call(text), public.voice_tick() from public, anon, authenticated;
grant execute on function public.voice_claim(int), public.voice_stop(text) to service_role;

-- Démarrage : select cron.schedule('voix', '10 seconds', 'select public.voice_tick()');
