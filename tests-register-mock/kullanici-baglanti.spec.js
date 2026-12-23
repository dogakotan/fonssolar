// Şifresiz hesap açma ve şifre belirleme bağlantısı — ağ taklitli; veritabanı yok.
import { test, expect } from '@playwright/test'
import { installMock, MOCK_HOST } from './mockSupabase.js'

const reply = (route, body, status = 200) => route.fulfill({
  status, contentType: 'application/json', body: JSON.stringify(body),
  headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
})

test('yönetici şifre girmeden hesap açar, gönderilecek bağlantıyı alır; test projesi formda görünür', async ({ page }) => {
  let sent = null
  let linkArgs = null
  await installMock(page, 'admin', { calls: [], menu: 'saha' })
  await page.route(`http://${MOCK_HOST}/rest/v1/projects**`, route => reply(route, [{ id: 'kurgu-izmir', name: 'Kurgu İzmir GES' }, { id: 'test-kurgu', name: 'Kurgu Deneme – TEST' }]))
  await page.route(`http://${MOCK_HOST}/rest/v1/profiles**`, route => (route.request().url().includes('created_at') ? reply(route, [{ id: 'u-9', full_name: 'Kurgu Eski', email: 'eski@kurgu.test', role_key: 'muhasebe', job_title: 'Mali İşler Müdürü', project_id: null }]) : route.fallback()))
  await page.route(`http://${MOCK_HOST}/functions/v1/create-user`, route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 'ok')
    sent = route.request().postDataJSON()
    return reply(route, { success: true, setup_token: 'anahtar123', user: { id: 'u-10', email: sent.email, full_name: sent.full_name } })
  })
  await page.route(`http://${MOCK_HOST}/functions/v1/manage-user`, route => {
    if (route.request().method() === 'OPTIONS') return reply(route, 'ok')
    linkArgs = route.request().postDataJSON()
    return reply(route, { success: true, setup_token: 'yeni456' })
  })

  await page.goto('/dashboard/kullanicilar')
  await expect(page.getByText('Mali İşler Müdürü')).toBeVisible()
  await expect(page.getByText('Yetki: Muhasebe')).toBeVisible()
  await page.getByRole('button', { name: '+ Kullanıcı Ekle' }).click()
  await page.getByPlaceholder('Örn: Ahmet Yılmaz').fill('Kurgu Şef')
  await page.getByPlaceholder('kullanici@fonssolar.com').fill('sef@kurgu.test')
  await page.getByText('Proje bazlı', { exact: true }).last().click()
  await page.locator('form select').last().selectOption('test-kurgu')
  await expect(page.locator('form input[type="password"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Kullanıcıyı Oluştur' }).click()

  await expect(page.getByRole('dialog')).toContainText('Hesap açıldı')
  await expect(page.getByLabel('Gönderilecek mesaj')).toHaveValue(/\/hesap-olustur#token_hash=anahtar123/)
  expect(sent).toEqual({ email: 'sef@kurgu.test', full_name: 'Kurgu Şef', role_key: 'santiye_sefi', project_id: 'test-kurgu' })
  await page.getByRole('button', { name: 'Kapat' }).click()

  await page.getByRole('button', { name: 'Giriş bağlantısı' }).click()
  await page.getByRole('button', { name: 'Bağlantı oluştur' }).click()
  await expect(page.getByLabel('Gönderilecek mesaj')).toHaveValue(/#token_hash=yeni456/)
  expect(linkArgs).toEqual({ action: 'password-link', userId: 'u-9' })
})

for (const expired of [false, true]) {
  test(expired ? 'süresi dolmuş bağlantı açık hata verir' : 'bağlantı yalnızca form gönderilince kullanılır ve şifre kaydedilir', async ({ page }) => {
    const auth = []
    await page.route(`http://${MOCK_HOST}/auth/v1/**`, route => {
      const req = route.request()
      if (req.method() === 'OPTIONS') return reply(route, 'ok')
      auth.push([req.method(), new URL(req.url()).pathname.split('/').pop(), req.postDataJSON()])
      const user = { id: 'u-10', aud: 'authenticated', email: 'sef@kurgu.test', app_metadata: {}, user_metadata: {} }
      if (req.url().includes('/verify')) return expired ? reply(route, { code: 'otp_expired', msg: 'expired' }, 403)
        : reply(route, { access_token: `e30.${Buffer.from(JSON.stringify({ sub: 'u-10', exp: 4102444800 })).toString('base64url')}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, user })
      return reply(route, user)
    })
    await page.goto('/hesap-olustur#token_hash=anahtar123')
    const pass = page.getByPlaceholder('Yeni şifre (en az 8 karakter)')
    await expect(pass).toBeVisible()
    expect(auth.filter(a => a[1] === 'verify')).toEqual([])
    await pass.fill('kurgu-deneme-1')
    await page.getByPlaceholder('Yeni şifre tekrar').fill('kurgu-deneme-1')
    await page.getByRole('button', { name: 'Şifremi Oluştur' }).click()
    if (expired) {
      await expect(page.getByText(/süresi dolmuş veya daha önce kullanılmış/)).toBeVisible()
      expect(auth.some(a => a[0] === 'PUT')).toBe(false)
    } else {
      await expect(page.getByText('Şifreniz oluşturuldu.')).toBeVisible()
      expect(auth.find(a => a[1] === 'verify')[2]).toMatchObject({ type: 'recovery', token_hash: 'anahtar123' })
    }
  })
}
