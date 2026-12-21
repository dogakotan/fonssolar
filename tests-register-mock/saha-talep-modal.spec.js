// Saha Talep Formu (çok kalemli) — ağ taklitli; veritabanı yok. RPC çağrısının içeriğini doğrular.
// Koşturma: npx playwright test -c playwright.register-mock.config.js saha-talep-modal
import { test, expect } from '@playwright/test'
import { installMock, MOCK_HOST } from './mockSupabase.js'

test('şantiye şefi iki kalemli talep gönderir; RPC doğru yükü alır', async ({ page }) => {
  const calls = []
  await installMock(page, 'santiye_sefi', { calls })

  let rpcArgs = null
  // installMock'tan sonra eklenen yol önceliklidir: yalnızca bu form için gereken yanıtlar.
  await page.route(`http://${MOCK_HOST}/rest/v1/projects**`, route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 'kurgu-izmir', name: 'Kurgu İzmir GES' }]) }))
  await page.route(`http://${MOCK_HOST}/rest/v1/procurement_items**`, route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 'bom-1', equipment: 'DC Kablo 6mm2', category: 'Elektrik' }]) }))
  await page.route(`http://${MOCK_HOST}/rest/v1/rpc/create_purchase_request_multi`, route => {
    rpcArgs = route.request().postDataJSON()
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify('req-1') })
  })

  await page.goto('/dashboard/satin-alma')
  await page.getByRole('button', { name: /Yeni Satın Alma Talebi/ }).first().click()
  await expect(page.getByText('Saha Talep Formu')).toBeVisible()

  await page.getByPlaceholder('Örn. Kablo ve ankraj malzemesi').fill('Kablo ve ankraj')
  await page.locator('select:has(option[value="acil"])').selectOption('acil')

  const nameInputs = page.locator('input[list="saha-talep-bom"]')
  await nameInputs.nth(0).fill('DC Kablo 6mm2')
  await page.locator('input[type="number"]').nth(0).fill('250')
  await page.getByRole('button', { name: '+ Kalem ekle' }).click()
  await nameInputs.nth(1).fill('Ankraj cıvatası')
  await page.locator('input[type="number"]').nth(1).fill('40')

  await page.getByRole('button', { name: 'Talebi Gönder' }).click()
  await expect.poll(() => rpcArgs).not.toBeNull()

  expect(rpcArgs.p_project_id).toBe('kurgu-izmir')
  expect(rpcArgs.p_urgency).toBe('acil')
  expect(rpcArgs.p_items).toHaveLength(2)
  expect(rpcArgs.p_items[0]).toMatchObject({ name: 'DC Kablo 6mm2', quantity: 250, bom_item_id: 'bom-1' })
  expect(rpcArgs.p_items[1]).toMatchObject({ name: 'Ankraj cıvatası', quantity: 40, bom_item_id: null })
  expect(calls.filter(c => c.leaked)).toEqual([])
})

test('boş kalem ve eksik alanda form RPC çağırmadan hata gösterir', async ({ page }) => {
  const calls = []
  await installMock(page, 'santiye_sefi', { calls })
  await page.route(`http://${MOCK_HOST}/rest/v1/projects**`, route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: 'kurgu-izmir', name: 'Kurgu İzmir GES' }]) }))
  await page.goto('/dashboard/satin-alma')
  await page.getByRole('button', { name: /Yeni Satın Alma Talebi/ }).first().click()
  await page.getByRole('button', { name: 'Talebi Gönder' }).click()
  await expect(page.getByText('Talep başlığı zorunludur.')).toBeVisible()
  expect(calls.some(c => (c.path || '').includes('create_purchase_request_multi'))).toBe(false)
})
