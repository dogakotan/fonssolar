-- 20261223180000 geri alma: iki rapor hatırlatması yeniden yalnızca hafta içi çalışır.
select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'daily-report-reminders'), schedule := '0 6 * * 1-5');
select cron.alter_job(job_id := (select jobid from cron.job where jobname = 'daily-report-missing'), schedule := '0 17 * * 1-5');
