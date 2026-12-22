-- 20261222120000_role_flows_tickets_offers_notifications.sql geri alma.
-- Önce yeni ekranların ön yüzü geri alınmalı. İki yeni role atanmış kullanıcı varsa durur: önce rollerini değiştirin.
do $$ begin
  if exists (select 1 from public.profiles where role_key in ('satin_alma_muhendisi', 'tasarim_muhendisi')) then
    raise exception 'Yeni rollerde kullanıcı var; önce rollerini değiştirin.';
  end if;
end $$;
select cron.unschedule('daily-report-missing');

-- Eski fonksiyon gövdeleri
CREATE OR REPLACE FUNCTION public.trg_notify_purchase_request_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'teklif_toplama' then
    perform public.notify_role('proje_yoneticisi',new.requested_by,new.project_id,'purchase_request',new.id,'created',
      'Yeni satın alma talebi: '||new.title,'Teklif toplama aşamasında.');
  else
    perform public.notify_role('admin',new.requested_by,new.project_id,'purchase_request',new.id,'created',
      'Yeni satın alma talebi: '||new.title,'Talep yönetici onayı bekliyor.');
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_notify_purchase_request_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status is distinct from old.status then
    perform public.notify_user(
      new.requested_by, auth.uid(), new.project_id,
      'purchase_request', new.id, 'status_changed',
      'Talebinizin durumu güncellendi: ' || new.title,
      'Yeni durum: ' || new.status
    );

    if new.status = 'onaylandi' then
      perform public.notify_role(
        'proje_yoneticisi', auth.uid(), new.project_id,
        'purchase_request', new.id, 'approved',
        'Proje yöneticisi işlemi bekleyen talep: ' || new.title,
        'Proje yöneticisinin işlemi tamamlaması bekleniyor.'
      );
    elsif new.status = 'satin_alindi' then
      perform public.notify_role(
        'muhasebe', auth.uid(), new.project_id,
        'purchase_request', new.id, 'status_changed',
        'Fatura bekleyen satın alma: ' || new.title,
        'Proje yöneticisi işlemi tamamladı; fatura girişi bekleniyor.'
      );
    elsif new.status = 'pazarlik_onay_bekliyor' then
      perform public.notify_role(
        'admin', auth.uid(), new.project_id,
        'purchase_request', new.id, 'status_changed',
        'Pazarlık onayı bekleyen talep: ' || new.title,
        'Teklifler yüklendi, pazarlık aşamasına geçiş onayınızı bekliyor.'
      );
    elsif new.status = 'pazarlik' and old.status = 'pazarlik_onay_bekliyor' then
      perform public.notify_role(
        'proje_yoneticisi', auth.uid(), new.project_id,
        'purchase_request', new.id, 'status_changed',
        'Pazarlık onaylandı: ' || new.title,
        'Yönetici onayladı, pazarlık aşamasına geçebilirsiniz.'
      );
    elsif new.status = 'teklif_toplama' and old.status = 'pazarlik_onay_bekliyor' then
      perform public.notify_role(
        'proje_yoneticisi', auth.uid(), new.project_id,
        'purchase_request', new.id, 'status_changed',
        'Pazarlık onayı reddedildi: ' || new.title,
        coalesce(new.stage_rejection_note, 'Yönetici talebi teklif toplama aşamasına geri gönderdi.')
      );
    end if;
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.review_purchase_request_items(p_request_id uuid, p_decisions jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

CREATE OR REPLACE FUNCTION public.save_purchase_request_item_pricing(p_request_id uuid, p_pricing jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

CREATE OR REPLACE FUNCTION public.mark_purchase_request_item_received(p_item_id uuid, p_received boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

CREATE OR REPLACE FUNCTION public.trg_notify_ticket_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.notify_role('admin', NEW.created_by, NEW.project_id, 'ticket', NEW.id, 'created',
    'Yeni ticket: ' || NEW.title, 'Kategori: ' || NEW.category || ', Önem: ' || NEW.severity);
  perform public.notify_role('proje_yoneticisi', NEW.created_by, NEW.project_id, 'ticket', NEW.id, 'created',
    'Yeni ticket: ' || NEW.title, 'Kategori: ' || NEW.category || ', Önem: ' || NEW.severity);
  return NEW;
end; $function$;

CREATE OR REPLACE FUNCTION public.trg_notify_ticket_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_actor_name text;
  v_actor_role text;
begin
  if NEW.status is distinct from OLD.status then
    perform public.notify_user(NEW.created_by, NEW.updated_by, NEW.project_id, 'ticket', NEW.id,
      'status_changed', 'Ticket durumu güncellendi: ' || NEW.title, 'Yeni durum: ' || NEW.status);

    select full_name, role_key into v_actor_name, v_actor_role
    from public.profiles where id = NEW.updated_by;

    if v_actor_role = 'proje_yoneticisi' and NEW.status = 'işlemde' then
      perform public.notify_role('admin', NEW.updated_by, NEW.project_id, 'ticket', NEW.id,
        'processed_by_project_manager', coalesce(v_actor_name, 'Proje yöneticisi') || ' tarafından işleme alındı', 'Ticket: ' || NEW.title);
    elsif v_actor_role = 'proje_yoneticisi' and NEW.status = 'kapatıldı' then
      perform public.notify_role('admin', NEW.updated_by, NEW.project_id, 'ticket', NEW.id,
        'closed_by_project_manager', coalesce(v_actor_name, 'Proje yöneticisi') || ' tarafından talep kapatıldı', 'Ticket: ' || NEW.title);
    elsif v_actor_role = 'proje_yoneticisi' and NEW.status = 'iptal_edildi' then
      perform public.notify_role('admin', NEW.updated_by, NEW.project_id, 'ticket', NEW.id,
        'cancelled_by_project_manager', coalesce(v_actor_name, 'Proje yöneticisi') || ' tarafından talep iptal edildi', 'Ticket: ' || NEW.title);
    end if;
  end if;
  return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_notify_ticket_comment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ticket record;
begin
  select created_by, project_id, title into v_ticket from public.tickets where id = NEW.ticket_id;
  perform public.notify_user(v_ticket.created_by, NEW.user_id, v_ticket.project_id, 'ticket', NEW.ticket_id,
    'commented', 'Ticketınıza yorum yapıldı: ' || v_ticket.title, left(NEW.content, 200));
  return NEW;
end; $function$;

CREATE OR REPLACE FUNCTION public.trg_notify_daily_report()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_project_name text;
  v_author text;
begin
  if new.auto_created_from_progress then
    return new;
  end if;

  select name into v_project_name
  from public.projects
  where id = new.project_id;

  select full_name into v_author
  from public.profiles
  where id = new.created_by;

  insert into public.notifications (
    recipient_id, actor_id, project_id, entity_type, entity_id,
    event_type, title, body
  )
  select
    p.id,
    new.created_by,
    new.project_id,
    'daily_report',
    new.id,
    case when tg_op = 'INSERT' then 'created' else 'status_changed' end,
    coalesce(v_project_name, 'Proje') ||
      case when tg_op = 'INSERT' then ' için günlük rapor girildi' else ' günlük raporu güncellendi' end,
    coalesce(v_author, 'Bir kullanıcı') || ' tarafından ' ||
      new.report_date::text ||
      case when tg_op = 'INSERT' then ' tarihli rapor oluşturuldu.' else ' tarihli rapor güncellendi.' end
  from public.profiles p
  where p.role_key = 'admin'
    and p.id is distinct from new.created_by
  on conflict (recipient_id, entity_type, entity_id)
    where entity_id is not null
  do update set
    actor_id = excluded.actor_id,
    project_id = excluded.project_id,
    event_type = excluded.event_type,
    title = excluded.title,
    body = excluded.body,
    is_read = false,
    read_at = null,
    created_at = now();

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_recompute_risks_from_task()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM fn_recompute_auto_risks(COALESCE(NEW.project_id, OLD.project_id));
  RETURN COALESCE(NEW, OLD);
END;
$function$;

-- Rol listesi genişletilen fonksiyonlar eski listeye döner
do $do$
declare v record; v_def text;
begin
  for v in select * from (values
    ('public.add_purchase_offer(uuid,uuid,text,numeric,text,date,text,text)', $q$not in ('proje_yoneticisi', 'admin', 'satin_alma_muhendisi')$q$, $q$not in ('proje_yoneticisi', 'admin')$q$),
    ('public.delete_purchase_offer(uuid)', $q$not in ('proje_yoneticisi', 'admin', 'satin_alma_muhendisi')$q$, $q$not in ('proje_yoneticisi', 'admin')$q$),
    ('public.save_purchase_request_item_order_no(uuid,text)', $q$not in ('admin', 'proje_yoneticisi', 'satin_alma_muhendisi')$q$, $q$not in ('admin', 'proje_yoneticisi')$q$),
    ('public.add_task_progress(uuid,numeric,text,date)', $q$not in ('santiye_sefi', 'proje_yoneticisi', 'tasarim_muhendisi', 'admin')$q$, $q$not in ('santiye_sefi', 'proje_yoneticisi')$q$),
    ('public.set_task_milestone_status(uuid,text)', $q$NOT IN ('santiye_sefi', 'proje_yoneticisi', 'tasarim_muhendisi', 'admin')$q$, $q$NOT IN ('santiye_sefi', 'proje_yoneticisi')$q$)
  ) t(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(v.fn::regprocedure);
    if position(v.old_text in v_def) = 0 then raise exception 'Beklenen rol listesi bulunamadı: %', v.fn; end if;
    execute replace(v_def, v.old_text, v.new_text);
  end loop;
end
$do$;

drop policy if exists tickets_select_participant on public.tickets;
drop policy if exists suppliers_select_purchasing on public.suppliers;
drop policy if exists daily_reports_select_office on public.daily_reports;

drop function if exists public.save_project_plan(text,jsonb);
drop function if exists public.get_home_overview();
drop function if exists public.notify_missing_daily_reports();
drop function if exists public.add_ticket_comment(uuid,text);
drop function if exists public.update_ticket_status(uuid,text,text);
drop function if exists public.assign_ticket(uuid,uuid);
drop function if exists public.get_ticket_assignees(uuid);
drop function if exists public.get_ticket_detail(uuid);
drop function if exists public.get_tickets_list(text);
drop function if exists public.can_access_ticket(uuid);
drop function if exists public.decide_purchase_offer(uuid,uuid,text);
drop function if exists public.submit_purchase_offers(uuid);
drop function if exists public.fn_notify_request(text,uuid,text,text,text);
drop function if exists public.has_purchasing_engineer();
drop function if exists public.fn_ticket_line(integer,text);
drop function if exists public.fn_person_name(uuid);
drop function if exists public.fn_project_name(text);

delete from public.role_allowed_tabs where role_key in ('satin_alma_muhendisi', 'tasarim_muhendisi');
delete from public.role_sidebar_items where role_key in ('satin_alma_muhendisi', 'tasarim_muhendisi');
-- Migration'ın eklediği menü satırları (öncesinde bu rollerde yoktu; canlı durum uygulamadan önce doğrulandı).
delete from public.role_allowed_tabs where role_key = 'proje_yoneticisi' and tab_key in ('is-plani', 'rapor-listesi');
delete from public.role_sidebar_items where role_key in ('proje_yoneticisi', 'admin') and item_key in ('is-plani', 'rapor-listesi');
update public.roles set display_name = 'Proje Yöneticisi' where key = 'proje_yoneticisi' and display_name = 'Proje Müdürü';
alter table public.profiles drop constraint profiles_role_key_check;
alter table public.profiles add constraint profiles_role_key_check check (role_key = any (array[
  'admin','muhasebe','santiye_sefi','muhendis','koordinator','proje_koordinatoru','proje_kurulum_sefi','elektrik_sefi',
  'mekanik_sef','isg_sorumlusu','kalite_kontrol_sefi','lojistik_tedarik','enh_sorumlusu','operasyon_sorumlusu','evrak_takip',
  'maliyet_kontrolcu','is_makinesi_operator','proje_tasarim_sorumlusu','proje_yoneticisi'
]::text[]));
delete from public.roles where key in ('satin_alma_muhendisi', 'tasarim_muhendisi');

alter table public.tickets drop column ticket_no;
drop sequence if exists public.ticket_no_seq;
alter table public.purchase_requests drop column offers_submitted_at;
