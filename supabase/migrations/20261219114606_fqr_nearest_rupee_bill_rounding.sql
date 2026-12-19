begin;
alter table public.orders add column if not exists roundoff_paise integer not null default 0;
alter table public.orders drop constraint orders_check;
alter table public.orders add constraint orders_check check (total_paise = subtotal_paise + tax_paise + roundoff_paise);
alter table public.orders add constraint orders_roundoff_paise_check check (roundoff_paise between -49 and 50);
CREATE OR REPLACE FUNCTION public.place_table_order(p_qr_token uuid, p_items jsonb, p_name text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_table public.dining_tables%rowtype;v_tax integer;v_order uuid;v_guest uuid;
 v_subtotal bigint:=0;v_total bigint;v_raw_total bigint;v_tax_amount bigint;v_roundoff bigint;v_qty integer;v_item_id uuid;v_price integer;v_name text;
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
 v_tax_amount:=floor(v_subtotal::numeric*v_tax/10000 + .5)::bigint;
 v_raw_total:=v_subtotal+v_tax_amount;
 v_total:=((v_raw_total+50)/100)*100;
 v_roundoff:=v_total-v_raw_total;
 insert into public.orders(restaurant_id,outlet_id,table_id,customer_name,notes,subtotal_paise,gst_bps,tax_paise,roundoff_paise,total_paise)
 values(v_table.restaurant_id,v_table.outlet_id,v_table.id,nullif(btrim(coalesce(p_name,'')),''),nullif(btrim(coalesce(p_notes,'')),''),v_subtotal,v_tax,v_tax_amount,v_roundoff,v_total)
 returning id,guest_token into v_order,v_guest;
 for v_row in select value from jsonb_array_elements(p_items) loop
  select name,price_paise into v_name,v_price from public.menu_items
    where id=(v_row->>'id')::uuid and restaurant_id=v_table.restaurant_id;
  insert into public.order_items(order_id,restaurant_id,menu_item_id,name,quantity,unit_price_paise)
  values(v_order,v_table.restaurant_id,(v_row->>'id')::uuid,v_name,(v_row->>'quantity')::integer,v_price);
 end loop;
 return jsonb_build_object('id',v_order,'guest_token',v_guest,'total_paise',v_total,'roundoff_paise',v_roundoff,'status','placed','payment_status','unpaid');
end;$function$;
CREATE OR REPLACE FUNCTION public.guest_order_status(p_guest_token uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
select jsonb_build_object('id',o.id,'order_no',o.order_no,'status',o.status,
'payment_status',o.payment_status,'payment_method',o.payment_method,
'subtotal_paise',o.subtotal_paise,'tax_paise',o.tax_paise,'roundoff_paise',o.roundoff_paise,'total_paise',o.total_paise,
'gst_bps',o.gst_bps,'created_at',o.created_at,
'table_label',t.label,'restaurant_name',r.name,
'items',(select coalesce(jsonb_agg(jsonb_build_object('name',i.name,'quantity',i.quantity,'unit_price_paise',i.unit_price_paise,'line_total_paise',i.line_total_paise)),'[]'::jsonb) from public.order_items i where i.order_id=o.id))
from public.orders o join public.dining_tables t on t.id=o.table_id
join public.restaurants r on r.id=o.restaurant_id where o.guest_token=p_guest_token;$function$;
commit;