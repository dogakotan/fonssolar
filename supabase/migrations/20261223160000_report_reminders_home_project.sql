-- Şantiye şefine başka projeleri de görme izni (user_project_access) verilince rapor hatırlatmaları o projelere yayılmasın.
-- Ana projesi (profiles.project_id) olan şefte hatırlatma yalnızca ana proje içindir; ana projesi yoksa eskisi gibi izinli projeler.
CREATE OR REPLACE FUNCTION public.create_daily_report_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_target record;
  v_date_label text;
begin
  v_date_label := extract(day from current_date)::text || ' ' ||
    (array['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'])[extract(month from current_date)::int] || ' ' ||
    extract(year from current_date)::text;

  for v_target in
    select distinct p.id as profile_id, pr.project_id
    from profiles p
    join lateral (
      select p.project_id as project_id
      union
      select upa.project_id from user_project_access upa where upa.user_id = p.id and p.project_id is null
    ) pr on pr.project_id is not null
    where p.role_key = 'santiye_sefi'
  loop
    if exists (
      select 1 from daily_reports
      where project_id = v_target.project_id and report_date = current_date
    ) then
      continue;
    end if;

    if exists (
      select 1 from notifications
      where recipient_id = v_target.profile_id
        and project_id = v_target.project_id
        and entity_type = 'daily_report_reminder'
        and event_type = 'pending'
        and created_at::date = current_date
    ) then
      continue;
    end if;

    perform notify_user(
      v_target.profile_id, null, v_target.project_id,
      'daily_report_reminder', gen_random_uuid(), 'pending',
      v_date_label || ' raporu henüz girilmedi',
      'Günlük saha raporunu girmeyi unutmayın.'
    );
  end loop;
end;
$function$;

create or replace function public.notify_missing_daily_reports() returns void
language plpgsql security definer set search_path to 'public' as $function$
declare
  v record;
  v_id uuid;
begin
  for v in
    select pr.id, pr.name from public.projects pr
    where exists (select 1 from public.profiles p where p.role_key = 'santiye_sefi'
        and (p.project_id = pr.id or (p.project_id is null and exists (select 1 from public.user_project_access a where a.user_id = p.id and a.project_id = pr.id))))
      and not exists (select 1 from public.daily_reports d where d.project_id = pr.id and d.report_date = current_date and not coalesce(d.auto_created_from_progress, false))
  loop
    v_id := gen_random_uuid();
    perform public.notify_role('proje_yoneticisi', null, v.id, 'daily_report_reminder', v_id, 'pending', 'Bugün rapor gelmedi: ' || v.name, to_char(current_date, 'DD.MM.YYYY'));
    perform public.notify_role('admin', null, v.id, 'daily_report_reminder', v_id, 'pending', 'Bugün rapor gelmedi: ' || v.name, to_char(current_date, 'DD.MM.YYYY'));
  end loop;
end;
$function$;
