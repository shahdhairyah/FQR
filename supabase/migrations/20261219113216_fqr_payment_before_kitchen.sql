begin;
-- Payment-first kitchen policy: only paid orders can move into preparation.
-- Keep unpaid orders visible to cashiers for collection, not to kitchen staff.
create or replace function public.update_order_status(p_order uuid,p_status text)
returns void language plpgsql security definer set search_path=''
as $$
declare o public.orders%rowtype;v_role text;
begin
 select * into o from public.orders where id=p_order for update;
 if not found then raise exception 'Order not found.' using errcode='22023';end if;
 v_role:=fqr_private.staff_role(o.restaurant_id);
 if v_role is null then raise exception 'Staff not authorized.' using errcode='42501';end if;
 if p_status not in ('accepted','preparing','ready','served','cancelled') then
  raise exception 'Invalid status.' using errcode='22023';end if;
 -- Even a legitimate kitchen user cannot begin work before confirmed settlement.
 if p_status <> 'cancelled' and o.payment_status <> 'paid' then
  raise exception 'Payment must be confirmed before sending this order to the kitchen.' using errcode='22023';end if;
 if (p_status='cancelled' and (o.status not in ('placed','accepted') or o.payment_status='paid'))
  or (p_status='accepted' and o.status<>'placed')
  or (p_status='preparing' and o.status<>'accepted')
  or (p_status='ready' and o.status<>'preparing')
  or (p_status='served' and o.status<>'ready') then
  raise exception 'Order status transition not allowed.' using errcode='22023';end if;
 if p_status='cancelled' and v_role not in ('owner','manager') then
  raise exception 'Manager required for cancellation.' using errcode='42501';end if;
 update public.orders set status=p_status,updated_at=now() where id=p_order;
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(o.restaurant_id,(select auth.uid()),'order.'||p_status,'order',o.id,
 jsonb_build_object('payment_status',o.payment_status));
end;$$;
revoke all on function public.update_order_status(uuid,text) from public,anon;
grant execute on function public.update_order_status(uuid,text) to authenticated;

-- Payment confirmation is the single kitchen admission event for either method.
-- Logs contain no card/credential data. A trigger ensures Cashfree webhook and
-- cashier RPC follow the same workflow, and records exactly one queue entry.
create or replace function fqr_private.audit_kitchen_admission()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if old.payment_status='unpaid' and new.payment_status='paid' then
  insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
  values(new.restaurant_id,(select auth.uid()),'kitchen.queued','order',new.id,
   jsonb_build_object('order_no',new.order_no,'payment_method',new.payment_method,'total_paise',new.total_paise));
 end if;
 return new;
end;$$;
revoke all on function fqr_private.audit_kitchen_admission() from public,anon,authenticated;
drop trigger if exists fqr_kitchen_admission on public.orders;
create trigger fqr_kitchen_admission after update of payment_status on public.orders
for each row when (old.payment_status is distinct from new.payment_status)
execute function fqr_private.audit_kitchen_admission();
commit;