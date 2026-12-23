-- Ters SQL: 20261223150000_profile_job_title (önce ekran eski sürüme dönmeli; yeni ekran bu kolonu okur)
begin;
alter table public.profiles drop column job_title;
commit;
