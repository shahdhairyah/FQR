begin;

alter table public.staff_profiles
add column if not exists email_confirmed boolean not null default false;

update public.staff_profiles profile
set email_confirmed = (account.email_confirmed_at is not null)
from auth.users account
where profile.id = account.id;

create or replace function fqr_private.sync_staff_profile()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 insert into public.staff_profiles(id,email,display_name,email_confirmed)
 values (
  new.id,
  coalesce(new.email,''),
  coalesce(nullif(btrim(new.raw_user_meta_data->>'full_name'),''),split_part(coalesce(new.email,''),'@',1)),
  new.email_confirmed_at is not null
 )
 on conflict (id) do update
 set email=excluded.email, email_confirmed=excluded.email_confirmed;
 return new;
end;
$$;

drop trigger if exists on_fqr_auth_user_confirmed on auth.users;
create trigger on_fqr_auth_user_confirmed
after update of email_confirmed_at on auth.users
for each row when (old.email_confirmed_at is distinct from new.email_confirmed_at)
execute function fqr_private.sync_staff_profile();

commit;
