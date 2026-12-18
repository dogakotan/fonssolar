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
    t('t11','4.2','Geçici kabul','Devreye Alma','2027-03-20','2027-03-20',0,'bekliyor',0,null),
  ]
  return { authorized: true, project: { id: 'kurgu-izmir', name: 'Kurgu İzmir GES', start_date: '2026-10-01', target_date: '2027-03-31' }, tasks, task_progress: {} }
}

test('İş Planı Liste görünümü: süzgeçler, gecikme; eski görünümler kalktı', async ({ page }) => {
  await installMock(page, 'proje_yoneticisi', { calls: [], menu: 'bolumlu' })
  await page.route(/rpc\/get_project_gantt/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ganttFixture()) }))
  await page.goto('/dashboard/projeler/kurgu-izmir/gantt?view=sade')
  const table = page.getByRole('table', { name: 'İş planı' })
  await expect(table).toBeVisible()
  await expect(page.locator('.is-plani-sections').getByRole('button', { name: 'Liste', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(table.locator('.isp-row:not(.isp-header)')).toHaveCount(11)
  await expect(table).toContainText('18 gün gecikti')
  await page.getByRole('button', { name: /^Geciken/ }).click()
  await expect(table.locator('.isp-row:not(.isp-header)')).toHaveCount(3)
  // Yalnız üç görünüm kaldı; eski Gantt/Detaylı adresleri son kullanılan görünüme (burada Liste) düşer.
  await expect(page.locator('.is-plani-sections button')).toHaveText(['Zaman Çizelgesi', 'Liste', 'Aylık Plan'])
  await page.goto('/dashboard/projeler/kurgu-izmir/gantt?view=detay')
  await expect(page.getByRole('table', { name: 'İş planı' })).toBeVisible()
})

const DEPS = [
  { task_id: 't2', predecessor_id: 't1', dep_type: 'SS', lag_days: 14 },
  { task_id: 't5', predecessor_id: 't4', dep_type: 'SS', lag_days: 21 },
  { task_id: 't6', predecessor_id: 't5', dep_type: 'FS', lag_days: 0 },
  { task_id: 't10', predecessor_id: 't8', dep_type: 'FS', lag_days: 9 },
]

test('Zaman Çizelgesi varsayılan: MS Project tablosu, öncüller, özet ve kilometre taşı', async ({ page }) => {
  await installMock(page, 'proje_yoneticisi', { calls: [], menu: 'bolumlu' })
  await page.route(/rpc\/get_project_gantt/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ganttFixture()) }))
  await page.route(/rest\/v1\/task_dependencies/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DEPS) }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/dashboard/projeler/kurgu-izmir/gantt')
  const table = page.getByRole('table', { name: 'Zaman çizelgesi' })
  await expect(table).toBeVisible()
  await expect(table.getByRole('columnheader')).toHaveText(['Kimlik', 'Görev Adı', 'Süre', 'Başlangıç', 'Bitiş', 'Öncüller', '% Tamam.', 'Kaynak Adları'])
  await expect(table.locator('.msp-row.is-summary')).not.toHaveCount(0)
  await expect(table.locator('.msp-milestone')).toHaveCount(1)
  await expect(table.locator('.msp-arrows > path')).toHaveCount(4)
  await expect(table).toContainText('0 gün')
  await page.screenshot({ path: process.env.SHOT || 'test-results/zaman-cizelgesi.png' })
  await page.getByRole('button', { name: 'Ay', exact: true }).click()
  await page.getByRole('button', { name: 'Özet görevler' }).click()
  await expect(table.locator('.msp-row:not(.is-summary)')).toHaveCount(0)
})

test('Zaman Çizelgesi düzenleme (proje yöneticisi): süre, öncül, görev ekle; şantiye şefinde yok', async ({ page }) => {
  const writes = []
  await installMock(page, 'proje_yoneticisi', { calls: [], menu: 'bolumlu' })
  await page.route(/rpc\/get_project_gantt/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ganttFixture()) }))
  await page.route(/rest\/v1\/task_dependencies/, r => {
    if (r.request().method() !== 'GET') writes.push({ method: r.request().method(), url: r.request().url(), body: r.request().postData() })
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DEPS) })
  })
  await page.route(/rest\/v1\/project_tasks/, r => {
    if (r.request().method() !== 'GET') writes.push({ method: r.request().method(), url: r.request().url(), body: r.request().postData() })
    return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/dashboard/projeler/kurgu-izmir/gantt')
  const table = page.getByRole('table', { name: 'Zaman çizelgesi' })
  await expect(table).toBeVisible()
  await page.getByRole('button', { name: 'Düzenle', exact: true }).click()
  const row = name => table.locator('.msp-row').filter({ hasText: name })

  // Süre 46 → 50 gün: bitiş = 10.11.26 + 49 gün = 29.12.26
  await row('Kazık çakımı').locator('.col-dur .msp-editable').dblclick()
  await table.locator('.msp-input').fill('50 gün')
  await table.locator('.msp-input').press('Enter')
  await expect.poll(() => writes.find(w => w.method === 'PATCH' && w.url.includes('project_tasks'))?.body).toContain('"planned_end":"2026-12-29"')

  // Geçersiz öncül: özet satır (1 numaralı) öncül olamaz
  await row('Panel montajı').locator('.col-pred .msp-editable').dblclick()
  await table.locator('.msp-input').fill('1')
  await table.locator('.msp-input').press('Enter')
  await expect(page.getByRole('alert')).toContainText('yok')

  // Geçerli öncül: 3 numaralı görev (Kazık çakımı); eski öncül (4) silinir
  await row('Panel montajı').locator('.col-pred .msp-editable').dblclick()
  await table.locator('.msp-input').fill('3SS+2 g')
  await table.locator('.msp-input').press('Enter')
  await expect.poll(() => writes.find(w => w.method === 'POST' && w.url.includes('task_dependencies'))?.body).toContain('"predecessor_id":"t4"')
  await expect.poll(() => writes.some(w => w.method === 'DELETE' && w.url.includes('task_dependencies'))).toBe(true)

  // Görev ekle: seçili görevin grubuna, bir sonraki kodla
  await row('Kazık çakımı').locator('.col-id').click()
  await page.getByRole('button', { name: '+ Görev ekle' }).click()
  await expect.poll(() => writes.find(w => w.method === 'POST' && w.url.includes('project_tasks'))?.body).toContain('"task_code":"2.3"')
})

test('Zaman Çizelgesi: şantiye şefi için Düzenle düğmesi yok', async ({ page }) => {
  await installMock(page, 'santiye_sefi', { calls: [], menu: 'bolumlu' })
  await page.route(/rpc\/get_project_gantt/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ganttFixture()) }))
  await page.goto('/dashboard/is-plani')
  await expect(page.getByRole('table', { name: 'Zaman çizelgesi' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Düzenle', exact: true })).toHaveCount(0)
  await expect(page.locator('.msp-editable')).toHaveCount(0)
})
