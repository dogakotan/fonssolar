-- İş planı: MS Project'teki gibi 1 günlük görev ile kilometre taşı (0 gün) ayrılsın.
-- Yalnızca ekleme: bir kolon ve onu okuyan/yazan iki fonksiyona birer alan. Tarih, ilerleme ve bağlar değişmez.
begin;
select set_config('fons.defer_risks', 'on', true);

alter table public.project_tasks add column is_milestone boolean not null default false;

-- Bugüne kadar kilometre taşı olarak gösterilen görevler (miktarsız ve tek günlük) öyle kalır.
update public.project_tasks set is_milestone = true
where planned_start = planned_end and coalesce(target_qty, 0) = 0;

do $do$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.get_project_gantt(text,date)'::regprocedure);
  v_new := replace(v_def, $a$'target_qty', pt.target_qty,$a$, $a$'is_milestone', pt.is_milestone, 'target_qty', pt.target_qty,$a$);
  if v_new = v_def then raise exception 'get_project_gantt beklenen gövdede değil'; end if;
  execute v_new;

  v_def := pg_get_functiondef('public.save_project_plan(text,jsonb)'::regprocedure);
  v_new := replace(v_def, 'notes, target_qty, unit, status)', 'notes, target_qty, unit, is_milestone, status)');
  v_new := replace(v_new, $a$nullif(x->>'unit', ''), 'beklemede'$a$, $a$nullif(x->>'unit', ''), coalesce((x->>'is_milestone')::boolean, false), 'beklemede'$a$);
  v_new := replace(v_new, $a$else t.unit end,$a$, $a$else t.unit end,
      is_milestone = case when x ? 'is_milestone' then coalesce((x->>'is_milestone')::boolean, false) else t.is_milestone end,$a$);
  if (length(v_new) - length(replace(v_new, 'is_milestone', ''))) / length('is_milestone') <> 6 then
    raise exception 'save_project_plan beklenen gövdede değil';
  end if;
  execute v_new;
end;
$do$;
commit;
