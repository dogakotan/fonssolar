// Günlük Raporlar > İndir: altı seçeneğin hepsi dosya üretir; fotoğraf imzalı adresten alınır.
import { test, expect } from '@playwright/test'
import { statSync } from 'node:fs'
import { installMock, MOCK_HOST } from './mockSupabase.js'
import { REPORTS } from './sahaVerisi.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('günün, haftanın ve ayın raporu PDF ve Excel olarak iner', async ({ page }) => {
  const errors = []
  page.on('dialog', d => { errors.push(d.message()); d.dismiss() })
  await installMock(page, 'proje_yoneticisi', { calls: [], menu: 'saha' })
  const last = REPORTS[0]
  const json = body => r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  const report = { ...last, weather_loss_day: false, weather_note: '8°C', notes: `__REPORT_NOTES_META__${JSON.stringify({ isg_notes: 'İş güvenliği konuşması yapıldı.', description: 'Zemin sert, çakım yavaşladı.' })}` }
  const rest = t => `http://${MOCK_HOST}/rest/v1/${t}?**`
  await page.route(rest('daily_reports'), r => {
    const one = (r.request().headers().accept || '').includes('vnd.pgrst.object')
    return json(one ? report : r.request().url().includes('report_date=lt.') ? [] : [report])(r)
  })
  await page.route(rest('personnel_log_entries'), json([{ department: 'mekanik', shift: 'usta', count: 8 }, { department: 'idari', shift: 'mühendis', count: 2 }]))
  await page.route(rest('machinery_logs'), json([{ machine_type: 'gayk_delici', count: 1, status: 'çalışıyor' }]))
  await page.route(rest('daily_tasks'), json([{ report_id: last.id, type: 'tamamlandı', description: 'A blok kazık çakımı' }, { report_id: last.id, type: 'planlandı', description: 'Şaft kablosu çekimi' }]))
  await page.route(rest('daily_report_photos'), json([{ storage_path: 'x/1.png', report_date: last.report_date }]))
  let signed = 0
  await page.route(`http://${MOCK_HOST}/storage/v1/object/sign/saha-fotolari`, r => json([{ path: 'x/1.png', signedURL: '/object/sign/saha-fotolari/x/1.png?token=t' }])(r))
  await page.route(`http://${MOCK_HOST}/storage/v1/object/sign/saha-fotolari/x/**`, r => { signed += 1; return r.fulfill({ status: 200, contentType: 'image/png', body: PNG }) })

  await page.goto('/dashboard/rapor-listesi')
  const menu = page.getByLabel('İndir')
  await expect(menu).toBeVisible()
  for (let i = 0; i < 6; i += 1) {
    await expect(menu).toBeEnabled()
    const wait = page.waitForEvent('download', { timeout: 15000 })
    await menu.selectOption(String(i))
    const file = await wait
    expect(file.suggestedFilename()).toMatch(i % 2 ? /\.xlsx$/ : /\.pdf$/)
    const path = test.info().outputPath(file.suggestedFilename())
    await file.saveAs(path)
    expect(statSync(path).size).toBeGreaterThan(3000)
  }
  expect(errors).toEqual([])
  expect(signed).toBeGreaterThanOrEqual(3)
})
