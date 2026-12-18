import { test, expect } from '@playwright/test'
import { loginUi, signIn } from './helpers.js'

// Zaman Çizelgesi/Liste hiyerarşi ayrımının gerçek gruplama mantığı
// (buildGroupTree, group_label'daki " › " ayracına göre çok seviyeli ağaç)
// hiç test kapsamında değildi — CLAUDE.md'nin belgelediği 09.09.2026 (7-8. tur)
// regresyonunu doğrudan doğrular: Genel İş Planı bir ara sürümde group_label'ın
// yalnızca İLK segmentine göre gruplayıp aynı üst başlık altındaki farklı
// alt dalları (ör. Inverter-1 › AC ile Inverter-2 › AC) tek bir kovada
// birleştiriyordu. Bu test, kendi izole (marker'lı, gerçek proje verisiyle
// çakışmayan) 3 satırlık bir görev seti kurup Genel İş Planı'nda üç seviyenin
// de (üst / inverter / AC-DC) AYRI başlıklar olarak render edildiğini,
// aynı isimli iki farklı dalın (iki "AC" yaprağı) birbirine karışmadığını
// doğrudan tarayıcıda doğruluyor.
async function openMenu(page, name) {
  await page.getByText(name, { exact: true }).first().click()
}

const TOP = `E2ISP${Date.now()}`
const INV1 = `${TOP}-INV1`
const INV2 = `${TOP}-INV2`
const AC = `${TOP}-AC`
const DC = `${TOP}-DC`

// Plan tarihleri bugüne göreli İLERİ tarih. Sabit bir geçmiş tarih (önceden
// 2026-09-30) zamanla geçmişte kalıp risk motorunun (fn_recompute_auto_risks)
// bu geçici görevler için gorev_gecikmesi riski açmasına yol açıyordu; görevler
// silinince riskler TIZ'de sahipsiz kalıyordu (15.10.2026'da bulundu).
function isoDaysFromToday(days) {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test.describe.serial('İş Planı hiyerarşi gruplaması (buildGroupTree)', () => {
  let admin
  const taskIds = []
  const projectId = process.env.TEST_PROJECT_IZMIR

  test.beforeAll(async () => {
    ;({ client: admin } = await signIn(process.env.TEST_ADMIN_EMAIL, process.env.TEST_ADMIN_PASSWORD))

    const rows = [
      { task_code: `${TOP}-A`, task_name: `${TOP} görev A`, group_label: `${TOP} › ${INV1} › ${AC}` },
      { task_code: `${TOP}-B`, task_name: `${TOP} görev B`, group_label: `${TOP} › ${INV1} › ${DC}` },
      { task_code: `${TOP}-C`, task_name: `${TOP} görev C`, group_label: `${TOP} › ${INV2} › ${AC}` },
    ].map(r => ({
      ...r,
      project_id: projectId,
      category: 'elektrik_dc',
      planned_start: isoDaysFromToday(30),
      planned_end: isoDaysFromToday(60),
      status: 'devam_ediyor',
    }))

    const { data, error } = await admin.from('project_tasks').insert(rows).select('id')
    expect(error).toBeNull()
    taskIds.push(...data.map(r => r.id))
  })

  test.afterAll(async () => {
    if (taskIds.length) await admin.from('project_tasks').delete().in('id', taskIds)
    // İleri tarihle risk açılmamalı; yine de bu koşunun görevlerine bağlı
    // otomatik risk kalmışsa (ör. saat dilimi sınırı) temizlenir.
    const { error } = await admin
      .from('project_risks')
      .delete()
      .eq('project_id', projectId)
      .eq('source', 'otomatik')
      .eq('rule_code', 'gorev_gecikmesi')
      .like('subject_ref', `${TOP}-%`)
    expect(error).toBeNull()
  })

  test('Liste çok seviyeli group_label\'ı tek kovaya indirgemeden, her dalı ayrı başlık olarak gösterir', async ({ page }) => {
    await loginUi(page, process.env.TEST_ADMIN_EMAIL, process.env.TEST_ADMIN_PASSWORD)
    await openMenu(page, 'Projeler')
    await page.getByText('Ege Enerji İzmir GES TEST', { exact: true }).first().click()
    await page.getByRole('main').getByRole('button', { name: 'İş Planı', exact: true }).click()
    await page.locator('.is-plani-sections').getByRole('button', { name: 'Liste', exact: true }).click()

    // Üst segment: 3 görevin tamamını kapsayan tek bir kök başlık.
    await expect(page.getByRole('button', { name: new RegExp(`${TOP}\\b.*3 iş`) })).toBeVisible()

    // İki ayrı inverter dalı — REGRESYONDA bu ikisi hiç render edilmiyordu,
    // tüm görevler doğrudan kök başlığın altına düz listeleniyordu.
    await expect(page.getByRole('button', { name: new RegExp(`${INV1}\\b.*2 iş`) })).toBeVisible()
    await expect(page.getByRole('button', { name: new RegExp(`${INV2}\\b.*1 iş`) })).toBeVisible()

    // Aynı isimli ("AC") iki farklı yaprak düğüm — biri Inverter-1, biri
    // Inverter-2 altında — birbirine karışmadan İKİ AYRI başlık olarak
    // görünmeli (regresyonda tek bir düz kova olduğundan bu ayrım hiç yoktu).
    await expect(page.getByRole('button', { name: new RegExp(`${AC}\\b.*1 iş`) })).toHaveCount(2)
    await expect(page.getByRole('button', { name: new RegExp(`${DC}\\b.*1 iş`) })).toHaveCount(1)
  })

  test('Zaman Çizelgesi de aynı hiyerarşiyi (aynı buildGroupTree ağacını) özet görev olarak gösterir', async ({ page }) => {
    await loginUi(page, process.env.TEST_ADMIN_EMAIL, process.env.TEST_ADMIN_PASSWORD)
    await openMenu(page, 'Projeler')
    await page.getByText('Ege Enerji İzmir GES TEST', { exact: true }).first().click()
    await page.getByRole('main').getByRole('button', { name: 'İş Planı', exact: true }).click()
    await page.locator('.is-plani-sections').getByRole('button', { name: 'Zaman Çizelgesi', exact: true }).click()
    const table = page.getByRole('table', { name: 'Zaman çizelgesi' })
    await expect(table.locator('.msp-toggle').filter({ hasText: new RegExp(`^.${TOP}$`) })).toHaveCount(1)
    await expect(table.locator('.msp-toggle').filter({ hasText: new RegExp(`^.${INV1}$`) })).toHaveCount(1)
    await expect(table.locator('.msp-toggle').filter({ hasText: new RegExp(`^.${INV2}$`) })).toHaveCount(1)
    await expect(table.locator('.msp-toggle').filter({ hasText: new RegExp(`^.${AC}$`) })).toHaveCount(2)
    await expect(table.locator('.msp-toggle').filter({ hasText: new RegExp(`^.${DC}$`) })).toHaveCount(1)
  })
})
