-- Saha akışları: satın alma ve tasarım mühendisi rolleri, teklif onayı, sorun numarası ve sorumlusu,
-- okunur bildirimler, iş planının tek işlemde kaydı. Yalnızca ekleme yapar; mevcut kayıt silinmez.
-- Mevcut satırlara dokunan tek adım: tickets.ticket_no eski sorunlara açılış sırasına göre yazılır.
set local lock_timeout = '3s';

-- ── 1) Kolonlar ──────────────────────────────────────────────────────────────
alter table public.purchase_requests add column offers_submitted_at timestamptz;
comment on column public.purchase_requests.offers_submitted_at is 'Satın alma teklifleri müdür onayına gönderdiğinde dolar, geri gönderilince boşalır.';

create sequence public.ticket_no_seq;
alter table public.tickets add column ticket_no integer;
-- Numara yazılırken güncelleme trigger'ları (bildirim, geçmiş, updated_at) çalışmasın.
alter table public.tickets disable trigger user;
update public.tickets t set ticket_no = n.rn
from (select id, row_number() over (order by created_at, id) as rn from public.tickets) n where n.id = t.id;
alter table public.tickets enable trigger user;
select setval('public.ticket_no_seq', coalesce((select max(ticket_no) from public.tickets), 0) + 1, false);
alter table public.tickets alter column ticket_no set default nextval('public.ticket_no_seq');
alter table public.tickets alter column ticket_no set not null;
alter table public.tickets add constraint tickets_ticket_no_key unique (ticket_no);
alter sequence public.ticket_no_seq owned by public.tickets.ticket_no;
grant usage on sequence public.ticket_no_seq to authenticated;

-- ── 2) Roller, sekmeler, menü ────────────────────────────────────────────────
insert into public.roles (key, display_name, description, is_manager, cross_project, default_tab, tabs_unrestricted) values
  ('satin_alma_muhendisi', 'Satın Alma Mühendisi', 'Teklif toplar, fiyat ve sipariş girer', false, true, 'genel', false),
  ('tasarim_muhendisi', 'Tasarım Mühendisi', 'İş planını düzenler, atanan sorunları çözer', false, true, 'genel', false);
-- profiles.role_key hem roles'a FK hem de sabit listeli CHECK taşıyor; listeye iki yeni rol eklenir.
alter table public.profiles drop constraint profiles_role_key_check;
alter table public.profiles add constraint profiles_role_key_check check (role_key = any (array[
  'admin','muhasebe','santiye_sefi','muhendis','koordinator','proje_koordinatoru','proje_kurulum_sefi','elektrik_sefi',
  'mekanik_sef','isg_sorumlusu','kalite_kontrol_sefi','lojistik_tedarik','enh_sorumlusu','operasyon_sorumlusu','evrak_takip',
  'maliyet_kontrolcu','is_makinesi_operator','proje_tasarim_sorumlusu','proje_yoneticisi','satin_alma_muhendisi','tasarim_muhendisi'
]::text[]));
update public.roles set display_name = 'Proje Müdürü' where key = 'proje_yoneticisi' and display_name = 'Proje Yöneticisi';

insert into public.role_allowed_tabs (role_key, tab_key, order_index)
select v.role_key, v.tab_key, coalesce((select max(order_index) + 1 from public.role_allowed_tabs a where a.role_key = v.role_key), 0) + v.n
from (values
  ('satin_alma_muhendisi','genel',0),('satin_alma_muhendisi','satin-alma',1),('satin_alma_muhendisi','tickets',2),
  ('satin_alma_muhendisi','projeler',3),('satin_alma_muhendisi','bildirimler',4),
  ('tasarim_muhendisi','genel',0),('tasarim_muhendisi','is-plani',1),('tasarim_muhendisi','satin-alma',2),
  ('tasarim_muhendisi','rapor-listesi',3),('tasarim_muhendisi','tickets',4),('tasarim_muhendisi','projeler',5),('tasarim_muhendisi','bildirimler',6),
  ('proje_yoneticisi','is-plani',0),('proje_yoneticisi','rapor-listesi',1)
) v(role_key, tab_key, n)
on conflict (role_key, tab_key) do nothing;

insert into public.role_sidebar_items (role_key, item_key, order_index)
select v.role_key, v.item_key, coalesce((select max(order_index) + 1 from public.role_sidebar_items a where a.role_key = v.role_key), 0) + v.n
from (values
  ('satin_alma_muhendisi','genel',0),('satin_alma_muhendisi','satin-alma',1),('satin_alma_muhendisi','tickets',2),('satin_alma_muhendisi','projeler',3),
  ('tasarim_muhendisi','genel',0),('tasarim_muhendisi','is-plani',1),('tasarim_muhendisi','satin-alma',2),
  ('tasarim_muhendisi','rapor-listesi',3),('tasarim_muhendisi','tickets',4),('tasarim_muhendisi','projeler',5),
  ('proje_yoneticisi','is-plani',0),('proje_yoneticisi','rapor-listesi',1),
  ('admin','is-plani',0),('admin','rapor-listesi',1)
) v(role_key, item_key, n)
on conflict (role_key, item_key) do nothing;

-- ── 3) RLS: ekranların doğrudan okuduğu tablolar (yalnızca ek politika) ───────
create policy tickets_select_participant on public.tickets for select to authenticated
using (assigned_to = (select auth.uid())
  or ((select public.get_my_role()) in ('satin_alma_muhendisi', 'tasarim_muhendisi') and public.has_project_access(project_id)));
create policy suppliers_select_purchasing on public.suppliers for select to authenticated
using ((select public.get_my_role()) = 'satin_alma_muhendisi');
create policy daily_reports_select_office on public.daily_reports for select to authenticated
using ((select public.get_my_role()) in ('proje_yoneticisi', 'tasarim_muhendisi') and public.has_project_access(project_id));

-- ── 4) Bildirim yardımcıları ─────────────────────────────────────────────────
create function public.fn_project_name(p_project_id text) returns text
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select name from public.projects where id = p_project_id), 'Genel');
$$;
create function public.fn_person_name(p_id uuid) returns text
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select full_name from public.profiles where id = p_id), 'Bir kullanıcı');
$$;
create function public.fn_ticket_line(p_no integer, p_project_id text) returns text
language sql stable security definer set search_path to 'public' as $$
  select 'SRN-' || lpad(p_no::text, 3, '0') || ' · ' || public.fn_project_name(p_project_id);
$$;
-- Satın alma mühendisi tanımlı mı? Değilse onun adımlarını proje müdürü yürütür.
create function public.has_purchasing_engineer() returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.profiles where role_key = 'satin_alma_muhendisi');
$$;
create function public.fn_notify_request(p_target text, p_request_id uuid, p_event text, p_title text, p_body text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare
  v_req public.purchase_requests%rowtype;
  v_title text;
  v_body text;
begin
  select * into v_req from public.purchase_requests where id = p_request_id;
  v_title := p_title || ': ' || coalesce(v_req.title, v_req.request_no);
  v_body := concat_ws(' · ', v_req.request_no, public.fn_project_name(v_req.project_id), nullif(btrim(p_body), ''));
  if p_target = 'talep_sahibi' then
    perform public.notify_user(v_req.requested_by, auth.uid(), v_req.project_id, 'purchase_request', v_req.id, p_event, v_title, v_body);
  elsif p_target = 'onaylayan' then
    perform public.notify_role('proje_yoneticisi', auth.uid(), v_req.project_id, 'purchase_request', v_req.id, p_event, v_title, v_body);
    perform public.notify_role('admin', auth.uid(), v_req.project_id, 'purchase_request', v_req.id, p_event, v_title, v_body);
  elsif p_target = 'satin_alma' then
    perform public.notify_role(case when public.has_purchasing_engineer() then 'satin_alma_muhendisi' else 'proje_yoneticisi' end,
      auth.uid(), v_req.project_id, 'purchase_request', v_req.id, p_event, v_title, v_body);
  end if;
end;
$$;

-- ── 5) Satın alma ────────────────────────────────────────────────────────────
create or replace function public.trg_notify_purchase_request_insert() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  perform public.fn_notify_request('onaylayan', new.id, 'created', 'Onayınızı bekleyen talep',
    concat_ws(' · ', public.fn_person_name(new.requested_by) || ' açtı',
      case new.urgency when 'çok_acil' then 'Çok acil' when 'acil' then 'Acil' end));
  return new;
end;
$function$;

create or replace function public.trg_notify_purchase_request_status() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  if new.status is not distinct from old.status then return new; end if;

  perform public.fn_notify_request('talep_sahibi', new.id, 'status_changed', case new.status
    when 'iptal' then 'Talebiniz iptal edildi'
    when 'reddedildi' then 'Talebiniz reddedildi'
    when 'onaylandi' then 'Talebiniz onaylandı'
    when 'pazarlik_onay_bekliyor' then 'Talebinizin teklifleri onayda'
    when 'pazarlik' then 'Talebiniz için pazarlık yapılıyor'
    when 'siparis' then 'Talebiniz sipariş edildi'
    when 'satin_alindi' then 'Talebiniz satın alındı'
    when 'faturasi_kesildi' then 'Talebiniz tamamlandı'
    else 'Talebiniz güncellendi' end);

  if new.status = 'onaylandi' then
    perform public.notify_role('proje_yoneticisi', auth.uid(), new.project_id, 'purchase_request', new.id, 'approved',
      'Satın alınacak talep: ' || new.title, new.request_no || ' · ' || public.fn_project_name(new.project_id));
  elsif new.status = 'satin_alindi' then
    perform public.notify_role('muhasebe', auth.uid(), new.project_id, 'purchase_request', new.id, 'status_changed',
      'Fatura bekleyen satın alma: ' || new.title, new.request_no || ' · ' || public.fn_project_name(new.project_id));
  elsif new.status = 'pazarlik_onay_bekliyor' then
    perform public.notify_role('admin', auth.uid(), new.project_id, 'purchase_request', new.id, 'status_changed',
      'Teklif onayınızı bekleyen talep: ' || new.title, new.request_no || ' · ' || public.fn_project_name(new.project_id));
  elsif new.status = 'pazarlik' and old.status = 'pazarlik_onay_bekliyor' then
    perform public.notify_role('proje_yoneticisi', auth.uid(), new.project_id, 'purchase_request', new.id, 'status_changed',
      'Teklif onaylandı, pazarlığa geçin: ' || new.title, new.request_no || ' · ' || public.fn_project_name(new.project_id));
  elsif new.status = 'teklif_toplama' and old.status = 'pazarlik_onay_bekliyor' then
    perform public.notify_role('proje_yoneticisi', auth.uid(), new.project_id, 'purchase_request', new.id, 'status_changed',
      'Teklifler geri gönderildi: ' || new.title, coalesce(new.stage_rejection_note, 'Yeni teklif toplanması istendi.'));
  elsif new.status = 'iptal' and new.is_multi_item then
    perform public.fn_notify_request('satin_alma', new.id, 'status_changed', 'Talep iptal edildi');
  end if;
  return new;
end;
$function$;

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

create function public.submit_purchase_offers(p_request_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_req public.purchase_requests%rowtype;
  v_count int;
begin
  if auth.uid() is null or public.get_my_role() not in ('admin', 'proje_yoneticisi', 'satin_alma_muhendisi') then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;
  select * into v_req from public.purchase_requests where id = p_request_id for update;
  if not found then raise exception 'Talep bulunamadı.'; end if;
  if not public.has_project_access(v_req.project_id) then raise exception 'Bu projeye erişim yetkiniz yok.'; end if;
  if not v_req.is_multi_item or v_req.status <> 'teklif_toplama' then raise exception 'Bu talepte teklif onaya gönderilemez.'; end if;
  if v_req.selected_offer_id is not null then raise exception 'Bu talebin teklifi zaten onaylandı.'; end if;
  select count(*) into v_count from public.purchase_offers where request_id = p_request_id;
  if v_count = 0 then raise exception 'Önce en az bir teklif ekleyin.'; end if;
  if exists (select 1 from public.purchase_request_items where request_id = p_request_id and approval_status = 'bekliyor') then
    raise exception 'Kalem onayı bitmeden teklif gönderilemez.';
  end if;

  update public.purchase_requests set offers_submitted_at = now(), stage_rejection_note = null, updated_at = now() where id = p_request_id;
  perform public.fn_notify_request('onaylayan', p_request_id, 'status_changed', 'Teklif seçiminizi bekleyen talep', v_count || ' teklif var');
end;
$function$;

create function public.decide_purchase_offer(p_request_id uuid, p_offer_id uuid default null, p_note text default null) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_req public.purchase_requests%rowtype;
begin
  if auth.uid() is null or public.get_my_role() not in ('admin', 'proje_yoneticisi') then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;
  select * into v_req from public.purchase_requests where id = p_request_id for update;
  if not found then raise exception 'Talep bulunamadı.'; end if;
  if not public.has_project_access(v_req.project_id) then raise exception 'Bu projeye erişim yetkiniz yok.'; end if;
  if not v_req.is_multi_item or v_req.status <> 'teklif_toplama' then raise exception 'Bu talepte teklif kararı verilemez.'; end if;

  if p_offer_id is null then
    if coalesce(btrim(p_note), '') = '' then raise exception 'Geri gönderirken neyin eksik olduğunu yazın.'; end if;
    update public.purchase_requests
    set offers_submitted_at = null, selected_offer_id = null, stage_rejection_note = btrim(p_note), updated_at = now()
    where id = p_request_id;
    perform public.fn_notify_request('satin_alma', p_request_id, 'status_changed', 'Başka teklif istendi', btrim(p_note));
    return;
  end if;

  if not exists (select 1 from public.purchase_offers where id = p_offer_id and request_id = p_request_id) then
    raise exception 'Teklif bu talebe ait değil.';
  end if;
  update public.purchase_requests
  set selected_offer_id = p_offer_id, offers_submitted_at = coalesce(offers_submitted_at, now()), stage_rejection_note = null,
      stage_approved_by = auth.uid(), stage_approved_at = now(), updated_at = now()
  where id = p_request_id;
  perform public.fn_notify_request('satin_alma', p_request_id, 'status_changed', 'Teklif onaylandı, sipariş verin',
    (select coalesce(s.name, o.supplier_name_freetext) from public.purchase_offers o left join public.suppliers s on s.id = o.supplier_id where o.id = p_offer_id));
end;
$function$;

-- Fiyat ve sipariş tek kayıtta: p_pricing satırında order_no varsa o da yazılır.
create or replace function public.save_purchase_request_item_pricing(p_request_id uuid, p_pricing jsonb) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_req public.purchase_requests%rowtype;
  v_p jsonb;
  v_item public.purchase_request_items%rowtype;
  v_role text := public.get_my_role();
  v_missing_before int;
  v_missing_after int;
begin
  if auth.uid() is null or v_role not in ('admin', 'proje_yoneticisi', 'satin_alma_muhendisi') then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;

  select * into v_req from public.purchase_requests where id = p_request_id for update;
  if not found then raise exception 'Talep bulunamadı.'; end if;
  if not public.has_project_access(v_req.project_id) then raise exception 'Bu projeye erişim yetkiniz yok.'; end if;
  if not v_req.is_multi_item then raise exception 'Kalem fiyatı yalnızca çok kalemli taleplerde kullanılır.'; end if;
  if v_role = 'satin_alma_muhendisi' and v_req.selected_offer_id is null
     and not exists (select 1 from public.purchase_request_items where request_id = p_request_id and unit_price is not null) then
    raise exception 'Fiyat girmeden önce teklifin onaylanması gerekir.';
  end if;
  if p_pricing is null or jsonb_typeof(p_pricing) <> 'array' or jsonb_array_length(p_pricing) = 0 then
    raise exception 'Fiyat listesi boş.';
  end if;

  select count(*) into v_missing_before from public.purchase_request_items
  where request_id = p_request_id and approval_status in ('onaylandi', 'revize_onaylandi') and (unit_price is null or order_no is null);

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
        purchasing_note = nullif(btrim(v_p->>'note'), ''),
        order_no = case when v_p ? 'order_no' then nullif(btrim(v_p->>'order_no'), '') else order_no end
    where id = v_item.id;
  end loop;

  select count(*) into v_missing_after from public.purchase_request_items
  where request_id = p_request_id and approval_status in ('onaylandi', 'revize_onaylandi') and (unit_price is null or order_no is null);
  if v_missing_before > 0 and v_missing_after = 0 then
    perform public.fn_notify_request('talep_sahibi', p_request_id, 'status_changed', 'Sipariş verildi', 'Malzeme gelince teslim aldığınızı işaretleyin');
  end if;
end;
$function$;

create or replace function public.mark_purchase_request_item_received(p_item_id uuid, p_received boolean) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_item public.purchase_request_items%rowtype;
  v_req public.purchase_requests%rowtype;
  v_role text := public.get_my_role();
begin
  if auth.uid() is null or v_role not in ('admin', 'proje_yoneticisi', 'satin_alma_muhendisi', 'santiye_sefi') then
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

  if p_received and v_item.received_at is null and not exists (
    select 1 from public.purchase_request_items
    where request_id = v_req.id and approval_status in ('onaylandi', 'revize_onaylandi') and received_at is null
  ) then
    perform public.fn_notify_request('onaylayan', v_req.id, 'status_changed', 'Malzeme teslim alındı', public.fn_person_name(auth.uid()) || ' teslim aldı');
    if public.has_purchasing_engineer() then
      perform public.fn_notify_request('satin_alma', v_req.id, 'status_changed', 'Malzeme teslim alındı', public.fn_person_name(auth.uid()) || ' teslim aldı');
    end if;
  end if;
end;
$function$;

-- Gövdesi değişmeyen fonksiyonlarda yalnızca rol listesi genişler. Canlıdaki tanım okunur, listede
-- beklenen metin yoksa migration durur; böylece farkında olunmayan bir değişiklik ezilmez.
do $do$
declare
  v record;
  v_def text;
begin
  for v in select * from (values
    ('public.add_purchase_offer(uuid,uuid,text,numeric,text,date,text,text)', $q$not in ('proje_yoneticisi', 'admin')$q$, $q$not in ('proje_yoneticisi', 'admin', 'satin_alma_muhendisi')$q$),
    ('public.delete_purchase_offer(uuid)', $q$not in ('proje_yoneticisi', 'admin')$q$, $q$not in ('proje_yoneticisi', 'admin', 'satin_alma_muhendisi')$q$),
    ('public.save_purchase_request_item_order_no(uuid,text)', $q$not in ('admin', 'proje_yoneticisi')$q$, $q$not in ('admin', 'proje_yoneticisi', 'satin_alma_muhendisi')$q$),
    ('public.add_task_progress(uuid,numeric,text,date)', $q$not in ('santiye_sefi', 'proje_yoneticisi')$q$, $q$not in ('santiye_sefi', 'proje_yoneticisi', 'tasarim_muhendisi', 'admin')$q$),
    ('public.set_task_milestone_status(uuid,text)', $q$NOT IN ('santiye_sefi', 'proje_yoneticisi')$q$, $q$NOT IN ('santiye_sefi', 'proje_yoneticisi', 'tasarim_muhendisi', 'admin')$q$)
  ) t(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(v.fn::regprocedure);
    if position(v.old_text in v_def) = 0 then raise exception 'Beklenen rol listesi bulunamadı: %', v.fn; end if;
    execute replace(v_def, v.old_text, v.new_text);
  end loop;
end
$do$;

-- ── 6) Sorunlar ──────────────────────────────────────────────────────────────
create function public.can_access_ticket(p_ticket_id uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from public.tickets t where t.id = p_ticket_id
      and auth.uid() is not null
      and (t.created_by = auth.uid() or t.assigned_to = auth.uid() or public.has_project_access(t.project_id))
  );
$$;

create function public.get_tickets_list(p_project_id text default null) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object(
      'project_name', pr.name, 'creator_name', c.full_name, 'assignee_name', a.full_name, 'updater_name', u.full_name
    ) order by t.created_at desc), '[]'::jsonb)
  from public.tickets t
  left join public.projects pr on pr.id = t.project_id
  left join public.profiles c on c.id = t.created_by
  left join public.profiles a on a.id = t.assigned_to
  left join public.profiles u on u.id = t.updated_by
  where (p_project_id is null or t.project_id = p_project_id) and public.can_access_ticket(t.id);
$$;

create function public.get_ticket_detail(p_ticket_id uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.can_access_ticket(p_ticket_id) then return jsonb_build_object('ticket', null); end if;
  return jsonb_build_object(
    'ticket', (select to_jsonb(t) || jsonb_build_object('project_name', pr.name, 'creator_name', c.full_name, 'assignee_name', a.full_name)
      from public.tickets t left join public.projects pr on pr.id = t.project_id
      left join public.profiles c on c.id = t.created_by left join public.profiles a on a.id = t.assigned_to where t.id = p_ticket_id),
    'comments', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'content', m.content, 'user_name', p.full_name, 'created_at', m.created_at) order by m.created_at), '[]'::jsonb)
      from public.ticket_comments m left join public.profiles p on p.id = m.user_id where m.ticket_id = p_ticket_id),
    -- Aynı değişikliği iki eski trigger birden yazabildiği için satırlar tekilleştirilir.
    'history', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'field', h.field, 'old_value', h.old_value, 'new_value', h.new_value,
        'new_name', n.full_name, 'user_name', p.full_name, 'created_at', h.created_at) order by h.created_at), '[]'::jsonb)
      from (select distinct on (field, old_value, new_value, created_at) * from public.ticket_history where ticket_id = p_ticket_id
            order by field, old_value, new_value, created_at, changed_by nulls last) h
      left join public.profiles p on p.id = h.changed_by
      left join public.profiles n on h.field = 'assigned_to' and n.id::text = h.new_value),
    'attachments', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at), '[]'::jsonb) from public.ticket_attachments x where x.ticket_id = p_ticket_id)
  );
end;
$$;

create function public.get_ticket_assignees(p_ticket_id uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_project text;
begin
  if public.get_my_role() not in ('admin', 'proje_yoneticisi') or not public.can_access_ticket(p_ticket_id) then return '[]'::jsonb; end if;
  select project_id into v_project from public.tickets where id = p_ticket_id;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'full_name', p.full_name, 'role_name', r.display_name) order by r.display_name, p.full_name), '[]'::jsonb)
    from public.profiles p join public.roles r on r.key = p.role_key
    where p.role_key <> 'muhasebe' and (r.is_manager or r.cross_project or v_project is null or p.project_id = v_project
      or exists (select 1 from public.user_project_access a where a.user_id = p.id and a.project_id = v_project)));
end;
$$;

create function public.assign_ticket(p_ticket_id uuid, p_user_id uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare
  v_t public.tickets%rowtype;
begin
  if auth.uid() is null or public.get_my_role() not in ('admin', 'proje_yoneticisi') or not public.can_access_ticket(p_ticket_id) then
    raise exception 'Sorumlu atama yetkiniz yok.';
  end if;
  select * into v_t from public.tickets where id = p_ticket_id for update;
  if v_t.status in ('kapatıldı', 'iptal_edildi') then raise exception 'Kapanmış soruna sorumlu atanamaz.'; end if;
  if p_user_id is not null and not exists (
    select 1 from jsonb_array_elements(public.get_ticket_assignees(p_ticket_id)) x where (x->>'id')::uuid = p_user_id
  ) then raise exception 'Bu kişi projeye erişemiyor.'; end if;
  update public.tickets set assigned_to = p_user_id, updated_by = auth.uid(), updated_at = now() where id = p_ticket_id;
  perform public.notify_user(p_user_id, auth.uid(), v_t.project_id, 'ticket', v_t.id, 'status_changed',
    'Size atanan sorun: ' || v_t.title, public.fn_ticket_line(v_t.ticket_no, v_t.project_id));
end;
$$;

create function public.update_ticket_status(p_ticket_id uuid, p_action text, p_note text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare
  v_t public.tickets%rowtype;
  v_manager boolean := public.get_my_role() in ('admin', 'proje_yoneticisi');
  v_new text;
begin
  if auth.uid() is null or not public.can_access_ticket(p_ticket_id) then raise exception 'Sorun bulunamadı.'; end if;
  select * into v_t from public.tickets where id = p_ticket_id for update;

  if p_action = 'basla' and v_t.status in ('gönderildi', 'açık') and (v_manager or v_t.assigned_to = auth.uid()) then v_new := 'işlemde';
  elsif p_action = 'cozuldu' and v_t.status in ('gönderildi', 'açık', 'işlemde') and (v_manager or v_t.assigned_to = auth.uid()) then v_new := 'kapatıldı';
  elsif p_action = 'iptal' and v_t.status in ('gönderildi', 'açık', 'işlemde') and v_manager then v_new := 'iptal_edildi';
  elsif p_action = 'yeniden_ac' and v_t.status in ('kapatıldı', 'iptal_edildi') and (v_manager or v_t.created_by = auth.uid()) then
    v_new := case when v_t.assigned_to is null then 'açık' else 'işlemde' end;
  else raise exception 'Bu işlem için yetkiniz yok ya da sorunun durumu değişmiş.';
  end if;

  if nullif(btrim(p_note), '') is not null then
    insert into public.ticket_comments (ticket_id, user_id, content) values (p_ticket_id, auth.uid(), btrim(p_note));
  end if;
  update public.tickets
  set status = v_new, updated_by = auth.uid(), updated_at = now(),
      assigned_to = case when p_action = 'basla' and assigned_to is null then auth.uid() else assigned_to end
  where id = p_ticket_id;
end;
$$;

create function public.add_ticket_comment(p_ticket_id uuid, p_content text) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or not public.can_access_ticket(p_ticket_id) then raise exception 'Sorun bulunamadı.'; end if;
  if nullif(btrim(p_content), '') is null then raise exception 'Not boş olamaz.'; end if;
  insert into public.ticket_comments (ticket_id, user_id, content) values (p_ticket_id, auth.uid(), btrim(p_content));
end;
$$;

create or replace function public.trg_notify_ticket_insert() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_body text := concat_ws(' · ', public.fn_ticket_line(new.ticket_no, new.project_id),
    case new.severity when 'kritik' then 'Kritik' when 'yüksek' then 'Yüksek önem' end, public.fn_person_name(new.created_by) || ' bildirdi');
begin
  perform public.notify_role('admin', new.created_by, new.project_id, 'ticket', new.id, 'created', 'Yeni sorun: ' || new.title, v_body);
  perform public.notify_role('proje_yoneticisi', new.created_by, new.project_id, 'ticket', new.id, 'created', 'Yeni sorun: ' || new.title, v_body);
  return new;
end;
$function$;

create or replace function public.trg_notify_ticket_status() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_body text;
  v_state text;
begin
  if new.status is not distinct from old.status then return new; end if;
  v_state := case when new.status = 'işlemde' and old.status in ('gönderildi', 'açık') then 'işleme alındı'
    when new.status = 'kapatıldı' then 'çözüldü' when new.status = 'iptal_edildi' then 'iptal edildi' else 'yeniden açıldı' end;
  v_body := public.fn_ticket_line(new.ticket_no, new.project_id) || ' · ' || public.fn_person_name(new.updated_by);
  perform public.notify_user(new.created_by, new.updated_by, new.project_id, 'ticket', new.id, 'status_changed', 'Sorununuz ' || v_state || ': ' || new.title, v_body);
  if new.assigned_to is distinct from new.created_by then
    perform public.notify_user(new.assigned_to, new.updated_by, new.project_id, 'ticket', new.id, 'status_changed', 'Sorun ' || v_state || ': ' || new.title, v_body);
  end if;
  return new;
end;
$function$;

create or replace function public.trg_notify_ticket_comment() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_t public.tickets%rowtype;
  v_title text;
  v_body text;
begin
  select * into v_t from public.tickets where id = new.ticket_id;
  v_title := 'Yeni not: ' || v_t.title;
  v_body := public.fn_person_name(new.user_id) || ': ' || left(new.content, 200);
  perform public.notify_user(v_t.created_by, new.user_id, v_t.project_id, 'ticket', v_t.id, 'commented', v_title, v_body);
  if v_t.assigned_to is not null and v_t.assigned_to is distinct from v_t.created_by then
    perform public.notify_user(v_t.assigned_to, new.user_id, v_t.project_id, 'ticket', v_t.id, 'commented', v_title, v_body);
  elsif v_t.assigned_to is null and new.user_id = v_t.created_by then
    perform public.notify_role('proje_yoneticisi', new.user_id, v_t.project_id, 'ticket', v_t.id, 'commented', v_title, v_body);
  end if;
  return new;
end;
$function$;

-- ── 7) Günlük rapor bildirimleri ─────────────────────────────────────────────
create or replace function public.trg_notify_daily_report() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_title text;
  v_body text;
begin
  if new.auto_created_from_progress then return new; end if;
  v_title := public.fn_project_name(new.project_id) || ' günlük raporu ' || case when tg_op = 'INSERT' then 'geldi' else 'güncellendi' end;
  v_body := concat_ws(' · ', to_char(new.report_date, 'DD.MM.YYYY'), public.fn_person_name(new.created_by),
    case when coalesce(new.worker_count, 0) > 0 then new.worker_count || ' kişi sahada' end);
  perform public.notify_role('admin', new.created_by, new.project_id, 'daily_report', new.id, case when tg_op = 'INSERT' then 'created' else 'status_changed' end, v_title, v_body);
  perform public.notify_role('proje_yoneticisi', new.created_by, new.project_id, 'daily_report', new.id, case when tg_op = 'INSERT' then 'created' else 'status_changed' end, v_title, v_body);
  return new;
end;
$function$;

-- Hafta içi 20.00'de (İstanbul) hâlâ raporu gelmeyen projeler müdür ve yöneticiye bildirilir.
-- Şantiye şefine sabah giden hatırlatma aynen sürer; rapor girilince ikisi de "girildi" olur.
create function public.notify_missing_daily_reports() returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v record;
  v_id uuid;
begin
  for v in
    select pr.id, pr.name from public.projects pr
    where exists (select 1 from public.profiles p where p.role_key = 'santiye_sefi'
        and (p.project_id = pr.id or exists (select 1 from public.user_project_access a where a.user_id = p.id and a.project_id = pr.id)))
      and not exists (select 1 from public.daily_reports d where d.project_id = pr.id and d.report_date = current_date and not coalesce(d.auto_created_from_progress, false))
  loop
    v_id := gen_random_uuid();
    perform public.notify_role('proje_yoneticisi', null, v.id, 'daily_report_reminder', v_id, 'pending', 'Bugün rapor gelmedi: ' || v.name, to_char(current_date, 'DD.MM.YYYY'));
    perform public.notify_role('admin', null, v.id, 'daily_report_reminder', v_id, 'pending', 'Bugün rapor gelmedi: ' || v.name, to_char(current_date, 'DD.MM.YYYY'));
  end loop;
end;
$function$;
select cron.schedule('daily-report-missing', '0 17 * * 1-5', $$select public.notify_missing_daily_reports();$$);

-- ── 8) Genel Bakış ───────────────────────────────────────────────────────────
create function public.get_home_overview() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'progress', p.progress, 'target_date', p.target_date,
      'last_report_date', r.last_date, 'reported_today', coalesce(r.last_date = (now() at time zone 'Europe/Istanbul')::date, false),
      'late_tasks', (select count(*) from public.project_tasks t where t.project_id = p.id and t.planned_end < (now() at time zone 'Europe/Istanbul')::date
        and coalesce(t.progress_pct, 0) < 100 and t.status not in ('tamamlandi', 'iptal'))
    ) order by p.name), '[]'::jsonb)
  from public.projects p
  cross join public.get_project_scope(null) s
  left join lateral (select max(d.report_date) as last_date from public.daily_reports d where d.project_id = p.id and not coalesce(d.auto_created_from_progress, false)) r on true
  where auth.uid() is not null and (s.scope_all or p.id = any (s.project_ids));
$$;

-- ── 9) İş planı: bütün değişiklikler tek işlemde ─────────────────────────────
-- p_changes: { insert:[görev], update:[{id, değişen alanlar}], deps:[{task_id, items:[…]}], remove:[id], project:{start_date,target_date} }
create function public.save_project_plan(p_project_id text, p_changes jsonb) returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_role text := public.get_my_role();
  v_x jsonb;
  v_n int;
begin
  if auth.uid() is null or v_role not in ('admin', 'proje_yoneticisi', 'tasarim_muhendisi') or p_project_id is null
     or not public.has_project_access(p_project_id) then
    raise exception 'İş planını düzenleme yetkiniz yok.';
  end if;
  -- Gecikme riskleri her satırda değil, işlemin sonunda bir kez hesaplanır.
  perform set_config('fons.defer_risks', 'on', true);

  if jsonb_typeof(p_changes->'insert') = 'array' then
    if exists (select 1 from jsonb_array_elements(p_changes->'insert') x join public.project_tasks t
        on t.project_id = p_project_id and t.task_code = x->>'task_code') then
      raise exception 'Aynı kodda bir görev zaten var. Sayfayı yenileyip tekrar deneyin.';
    end if;
    insert into public.project_tasks (id, project_id, task_code, task_name, group_label, category, planned_start, planned_end, responsible, notes, target_qty, unit, status)
    select (x->>'id')::uuid, p_project_id, x->>'task_code', btrim(x->>'task_name'), nullif(x->>'group_label', ''), (x->>'category')::public.task_category,
      (x->>'planned_start')::date, (x->>'planned_end')::date, nullif(x->>'responsible', ''), nullif(x->>'notes', ''),
      nullif(x->>'target_qty', '')::numeric, nullif(x->>'unit', ''), 'beklemede'
    from jsonb_array_elements(p_changes->'insert') x;
  end if;

  if jsonb_typeof(p_changes->'update') = 'array' then
    if exists (select 1 from jsonb_array_elements(p_changes->'update') x where x ? 'task_name' and coalesce(btrim(x->>'task_name'), '') = '') then
      raise exception 'Görev adı boş olamaz.';
    end if;
    update public.project_tasks t set
      task_name = case when x ? 'task_name' then btrim(x->>'task_name') else t.task_name end,
      group_label = case when x ? 'group_label' then nullif(x->>'group_label', '') else t.group_label end,
      planned_start = case when x ? 'planned_start' then (x->>'planned_start')::date else t.planned_start end,
      planned_end = case when x ? 'planned_end' then (x->>'planned_end')::date else t.planned_end end,
      responsible = case when x ? 'responsible' then nullif(x->>'responsible', '') else t.responsible end,
      notes = case when x ? 'notes' then nullif(x->>'notes', '') else t.notes end,
      target_qty = case when x ? 'target_qty' then nullif(x->>'target_qty', '')::numeric else t.target_qty end,
      unit = case when x ? 'unit' then nullif(x->>'unit', '') else t.unit end,
      updated_at = now()
    from jsonb_array_elements(p_changes->'update') x
    where t.id = (x->>'id')::uuid and t.project_id = p_project_id;
    get diagnostics v_n = row_count;
    if v_n <> jsonb_array_length(p_changes->'update') then raise exception 'Bir görev silinmiş ya da değişmiş. Sayfayı yenileyin.'; end if;
  end if;

  if jsonb_typeof(p_changes->'deps') = 'array' then
    for v_x in select * from jsonb_array_elements(p_changes->'deps') loop
      if not exists (select 1 from public.project_tasks where id = (v_x->>'task_id')::uuid and project_id = p_project_id) then
        raise exception 'Bağlanan görev bu projede değil.';
      end if;
      delete from public.task_dependencies where task_id = (v_x->>'task_id')::uuid
        and predecessor_id not in (select (i->>'predecessor_id')::uuid from jsonb_array_elements(v_x->'items') i);
      insert into public.task_dependencies (project_id, task_id, predecessor_id, dep_type, lag_days)
      select p_project_id, (v_x->>'task_id')::uuid, (i->>'predecessor_id')::uuid, coalesce(i->>'dep_type', 'FS'), coalesce((i->>'lag_days')::int, 0)
      from jsonb_array_elements(v_x->'items') i
      on conflict (task_id, predecessor_id) do update set dep_type = excluded.dep_type, lag_days = excluded.lag_days;
    end loop;
  end if;

  if jsonb_typeof(p_changes->'deps') = 'array' and exists (
    with recursive walk(start_id, id) as (
      select d.task_id, d.predecessor_id from public.task_dependencies d
      where d.project_id = p_project_id and d.task_id in (select (x->>'task_id')::uuid from jsonb_array_elements(p_changes->'deps') x)
      union
      select w.start_id, d.predecessor_id from walk w join public.task_dependencies d on d.task_id = w.id
    )
    select 1 from walk where start_id = id
  ) then
    raise exception 'Görevler birbirine döngü oluşturacak şekilde bağlanamaz.';
  end if;

  if jsonb_typeof(p_changes->'remove') = 'array' then
    if exists (select 1 from public.progress_daily d join public.project_tasks t on t.id = d.task_id
        where t.project_id = p_project_id and t.id in (select x::uuid from jsonb_array_elements_text(p_changes->'remove') x)) then
      raise exception 'İlerleme girilmiş görev silinemez.';
    end if;
    delete from public.project_tasks where project_id = p_project_id
      and id in (select x::uuid from jsonb_array_elements_text(p_changes->'remove') x);
  end if;

  if jsonb_typeof(p_changes->'project') = 'object' then
    if v_role = 'tasarim_muhendisi' then raise exception 'Proje tarihini yalnızca müdür ve yönetici değiştirir.'; end if;
    update public.projects set start_date = (p_changes->'project'->>'start_date')::date, target_date = (p_changes->'project'->>'target_date')::date
    where id = p_project_id;
  end if;

  perform set_config('fons.defer_risks', 'off', true);
  perform public.fn_recompute_auto_risks(p_project_id);
end;
$function$;

create or replace function public.trg_recompute_risks_from_task() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  if coalesce(current_setting('fons.defer_risks', true), '') <> 'on' then
    perform public.fn_recompute_auto_risks(coalesce(new.project_id, old.project_id));
  end if;
  return coalesce(new, old);
end;
$function$;

-- ── 10) Yetkiler ─────────────────────────────────────────────────────────────
do $do$
declare
  v text;
begin
  foreach v in array array[
    'has_purchasing_engineer()', 'submit_purchase_offers(uuid)', 'decide_purchase_offer(uuid,uuid,text)', 'can_access_ticket(uuid)',
    'get_tickets_list(text)', 'get_ticket_detail(uuid)', 'get_ticket_assignees(uuid)', 'assign_ticket(uuid,uuid)',
    'update_ticket_status(uuid,text,text)', 'add_ticket_comment(uuid,text)', 'get_home_overview()', 'save_project_plan(text,jsonb)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon', v);
    execute format('grant execute on function public.%s to authenticated', v);
  end loop;
  foreach v in array array[
    'fn_project_name(text)', 'fn_person_name(uuid)', 'fn_ticket_line(integer,text)', 'fn_notify_request(text,uuid,text,text,text)', 'notify_missing_daily_reports()'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', v);
  end loop;
end
$do$;
