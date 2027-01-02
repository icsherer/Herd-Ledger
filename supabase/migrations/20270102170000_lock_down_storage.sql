-- Lock down animal storage buckets.
-- Drops the four broad authenticated policies, scopes access to the file owner,
-- makes document buckets private, and sets size/MIME limits.
-- Does not move or delete any files. Apply this only after the app that reads
-- documents through signed URLs is deployed.

-- Live policy names from storage.objects (pg_policies):
--   allow authenticated bq03l3_0  SELECT
--   allow authenticated bq03l3_1  INSERT
--   allow authenticated bq03l3_2  UPDATE
--   allow authenticated bq03l3_3  DELETE
drop policy if exists "allow authenticated bq03l3_0" on storage.objects;
drop policy if exists "allow authenticated bq03l3_1" on storage.objects;
drop policy if exists "allow authenticated bq03l3_2" on storage.objects;
drop policy if exists "allow authenticated bq03l3_3" on storage.objects;

-- Live rows populate both owner_id (text) and owner (uuid) with the same user id.
-- Prefer owner_id; fall back to owner when owner_id is null.

-- animal-documents: private, owner-only
create policy "Users read own animal documents"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'animal-documents'
    and (
      owner_id = (select auth.uid())::text
      or (owner_id is null and owner = (select auth.uid()))
    )
  );

create policy "Users upload own animal documents"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'animal-documents'
    and (
      owner_id = (select auth.uid())::text
      or owner = (select auth.uid())
    )
  );

create policy "Users update own animal documents"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'animal-documents'
    and (
      owner_id = (select auth.uid())::text
      or (owner_id is null and owner = (select auth.uid()))
    )
  )
  with check (
    bucket_id = 'animal-documents'
    and (
      owner_id = (select auth.uid())::text
      or owner = (select auth.uid())
    )
  );

create policy "Users delete own animal documents"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'animal-documents'
    and (
      owner_id = (select auth.uid())::text
      or (owner_id is null and owner = (select auth.uid()))
    )
  );

-- horse-documents: private, owner-only (bucket is currently empty)
create policy "Users read own horse documents"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'horse-documents'
    and (
      owner_id = (select auth.uid())::text
      or (owner_id is null and owner = (select auth.uid()))
    )
  );

create policy "Users upload own horse documents"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'horse-documents'
    and (
      owner_id = (select auth.uid())::text
      or owner = (select auth.uid())
    )
  );

create policy "Users update own horse documents"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'horse-documents'
    and (
      owner_id = (select auth.uid())::text
      or (owner_id is null and owner = (select auth.uid()))
    )
  )
  with check (
    bucket_id = 'horse-documents'
    and (
      owner_id = (select auth.uid())::text
      or owner = (select auth.uid())
    )
  );

create policy "Users delete own horse documents"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'horse-documents'
    and (
      owner_id = (select auth.uid())::text
      or (owner_id is null and owner = (select auth.uid()))
    )
  );

-- animal-photos: stays public so existing photo URLs keep working.
-- SELECT is owner-only so signed-in users cannot list or manage another user's files.
-- Public URL downloads do not use this SELECT policy.
create policy "Users read own animal photos"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'animal-photos'
    and (
      owner_id = (select auth.uid())::text
      or (owner_id is null and owner = (select auth.uid()))
    )
  );

create policy "Users upload own animal photos"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'animal-photos'
    and (
      owner_id = (select auth.uid())::text
      or owner = (select auth.uid())
    )
  );

create policy "Users update own animal photos"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'animal-photos'
    and (
      owner_id = (select auth.uid())::text
      or (owner_id is null and owner = (select auth.uid()))
    )
  )
  with check (
    bucket_id = 'animal-photos'
    and (
      owner_id = (select auth.uid())::text
      or owner = (select auth.uid())
    )
  );

create policy "Users delete own animal photos"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'animal-photos'
    and (
      owner_id = (select auth.uid())::text
      or (owner_id is null and owner = (select auth.uid()))
    )
  );

-- Largest live document is 3,814,104 bytes (PDF). 15 MB leaves room for phone photos of papers.
update storage.buckets
set
  public = false,
  file_size_limit = 15728640,
  allowed_mime_types = array[
    'application/pdf',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/heic',
    'image/heif',
    'image/webp',
    'image/gif'
  ]
where id in ('animal-documents', 'horse-documents');

-- Largest live photo is 11,837,958 bytes. 20 MB leaves room for phone photos.
-- Live types: image/jpeg, image/png, image/heic.
update storage.buckets
set
  public = true,
  file_size_limit = 20971520,
  allowed_mime_types = array[
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/heic',
    'image/heif',
    'image/webp',
    'image/gif'
  ]
where id = 'animal-photos';
