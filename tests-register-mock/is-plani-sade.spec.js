// İş Planı: Liste ve MS Project gibi çalışan Gantt Şeması — ağ taklitli; kayıtlar save_project_plan yükünden doğrulanır.
import { test, expect } from '@playwright/test'
import { installMock } from './mockSupabase.js'
import { installPlanState } from './sahaVerisi.js'

// Fixture tarihleri sabit; gecikme günleri bugüne bağlı kalmasın.
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-12-18T09:00:00+03:00')))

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
  await expect(page.locator('.is-plani-sections button')).toHaveText(['Gantt Şeması', 'Liste', 'Aylık Plan'])
  await page.goto('/dashboard/projeler/kurgu-izmir/gantt?view=detay')
  await expect(page.getByRole('table', { name: 'İş planı' })).toBeVisible()
})

const DEPS = [
  { task_id: 't2', predecessor_id: 't1', dep_type: 'SS', lag_days: 14 },
  { task_id: 't5', predecessor_id: 't4', dep_type: 'SS', lag_days: 21 },
  { task_id: 't6', predecessor_id: 't5', dep_type: 'FS', lag_days: 0 },
  { task_id: 't10', predecessor_id: 't8', dep_type: 'FS', lag_days: 9 },
]


async function openGantt(page, role) {
  await installMock(page, role, { calls: [], menu: 'bolumlu' })
  const state = await installPlanState(page, { gantt: ganttFixture(), deps: DEPS })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(role === 'santiye_sefi' ? '/dashboard/is-plani?view=proje' : '/dashboard/projeler/kurgu-izmir/gantt?view=proje')
  const cell = (task, col) => page.locator(`[data-task=${task}] .col-${col}`)
  await expect(cell('t1', 'name')).toBeVisible()
  return { state, cell, last: () => state.changes.at(-1) }
}

const HEADERS = ['Kimlik', 'Kod', 'Görev Adı', 'Süre', 'Başlangıç', 'Bitiş', 'Öncüller', '% Tamam.', 'Kaynak Adları']

test('Gantt Şeması: MS Project sütunları, özet satırlar, kilometre taşı ve bağlantı okları', async ({ page }) => {
  await openGantt(page, 'proje_yoneticisi')
  await expect(page.getByRole('columnheader')).toHaveText(HEADERS)
  await expect(page.locator('.msp-row.is-summary')).not.toHaveCount(0)
  await expect(page.locator('.msp-milestone')).toHaveCount(1)
})

test('Gantt Şeması düzenleme: hücreye yaz, öncül bağla, görev ekle, sil, geri al', async ({ page }) => {
  const { cell, last, state } = await openGantt(page, 'proje_yoneticisi')

  // Süre 46 → 50 gün: bitiş 29.12.2026, buna SS ile bağlı işler gerekmedikçe kaymaz.
  await cell('t4', 'dur').click()
  await page.keyboard.type('50')
  await page.keyboard.press('Enter')
  await expect.poll(() => last()?.update?.find(u => u.id === 't4')?.planned_end).toBe('2026-12-29')

  // Özet satır (1) öncül olamaz: kayıt gitmez.
  const before = state.changes.length
  await cell('t7', 'pred').click()
  await page.keyboard.type('1')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert').first()).toBeVisible()
  expect(state.changes.length).toBe(before)
  await page.keyboard.press('Escape')

  // Delete görevi siler, Ctrl+Z aynı görevi aynı kimlikle geri getirir.
  await cell('t11', 'name').click()
  await page.keyboard.press('Delete')
  await page.getByRole('button', { name: 'Sil', exact: true }).click()
  await expect.poll(() => last()?.remove).toEqual(['t11'])
  await page.keyboard.press('Control+z')
  await expect.poll(() => last()?.insert?.[0]?.id).toBe('t11')

  // Insert seçili satırın üstüne yeni görev açar.
  await cell('t5', 'name').click()
  await page.keyboard.press('Insert')
  await page.waitForTimeout(200)
  await page.keyboard.type('Ara iş')
  await page.keyboard.press('Enter')
  await expect.poll(() => state.tasks.some(t => t.task_name === 'Ara iş')).toBe(true)
})

test('Gantt Şeması: şantiye şefi görür ama düzenleyemez', async ({ page }) => {
  const { cell, state } = await openGantt(page, 'santiye_sefi')
  await cell('t4', 'dur').click()
  await page.keyboard.type('50')
  await page.keyboard.press('Enter')
  await cell('t4', 'name').click()
  await page.keyboard.press('Delete')
  await page.waitForTimeout(300)
  await expect(page.getByRole('button', { name: 'Sil', exact: true })).toHaveCount(0)
  expect(state.changes).toEqual([])
})
