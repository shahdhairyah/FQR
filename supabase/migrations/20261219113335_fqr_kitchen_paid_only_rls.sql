begin;
-- Kitchen staff can only read payment-confirmed tickets and their line items.
-- Owners, managers, cashiers and servers keep their existing restaurant-scoped view.
drop policy if exists orders_member_read on public.orders;
create policy orders_member_read on public.orders for select to authenticated
 using (
  fqr_private.is_member(restaurant_id)
  and (
   coalesce(fqr_private.staff_role(restaurant_id),'') <> 'kitchen'
   or payment_status='paid'
  )
 );
drop policy if exists order_items_member_read on public.order_items;
create policy order_items_member_read on public.order_items for select to authenticated
 using (
  fqr_private.is_member(restaurant_id)
  and exists (
    select 1 from public.orders o
    where o.id=order_id and o.restaurant_id=order_items.restaurant_id
  )
 );
commit;