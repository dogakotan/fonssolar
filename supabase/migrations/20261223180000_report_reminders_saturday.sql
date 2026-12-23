-- Cumartesi de iş günü: rapor hatırlatması (09.00) ve "rapor gelmedi" bildirimi (20.00, İstanbul) cumartesi de çalışır.
select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'daily-report-reminders'), schedule := '0 6 * * 1-6');
select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'daily-report-missing'), schedule := '0 17 * * 1-6');
