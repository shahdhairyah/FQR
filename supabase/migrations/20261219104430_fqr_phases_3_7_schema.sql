
begin;
alter table public.restaurants add column if not exists gst_bps integer not null default 0 check (gst_bps between 0 and 2800);
alter table public.restaurants add column if not exists gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z0-9]{13}$');
alter table public.menu_items add column if not exists image_url text;
alter table public.menu_items add column if not exists is_vegetarian boolean not null default true;
alter table public.dining_tables add column if not exists qr_token uuid not null default gen_random_uuid();
alter table public.dining_tables add column if not exists created_at timestamptz not null default now();
create unique index if not exists dining_tables_token_idx on public.dining_tables(qr_token);
create unique index if not exists dining_tables_label_idx on public.dining_tables(outlet_id,lower(label));
alter table public.menu_items add constraint menu_items_restaurant_id_id_unique unique(restaurant_id,id);
create table public.orders(
 id uuid primary key default gen_random_uuid(),
 order_no bigint generated always as identity unique,
 restaurant_id uuid not null references public.restaurants(id),
 outlet_id uuid not null,
 table_id uuid not null references public.dining_tables(id),
 guest_token uuid not null default gen_random_uuid() unique,
 customer_name text check(customer_name is null or length(customer_name)<=80),
 notes text check(notes is null or length(notes)<=500),
 status text not null default 'placed' check(status in('placed','accepted','preparing','ready','served','cancelled')),
 payment_status text not null default 'unpaid' check(payment_status in('unpaid','paid')),
 payment_method text check(payment_method in('cash','cashfree')),
 subtotal_paise bigint not null check(subtotal_paise>=0),
 gst_bps integer not null check(gst_bps between 0 and 2800),
 tax_paise bigint not null check(tax_paise>=0),
 total_paise bigint not null check(total_paise=subtotal_paise+tax_paise),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(restaurant_id,outlet_id) references public.outlets(restaurant_id,id),
 unique(id,restaurant_id)
);
create index orders_restaurant_status_idx on public.orders(restaurant_id,status,created_at desc);
create index orders_outlet_date_idx on public.orders(outlet_id,created_at desc);
create table public.order_items(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null,
 restaurant_id uuid not null,
 menu_item_id uuid not null,
 name text not null,
 quantity integer not null check(quantity between 1 and 30),
 unit_price_paise integer not null check(unit_price_paise>=0),
 line_total_paise bigint generated always as(quantity::bigint * unit_price_paise::bigint) stored,
 created_at timestamptz not null default now(),
 foreign key(order_id,restaurant_id) references public.orders(id,restaurant_id) on delete cascade,
 foreign key(restaurant_id,menu_item_id) references public.menu_items(restaurant_id,id)
);
create index order_items_order_idx on public.order_items(order_id);
create table public.payment_attempts(
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.orders(id),
 provider text not null default 'cashfree' check(provider='cashfree'),
 provider_order_id text not null unique,
 payment_session_id text,
 status text not null default 'initiated' check(status in('initiated','pending','success','failed','cancelled')),
 amount_paise bigint not null check(amount_paise>0),
 gateway_payment_id text,
 gateway_response jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index payment_attempts_order_idx on public.payment_attempts(order_id,created_at desc);
create table public.payment_webhook_events(id text primary key,provider_order_id text,received_at timestamptz not null default now());

alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payment_attempts enable row level security;
alter table public.payment_webhook_events enable row level security;
revoke all on public.orders,public.order_items,public.payment_attempts,public.payment_webhook_events from public,anon,authenticated;
grant select on public.orders,public.order_items,public.payment_attempts to authenticated;
create policy orders_member_read on public.orders for select to authenticated using(fqr_private.is_member(restaurant_id));
create policy order_items_member_read on public.order_items for select to authenticated using(fqr_private.is_member(restaurant_id));
create policy payment_member_read on public.payment_attempts for select to authenticated
 using(exists(select 1 from public.orders o where o.id=order_id and fqr_private.can_manage(o.restaurant_id)));

-- Payment gateway server acts under Supabase service role.
grant select,insert,update on public.orders,public.payment_attempts to service_role;
grant select on public.order_items,public.dining_tables,public.menu_items,public.outlets,public.restaurants to service_role;
grant insert on public.payment_webhook_events to service_role;
grant usage,select on sequence public.orders_order_no_seq to service_role;
do $$ begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='orders') then
 alter publication supabase_realtime add table public.orders;
 end if;
end $$;
commit;