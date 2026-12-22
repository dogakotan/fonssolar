-- Ters SQL: 20261222150000_quantity_agreement_and_plan_owner
-- Mutabakatta bekleyen kalem varsa önce müdür kararına ('bekliyor') döner.
begin;
update public.purchase_request_items set approval_status = 'bekliyor' where approval_status = 'mutabakat';
drop function public.respond_purchase_request_items(uuid, jsonb);

create or replace function public.review_purchase_request_items(p_request_id uuid, p_decisions jsonb) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_req public.purchase_requests%rowtype;
  v_d jsonb;
  v_item public.purchase_request_items%rowtype;
  v_status text;
  v_qty numeric;
  v_ok int;
  v_no int;
  v_wait int;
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

  select count(*) filter (where approval_status in ('onaylandi', 'revize_onaylandi')),
         count(*) filter (where approval_status = 'reddedildi'),
         count(*) filter (where approval_status = 'bekliyor')
    into v_ok, v_no, v_wait
  from public.purchase_request_items where request_id = p_request_id;
  if v_wait = 0 then
    if v_ok = 0 then
      perform public.fn_notify_request('talep_sahibi', p_request_id, 'status_changed', 'Talebiniz reddedildi');
    else
      perform public.fn_notify_request('talep_sahibi', p_request_id, 'approved', 'Talebiniz onaylandı',
        v_ok || ' kalem onaylandı' || case when v_no > 0 then ', ' || v_no || ' kalem reddedildi' else '' end);
      perform public.fn_notify_request('satin_alma', p_request_id, 'approved', 'Teklif toplanacak talep', v_ok || ' kalem');
    end if;
  end if;
end;
$function$;

create or replace function public.fn_ticket_line(p_no integer, p_project_id text) returns text
language sql stable security definer set search_path to 'public' as $$
  select 'SRN-' || lpad(p_no::text, 3, '0') || ' · ' || public.fn_project_name(p_project_id);
$$;
do $do$
declare
  v record;
  v_def text;
begin
  for v in select * from (values
    ('public.submit_purchase_offers(uuid)', $q$approval_status in ('bekliyor', 'mutabakat')$q$, $q$approval_status = 'bekliyor'$q$),
    ('public.save_project_plan(text,jsonb)', $q$not in ('admin', 'proje_yoneticisi')$q$, $q$not in ('admin', 'proje_yoneticisi', 'tasarim_muhendisi')$q$),
    ('public.add_task_progress(uuid,numeric,text,date)', $q$not in ('santiye_sefi', 'proje_yoneticisi', 'admin')$q$, $q$not in ('santiye_sefi', 'proje_yoneticisi', 'tasarim_muhendisi', 'admin')$q$),
    ('public.set_task_milestone_status(uuid,text)', $q$NOT IN ('santiye_sefi', 'proje_yoneticisi', 'admin')$q$, $q$NOT IN ('santiye_sefi', 'proje_yoneticisi', 'tasarim_muhendisi', 'admin')$q$)
  ) t(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(v.fn::regprocedure);
    if position(v.old_text in v_def) = 0 then raise exception 'Beklenen metin bulunamadı: %', v.fn; end if;
    execute replace(v_def, v.old_text, v.new_text);
  end loop;
end
$do$;
alter table public.purchase_request_items drop constraint purchase_request_items_approval_status_check;
alter table public.purchase_request_items add constraint purchase_request_items_approval_status_check
  check (approval_status in ('bekliyor', 'onaylandi', 'revize_onaylandi', 'reddedildi'));
alter table public.purchase_request_items drop column proposed_qty, drop column requester_answer, drop column requester_answer_note;
commit;
