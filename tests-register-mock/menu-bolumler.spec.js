// Sade menü (en fazla 7 öğe, Kayıtlar gizli) + register sayfaları — ağ taklitli, yalnızca okuma (veritabanı yok, yazma yok).
// Koşturma: npx playwright test -c playwright.register-mock.config.js
// Beklenen menüler burada ELLE yazıldı (MENU_bolumler.sql'in canlı ROLLBACK provası çıktısı + Sidebar etiketleri).
import { test, expect } from '@playwright/test'
import { installMock } from './mockSupabase.js'

const SHOTS = process.env.REGISTER_SCREENSHOT_DIR || 'test-results/register-ekran'

function assertReadOnly(calls) {
  expect(calls.filter(c => c.leaked), 'canlı Supabase adresine istek gitmemeli').toEqual([])
  const writes = calls.filter(c => c.method !== 'GET' && c.method !== 'HEAD' && c.method !== 'OPTIONS'
    && !/^\/rest\/v1\/rpc\/(get_[a-z_]+|has_purchasing_engineer)$/.test(c.path || ''))
  expect(writes, 'yalnızca okuma istekleri').toEqual([])
}

// Sade menü: yakın sayfalar tek öğede (sidebarMenu.MENU_GROUPS), bildirimler zilde.
const EXPECTED_MENU = {
  admin: ['Genel Bakış', 'Satın Alma', 'Sorunlar', 'Projeler', 'Yönetim'],
  proje_yoneticisi: ['Genel Bakış', 'Satın Alma', 'Sorunlar', 'Projeler', 'Yönetim'],
  santiye_sefi: ['Genel Bakış', 'İş Planı', 'Satın Alma', 'Günlük Raporlar', 'Sorunlar'],
  muhasebe: ['Genel Bakış', 'Satın Alma'],
}

// Register uyarı rozetleri Kayıtlar ile birlikte menüden kalktı; menüde rozet kalmıyor.
const EXPECTED_BADGES = { admin: {}, proje_yoneticisi: {}, santiye_sefi: {}, muhasebe: {} }

async function readMenu(page) {
  await expect(page.locator('.sidebar-nav .nav-item').first()).toBeVisible()
  return page.locator('.sidebar-nav .nav-label').allTextContents()
}

async function readBadges(page) {
  return page.locator('.sidebar-nav .nav-item').evaluateAll(items => Object.fromEntries(items
    .filter(i => i.querySelector('.nav-badge'))
    .map(i => [i.querySelector('.nav-label').textContent, i.querySelector('.nav-badge').textContent])))
}

for (const role of Object.keys(EXPECTED_MENU)) {
  test(`${role}: sade menü, bildirimler ve eski Register menüde yok, rozetler`, async ({ page }) => {
    const calls = []
    await installMock(page, role, { calls, menu: 'bolumlu' })
    await page.goto('/dashboard/genel')
    await expect.poll(() => readMenu(page)).toEqual(EXPECTED_MENU[role])
    await expect(page.locator('.nav-section-label')).toHaveCount(0)
    await expect.poll(() => readBadges(page)).toEqual(EXPECTED_BADGES[role])
    await page.screenshot({ path: `${SHOTS}/${role}-menu-sade.png` })
    assertReadOnly(calls)
  })
}

test('sayfa sekmeleri: gizli Kayıtlar adresle açılır, register türleri sekmede; zilden tüm bildirimler', async ({ page }) => {
  const calls = []
  await installMock(page, 'proje_yoneticisi', { calls, menu: 'bolumlu' })
  await page.goto('/dashboard/register-claim')
  const nav = page.locator('.sidebar-nav')
  await expect(nav.getByRole('button', { name: /^Kayıtlar/ })).toHaveCount(0)
  const tabs = page.getByRole('tablist', { name: 'Kayıtlar' })
  await expect(tabs.getByRole('tab', { name: 'Claim' })).toHaveAttribute('aria-selected', 'true')
  await tabs.getByRole('tab', { name: 'Kararlar' }).click()
  await expect(page).toHaveURL(/\/dashboard\/register-decision$/)
  await expect(page.locator('.register-title')).toHaveText('Karar')
  // Tek sayfalı öğede şerit yok
  await nav.getByRole('button', { name: 'Sorunlar', exact: true }).click()
  await expect(page.locator('.page-tabs')).toHaveCount(0)
  // Bildirimler: zil → Tümünü gör
  await page.locator('.dash-header').getByRole('button', { name: /bildirim/i }).first().click()
  await page.getByRole('button', { name: 'Tümünü gör' }).click()
  await expect(page).toHaveURL(/\/dashboard\/bildirimler$/)
  await page.screenshot({ path: `${SHOTS}/menu-sayfa-sekmeleri.png` })
  assertReadOnly(calls)
})

test.skip('muhasebe: Finans ve Ödemeler tek öğede iki sekme', async ({ page }) => {
  const calls = []
  await installMock(page, 'muhasebe', { calls, menu: 'bolumlu' })
  await page.goto('/dashboard/odemeler')
  await expect(page.locator('.sidebar-nav').getByRole('button', { name: 'Finans', exact: true })).toHaveAttribute('aria-current', 'page')
  const tabs = page.getByRole('tablist', { name: 'Finans' })
  await expect(tabs.getByRole('tab')).toHaveText(['Finans', 'Ödemeler'])
  await expect(tabs.getByRole('tab', { name: 'Ödemeler' })).toHaveAttribute('aria-selected', 'true')
  assertReadOnly(calls)
})

test('bölüm tabloları olmasa da menü çizilir', async ({ page }) => {
  const calls = []
  await installMock(page, 'proje_yoneticisi', { calls, menu: 'duz' })
  await page.goto('/dashboard/genel')
  await expect(page.locator('.sidebar-nav').getByRole('button', { name: 'Genel Bakış', exact: true })).toBeVisible()
  await expect(page.locator('.nav-section-label')).toHaveCount(0)
  assertReadOnly(calls)
})

test('adresle RFI: registerın kendi sekme şeridi yok, durum süzgeci ve arama, yan panelde durum geçmişi', async ({ page }) => {
  const calls = []
  await installMock(page, 'proje_yoneticisi', { calls, menu: 'bolumlu' })
  await page.goto('/dashboard/register-rfi')
  await expect(page.locator('.register-title')).toHaveText('RFI')
  await expect(page.getByRole('tablist', { name: 'Register türleri' })).toHaveCount(0)
  await expect(page.locator('.register-footer')).toContainText('13 kayıt')
  await page.getByRole('combobox', { name: 'Durum süzgeci' }).selectOption({ label: 'Açık' })
  await expect(page.locator('.register-footer')).toContainText('3 kayıt')
  for (const cell of await page.locator('.register-table tbody tr td:nth-child(3)').allTextContents()) expect(cell).toContain('Açık')
  await page.getByRole('combobox', { name: 'Durum süzgeci' }).selectOption('')
  await page.getByRole('searchbox', { name: 'Kayıtlarda ara' }).fill('inverter')
  await expect(page.locator('.register-table tbody tr')).toHaveCount(1)
  await page.locator('.register-table tbody tr').first().click()
  const panel = page.getByRole('dialog')
  await expect(panel).toContainText('RFI-TIZ-0001')
  await expect(panel.locator('.register-history-list li')).toHaveCount(2)
  await expect(page).toHaveURL(/register-rfi\?kayit=/)
  await page.screenshot({ path: `${SHOTS}/menu-rfi-panel.png`, fullPage: true })
  expect(calls.some(c => c.path === '/rest/v1/rpc/get_register_status_history')).toBeTruthy()
  assertReadOnly(calls)
})

test('Riskler: get_register_list\'ten okunur, RSK numarası, durum geçmişi', async ({ page }) => {
  const calls = []
  await installMock(page, 'santiye_sefi', { calls, menu: 'bolumlu' })
  await page.goto('/dashboard/register-risk')
  await expect(page.locator('.register-title')).toHaveText('Riskler')
  await expect(page.locator('.register-table tbody tr')).toHaveCount(2)
  const heads = (await page.locator('.register-table th').allTextContents()).map(h => h.replace(/[▲▼]/g, '').trim())
  expect(heads[0]).toBe('Numara')
  expect(heads).toEqual(expect.arrayContaining(['Başlık', 'Durum', 'Şiddet', 'Olasılık', 'Etki', 'Skor', 'Önlem termini', 'Risk sahibi', 'WBS', 'Alan', 'Görev']))
  expect(heads).not.toContain('Öncelik')
  await expect(page.locator('.register-code')).toContainText('TIZ')
  // Varsayılan sıra skora göre azalan
  await expect(page.locator('.register-table tbody tr').first()).toContainText('RSK-TIZ-0002')
  await expect(page.locator('.register-table tbody tr').first()).toContainText('trafo teslim')
  await page.getByRole('searchbox', { name: 'Kayıtlarda ara' }).fill('RSK-TIZ-0001')
  await expect(page.locator('.register-table tbody tr')).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Kayıtlarda ara' }).fill('')
  await page.getByRole('combobox', { name: 'Durum süzgeci' }).selectOption({ label: 'Kapatıldı' })
  await expect(page.locator('.register-table tbody tr')).toHaveCount(1)
  await page.locator('.register-table tbody tr').first().click()
  const panel = page.getByRole('dialog')
  await expect(panel.locator('.register-panel-head .register-no')).toHaveText('RSK-TIZ-0001')
  await expect(panel.locator('.register-panel-sub')).toContainText('sıra 1')
  await expect(panel).toContainText('M6')
  await expect(panel.locator('.register-history-list li')).toHaveCount(2)
  await expect(panel.locator('.register-history-list li').nth(1)).toContainText('Kapatıldı')
  expect(calls.some(c => c.path === '/rest/v1/project_risks')).toBeFalsy()
  expect(calls.some(c => c.path === '/rest/v1/rpc/get_register_list')).toBeTruthy()
  expect(calls.some(c => c.path === '/rest/v1/rpc/get_register_status_history')).toBeTruthy()
  await page.screenshot({ path: `${SHOTS}/menu-risk.png`, fullPage: true })
  assertReadOnly(calls)
})

test('Çizimler: yalnızca çizim türündeki dokümanlar, süzgeç düğmesi yok', async ({ page }) => {
  const calls = []
  await installMock(page, 'admin', { calls, menu: 'bolumlu' })
  await page.goto('/dashboard/register-drawing')
  await expect(page.locator('.register-title')).toHaveText('Çizimler')
  await expect(page.locator('.register-table tbody tr')).toHaveCount(1)
  await expect(page.locator('.register-table tbody tr').first()).toContainText('DRW-TIZ-0001')
  await expect(page.getByRole('group', { name: 'Doküman süzgeci' })).toHaveCount(0)
  assertReadOnly(calls)
})

test('authorized=false: "Bu bölüme erişimin yok", hata yok', async ({ page }) => {
  const calls = []
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await installMock(page, 'proje_yoneticisi', { calls, menu: 'bolumlu', unauthorized: 'interface' })
  await page.goto('/dashboard/register-interface')
  await expect(page.getByRole('status')).toHaveText('Bu bölüme erişimin yok.')
  await expect(page.locator('.register-error')).toHaveCount(0)
  expect(errors).toEqual([])
  assertReadOnly(calls)
})

test('muhasebe RFI sayfasını adresten açamaz', async ({ page }) => {
  const calls = []
  await installMock(page, 'muhasebe', { calls, menu: 'bolumlu' })
  await page.goto('/dashboard/register-rfi')
  await expect(page).not.toHaveURL(/register-rfi/)
  assertReadOnly(calls)
})

test('Genel ekranda register uyarı kartları yok (Kayıtlar gizli)', async ({ page }) => {
  const calls = []
  await installMock(page, 'proje_yoneticisi', { calls, menu: 'bolumlu' })
  await page.goto('/dashboard/genel')
  await expect(page.locator('.sidebar-nav .nav-item').first()).toBeVisible()
  await expect(page.getByRole('region', { name: 'Proje kontrol uyarıları' })).toHaveCount(0)
  assertReadOnly(calls)
})

// 20261222120000 sonrası menü: beş rolün kendi işine göre.
const ROLE_MENU = {
  admin: ['Genel Bakış', 'İş Planı', 'Satın Alma', 'Günlük Raporlar', 'Sorunlar', 'Projeler', 'Yönetim'],
  proje_yoneticisi: ['Genel Bakış', 'İş Planı', 'Satın Alma', 'Günlük Raporlar', 'Sorunlar', 'Projeler', 'Yönetim'],
  satin_alma_muhendisi: ['Genel Bakış', 'Satın Alma', 'Sorunlar', 'Projeler'],
  tasarim_muhendisi: ['Genel Bakış', 'İş Planı', 'Satın Alma', 'Günlük Raporlar', 'Sorunlar', 'Projeler'],
  santiye_sefi: ['Genel Bakış', 'İş Planı', 'Satın Alma', 'Günlük Raporlar', 'Sorunlar'],
}
for (const role of Object.keys(ROLE_MENU)) {
  test(`${role}: menüdeki her sayfa hatasız açılır, Malzeme Listesi hiçbir yerde yok`, async ({ page }) => {
    const calls = []
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await installMock(page, role, { calls, menu: 'saha' })
    await page.goto('/dashboard/genel')
    await expect.poll(() => readMenu(page)).toEqual(ROLE_MENU[role])
    for (const label of ROLE_MENU[role]) {
      await page.locator('.sidebar-nav').getByRole('button', { name: label, exact: true }).click()
      await page.waitForTimeout(400)
      await expect(page.getByText('Malzeme Listesi')).toHaveCount(0)
      await expect(page.getByText(/bir hata oluştu|yüklenemedi/i)).toHaveCount(0)
    }
    expect(errors).toEqual([])
    assertReadOnly(calls)
  })
}
