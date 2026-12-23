-- 1) Müdür, talebi açanın onayı olmadan bir kalemin miktarını değiştirip onaylayamaz (eski ekranın yolu kapanır).
--    'revize_onaylandi' yalnızca şu durumlarda geçer: talebi açan kararı verenin kendisidir, talebi açan kayıtlı değildir
--    ya da onaylanan miktar talebi açanın yanıtladığı miktardır.
-- 2) Kullanıcıya şifre belirleme bağlantısı üretilmesi kullanıcı yönetimi günlüğüne yazılabilir.
-- Mevcut satırlar değişmez. Beklenen metin yoksa migration durur.
begin;
set local lock_timeout = '3s';

do $do$
declare
  v_def text := pg_get_functiondef('public.review_purchase_request_items(uuid,jsonb)'::regprocedure);
  v_old text := $q$      raise exception 'Revize onayda onaylanan miktar zorunludur.';
    end if;
$q$;
  v_new text := $q$      raise exception 'Revize onayda onaylanan miktar zorunludur.';
    end if;
    if v_status = 'revize_onaylandi' and v_req.requested_by is not null and v_req.requested_by <> auth.uid()
       and (v_item.requester_answer is null or v_qty is distinct from v_item.proposed_qty) then
      raise exception 'Miktar değişikliği önce talebi açanın onayına gider. Sayfayı yenileyip tekrar deneyin.';
    end if;
$q$;
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Beklenen metin tam bir kez bulunamadı: review_purchase_request_items';
  end if;
  execute replace(v_def, v_old, v_new);
end
$do$;

alter table public.user_management_audit drop constraint user_management_audit_action_check;
alter table public.user_management_audit add constraint user_management_audit_action_check
  check (action in ('password_changed', 'user_created', 'user_deleted', 'password_link_created'));
commit;
