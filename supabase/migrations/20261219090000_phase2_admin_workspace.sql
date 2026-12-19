begin;

-- Shared staff profiles: no browser access to auth.users or arbitrary staff details.
create table public.staff_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  created_at timestamptz not null default now()
);
create index staff_profiles_email_idx on public.staff_profiles (lower(email));

create table public.activity_logs (
  id bigint generated always as identity primary key,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_logs_restaurant_created_idx on public.activity_logs (restaurant_id,created_at desc);
alter table public.staff_profiles enable row level security;
alter table public.activity_logs enable row level security;
revoke all on public.staff_profiles, public.activity_logs from anon,authenticated;
grant select on public.staff_profiles, public.activity_logs to authenticated;

create function fqr_private.shares_restaurant(target_user uuid)
returns boolean language sql stable security definer set search_path=''
as $$
 select exists (
  select 1 from public.restaurant_members mine
  join public.restaurant_members theirs on mine.restaurant_id=theirs.restaurant_id
  where mine.user_id=(select auth.uid()) and theirs.user_id=target_user
 );
$$;
revoke all on function fqr_private.shares_restaurant(uuid) from public;
grant execute on function fqr_private.shares_restaurant(uuid) to authenticated;

create policy staff_profile_read on public.staff_profiles for select to authenticated
 using (id=(select auth.uid()) or fqr_private.shares_restaurant(id));
create policy activity_manager_read on public.activity_logs for select to authenticated
 using (fqr_private.can_manage(restaurant_id));

create function fqr_private.sync_staff_profile()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 insert into public.staff_profiles(id,email,display_name)
 values (new.id,coalesce(new.email,''),coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'),''),split_part(coalesce(new.email,''),'@',1)))
 on conflict (id) do update set email=excluded.email;
 return new;
end;
$$;
revoke all on function fqr_private.sync_staff_profile() from public;
create trigger on_fqr_auth_user_created after insert on auth.users for each row
 execute function fqr_private.sync_staff_profile();
create trigger on_fqr_auth_user_email_changed after update of email on auth.users for each row
 when (old.email is distinct from new.email)
 execute function fqr_private.sync_staff_profile();
insert into public.staff_profiles(id,email,display_name)
select id,coalesce(email,''),coalesce(nullif(btrim(raw_user_meta_data->>'full_name'),''),split_part(coalesce(email,''),'@',1))
from auth.users on conflict (id) do nothing;

-- Private privileged operations; exposed RPC wrappers below run as invoker.
create function fqr_private.bootstrap_restaurant(p_name text,p_slug text,p_outlet_name text,p_address text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid := (select auth.uid()); v_restaurant uuid;
begin
 if v_user is null or not exists (
   select 1 from auth.users u where u.id=v_user
   and lower(u.email)='admin@shahdhairyah.in' and u.email_confirmed_at is not null
 ) then raise exception 'Only the verified FQR administrator can initialize the restaurant.' using errcode='42501'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('fqr:first-restaurant'));
 if exists(select 1 from public.restaurants) then
  raise exception 'Initial setup has already been completed.' using errcode='42501';
 end if;
 if p_name is null or pg_catalog.char_length(btrim(p_name)) not between 2 and 120
   or p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
   or pg_catalog.char_length(p_slug)>80
   or p_outlet_name is null or pg_catalog.char_length(btrim(p_outlet_name)) not between 2 and 120 then
    raise exception 'Enter a valid restaurant name, slug and outlet name.' using errcode='22023';
 end if;
 insert into public.restaurants(name,slug) values (btrim(p_name),p_slug) returning id into v_restaurant;
 insert into public.restaurant_members(restaurant_id,user_id,role) values(v_restaurant,v_user,'owner');
 insert into public.outlets(restaurant_id,name,address)
 values(v_restaurant,btrim(p_outlet_name),nullif(btrim(coalesce(p_address,'')),''));
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(v_restaurant,v_user,'restaurant.created','restaurant',v_restaurant,pg_catalog.jsonb_build_object('name',btrim(p_name)));
 return v_restaurant;
end;
$$;

create function fqr_private.add_staff(p_restaurant uuid,p_email text,p_role text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_actor uuid := (select auth.uid()); v_target uuid;
begin
 if v_actor is null or not exists(select 1 from public.restaurant_members m where m.restaurant_id=p_restaurant and m.user_id=v_actor and m.role='owner') then
  raise exception 'Only the restaurant owner can add staff.' using errcode='42501'; end if;
 if p_role not in ('manager','cashier','kitchen','server') or p_email is null
    or pg_catalog.char_length(p_email)>320 or btrim(p_email) = '' then
  raise exception 'Invalid staff email or role.' using errcode='22023'; end if;
 select u.id into v_target from auth.users u
 where lower(u.email)=lower(btrim(p_email)) and u.email_confirmed_at is not null;
 if v_target is null then raise exception 'No confirmed account exists for this email. Create it in Supabase Authentication first.' using errcode='22023'; end if;
 insert into public.restaurant_members(restaurant_id,user_id,role) values(p_restaurant,v_target,p_role)
 on conflict (restaurant_id,user_id) do nothing;
 if not found then raise exception 'This person is already on the restaurant team.' using errcode='23505'; end if;
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(p_restaurant,v_actor,'staff.added','staff',v_target,pg_catalog.jsonb_build_object('role',p_role));
 return v_target;
end;
$$;

create function fqr_private.change_staff_role(p_restaurant uuid,p_user uuid,p_role text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_actor uuid := (select auth.uid());
begin
 if v_actor is null or not exists(select 1 from public.restaurant_members m where m.restaurant_id=p_restaurant and m.user_id=v_actor and m.role='owner') then
  raise exception 'Only the restaurant owner can change staff roles.' using errcode='42501'; end if;
 if p_role not in ('manager','cashier','kitchen','server') then
  raise exception 'Invalid staff role.' using errcode='22023'; end if;
 update public.restaurant_members set role=p_role
 where restaurant_id=p_restaurant and user_id=p_user and role <> 'owner';
 if not found then raise exception 'Staff member was not found or is protected.' using errcode='22023'; end if;
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(p_restaurant,v_actor,'staff.role_changed','staff',p_user,pg_catalog.jsonb_build_object('role',p_role));
end;
$$;

create function fqr_private.remove_staff(p_restaurant uuid,p_user uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_actor uuid := (select auth.uid());
begin
 if v_actor is null or not exists(select 1 from public.restaurant_members m where m.restaurant_id=p_restaurant and m.user_id=v_actor and m.role='owner') then
  raise exception 'Only the restaurant owner can remove staff.' using errcode='42501'; end if;
 delete from public.restaurant_members where restaurant_id=p_restaurant and user_id=p_user and role <> 'owner';
 if not found then raise exception 'Staff member was not found or is protected.' using errcode='22023'; end if;
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(p_restaurant,v_actor,'staff.removed','staff',p_user,'{}'::jsonb);
end;
$$;

create function fqr_private.rename_restaurant(p_restaurant uuid,p_name text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_actor uuid := (select auth.uid());
begin
 if v_actor is null or not exists(select 1 from public.restaurant_members m where m.restaurant_id=p_restaurant and m.user_id=v_actor and m.role='owner') then
  raise exception 'Only the owner can edit restaurant details.' using errcode='42501'; end if;
 if p_name is null or pg_catalog.char_length(btrim(p_name)) not between 2 and 120 then
  raise exception 'Restaurant name must contain 2–120 characters.' using errcode='22023'; end if;
 update public.restaurants set name=btrim(p_name) where id=p_restaurant;
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(p_restaurant,v_actor,'restaurant.renamed','restaurant',p_restaurant,pg_catalog.jsonb_build_object('name',btrim(p_name)));
end;
$$;

create function fqr_private.audit_outlet() returns trigger language plpgsql security definer set search_path=''
as $$
declare r public.outlets; v_action text;
begin
 if tg_op='DELETE' then r:=old; v_action:='outlet.deleted';
 elsif tg_op='INSERT' then r:=new; v_action:='outlet.created';
 else r:=new; v_action:='outlet.updated'; end if;
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(r.restaurant_id,(select auth.uid()),v_action,'outlet',r.id,pg_catalog.jsonb_build_object('name',r.name));
 if tg_op='DELETE' then return old; else return new; end if;
end;
$$;
revoke all on function fqr_private.audit_outlet() from public;
create trigger outlet_activity after insert or update or delete on public.outlets
for each row execute function fqr_private.audit_outlet();

revoke all on function fqr_private.bootstrap_restaurant(text,text,text,text) from public;
revoke all on function fqr_private.add_staff(uuid,text,text) from public;
revoke all on function fqr_private.change_staff_role(uuid,uuid,text) from public;
revoke all on function fqr_private.remove_staff(uuid,uuid) from public;
revoke all on function fqr_private.rename_restaurant(uuid,text) from public;
grant execute on function fqr_private.bootstrap_restaurant(text,text,text,text) to authenticated;
grant execute on function fqr_private.add_staff(uuid,text,text) to authenticated;
grant execute on function fqr_private.change_staff_role(uuid,uuid,text) to authenticated;
grant execute on function fqr_private.remove_staff(uuid,uuid) to authenticated;
grant execute on function fqr_private.rename_restaurant(uuid,text) to authenticated;

create function public.bootstrap_restaurant(p_name text,p_slug text,p_outlet_name text,p_address text)
returns uuid language sql security invoker set search_path=''
as $$ select fqr_private.bootstrap_restaurant($1,$2,$3,$4) $$;
create function public.add_restaurant_staff(p_restaurant uuid,p_email text,p_role text)
returns uuid language sql security invoker set search_path=''
as $$ select fqr_private.add_staff($1,$2,$3) $$;
create function public.change_restaurant_staff_role(p_restaurant uuid,p_user uuid,p_role text)
returns void language sql security invoker set search_path=''
as $$ select fqr_private.change_staff_role($1,$2,$3) $$;
create function public.remove_restaurant_staff(p_restaurant uuid,p_user uuid)
returns void language sql security invoker set search_path=''
as $$ select fqr_private.remove_staff($1,$2) $$;
create function public.rename_restaurant(p_restaurant uuid,p_name text)
returns void language sql security invoker set search_path=''
as $$ select fqr_private.rename_restaurant($1,$2) $$;
revoke all on function public.bootstrap_restaurant(text,text,text,text) from public,anon;
revoke all on function public.add_restaurant_staff(uuid,text,text) from public,anon;
revoke all on function public.change_restaurant_staff_role(uuid,uuid,text) from public,anon;
revoke all on function public.remove_restaurant_staff(uuid,uuid) from public,anon;
revoke all on function public.rename_restaurant(uuid,text) from public,anon;
grant execute on function public.bootstrap_restaurant(text,text,text,text) to authenticated;
grant execute on function public.add_restaurant_staff(uuid,text,text) to authenticated;
grant execute on function public.change_restaurant_staff_role(uuid,uuid,text) to authenticated;
grant execute on function public.remove_restaurant_staff(uuid,uuid) to authenticated;
grant execute on function public.rename_restaurant(uuid,text) to authenticated;

commit;
