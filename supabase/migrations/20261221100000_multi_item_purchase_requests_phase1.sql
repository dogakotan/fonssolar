-- Faz 1: çok kalemli saha talebi (Saha Talep Formu). Yalnızca EKLEME yapar;
-- eski tek kalemli talepler ve create_purchase_request_with_items bozulmaz.

alter table public.purchase_requests
  add column if not exists is_multi_item boolean not null default false,
  add column if not exists needed_by date,
  add column if not exists receiver_name text,
  add column if not exists contact_phone text;

alter table public.purchase_request_items
  add column if not exists item_no int,
  add column if not exists description text,
  add column if not exists brand text,
  add column if not exists usage_area text,
  add column if not exists requester_note text,
  add column if not exists approval_status text not null default 'bekliyor',
  add column if not exists approved_qty numeric,
  add column if not exists pm_note text,
  add column if not exists supplier_name text,
  add column if not exists freight_price numeric,
  add column if not exists expected_delivery date,
  add column if not exists purchasing_note text,
  add column if not exists received_at timestamptz;

alter table public.purchase_request_items
  drop constraint if exists purchase_request_items_approval_status_check;
alter table public.purchase_request_items
  add constraint purchase_request_items_approval_status_check
  check (approval_status in ('bekliyor','onaylandi','revize_onaylandi','reddedildi'));

-- Tek kalem kuralı (trg_one_item_per_purchase_request) yalnızca is_multi_item=false taleplerde sürer.
create or replace function public.enforce_one_item_per_purchase_request()
returns trigger
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare
  v_multi boolean;
begin
  select is_multi_item into v_multi
  from public.purchase_requests
  where id = new.request_id
  for update;

  if not found then
    raise exception 'Satın alma talebi bulunamadı.';
  end if;

  if coalesce(v_multi, false) then
    return new;
  end if;

  if exists (
    select 1 from public.purchase_request_items where request_id = new.request_id
  ) then
    raise exception 'Her satın alma talebinde yalnızca bir kalem bulunabilir.';
  end if;

  return new;
end;
$function$;

-- Çok kalemli talep açar (1-30 kalem). Talep kodu sunucuda üretilir, kalem kodu SAT-YYYY-NNN/k.
create or replace function public.create_purchase_request_multi(
  p_project_id text, p_title text, p_request_note text, p_requested_by uuid,
  p_items jsonb, p_urgency text default 'normal', p_needed_by date default null,
  p_receiver_name text default null, p_contact_phone text default null,
  p_category text default null)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid;
  v_attempt int := 0;
  v_item jsonb;
  v_i int := 0;
begin
  if p_requested_by is distinct from auth.uid() then
    raise exception 'Bu işlem için yetkiniz yok.';
  end if;
  if p_project_id is null or btrim(p_project_id) = '' then
    raise exception 'Proje seçimi zorunludur.';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id) then
    raise exception 'Seçilen proje bulunamadı.';
  end if;
  if not public.has_project_access(p_project_id) then
    raise exception 'Bu projeye erişim yetkiniz yok.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'Talep 1 ile 30 arasında kalem içermelidir.';
  end if;
  if coalesce(p_urgency, 'normal') not in ('normal','acil','çok_acil') then
    raise exception 'Geçersiz aciliyet.';
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if coalesce(btrim(v_item->>'name'), '') = '' then
      raise exception 'Her kalemin adı zorunludur.';
    end if;
    if coalesce(nullif(v_item->>'quantity', '')::numeric, 0) <= 0 then
      raise exception 'Her kalemin miktarı sıfırdan büyük olmalıdır.';
    end if;
  end loop;

  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.purchase_requests (
        project_id, title, request_note, status, requested_by, category, request_no,
        urgency, needed_by, receiver_name, contact_phone, is_multi_item
      ) values (
        p_project_id, p_title, p_request_note, 'teklif_toplama', p_requested_by,
        coalesce(p_category, 'diger'),
        public.fn_next_purchase_request_no(extract(year from now())::int),
        coalesce(p_urgency, 'normal'), p_needed_by,
        nullif(btrim(p_receiver_name), ''), nullif(btrim(p_contact_phone), ''), true
      ) returning id into v_id;
      exit;
    exception when unique_violation then
      if v_attempt >= 20 then raise; end if;
    end;
  end loop;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_i := v_i + 1;
    insert into public.purchase_request_items (
      request_id, item_no, name, description, brand, quantity, unit,
      usage_area, requester_note, bom_item_id, category
    ) values (
      v_id, v_i, btrim(v_item->>'name'),
      nullif(btrim(v_item->>'description'), ''), nullif(btrim(v_item->>'brand'), ''),
      (v_item->>'quantity')::numeric, coalesce(nullif(v_item->>'unit', ''), 'Adet'),
      nullif(btrim(v_item->>'usage_area'), ''), nullif(btrim(v_item->>'note'), ''),
      nullif(v_item->>'bom_item_id', '')::uuid,
      nullif(btrim(v_item->>'material_category'), '')
    );
  end loop;

  return v_id;
end;
$function$;

revoke all on function public.create_purchase_request_multi(text,text,text,uuid,jsonb,text,date,text,text,text) from public, anon;
grant execute on function public.create_purchase_request_multi(text,text,text,uuid,jsonb,text,date,text,text,text) to authenticated;
