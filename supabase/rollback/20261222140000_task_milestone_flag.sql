-- Ters SQL: 20261222140000_task_milestone_flag
begin;
do $do$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.get_project_gantt(text,date)'::regprocedure);
  execute replace(v_def, $a$'is_milestone', pt.is_milestone, $a$, '');
  v_def := pg_get_functiondef('public.save_project_plan(text,jsonb)'::regprocedure);
  v_def := replace(v_def, 'unit, is_milestone, status)', 'unit, status)');
  v_def := replace(v_def, $a$coalesce((x->>'is_milestone')::boolean, false), 'beklemede'$a$, $a$'beklemede'$a$);
  v_def := replace(v_def, $a$
      is_milestone = case when x ? 'is_milestone' then coalesce((x->>'is_milestone')::boolean, false) else t.is_milestone end,$a$, '');
  execute v_def;
end;
$do$;
alter table public.project_tasks drop column is_milestone;
commit;
