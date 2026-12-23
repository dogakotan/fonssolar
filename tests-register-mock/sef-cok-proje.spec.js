// Şantiye şefine başka projeler de açıldığında: hepsini görür, rapor ve ilerlemeyi yalnızca ana projesine girer.
import { test, expect } from '@playwright/test'
import { installMock, MOCK_HOST } from './mockSupabase.js'

const HOME = { id: 'kurgu-izmir', name: 'Kurgu İzmir GES – TEST' }
const OTHERS = [{ id: 'kurgu-adana', name: 'Kurgu Adana GES' }, { id: 'kurgu-diyarbakir', name: 'Kurgu Diyarbakır GES' }]
const ALL = [...OTHERS, HOME]

async function open(page, path) {
  await installMock(page, 'santiye_sefi', { calls: [], menu: 'saha' })
  const reply = (fn, body) => page.route(`http://${MOCK_HOST}/rest/v1/rpc/${fn}`, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }))
  await reply('get_my_projects', ALL)
  await reply('get_home_overview', ALL.map(p => ({ ...p, progress: 10, target_date: '2027-06-01', last_report_date: null, reported_today: false, late_tasks: 0 })))
  await page.goto(path)
}

test('Genel Bakış bütün projeleri listeler, ana proje test projesi olsa da gizlenmez', async ({ page }) => {
  await open(page, '/dashboard/genel')
  const table = page.locator('table.sd-proj')
  for (const p of ALL) await expect(table.getByRole('button', { name: p.name })).toBeVisible()
  await expect(page.getByText(`· ${HOME.name}`)).toBeVisible()
  await table.getByRole('button', { name: 'Kurgu Adana GES' }).click()
  await expect(page).toHaveURL(/\/dashboard\/is-plani/)
  await expect(page.locator('.proje-secim select')).toHaveValue('kurgu-adana')
})

test('Günlük Raporlar ana projeyle açılır; yeni rapor yalnızca ana projede girilir', async ({ page }) => {
  await open(page, '/dashboard/rapor-listesi')
  const picker = page.locator('.proje-secim select')
  await expect(picker).toHaveValue(HOME.id)
  const add = page.getByRole('button', { name: /rapor (gir|ekle|oluştur)|yeni rapor/i })
  await expect(add.first()).toBeVisible()
  await picker.selectOption('kurgu-adana')
  await expect(add).toHaveCount(0)
})

test('Malzeme talebi ana projeyle açılır', async ({ page }) => {
  await open(page, '/dashboard/satin-alma')
  await page.getByRole('button', { name: /Yeni Satın Alma Talebi/ }).first().click()
  await expect(page.getByText('Saha Talep Formu')).toBeVisible()
  await expect(page.locator('select').filter({ hasText: 'Proje seçin' })).toHaveValue(HOME.id)
})
