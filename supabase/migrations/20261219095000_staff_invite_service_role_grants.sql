begin;
-- Staff invitation Edge Function uses Supabase's service role for account creation
-- and limited restaurant membership reads and writes.
-- Service role bypasses RLS but still requires explicit GRANTs for Data API tables.
grant usage on schema public to service_role;
grant select, insert on table public.restaurant_members to service_role;
grant select on table public.staff_profiles to service_role;
grant select, insert on table public.activity_logs to service_role;
commit;
