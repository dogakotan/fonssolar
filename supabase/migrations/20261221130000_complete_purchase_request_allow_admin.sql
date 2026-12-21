-- Admin de eski tek kalemli talebi tamamlayabilsin; NULL rol artık reddedilir.
CREATE OR REPLACE FUNCTION public.complete_project_manager_purchase_request(p_request_id uuid, p_supplier_id uuid DEFAULT NULL::uuid, p_delivery_status text DEFAULT 'tam'::text, p_delivery_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor uuid := auth.uid();
  v_request public.purchase_requests%rowtype;
begin
  if v_actor is null then
    raise exception 'Oturum açmanız gerekiyor.';
  end if;

  if coalesce(public.get_my_role(), '') not in ('proje_yoneticisi', 'admin') then
    raise exception 'Bu işlemi yalnızca proje yöneticisi veya admin tamamlayabilir.';
  end if;

  if p_delivery_status not in ('tam', 'eksik', 'hasarli') then
    raise exception 'Geçersiz teslimat durumu.';
  end if;

  if p_delivery_status <> 'tam' and coalesce(trim(p_delivery_note), '') = '' then
    raise exception 'Eksik veya hasarlı teslimatta açıklama zorunludur.';
  end if;

  select * into v_request
  from public.purchase_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'Satın alma talebi bulunamadı.';
  end if;

  if not public.has_project_access(v_request.project_id) then
    raise exception 'Bu projeye erişim yetkiniz yok.';
  end if;

  if v_request.status <> 'onaylandi' then
    raise exception 'Yalnızca proje yöneticisinde bekleyen talepler tamamlanabilir.';
  end if;

  if p_supplier_id is not null and not exists (select 1 from public.suppliers where id = p_supplier_id) then
    raise exception 'Seçilen tedarikçi bulunamadı.';
  end if;

  update public.purchase_requests
  set status = 'satin_alindi',
      purchase_date = coalesce(purchase_date, current_date),
      purchased_by = v_actor,
      supplier_id = coalesce(p_supplier_id, supplier_id),
      delivery_status = p_delivery_status,
      delivery_note = nullif(trim(p_delivery_note), ''),
      updated_at = now()
  where id = p_request_id;

  return jsonb_build_object(
    'request_id', p_request_id,
    'project_id', v_request.project_id,
    'status', 'satin_alindi'
  );
end;
$function$;
