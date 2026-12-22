-- Miktar mutabakatı ve iş planı yetkisi (Tolga Şenel'in notları, 22.12.2026).
-- 1) Müdür bir kalemin miktarını değiştirince kalem talebi açana döner; o kabul edip ya da başka miktar
--    yazıp geri gönderince müdür son onayı verir. Onay bitmeden teklif müdüre gönderilemez.
-- 2) İş planını yalnızca yönetici ve proje müdürü düzenler; tasarım mühendisi görür.
-- 3) Sorun bildirimlerinde numaranın yanında (NCR) yazar.
-- Yalnızca ekleme: üç boş kolon, bir yeni durum, bir yeni fonksiyon. Mevcut satırlar değişmez.
-- Canlıdaki eski ekran 'revize_onaylandi' göndermeye devam edebilir; o yol canlıya alınca ayrı migration'la kapanır.
begin;
set local lock_timeout = '3s';

alter table public.purchase_request_items
  add column proposed_qty numeric check (proposed_qty > 0),
  add column requester_answer text check (requester_answer in ('kabul', 'karsi')),
  add column requester_answer_note text;
comment on column public.purchase_request_items.proposed_qty is 'Son önerilen miktar: müdürün önerisi ya da şefin karşı önerisi.';
comment on column public.purchase_request_items.requester_answer is 'Talebi açanın miktar değişikliğine yanıtı; boşsa yanıt beklenmiyor ya da henüz gelmedi.';

alter table public.purchase_request_items drop constraint purchase_request_items_approval_status_check;
alter table public.purchase_request_items add constraint purchase_request_items_approval_status_check
  check (approval_status in ('bekliyor', 'onaylandi', 'revize_onaylandi', 'reddedildi', 'mutabakat'));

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
  v_ask int := 0;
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
    if v_status not in ('onaylandi', 'revize_onaylandi', 'reddedildi', 'mutabakat') then
      raise exception 'Geçersiz onay durumu.';
    end if;
    v_qty := nullif(v_d->>'approved_qty', '')::numeric;
    if v_status = 'revize_onaylandi' and coalesce(v_qty, 0) <= 0 then
      raise exception 'Revize onayda onaylanan miktar zorunludur.';
    end if;
    if v_status = 'mutabakat' then
      if coalesce(v_qty, 0) <= 0 then raise exception 'Önerdiğiniz yeni miktarı yazın.'; end if;
      if v_req.requested_by is null then raise exception 'Talebi açan belli olmadığı için mutabakat istenemez.'; end if;
      v_ask := v_ask + 1;
    end if;
    if v_status = 'reddedildi' and coalesce(btrim(v_d->>'note'), '') = '' then
      raise exception 'Reddedilen kalem için not zorunludur.';
    end if;

    update public.purchase_request_items
    set approval_status = v_status,
        approved_qty = case v_status when 'revize_onaylandi' then v_qty when 'onaylandi' then quantity else null end,
        proposed_qty = case v_status when 'mutabakat' then v_qty else proposed_qty end,
        requester_answer = case v_status when 'mutabakat' then null else requester_answer end,
        requester_answer_note = case v_status when 'mutabakat' then null else requester_answer_note end,
        pm_note = nullif(btrim(v_d->>'note'), '')
    where id = v_item.id;
  end loop;

  select count(*) filter (where approval_status in ('onaylandi', 'revize_onaylandi')),
         count(*) filter (where approval_status = 'reddedildi'),
         count(*) filter (where approval_status in ('bekliyor', 'mutabakat'))
    into v_ok, v_no, v_wait
  from public.purchase_request_items where request_id = p_request_id;
  if v_ask > 0 then
    perform public.fn_notify_request('talep_sahibi', p_request_id, 'status_changed', 'Miktar değişikliği yanıtınızı bekliyor', v_ask || ' kalem');
  end if;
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

create function public.respond_purchase_request_items(p_request_id uuid, p_answers jsonb) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_req public.purchase_requests%rowtype;
  v_a jsonb;
  v_accept boolean;
  v_qty numeric;
  v_counter int := 0;
begin
  select * into v_req from public.purchase_requests where id = p_request_id for update;
  if not found then raise exception 'Talep bulunamadı.'; end if;
  if auth.uid() is null or v_req.requested_by is distinct from auth.uid() or not public.has_project_access(v_req.project_id) then
    raise exception 'Miktar değişikliğini yalnızca talebi açan yanıtlar.';
  end if;
  if not v_req.is_multi_item or v_req.status <> 'teklif_toplama' then raise exception 'Talep bu aşamada yanıta açık değil.'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) = 0 then
    raise exception 'Yanıt listesi boş.';
  end if;

  for v_a in select * from jsonb_array_elements(p_answers) loop
    v_accept := (v_a->>'accept')::boolean;
    v_qty := nullif(v_a->>'qty', '')::numeric;
    if v_accept is null then raise exception 'Kabul ya da yeni miktar seçin.'; end if;
    if not v_accept and coalesce(v_qty, 0) <= 0 then raise exception 'İhtiyacınız olan miktarı yazın.'; end if;
    update public.purchase_request_items
    set approval_status = 'bekliyor',
        proposed_qty = case when v_accept then proposed_qty else v_qty end,
        requester_answer = case when v_accept then 'kabul' else 'karsi' end,
        requester_answer_note = nullif(btrim(v_a->>'note'), '')
    where id = (v_a->>'item_id')::uuid and request_id = p_request_id and approval_status = 'mutabakat';
    if not found then raise exception 'Kalem yanıt beklemiyor. Sayfayı yenileyip tekrar deneyin.'; end if;
    if not v_accept then v_counter := v_counter + 1; end if;
  end loop;

  if not exists (select 1 from public.purchase_request_items where request_id = p_request_id and approval_status = 'mutabakat') then
    perform public.fn_notify_request('onaylayan', p_request_id, 'status_changed', 'Son onayınızı bekleyen talep',
      case when v_counter > 0 then 'Şef ' || v_counter || ' kalemde başka miktar istedi' else 'Şef yeni miktarı kabul etti' end);
  end if;
end;
$function$;
revoke all on function public.respond_purchase_request_items(uuid, jsonb) from public, anon;
grant execute on function public.respond_purchase_request_items(uuid, jsonb) to authenticated;

create or replace function public.fn_ticket_line(p_no integer, p_project_id text) returns text
language sql stable security definer set search_path to 'public' as $$
  select 'SRN-' || lpad(p_no::text, 3, '0') || ' (NCR) · ' || public.fn_project_name(p_project_id);
$$;

-- Gövdesi değişmeyen fonksiyonlarda yalnızca ilgili satır değişir; beklenen metin yoksa migration durur.
do $do$
declare
  v record;
  v_def text;
begin
  for v in select * from (values
    ('public.submit_purchase_offers(uuid)', $q$approval_status = 'bekliyor'$q$, $q$approval_status in ('bekliyor', 'mutabakat')$q$),
    ('public.save_project_plan(text,jsonb)', $q$not in ('admin', 'proje_yoneticisi', 'tasarim_muhendisi')$q$, $q$not in ('admin', 'proje_yoneticisi')$q$),
    ('public.add_task_progress(uuid,numeric,text,date)', $q$not in ('santiye_sefi', 'proje_yoneticisi', 'tasarim_muhendisi', 'admin')$q$, $q$not in ('santiye_sefi', 'proje_yoneticisi', 'admin')$q$),
    ('public.set_task_milestone_status(uuid,text)', $q$NOT IN ('santiye_sefi', 'proje_yoneticisi', 'tasarim_muhendisi', 'admin')$q$, $q$NOT IN ('santiye_sefi', 'proje_yoneticisi', 'admin')$q$)
  ) t(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(v.fn::regprocedure);
    if position(v.old_text in v_def) = 0 then raise exception 'Beklenen metin bulunamadı: %', v.fn; end if;
    execute replace(v_def, v.old_text, v.new_text);
  end loop;
end
$do$;
commit;
