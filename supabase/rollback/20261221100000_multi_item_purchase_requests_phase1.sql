-- Eski tek kalem trigger fonksiyonu geri konur
create or replace function public.enforce_one_item_per_purchase_request()
returns trigger
language plpgsql
security invoker
set search_path to 'public'
as $function$
begin
  perform 1
  from public.purchase_requests
  where id = new.request_id
  for update;

  if not found then
    raise exception 'Satın alma talebi bulunamadı.';
  end if;

  if exists (
    select 1
    from public.purchase_request_items
    where request_id = new.request_id
  ) then
    raise exception 'Her satın alma talebinde yalnızca bir kalem bulunabilir.';
  end if;

  return new;
end;
$function$;
drop function if exists public.create_purchase_request_multi(text,text,text,uuid,jsonb,text,date,text,text,text);
alter table public.purchase_request_items drop constraint if exists purchase_request_items_approval_status_check;
alter table public.purchase_request_items
  drop column if exists item_no, drop column if exists description, drop column if exists brand,
  drop column if exists usage_area, drop column if exists requester_note, drop column if exists approval_status,
  drop column if exists approved_qty, drop column if exists pm_note, drop column if exists supplier_name,
  drop column if exists freight_price, drop column if exists expected_delivery,
  drop column if exists purchasing_note, drop column if exists received_at;
alter table public.purchase_requests
  drop column if exists is_multi_item, drop column if exists needed_by, drop column if exists receiver_name, drop column if exists contact_phone;
