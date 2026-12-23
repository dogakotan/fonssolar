-- Kişiye özel unvan. Yalnızca görünen addır; yetki role_key'den gelmeye devam eder. Boşsa rol adı görünür.
begin;
set local lock_timeout = '3s';

alter table public.profiles add column job_title text check (length(btrim(job_title)) between 1 and 60);
comment on column public.profiles.job_title is 'Ekranda görünen unvan. Yetki vermez; boşsa rolün adı gösterilir.';

update public.profiles p set job_title = t.title
from (values
  ('berksurucu@fonssolar.com', 'Satın Alma'),
  ('tolga.senel@fonssolar.com', 'Proje Müdürü'),
  ('dogan.utku@fonssolar.com', 'Şantiye Müdürü')
) t(email, title)
where lower(p.email) = t.email;
commit;
