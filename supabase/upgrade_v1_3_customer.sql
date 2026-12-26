-- Additive customer ownership; existing guest bookings and staff access remain intact.
begin;
alter table public.lodge_bookings add column if not exists customer_id uuid references auth.users(id) on delete set null;
create index if not exists lodge_customer_bookings_idx on public.lodge_bookings(customer_id,created_at desc) where customer_id is not null;

create or replace function public.lodge_book(p jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.lodge_rooms%rowtype;
 b public.lodge_bookings%rowtype;
 arrival date := (p->>'check_in')::date;
 departure date := (p->>'check_out')::date;
 guest_count int := (p->>'guests')::int;
 customer uuid := nullif(p->>'customer_id','')::uuid;
 lodge_today date := (now() at time zone 'Africa/Harare')::date;
begin
 if arrival < lodge_today or departure <= arrival or departure-arrival>60 or guest_count not between 1 and 12 then
   raise exception 'Invalid dates or guest count';
 end if;
 select * into r from public.lodge_rooms where id=(p->>'room_id')::uuid for update;
 if not found then raise exception 'Room not found'; end if;
 select * into b from public.lodge_bookings where request_id=(p->>'request_id')::uuid;
 if found then
   if b.customer_id is distinct from customer or b.room_id<>r.id or b.check_in<>arrival or b.check_out<>departure or b.guest_email<>lower(p->>'guest_email') or b.guests<>guest_count then
     raise exception 'Request already used';
   end if;
   return to_jsonb(b);
 end if;
 if not r.active or r.capacity<guest_count then raise exception 'Room unavailable'; end if;
 insert into public.lodge_bookings(request_id,room_id,room_name,check_in,check_out,guests,guest_name,guest_email,guest_phone,special_requests,total_cents,customer_id)
 values ((p->>'request_id')::uuid,r.id,r.name,arrival,departure,guest_count,p->>'guest_name',lower(p->>'guest_email'),p->>'guest_phone',coalesce(p->>'special_requests',''),r.rate_cents*(departure-arrival),customer)
 returning * into b;
 return to_jsonb(b);
end; $$;

-- Claims require a verified account and exact secret booking reference. The Python API derives both uid and email from Auth.
create or replace function public.lodge_claim_booking(p_customer uuid,p_email text,p_reference text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare b public.lodge_bookings%rowtype;
begin
 if p_customer is null then return null; end if;
 select * into b from public.lodge_bookings where reference=upper(trim(p_reference)) and guest_email=lower(trim(p_email)) for update;
 if not found or (b.customer_id is not null and b.customer_id<>p_customer) then return null; end if;
 update public.lodge_bookings set customer_id=p_customer,updated_at=now() where id=b.id returning * into b;
 return to_jsonb(b);
end; $$;
-- A customer can cancel only their own upcoming unpaid confirmed stay; no payment/refund fields are writable.
create or replace function public.lodge_customer_cancel(p_customer uuid,p_id uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare b public.lodge_bookings%rowtype;
begin
 if p_customer is null then return null; end if;
 select * into b from public.lodge_bookings where id=p_id and customer_id=p_customer for update;
 if not found then return null; end if;
 if b.status<>'confirmed' or b.payment_status<>'unpaid' or b.check_in<=(now() at time zone 'Africa/Harare')::date then
   raise exception 'Contact lodge for cancellation';
 end if;
 update public.lodge_bookings set status='cancelled',updated_at=now() where id=b.id returning * into b;
 return to_jsonb(b);
end; $$;
revoke execute on function public.lodge_book(jsonb),public.lodge_claim_booking(uuid,text,text),public.lodge_customer_cancel(uuid,uuid) from public,anon,authenticated;
grant execute on function public.lodge_book(jsonb),public.lodge_claim_booking(uuid,text,text),public.lodge_customer_cancel(uuid,uuid) to service_role;
-- Direct browser access stays prohibited. The backend verifies the Auth user before every customer operation.
revoke all on public.lodge_bookings from public,anon,authenticated;
commit;
