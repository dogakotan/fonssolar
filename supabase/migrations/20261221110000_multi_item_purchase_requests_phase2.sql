-- Faz 2: çok kalemli talepte kalem bazlı PM onayı ve satınalma fiyat girişi.
-- Yalnızca yeni fonksiyon ekler; mevcut tablo/fonksiyon/trigger değişmez.

create or replace function public.review_purchase_request_items(p_request_id uuid, p_decisions jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_req public.purchase_requests%rowtype;
  v_d jsonb;
  v_item public.purchase_request_items%rowtype;
  v_status text;
  v_qty numeric;
begin
  if auth.uid() is null or public.get_my_role() not in ('admin', 'proje_yoneticisi') then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;

  select * into v_req from public.purchase_requests where id = p_request_id for update;
  if not found then raise exception 'Talep bulunamadı.'; end if;
  if not public.has_project_access(v_req.project_id) then raise exception 'Bu projeye erişim yetkiniz yok.'; end if;
  if not v_req.is_multi_item then raise exception 'Kalem bazlı onay yalnızca çok kalemli taleplerde kullanılır.'; end if;
  if v_req.status <> 'teklif_toplama' then raise exception 'Talep bu aşamada kalem onayına açık değil.'; end if;
  if p_decisions is null or jsonb_typeof(p_decisions) <> 'array' or jsonb_array_length(p_decisions) = 0 then
    raise exception 'Karar listesi boş.';
  end if;

  for v_d in select * from jsonb_array_elements(p_decisions) loop
    select * into v_item from public.purchase_request_items
      where id = (v_d->>'item_id')::uuid and request_id = p_request_id for update;
    if not found then raise exception 'Kalem bu talebe ait değil.'; end if;

    v_status := v_d->>'status';
    if v_status not in ('onaylandi', 'revize_onaylandi', 'reddedildi') then
      raise exception 'Geçersiz onay durumu.';
    end if;
    v_qty := nullif(v_d->>'approved_qty', '')::numeric;
    if v_status = 'revize_onaylandi' and coalesce(v_qty, 0) <= 0 then
      raise exception 'Revize onayda onaylanan miktar zorunludur.';
    end if;
    if v_status = 'reddedildi' and coalesce(btrim(v_d->>'note'), '') = '' then
      raise exception 'Reddedilen kalem için not zorunludur.';
    end if;

    update public.purchase_request_items
    set approval_status = v_status,
        approved_qty = case v_status when 'revize_onaylandi' then v_qty when 'onaylandi' then quantity else null end,
        pm_note = nullif(btrim(v_d->>'note'), '')
    where id = v_item.id;
  end loop;
end;
$function$;

create or replace function public.save_purchase_request_item_pricing(p_request_id uuid, p_pricing jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_req public.purchase_requests%rowtype;
  v_p jsonb;
  v_item public.purchase_request_items%rowtype;
begin
  if auth.uid() is null or public.get_my_role() not in ('admin', 'proje_yoneticisi') then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;

  select * into v_req from public.purchase_requests where id = p_request_id for update;
  if not found then raise exception 'Talep bulunamadı.'; end if;
  if not public.has_project_access(v_req.project_id) then raise exception 'Bu projeye erişim yetkiniz yok.'; end if;
  if not v_req.is_multi_item then raise exception 'Kalem fiyatı yalnızca çok kalemli taleplerde kullanılır.'; end if;
  if p_pricing is null or jsonb_typeof(p_pricing) <> 'array' or jsonb_array_length(p_pricing) = 0 then
    raise exception 'Fiyat listesi boş.';
  end if;

  for v_p in select * from jsonb_array_elements(p_pricing) loop
    select * into v_item from public.purchase_request_items
      where id = (v_p->>'item_id')::uuid and request_id = p_request_id for update;
    if not found then raise exception 'Kalem bu talebe ait değil.'; end if;
    if v_item.approval_status not in ('onaylandi', 'revize_onaylandi') then
      raise exception 'Yalnızca onaylanan kalemlere fiyat girilebilir.';
    end if;
    if coalesce(nullif(v_p->>'unit_price', '')::numeric, 0) < 0
       or coalesce(nullif(v_p->>'freight_price', '')::numeric, 0) < 0 then
      raise exception 'Fiyatlar negatif olamaz.';
    end if;

    update public.purchase_request_items
    set supplier_name = nullif(btrim(v_p->>'supplier_name'), ''),
        unit_price = nullif(v_p->>'unit_price', '')::numeric,
        freight_price = nullif(v_p->>'freight_price', '')::numeric,
        expected_delivery = nullif(v_p->>'expected_delivery', '')::date,
        purchasing_note = nullif(btrim(v_p->>'note'), '')
    where id = v_item.id;
  end loop;
end;
$function$;

revoke all on function public.review_purchase_request_items(uuid, jsonb) from public, anon;
revoke all on function public.save_purchase_request_item_pricing(uuid, jsonb) from public, anon;
grant execute on function public.review_purchase_request_items(uuid, jsonb) to authenticated;
grant execute on function public.save_purchase_request_item_pricing(uuid, jsonb) to authenticated;
