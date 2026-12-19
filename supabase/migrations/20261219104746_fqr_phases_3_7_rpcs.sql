
begin;

create or replace function fqr_private.staff_role(p_restaurant uuid)
returns text language sql stable security definer set search_path=''
as $$select m.role from public.restaurant_members m where m.restaurant_id=p_restaurant and m.user_id=(select auth.uid()) limit 1$$;
revoke all on function fqr_private.staff_role(uuid) from public,anon;
grant execute on function fqr_private.staff_role(uuid) to authenticated;

create function public.table_catalog(p_qr_token uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare result jsonb;
begin
 select jsonb_build_object(
 'table',jsonb_build_object('id',t.id,'label',t.label,'capacity',t.capacity),
 'restaurant',jsonb_build_object('name',r.name,'slug',r.slug,'gst_bps',r.gst_bps),
 'outlet',jsonb_build_object('name',o.name,'address',o.address),
 'categories',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'sort_order',c.sort_order) order by c.sort_order,c.name) from public.menu_categories c where c.restaurant_id=r.id),'[]'::jsonb),
 'items',coalesce((select jsonb_agg(jsonb_build_object('id',i.id,'category_id',i.category_id,'name',i.name,'description',i.description,'price_paise',i.price_paise,'image_url',i.image_url,'is_vegetarian',i.is_vegetarian) order by i.name) from public.menu_items i where i.restaurant_id=r.id and i.available),'[]'::jsonb)
 ) into result
 from public.dining_tables t join public.restaurants r on r.id=t.restaurant_id
 join public.outlets o on o.id=t.outlet_id
 where t.qr_token=p_qr_token and t.active=true;
 return result;
end;$$;

create function public.place_table_order(p_qr_token uuid,p_items jsonb,p_name text default null,p_notes text default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_table public.dining_tables%rowtype;v_tax integer;v_order uuid;v_guest uuid;
 v_subtotal bigint:=0;v_total bigint;v_qty integer;v_item_id uuid;v_price integer;v_name text;
 v_row jsonb;v_count integer;v_exists int;
begin
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items) not between 1 and 40 then
 raise exception 'Choose between 1 and 40 menu items.' using errcode='22023';end if;
 if length(coalesce(p_name,''))>80 or length(coalesce(p_notes,''))>500 then
 raise exception 'Customer name or notes are too long.' using errcode='22023';end if;
 select * into v_table from public.dining_tables where qr_token=p_qr_token and active=true;
 if not found then raise exception 'Table unavailable. Ask staff for a fresh QR code.' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_table.id::text));
 select count(*) into v_exists from public.orders where table_id=v_table.id and created_at>now()-interval '1 minute';
 if v_exists>=10 then raise exception 'Too many orders for this table. Please retry shortly.' using errcode='22023';end if;
 select r.gst_bps into v_tax from public.restaurants r where r.id=v_table.restaurant_id;
 for v_row in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(v_row)<>'object' or coalesce(v_row->>'id','') !~ '^[0-9a-fA-F-]{36}$'
    or coalesce(v_row->>'quantity','') !~ '^[0-9]{1,2}$' then
    raise exception 'Invalid order item.' using errcode='22023';end if;
  v_qty:=(v_row->>'quantity')::integer;v_item_id:=(v_row->>'id')::uuid;
  if v_qty<1 or v_qty>30 then raise exception 'Quantity must be between 1 and 30.' using errcode='22023';end if;
  select count(*) into v_count from jsonb_array_elements(p_items) i where i.value->>'id'=v_item_id::text;
  if v_count>1 then raise exception 'Duplicate dish. Combine quantities.' using errcode='22023';end if;
  select price_paise into v_price from public.menu_items
    where id=v_item_id and restaurant_id=v_table.restaurant_id and available=true;
  if not found then raise exception 'An item is unavailable. Refresh the menu.' using errcode='22023';end if;
  v_subtotal:=v_subtotal + v_qty::bigint*v_price::bigint;
  if v_subtotal>100000000 then raise exception 'Order total exceeds supported limit.' using errcode='22023';end if;
 end loop;
 v_total:=v_subtotal+floor(v_subtotal::numeric*v_tax/10000 + .5)::bigint;
 insert into public.orders(restaurant_id,outlet_id,table_id,customer_name,notes,subtotal_paise,gst_bps,tax_paise,total_paise)
 values(v_table.restaurant_id,v_table.outlet_id,v_table.id,nullif(btrim(coalesce(p_name,'')),''),nullif(btrim(coalesce(p_notes,'')),''),v_subtotal,v_tax,v_total-v_subtotal,v_total)
 returning id,guest_token into v_order,v_guest;
 for v_row in select value from jsonb_array_elements(p_items) loop
  select name,price_paise into v_name,v_price from public.menu_items
    where id=(v_row->>'id')::uuid and restaurant_id=v_table.restaurant_id;
  insert into public.order_items(order_id,restaurant_id,menu_item_id,name,quantity,unit_price_paise)
  values(v_order,v_table.restaurant_id,(v_row->>'id')::uuid,v_name,(v_row->>'quantity')::integer,v_price);
 end loop;
 return jsonb_build_object('id',v_order,'guest_token',v_guest,'total_paise',v_total,'status','placed','payment_status','unpaid');
end;$$;

create function public.guest_order_status(p_guest_token uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
select jsonb_build_object('id',o.id,'order_no',o.order_no,'status',o.status,
'payment_status',o.payment_status,'payment_method',o.payment_method,
'subtotal_paise',o.subtotal_paise,'tax_paise',o.tax_paise,'total_paise',o.total_paise,
'gst_bps',o.gst_bps,'created_at',o.created_at,
'table_label',t.label,'restaurant_name',r.name,
'items',(select coalesce(jsonb_agg(jsonb_build_object('name',i.name,'quantity',i.quantity,'unit_price_paise',i.unit_price_paise,'line_total_paise',i.line_total_paise)),'[]'::jsonb) from public.order_items i where i.order_id=o.id))
from public.orders o join public.dining_tables t on t.id=o.table_id
join public.restaurants r on r.id=o.restaurant_id where o.guest_token=p_guest_token;$$;

create function public.update_order_status(p_order uuid,p_status text)
returns void language plpgsql security definer set search_path=''
as $$
declare o public.orders%rowtype;v_role text;
begin
 select * into o from public.orders where id=p_order for update;
 if not found then raise exception 'Order not found.' using errcode='22023';end if;
 v_role:=fqr_private.staff_role(o.restaurant_id);
 if v_role is null then raise exception 'Staff not authorized.' using errcode='42501';end if;
 if p_status not in ('accepted','preparing','ready','served','cancelled') then raise exception 'Invalid status.' using errcode='22023';end if;
 if (p_status='cancelled' and (o.status not in ('placed','accepted') or o.payment_status='paid'))
  or (p_status='accepted' and o.status<>'placed')
  or (p_status='preparing' and o.status<>'accepted')
  or (p_status='ready' and o.status<>'preparing')
  or (p_status='served' and o.status<>'ready') then
  raise exception 'Order status transition not allowed.' using errcode='22023';end if;
 if p_status='cancelled' and v_role not in ('owner','manager') then raise exception 'Manager required for cancellation.' using errcode='42501';end if;
 update public.orders set status=p_status,updated_at=now() where id=p_order;
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(o.restaurant_id,(select auth.uid()),'order.'||p_status,'order',o.id,'{}'::jsonb);
end;$$;

create function public.record_cash_payment(p_order uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare o public.orders%rowtype;v_role text;
begin
 select * into o from public.orders where id=p_order for update;
 if not found then raise exception 'Order not found.' using errcode='22023';end if;
 v_role:=fqr_private.staff_role(o.restaurant_id);
 if v_role not in ('owner','manager','cashier') then raise exception 'Cashier access required.' using errcode='42501';end if;
 if o.payment_status='paid' or o.status='cancelled' then raise exception 'Order already paid or cancelled.' using errcode='22023';end if;
 update public.orders set payment_status='paid',payment_method='cash',updated_at=now() where id=p_order;
 insert into public.activity_logs(restaurant_id,actor_id,action,entity_type,entity_id,details)
 values(o.restaurant_id,(select auth.uid()),'payment.cash_recorded','order',o.id,
 jsonb_build_object('amount_paise',o.total_paise));
end;$$;

create function public.configure_restaurant_tax(p_restaurant uuid,p_gst_bps integer,p_gstin text default null)
returns void language plpgsql security definer set search_path=''
as $$
begin
 if coalesce(fqr_private.staff_role(p_restaurant),'')<>'owner' then raise exception 'Owner required.' using errcode='42501';end if;
 if p_gst_bps not between 0 and 2800 or (p_gstin is not null and p_gstin !~ '^[0-9]{2}[A-Z0-9]{13}$') then
 raise exception 'Invalid GST configuration.' using errcode='22023';end if;
 update public.restaurants set gst_bps=p_gst_bps,gstin=p_gstin where id=p_restaurant;
end;$$;

revoke all on function public.table_catalog(uuid),public.place_table_order(uuid,jsonb,text,text),
 public.guest_order_status(uuid),public.update_order_status(uuid,text),public.record_cash_payment(uuid),
 public.configure_restaurant_tax(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.table_catalog(uuid),public.place_table_order(uuid,jsonb,text,text),
 public.guest_order_status(uuid) to anon,authenticated;
grant execute on function public.update_order_status(uuid,text),public.record_cash_payment(uuid),
 public.configure_restaurant_tax(uuid,integer,text) to authenticated;
commit;