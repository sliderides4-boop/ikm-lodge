-- Run once in a NEW Supabase project. Do not apply to existing lodge data blindly.
begin;
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
set local search_path = public, extensions;

create table public.lodge_rooms (
 id uuid primary key default gen_random_uuid(),
 number text not null unique check (length(number) between 1 and 18),
 name text not null check (length(name) between 2 and 80),
 kind text not null check (kind in ('Standard','Deluxe','Suite','Family')),
 description text not null check (length(description) between 3 and 900),
 capacity integer not null check (capacity between 1 and 12),
 beds text not null check (length(beds) between 1 and 80),
 ensuite boolean not null default true,
 rate_cents integer not null check (rate_cents between 100 and 1000000),
 amenities text[] not null default '{}',
 active boolean not null default true,
 image_url text not null default '' check (image_url = '' or image_url ~ '^https://'),
 photo_urls text[] not null default '{}' check (cardinality(photo_urls) <= 5),
 tour_model_id text not null default '' check (tour_model_id = '' or tour_model_id ~ '^[a-f0-9]{32}$')
);
create table public.lodge_admins (
 user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.lodge_bookings (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null unique,
 reference text not null unique default ('IKM-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,24))),
 room_id uuid not null references public.lodge_rooms(id),
 room_name text not null,
 check_in date not null,
 check_out date not null,
 guests integer not null check (guests between 1 and 12),
 guest_name text not null check(length(guest_name) between 2 and 100),
 guest_email text not null check(length(guest_email) between 5 and 254),
 guest_phone text not null check(length(guest_phone) between 7 and 40),
 special_requests text not null default '' check(length(special_requests)<=500),
 total_cents integer not null check(total_cents>=100),
 status text not null default 'confirmed' check(status in ('confirmed','checked_in','checked_out','cancelled')),
 payment_status text not null default 'unpaid' check(payment_status in ('unpaid','paid','refunded')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint valid_dates check(check_out > check_in and check_out-check_in <= 60),
 constraint no_overlapping_bookings exclude using gist (
    room_id with =, daterange(check_in,check_out,'[)') with &&
 ) where (status in ('confirmed','checked_in'))
);
create index lodge_booking_room_idx on public.lodge_bookings(room_id);
create index lodge_booking_created_idx on public.lodge_bookings(created_at desc);
create index lodge_booking_guest_ref_idx on public.lodge_bookings(reference,guest_email);

alter table public.lodge_rooms enable row level security;
alter table public.lodge_bookings enable row level security;
alter table public.lodge_admins enable row level security;
-- The Python API authenticates staff, validates input, and strips guest PII.
-- Browser roles have NO direct table or RPC permissions.
revoke all on public.lodge_rooms, public.lodge_bookings, public.lodge_admins from public, anon, authenticated;
grant select, insert, update on public.lodge_rooms, public.lodge_bookings to service_role;
grant select on public.lodge_admins to service_role;

create function public.lodge_available(p_in date,p_out date,p_guests integer)
returns setof public.lodge_rooms language sql stable security invoker set search_path='' as $$
 select r.* from public.lodge_rooms r
 where r.active and r.capacity>=p_guests and p_in < p_out
 and not exists (select 1 from public.lodge_bookings b
    where b.room_id=r.id and b.status in ('confirmed','checked_in')
    and b.check_in<p_out and b.check_out>p_in)
 order by r.rate_cents,r.number;
$$;

create function public.lodge_book(p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.lodge_rooms%rowtype;
 b public.lodge_bookings%rowtype;
 arrival date := (p->>'check_in')::date;
 departure date := (p->>'check_out')::date;
 guest_count int := (p->>'guests')::int;
 lodge_today date := (now() at time zone 'Africa/Harare')::date;
begin
 if arrival < lodge_today or departure <= arrival or departure-arrival>60 or guest_count not between 1 and 12 then
   raise exception 'Invalid dates or guest count';
 end if;
 -- Lock the room row to serialize reservation and room rate/capacity changes.
 select * into r from public.lodge_rooms where id=(p->>'room_id')::uuid for update;
 if not found then raise exception 'Room not found'; end if;
 select * into b from public.lodge_bookings where request_id=(p->>'request_id')::uuid;
 if found then
   if b.room_id<>r.id or b.check_in<>arrival or b.check_out<>departure or b.guest_email<>lower(p->>'guest_email') or b.guests<>guest_count then
     raise exception 'Request already used';
   end if;
   return to_jsonb(b);
 end if;
 if not r.active or r.capacity<guest_count then raise exception 'Room unavailable'; end if;
 insert into public.lodge_bookings(request_id,room_id,room_name,check_in,check_out,guests,guest_name,guest_email,guest_phone,special_requests,total_cents)
 values ((p->>'request_id')::uuid,r.id,r.name,arrival,departure,guest_count,p->>'guest_name',lower(p->>'guest_email'),p->>'guest_phone',coalesce(p->>'special_requests',''),r.rate_cents*(departure-arrival))
 returning * into b;
 return to_jsonb(b);
end; $$;

create function public.lodge_update_booking(p_id uuid,p_status text,p_payment text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare b public.lodge_bookings%rowtype;
begin
 select * into b from public.lodge_bookings where id=p_id for update;
 if not found then raise exception 'Booking not found'; end if;
 if p_status is not null and p_status<>b.status and not (
  (b.status='confirmed' and p_status in ('checked_in','cancelled')) or
  (b.status='checked_in' and p_status='checked_out')
 ) then raise exception 'Invalid transition'; end if;
 if p_status='checked_in' and (now() at time zone 'Africa/Harare')::date<b.check_in then raise exception 'Too early'; end if;
 if p_payment='refunded' and b.payment_status<>'paid' then raise exception 'Not paid'; end if;
 update public.lodge_bookings set status=coalesce(p_status,status), payment_status=coalesce(p_payment,payment_status), updated_at=now()
 where id=p_id returning * into b;
 return to_jsonb(b);
end; $$;
revoke execute on function public.lodge_available(date,date,integer),public.lodge_book(jsonb),public.lodge_update_booking(uuid,text,text) from public,anon,authenticated;
grant execute on function public.lodge_available(date,date,integer),public.lodge_book(jsonb),public.lodge_update_booking(uuid,text,text) to service_role;
commit;
