// Talep detayı: anlaşılan miktarın görünmesi, teklif silme onayı, geri gönderilen teklifler — ağ taklitli.
import { test, expect } from '@playwright/test'
import { installMock, MOCK_HOST } from './mockSupabase.js'
import { REQUESTS } from './sahaVerisi.js'

async function openRequest(page, role, index, patch = {}, itemPatch = {}) {
  await installMock(page, role, { calls: [], menu: 'saha' })
  const base = REQUESTS[index]
  const request = { ...base, ...patch, items: base.items.map(i => ({ ...i, ...itemPatch })) }
  const reply = body => r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  await page.route(`http://${MOCK_HOST}/rest/v1/rpc/get_purchase_requests_list`, reply({ authorized: true, requests: [request] }))
  await page.route(`http://${MOCK_HOST}/rest/v1/rpc/get_purchase_request_detail`, reply({ authorized: true, request, items: request.items, offers: request.offers, requester_name: request.requester_name, suppliers: [] }))
  const deleted = []
  await page.route(`http://${MOCK_HOST}/rest/v1/rpc/delete_purchase_offer`, r => { deleted.push(r.request().postDataJSON()); return reply(null)(r) })
  await page.goto(`/dashboard/satin-alma?talep=${request.id}`)
  await expect(page.getByRole('heading', { name: /^Kalemler/ })).toBeVisible()
  return { deleted }
}

test('şef yeni miktarı kabul edince kalemde anlaşılan miktar yazar', async ({ page }) => {
  await openRequest(page, 'proje_yoneticisi', 0, {}, { proposed_qty: 40, requester_answer: 'kabul' })
  await expect(page.locator('.sd-line .q').first()).toContainText('40')
  await expect(page.locator('.sd-line .q').first()).toContainText('(istenen 480)')
})

test('reddederken neden yazılmazsa uyarı ekranda görünür', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 })
  await openRequest(page, 'proje_yoneticisi', 0)
  await page.getByRole('button', { name: 'Reddet', exact: true }).last().click()
  await page.getByRole('button', { name: /^Kararı kaydet/ }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Reddedilen kalem için nedenini yazın.' })).toBeInViewport()
})

test('teklif silmeden önce sorulur', async ({ page }) => {
  const { deleted } = await openRequest(page, 'satin_alma_muhendisi', 1)
  await page.getByRole('button', { name: 'Sil', exact: true }).click()
  await page.getByRole('group', { name: 'Teklifi silme onayı' }).getByRole('button', { name: 'Vazgeç' }).click()
  expect(deleted).toEqual([])
  await page.getByRole('button', { name: 'Sil', exact: true }).click()
  await page.getByRole('button', { name: 'Evet, sil' }).click()
  await expect.poll(() => deleted.length).toBe(1)
})

test('müdür teklifleri geri gönderdiyse onay düğmesi görünmez', async ({ page }) => {
  await openRequest(page, 'proje_yoneticisi', 2, { offers_submitted_at: null, stage_rejection_note: 'Bir teklif daha alın' })
  await expect(page.getByText('Müdür geri gönderdi')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Bu teklifi onayla' })).toHaveCount(0)
})
