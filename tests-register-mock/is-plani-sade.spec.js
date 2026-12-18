// Sade İş Planı (varsayılan görünüm) — ağ taklitli, yalnızca okuma.
import { test, expect } from '@playwright/test'
import { installMock } from './mockSupabase.js'

function ganttFixture() {
  const t = (id, code, name, group, s, e, pct, status, qty=0, unit=null) => ({ id, task_code: code, task_name: name, group_label: group, category: group.split(' › ')[0], planned_start: s, planned_end: e, progress_pct: pct, status, target_qty: qty, unit, total_progress: qty*pct/100, responsible: 'Ali Usta', crew: 'Ekip A', notes: null })
  const tasks = [
    t('t1','1.1','Saha temizliği ve tesviye','İnşaat › Hafriyat','2026-10-01','2026-10-20',100,'tamamlandi',12000,'m²'),
    t('t2','1.2','Kablo kanalı kazısı','İnşaat › Hafriyat','2026-10-15','2026-11-30',80,'devam_ediyor',4200,'m'),
    t('t3','1.3','Çevre çiti','İnşaat › Çit','2026-11-01','2026-12-10',60,'devam_ediyor',2100,'m'),
    t('t4','2.1','Kazık çakımı','Mekanik › Taşıyıcı','2026-11-10','2026-12-25',45,'devam_ediyor',3600,'adet'),
    t('t5','2.2','Konstrüksiyon montajı','Mekanik › Taşıyıcı','2026-12-01','2027-01-20',10,'devam_ediyor',900,'masa'),
    t('t6','2.3','Panel montajı','Mekanik › Panel','2027-01-05','2027-02-15',0,'bekliyor',21600,'adet'),
    t('t7','3.1','DC kablolama','Elektrik › DC','2027-01-15','2027-02-28',0,'bekliyor',90000,'m'),
    t('t8','3.2','İnverter montajı','Elektrik › AC','2027-02-01','2027-02-20',0,'bekliyor',24,'adet'),
    t('t9','3.3','Trafo köşkü','Elektrik › AC','2026-11-20','2026-12-15',30,'devam_ediyor',0,null),
    t('t10','4.1','Kabul ve devreye alma','Devreye Alma','2027-03-01','2027-03-15',0,'bekliyor',0,null),
  ]
  return { authorized: true, project: { id: 'kurgu-izmir', name: 'Kurgu İzmir GES', start_date: '2026-10-01', target_date: '2027-03-31' }, tasks, task_progress: {} }
}

test('İş Planı varsayılan sade liste: süzgeçler, gecikme, diğer görünümler', async ({ page }) => {
  await installMock(page, 'proje_yoneticisi', { calls: [], menu: 'bolumlu' })
  await page.route(/rpc\/get_project_gantt/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ganttFixture()) }))
  await page.goto('/dashboard/projeler/kurgu-izmir/gantt')
  const table = page.getByRole('table', { name: 'İş planı' })
  await expect(table).toBeVisible()
  await expect(page.locator('.is-plani-sections').getByRole('button', { name: 'İş Planı', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(table.locator('.isp-row:not(.isp-header)')).toHaveCount(10)
  await expect(table).toContainText('18 gün gecikti')
  await page.getByRole('button', { name: /^Geciken/ }).click()
  await expect(table.locator('.isp-row:not(.isp-header)')).toHaveCount(3)
  await page.getByRole('combobox', { name: 'Diğer görünümler' }).selectOption('detay')
  await expect(page).toHaveURL(/[?&]view=detay/)
  await expect(page.getByRole('heading', { name: 'Detaylı İş Planı' })).toBeVisible()
})
