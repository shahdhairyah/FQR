begin;
create table public.restaurants (
 id uuid primary key default gen_random_uuid(),
 name text not null check (char_length(trim(name)) between 1 and 120),
 slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 created_at timestamptz not null default now()
);
create table public.restaurant_members (
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 role text not null check (role in ('owner','manager','cashier','kitchen','server')),
 created_at timestamptz not null default now(),
 primary key (restaurant_id,user_id)
);
create index restaurant_members_user_idx on public.restaurant_members(user_id);
create table public.outlets (
 id uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 name text not null check (char_length(trim(name)) between 1 and 120),
 address text,
 created_at timestamptz not null default now(),
 unique (restaurant_id,id)
);
create table public.dining_tables (
 id uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 outlet_id uuid not null,
 label text not null check (char_length(trim(label)) between 1 and 40),
 capacity integer not null default 2 check (capacity between 1 and 100),
 active boolean not null default true,
 foreign key (restaurant_id,outlet_id) references public.outlets(restaurant_id,id) on delete cascade,
 unique(outlet_id,label)
);
create table public.menu_categories (
 id uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 name text not null check (char_length(trim(name)) between 1 and 100),
 sort_order integer not null default 0,
 unique(restaurant_id,id)
);
create table public.menu_items (
 id uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.restaurants(id) on delete cascade,
 category_id uuid not null,
 name text not null check (char_length(trim(name)) between 1 and 120),
 description text not null default '',
 price_paise integer not null check (price_paise >= 0),
 available boolean not null default true,
 foreign key (restaurant_id,category_id) references public.menu_categories(restaurant_id,id) on delete restrict
);
create index outlets_restaurant_idx on public.outlets(restaurant_id);
create index tables_restaurant_idx on public.dining_tables(restaurant_id);
create index categories_restaurant_idx on public.menu_categories(restaurant_id);
create index items_restaurant_idx on public.menu_items(restaurant_id);

-- Private authorization functions: no caller-controlled user id, fixed search path.
create schema if not exists fqr_private;
revoke all on schema fqr_private from public;
grant usage on schema fqr_private to authenticated;
create function fqr_private.is_member(target uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.restaurant_members m where m.restaurant_id=target and m.user_id=(select auth.uid())); $$;
create function fqr_private.can_manage(target uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.restaurant_members m where m.restaurant_id=target and m.user_id=(select auth.uid()) and m.role in ('owner','manager')); $$;
revoke all on function fqr_private.is_member(uuid) from public;
revoke all on function fqr_private.can_manage(uuid) from public;
grant execute on function fqr_private.is_member(uuid), fqr_private.can_manage(uuid) to authenticated;

alter table public.restaurants enable row level security;
alter table public.restaurant_members enable row level security;
alter table public.outlets enable row level security;
alter table public.dining_tables enable row level security;
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;

revoke all on public.restaurants,public.restaurant_members,public.outlets,public.dining_tables,public.menu_categories,public.menu_items from anon,authenticated;
grant select on public.restaurants,public.restaurant_members to authenticated;
grant select,insert,update,delete on public.outlets,public.dining_tables,public.menu_categories,public.menu_items to authenticated;

create policy restaurant_read on public.restaurants for select to authenticated using (fqr_private.is_member(id));
-- Staff cannot grant themselves privileges. Membership changes are server/admin only in phase 1.
create policy membership_read on public.restaurant_members for select to authenticated using (user_id=(select auth.uid()) or fqr_private.can_manage(restaurant_id));

do $$
declare t text;
begin
 foreach t in array array['outlets','dining_tables','menu_categories','menu_items'] loop
  execute format('create policy member_read on public.%I for select to authenticated using (fqr_private.is_member(restaurant_id))',t);
  execute format('create policy manager_insert on public.%I for insert to authenticated with check (fqr_private.can_manage(restaurant_id))',t);
  execute format('create policy manager_update on public.%I for update to authenticated using (fqr_private.can_manage(restaurant_id)) with check (fqr_private.can_manage(restaurant_id))',t);
  execute format('create policy manager_delete on public.%I for delete to authenticated using (fqr_private.can_manage(restaurant_id))',t);
 end loop;
end $$;
commit;
