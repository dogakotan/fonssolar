-- Faz 3: çok kalemli talepte kalem bazlı sipariş no ve "teslim alındı".
-- Yalnızca ekleme: 1 yeni kolon + 2 yeni fonksiyon. Mevcut nesne değişmez.

alter table public.purchase_request_items
  add column if not exists order_no text;

-- Sipariş no: admin / proje yöneticisi, yalnızca onaylı kalem.
create or replace function public.save_purchase_request_item_order_no(p_item_id uuid, p_order_no text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_item public.purchase_request_items%rowtype;
  v_req public.purchase_requests%rowtype;
begin
  if auth.uid() is null or public.get_my_role() not in ('admin', 'proje_yoneticisi') then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;
  select * into v_item from public.purchase_request_items where id = p_item_id for update;
  if not found then raise exception 'Kalem bulunamadı.'; end if;
  select * into v_req from public.purchase_requests where id = v_item.request_id;
  if not v_req.is_multi_item then raise exception 'Yalnızca çok kalemli taleplerde kullanılır.'; end if;
  if not public.has_project_access(v_req.project_id) then raise exception 'Bu projeye erişim yetkiniz yok.'; end if;
  if v_item.approval_status not in ('onaylandi', 'revize_onaylandi') then
    raise exception 'Yalnızca onaylanan kaleme sipariş no girilebilir.';
  end if;
  update public.purchase_request_items set order_no = nullif(btrim(p_order_no), '') where id = p_item_id;
end;
$function$;

-- Teslim alındı: talebi açan şantiye şefi (kendi talebi), admin veya proje yöneticisi; yalnızca onaylı kalem.
create or replace function public.mark_purchase_request_item_received(p_item_id uuid, p_received boolean)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_item public.purchase_request_items%rowtype;
  v_req public.purchase_requests%rowtype;
  v_role text := public.get_my_role();
begin
  if auth.uid() is null or v_role not in ('admin', 'proje_yoneticisi', 'santiye_sefi') then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;
  select * into v_item from public.purchase_request_items where id = p_item_id for update;
  if not found then raise exception 'Kalem bulunamadı.'; end if;
  select * into v_req from public.purchase_requests where id = v_item.request_id;
  if not v_req.is_multi_item then raise exception 'Yalnızca çok kalemli taleplerde kullanılır.'; end if;
  if not public.has_project_access(v_req.project_id) then raise exception 'Bu projeye erişim yetkiniz yok.'; end if;
  if v_role = 'santiye_sefi' and v_req.requested_by is distinct from auth.uid() then
    raise exception 'Yalnızca kendi talebinizdeki kalemi teslim alındı yapabilirsiniz.';
  end if;
  if v_item.approval_status not in ('onaylandi', 'revize_onaylandi') then
    raise exception 'Yalnızca onaylanan kalem teslim alınabilir.';
  end if;
  update public.purchase_request_items
  set received_at = case when p_received then now() else null end
  where id = p_item_id;
end;
$function$;

revoke all on function public.save_purchase_request_item_order_no(uuid, text) from public, anon;
revoke all on function public.mark_purchase_request_item_received(uuid, boolean) from public, anon;
grant execute on function public.save_purchase_request_item_order_no(uuid, text) to authenticated;
grant execute on function public.mark_purchase_request_item_received(uuid, boolean) to authenticated;
