drop function if exists public.create_purchase_request_multi(text,text,text,uuid,jsonb,text,date,text,text,text);
alter table public.purchase_request_items drop constraint if exists purchase_request_items_approval_status_check;
alter table public.purchase_request_items
  drop column if exists item_no, drop column if exists description, drop column if exists brand,
  drop column if exists usage_area, drop column if exists requester_note, drop column if exists approval_status,
  drop column if exists approved_qty, drop column if exists pm_note, drop column if exists supplier_name,
  drop column if exists freight_price, drop column if exists expected_delivery,
  drop column if exists purchasing_note, drop column if exists received_at;
alter table public.purchase_requests
  drop column if exists needed_by, drop column if exists receiver_name, drop column if exists contact_phone;
