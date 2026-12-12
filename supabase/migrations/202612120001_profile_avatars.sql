begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('dakkusiru-profile-avatars', 'dakkusiru-profile-avatars', false, 2097152, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Isolate private profile photos" on storage.objects;
create policy "Isolate private profile photos"
on storage.objects as restrictive for all to public
using (
  bucket_id <> 'dakkusiru-profile-avatars' or (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    and (select auth.jwt()->>'is_anonymous') = 'false'
  )
)
with check (
  bucket_id <> 'dakkusiru-profile-avatars' or (
    (storage.foldername(name))[1] = (select auth.uid()::text)
    and (select auth.jwt()->>'is_anonymous') = 'false'
  )
);

drop policy if exists "Read own profile photo" on storage.objects;
create policy "Read own profile photo"
on storage.objects for select to authenticated
using (bucket_id = 'dakkusiru-profile-avatars');

drop policy if exists "Upload own profile photo" on storage.objects;
create policy "Upload own profile photo"
on storage.objects for insert to authenticated
with check (bucket_id = 'dakkusiru-profile-avatars');

drop policy if exists "Delete own profile photo" on storage.objects;
create policy "Delete own profile photo"
on storage.objects for delete to authenticated
using (bucket_id = 'dakkusiru-profile-avatars');

commit;
