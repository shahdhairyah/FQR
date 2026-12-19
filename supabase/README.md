# Database foundation

Apply the migration in a new Supabase project. It creates restaurants, restaurant memberships, outlets, tables, categories and menu items. Prices are integer paise. Composite foreign keys prevent cross-restaurant category/outlet references.

Create a staff account through Supabase Authentication, copy its UUID, then use the privileged SQL editor to bootstrap a restaurant. Replace the example UUID with the actual Auth user ID.

```sql
with r as (
 insert into public.restaurants(name,slug)
 values ('Example Restaurant','example-restaurant')
 returning id
)
insert into public.restaurant_members(restaurant_id,user_id,role)
select id,'00000000-0000-0000-0000-000000000000'::uuid,'owner' from r;
```

RLS restricts access to restaurant memberships and managers. Anonymous access and membership writes are not allowed. Do not expose the service-role key. Phase 2 must implement privileged invitation and membership operations. QR sessions and orders require separate server-side authorization; they are not included yet.

Before production, run RLS integration tests with at least two restaurants, unauthenticated requests, a staff account, and a manager. Confirm cross-restaurant reads/writes fail and staff cannot modify membership or menus.
