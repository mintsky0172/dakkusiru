begin;

create table if not exists public.design_backups (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null check (char_length(id) <= 300 and id ~ '^[a-zA-Z0-9-]+$'),
  revision text not null check (revision ~ '^[a-f0-9]{64}$'),
  document jsonb not null check (jsonb_typeof(document) = 'object'),
  primary key (user_id, id)
);

alter table public.design_backups enable row level security;
revoke all on public.design_backups from public, anon, authenticated;
grant select, insert, update on public.design_backups to authenticated;

drop policy if exists "Account owns design backup" on public.design_backups;
create policy "Account owns design backup"
on public.design_backups for all to authenticated
using (user_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false')
with check (user_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dakkusiru-design-backups', 'dakkusiru-design-backups', false, 52428800,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Isolate private design backup assets" on storage.objects;
create policy "Isolate private design backup assets"
on storage.objects as restrictive for all to public
using (
  bucket_id <> 'dakkusiru-design-backups' or (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    and (select auth.jwt()->>'is_anonymous') = 'false'
  )
)
with check (
  bucket_id <> 'dakkusiru-design-backups' or (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    and (select auth.jwt()->>'is_anonymous') = 'false'
  )
);

drop policy if exists "Account reads design backup assets" on storage.objects;
create policy "Account reads design backup assets"
on storage.objects for select to authenticated
using (bucket_id = 'dakkusiru-design-backups');

drop policy if exists "Account uploads design backup assets" on storage.objects;
create policy "Account uploads design backup assets"
on storage.objects for insert to authenticated
with check (bucket_id = 'dakkusiru-design-backups');

commit;
