-- Review and apply only to the existing dedicated lodge project, after v1.3.
begin;
create table public.lodge_mobile_staff (
 user_id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null check(length(btrim(display_name)) between 1 and 80),
 role text not null check(role in ('owner','cashier')),
 active boolean not null default true
);
create table public.lodge_mobile_stock (
 id uuid primary key, sku text not null unique check(length(trim(sku)) between 1 and 40),
 name text not null check(length(trim(name)) between 1 and 100),
 qty int not null default 0 check(qty between 0 and 1000000),
 min_qty int not null default 0 check(min_qty between 0 and 1000000),
 price_cents int not null check(price_cents between 1 and 10000000)
);
create table public.lodge_mobile_invoices (
 id uuid primary key, booking_request_id uuid unique references public.lodge_bookings(request_id),
 customer text not null check(length(trim(customer)) between 1 and 100),
 lines jsonb not null check(jsonb_typeof(lines)='array' and jsonb_array_length(lines)>0),
 total_cents bigint not null check(total_cents between 1 and 1000000000),
 paid_cents bigint not null default 0 check(paid_cents between 0 and total_cents),
 currency text not null default 'USD' check(currency='USD'),
 actor uuid not null, cashier text not null, created_at timestamptz not null default now()
);
create table public.lodge_mobile_receipts (
 id uuid primary key, invoice_id uuid not null references public.lodge_mobile_invoices(id),
 amount_cents bigint not null check(amount_cents>0),
 method text not null check(method in ('cash','card','mobile','bank')),
 payment_ref text not null default '' check(length(payment_ref)<=100),
 actor uuid not null, cashier text not null, captured_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create index lodge_mobile_receipt_invoice on public.lodge_mobile_receipts(invoice_id);
create table public.lodge_mobile_ops (
 id uuid primary key, actor uuid not null, kind text not null,
 payload jsonb not null, result jsonb not null, created_at timestamptz not null default now()
);
create table public.lodge_mobile_fiscal_queue (
 invoice_id uuid primary key references public.lodge_mobile_invoices(id),
 prepared_by uuid not null, prepared_at timestamptz not null default now(),
 state text not null default 'awaiting_test_device' check(state='awaiting_test_device')
);
alter table public.lodge_mobile_staff enable row level security;
alter table public.lodge_mobile_stock enable row level security;
alter table public.lodge_mobile_invoices enable row level security;
alter table public.lodge_mobile_receipts enable row level security;
alter table public.lodge_mobile_ops enable row level security;
alter table public.lodge_mobile_fiscal_queue enable row level security;
revoke all on public.lodge_mobile_staff,public.lodge_mobile_stock,public.lodge_mobile_invoices,public.lodge_mobile_receipts,public.lodge_mobile_ops,public.lodge_mobile_fiscal_queue from public,anon,authenticated;
grant select on public.lodge_mobile_staff to service_role;
grant select,insert,update on public.lodge_mobile_stock,public.lodge_mobile_invoices to service_role;
grant select,insert on public.lodge_mobile_receipts,public.lodge_mobile_ops,public.lodge_mobile_fiscal_queue to service_role;
create function public.lodge_mobile_actor(p_actor uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',user_id,'name',display_name,'role',role) from public.lodge_mobile_staff where user_id=p_actor and active
$$;
create function public.lodge_mobile_snapshot(p_actor uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare a jsonb:=public.lodge_mobile_actor(p_actor);
begin
 if a is null then raise exception 'Mobile staff access required'; end if;
 -- Fail closed rather than silently truncate ledger totals. Large properties require paging before pilot expansion.
 if (select count(*) from public.lodge_bookings)>5000 or
    (select count(*) from public.lodge_mobile_invoices)>5000 or
    (select count(*) from public.lodge_mobile_receipts)>10000 or
    (select count(*) from public.lodge_rooms)>500 or
    (select count(*) from public.lodge_mobile_stock)>1000 or (select count(*) from public.lodge_mobile_ops)>20000 then raise exception 'Dataset exceeds pilot limits'; end if;
 return jsonb_build_object('actor',a,'rooms',coalesce((select jsonb_agg(jsonb_build_object('id',id,'number',number,'name',name,'kind',kind,'capacity',capacity,'rate_cents',rate_cents,'active',active) order by number) from public.lodge_rooms),'[]'::jsonb),
 'bookings',coalesce((select jsonb_agg(jsonb_build_object('id',id,'request_id',request_id,'reference',reference,'room_id',room_id,'room_name',room_name,'guest_name',guest_name,'check_in',check_in,'check_out',check_out,'status',status,'payment_status',payment_status,'total_cents',total_cents)) from public.lodge_bookings),'[]'::jsonb),
 'stock',coalesce((select jsonb_agg(to_jsonb(s) order by name) from public.lodge_mobile_stock s),'[]'::jsonb),
 'invoices',coalesce((select jsonb_agg(to_jsonb(i) order by created_at desc) from public.lodge_mobile_invoices i),'[]'::jsonb),
 'receipts',coalesce((select jsonb_agg(to_jsonb(r) order by created_at desc) from public.lodge_mobile_receipts r where a->>'role'='owner' or r.actor=p_actor),'[]'::jsonb),
 'fiscal',coalesce((select jsonb_agg(to_jsonb(f)) from public.lodge_mobile_fiscal_queue f),'[]'::jsonb),
 'applied_ids',coalesce((select jsonb_agg(id) from public.lodge_mobile_ops where actor=p_actor),'[]'::jsonb),
 'server_time',now());
end; $$;
-- Prevent the existing web "mark paid" button from falsifying payment status for ledger-managed invoices.
create function public.lodge_guard_mobile_payment() returns trigger language plpgsql security invoker set search_path='' as $$
declare i public.lodge_mobile_invoices%rowtype;
begin
 if new.payment_status is distinct from old.payment_status then
  select * into i from public.lodge_mobile_invoices where booking_request_id=old.request_id;
  if found and new.payment_status<>(case when i.paid_cents=i.total_cents then 'paid' else 'unpaid' end) then
    raise exception 'Use the mobile receipt ledger for this invoice';
  end if;
 end if;
 return new;
end; $$;
create trigger lodge_guard_mobile_payment before update of payment_status on public.lodge_bookings for each row execute function public.lodge_guard_mobile_payment();

create function public.lodge_mobile_apply(p_actor uuid,p_id uuid,p_kind text,p_data jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare a jsonb; existing public.lodge_mobile_ops%rowtype; r public.lodge_rooms%rowtype;
 b public.lodge_bookings%rowtype; s public.lodge_mobile_stock%rowtype; i public.lodge_mobile_invoices%rowtype;
 rec public.lodge_mobile_receipts%rowtype; f public.lodge_mobile_fiscal_queue%rowtype;
 item jsonb; line_items jsonb:='[]'; amt bigint:=0; quantity int; booking_req uuid; customer_name text;
 captured jsonb; result jsonb;
begin
 a:=public.lodge_mobile_actor(p_actor);
 if a is null then raise exception 'Mobile staff access required'; end if;
 if jsonb_typeof(p_data)<>'object' then raise exception 'Invalid operation'; end if;
 -- Serializes pilot writes; SQL row locks coordinate with existing guest/site booking writes.
 perform pg_advisory_xact_lock(hashtextextended('lodge-mobile-pilot',0));
 select * into existing from public.lodge_mobile_ops where id=p_id;
 if found then
  if existing.actor<>p_actor or existing.kind<>p_kind or existing.payload<>p_data then raise exception 'Request identifier reused'; end if;
  return existing.result;
 end if;
 if p_kind in ('room_add','stock_add','stock_receive','fiscal_prepare') and a->>'role'<>'owner' then raise exception 'Owner permission required'; end if;
 case p_kind
 when 'room_add' then
  insert into public.lodge_rooms(id,number,name,kind,description,capacity,beds,rate_cents,active)
   values(p_id,btrim(p_data->>'number'),btrim(p_data->>'name'),p_data->>'kind',btrim(p_data->>'description'),(p_data->>'capacity')::int,btrim(p_data->>'beds'),(p_data->>'rate_cents')::int,(p_data->>'active')::boolean) returning * into r;
  result:=to_jsonb(r);
 when 'booking_create' then
  result:=public.lodge_book(jsonb_build_object('request_id',p_id,'room_id',p_data->>'room_id','check_in',p_data->>'check_in','check_out',p_data->>'check_out','guests',p_data->>'guests','guest_name',p_data->>'guest_name','guest_email',p_data->>'guest_email','guest_phone',p_data->>'guest_phone','special_requests',''));
  result:=result-'guest_email'-'guest_phone'-'special_requests'-'customer_id';
 when 'booking_status' then
  select * into b from public.lodge_bookings where request_id=(p_data->>'booking_request_id')::uuid for update;
  if not found then raise exception 'Booking not found'; end if;
  if p_data->>'status' not in ('checked_in','checked_out','cancelled') then raise exception 'Invalid status'; end if;
  if p_data->>'status'='cancelled' and exists(select 1 from public.lodge_mobile_invoices where booking_request_id=b.request_id) then raise exception 'Invoice already issued; owner adjustment required'; end if;
  result:=public.lodge_update_booking(b.id,p_data->>'status',null);
  result:=result-'guest_email'-'guest_phone'-'special_requests'-'customer_id';
 when 'stock_add' then
  insert into public.lodge_mobile_stock(id,sku,name,qty,min_qty,price_cents)
  values(p_id,upper(btrim(p_data->>'sku')),btrim(p_data->>'name'),0,(p_data->>'min_qty')::int,(p_data->>'price_cents')::int) returning * into s;
  result:=to_jsonb(s);
 when 'stock_receive','stock_consume' then
  quantity:=(p_data->>'qty')::int;
  if quantity not between 1 and 1000000 then raise exception 'Invalid quantity'; end if;
  select * into s from public.lodge_mobile_stock where id=(p_data->>'stock_id')::uuid for update;
  if not found or (p_kind='stock_consume' and s.qty<quantity) then raise exception 'Stock unavailable'; end if;
  update public.lodge_mobile_stock set qty=qty+case when p_kind='stock_receive' then quantity else -quantity end where id=s.id returning * into s;
  result:=to_jsonb(s);
 when 'invoice_issue' then
  booking_req:=nullif(p_data->>'booking_request_id','')::uuid;
  customer_name:=btrim(coalesce(p_data->>'customer',''));
  if booking_req is not null then
   select * into b from public.lodge_bookings where request_id=booking_req for update;
   if not found or b.status='cancelled' or b.payment_status<>'unpaid' then raise exception 'Booking unavailable or legacy payment already recorded'; end if;
   if exists(select 1 from public.lodge_mobile_invoices where booking_request_id=booking_req) then raise exception 'Invoice already issued'; end if;
   amt:=b.total_cents;customer_name:=b.guest_name;
   line_items:=jsonb_build_array(jsonb_build_object('description',b.room_name||' accommodation','qty',1,'unit_cents',b.total_cents,'total_cents',b.total_cents));
  end if;
  if jsonb_typeof(p_data->'items')<>'array' or jsonb_array_length(p_data->'items')>30 then raise exception 'Invalid invoice items'; end if;
  if (select count(*) from jsonb_array_elements(p_data->'items'))<>(select count(distinct v->>'stock_id') from jsonb_array_elements(p_data->'items') v) then raise exception 'Duplicate stock item'; end if;
  for item in select value from jsonb_array_elements(p_data->'items') loop
   quantity:=(item->>'qty')::int;
   if quantity not between 1 and 10000 then raise exception 'Invalid quantity'; end if;
   select * into s from public.lodge_mobile_stock where id=(item->>'stock_id')::uuid for update;
   if not found or s.qty<quantity or s.price_cents<>(item->>'unit_cents')::int then raise exception 'Stock or price changed; review invoice'; end if;
   update public.lodge_mobile_stock set qty=qty-quantity where id=s.id;
   amt:=amt+s.price_cents::bigint*quantity;
   line_items:=line_items||jsonb_build_array(jsonb_build_object('description',s.name,'stock_id',s.id,'qty',quantity,'unit_cents',s.price_cents,'total_cents',s.price_cents::bigint*quantity));
  end loop;
  if amt<=0 or amt<>(p_data->>'expected_total_cents')::bigint or length(customer_name) not between 1 and 100 then raise exception 'Invoice total or customer changed'; end if;
  insert into public.lodge_mobile_invoices(id,booking_request_id,customer,lines,total_cents,actor,cashier)
   values(p_id,booking_req,customer_name,line_items,amt,p_actor,a->>'name') returning * into i;
  result:=to_jsonb(i);
 when 'receipt_record' then
  amt:=(p_data->>'amount_cents')::bigint;
  select * into i from public.lodge_mobile_invoices where id=(p_data->>'invoice_id')::uuid for update;
  if not found or amt<=0 or amt>i.total_cents-i.paid_cents then raise exception 'Amount exceeds invoice balance'; end if;
  if p_data->>'method'<>'cash' and length(btrim(coalesce(p_data->>'payment_ref','')))=0 then raise exception 'Payment reference required'; end if;
  insert into public.lodge_mobile_receipts(id,invoice_id,amount_cents,method,payment_ref,actor,cashier,captured_at)
   values(p_id,i.id,amt,p_data->>'method',btrim(coalesce(p_data->>'payment_ref','')),p_actor,a->>'name',coalesce((p_data->>'captured_at')::timestamptz,now())) returning * into rec;
  update public.lodge_mobile_invoices set paid_cents=paid_cents+amt where id=i.id returning * into i;
  if i.booking_request_id is not null and i.paid_cents=i.total_cents then
   update public.lodge_bookings set payment_status='paid',updated_at=now() where request_id=i.booking_request_id and payment_status='unpaid';
  end if;
  result:=jsonb_build_object('receipt',to_jsonb(rec),'invoice',to_jsonb(i));
 when 'fiscal_prepare' then
  select * into i from public.lodge_mobile_invoices where id=(p_data->>'invoice_id')::uuid;
  if not found or i.total_cents<>i.paid_cents then raise exception 'Fully paid invoice required for sandbox practice'; end if;
  insert into public.lodge_mobile_fiscal_queue(invoice_id,prepared_by) values(i.id,p_actor) on conflict(invoice_id) do nothing;
  select * into f from public.lodge_mobile_fiscal_queue where invoice_id=i.id;
  result:=to_jsonb(f);
 else raise exception 'Unknown mobile operation';
 end case;
 insert into public.lodge_mobile_ops(id,actor,kind,payload,result) values(p_id,p_actor,p_kind,p_data,result);
 return result;
end; $$;
revoke execute on function public.lodge_mobile_actor(uuid),public.lodge_mobile_snapshot(uuid),public.lodge_mobile_apply(uuid,uuid,text,jsonb),public.lodge_guard_mobile_payment() from public,anon,authenticated;
grant execute on function public.lodge_mobile_actor(uuid),public.lodge_mobile_snapshot(uuid),public.lodge_mobile_apply(uuid,uuid,text,jsonb),public.lodge_guard_mobile_payment() to service_role;
commit;
