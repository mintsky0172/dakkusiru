begin;

-- Profile updates from the app must never grant administrative access.
create or replace function public.guard_profile_role()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated') then
    if (tg_op = 'INSERT' and new.role is distinct from 'user')
       or (tg_op = 'UPDATE' and new.role is distinct from old.role) then
      raise exception 'Profile role is managed by the server' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger guard_profile_role before insert or update on public.profiles
for each row execute function public.guard_profile_role();

create table public.support_requests (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('sticker','background','inquiry')),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  status text not null default 'open' check (status in ('open','reviewing','done')),
  reply text not null default '' check (char_length(reply) <= 2000),
  created_at timestamptz not null default now(),
  revision integer not null default 0,
  check (status <> 'done' or kind <> 'inquiry' or length(btrim(reply)) > 0)
);
create index support_by_user on public.support_requests (user_id, created_at desc);
create index support_by_date on public.support_requests (created_at desc, id);
alter table public.support_requests enable row level security;
revoke all on public.support_requests from public, anon, authenticated;
grant select, insert (id, user_id, kind, title, body), update (status, reply, revision)
on public.support_requests to authenticated;

create policy "Submit own request" on public.support_requests for insert to authenticated
with check (user_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false');
create policy "Read own requests" on public.support_requests for select to authenticated
using (user_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false');
create policy "Admin reads requests" on public.support_requests for select to authenticated
using ((select auth.jwt()->>'is_anonymous') = 'false' and
  exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'));
create policy "Admin processes requests" on public.support_requests for update to authenticated
using ((select auth.jwt()->>'is_anonymous') = 'false' and
  exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin'));
commit;
