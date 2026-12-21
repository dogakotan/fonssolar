drop function if exists public.save_purchase_request_item_order_no(uuid, text);
drop function if exists public.mark_purchase_request_item_received(uuid, boolean);
alter table public.purchase_request_items drop column if exists order_no;
