-- Ters SQL: 20261223140000_enforce_quantity_agreement
-- Günlükte yeni türde satır varsa CHECK geri dönüşü o satırları korumak için NOT VALID eklenir.
begin;
set local lock_timeout = '3s';

do $do$
declare
  v_def text := pg_get_functiondef('public.review_purchase_request_items(uuid,jsonb)'::regprocedure);
  v_added text := $q$    if v_status = 'revize_onaylandi' and v_req.requested_by is not null and v_req.requested_by <> auth.uid()
       and (v_item.requester_answer is null or v_qty is distinct from v_item.proposed_qty) then
      raise exception 'Miktar değişikliği önce talebi açanın onayına gider. Sayfayı yenileyip tekrar deneyin.';
    end if;
$q$;
begin
  if position(v_added in v_def) = 0 then raise exception 'Beklenen metin bulunamadı: review_purchase_request_items'; end if;
  execute replace(v_def, v_added, '');
end
$do$;

alter table public.user_management_audit drop constraint user_management_audit_action_check;
alter table public.user_management_audit add constraint user_management_audit_action_check
  check (action in ('password_changed', 'user_created', 'user_deleted')) not valid;
commit;
