-- Non-destructive v1.2 upgrade for existing IKM Lodge databases.
-- Public read is intentional ONLY for room advertising photos; uploads are server-only.
alter table public.lodge_rooms
  add column if not exists photo_urls text[] not null default '{}' check (cardinality(photo_urls) <= 5),
  add column if not exists tour_model_id text not null default '' check (tour_model_id = '' or tour_model_id ~ '^[a-f0-9]{32}$');
insert into storage.buckets (id,name,public,allowed_mime_types,file_size_limit)
values ('lodge-room-photos','lodge-room-photos',true,array['image/jpeg'],1048576)
on conflict(id) do nothing;
-- No role policies are added to storage.objects; the server secret performs uploads.
