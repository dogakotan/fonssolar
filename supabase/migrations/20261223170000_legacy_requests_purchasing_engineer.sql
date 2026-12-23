-- Eski tek kalemli taleplerin teklif, pazarlık, sipariş ve teslim adımlarını satın alma mühendisi de yürütür (yeni taleplerdeki gibi).
-- Yönetici onayı ve iptal yetkisi değişmez. Bu adımların bildirimi satın alma mühendisi varsa ona, yoksa proje müdürüne gider.
-- Fonksiyon gövdeleri canlıdaki tanımdan okunur; beklenen metin yoksa migration durur.
do $do$
declare
  v record;
  v_def text;
begin
  for v in select * from (values
    ('public.submit_purchase_request_for_negotiation(uuid)', $q$get_my_role() <> 'proje_yoneticisi'$q$, $q$get_my_role() not in ('proje_yoneticisi', 'satin_alma_muhendisi')$q$),
    ('public.save_purchase_request_negotiation(uuid,uuid,numeric,text,text)', $q$get_my_role() <> 'proje_yoneticisi'$q$, $q$get_my_role() not in ('proje_yoneticisi', 'satin_alma_muhendisi')$q$),
    ('public.advance_purchase_request_to_order(uuid)', $q$get_my_role() <> 'proje_yoneticisi'$q$, $q$get_my_role() not in ('proje_yoneticisi', 'satin_alma_muhendisi')$q$),
    ('public.save_purchase_request_order(uuid,numeric,numeric,date,uuid)', $q$get_my_role() <> 'proje_yoneticisi'$q$, $q$get_my_role() not in ('proje_yoneticisi', 'satin_alma_muhendisi')$q$),
    ('public.complete_purchase_request_delivery(uuid,text,text)', $q$get_my_role() <> 'proje_yoneticisi'$q$, $q$get_my_role() not in ('proje_yoneticisi', 'satin_alma_muhendisi')$q$),
    ('public.complete_project_manager_purchase_request(uuid,uuid,text,text)', $q$not in ('proje_yoneticisi', 'admin')$q$, $q$not in ('proje_yoneticisi', 'admin', 'satin_alma_muhendisi')$q$),
    ('public.trg_notify_purchase_request_status()', $q$notify_role('proje_yoneticisi', auth.uid()$q$, $q$notify_role(case when public.has_purchasing_engineer() then 'satin_alma_muhendisi' else 'proje_yoneticisi' end, auth.uid()$q$)
  ) t(fn, old_text, new_text) loop
    v_def := pg_get_functiondef(v.fn::regprocedure);
    if position(v.old_text in v_def) = 0 then raise exception 'Beklenen metin bulunamadı: %', v.fn; end if;
    execute replace(v_def, v.old_text, v.new_text);
  end loop;
end
$do$;
