begin;
create or replace function public.record_cash_payment(p_order uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare o public.orders%rowtype;v_role text;
begin
 select * into o from public.orders where id=p_order for update;
 if not found then raise exception 'Order not found.' using errcode='22023';end if;
 v_role:=fqr_private.staff_role(o.restaurant_id);
 if coalesce(v_role,'') not in ('owner','manager','cashier') then raise exception 'Cashier access required.' using errcode='42501';end if;
 if o.payment_status='paid' or o.status='cancelled' then raise exception 'Order already paid or cancelled.' using errcode='22023';end if;
 update public.orders set payment_status='paid',payment_method='cash',updated_at=now() where id=p_order;
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(o.restaurant_id,(select auth.uid()),'payment.cash_recorded','order',o.id,
 jsonb_build_object('amount_paise',o.total_paise));
end;$$;
revoke all on function public.record_cash_payment(uuid) from public,anon;
grant execute on function public.record_cash_payment(uuid) to authenticated;
commit;