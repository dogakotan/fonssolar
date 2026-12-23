// Satın alma talebinin adımı ve sırası kimde (saf).
import test from 'node:test'
import assert from 'node:assert/strict'
import { requestStage, isMyTurn, isOpenRequest } from '../src/lib/satinAlma/stage.js'

const ok = o => ({ approval_status: 'onaylandi', unit_price: null, order_no: null, received_at: null, ...o })
const req = o => ({ status: 'teklif_toplama', is_multi_item: true, requested_by: 'sef', items: [ok()], offers: [], ...o })
const at = r => { const s = requestStage(r); return `${s.step}/${s.who}` }

test('çok kalemli talep: onay, teklif, seçim, sipariş, teslim, tamam', () => {
  assert.equal(at(req({ items: [{ approval_status: 'bekliyor' }] })), 'karar/Proje müdürü')
  assert.equal(at(req()), 'teklif/Satın alma')
  assert.equal(at(req({ offers: [{}], offers_submitted_at: '2026-12-22' })), 'teklif/Proje müdürü')
  assert.equal(at(req({ selected_offer_id: 'o1' })), 'siparis/Satın alma')
  assert.equal(at(req({ items: [ok({ unit_price: 5, order_no: 'S1' })] })), 'teslim/Şantiye şefi')
  assert.equal(at(req({ items: [ok({ unit_price: 5, order_no: 'S1', received_at: 'x' }), { approval_status: 'reddedildi' }] })), 'tamam/')
  assert.equal(isOpenRequest(req({ items: [{ approval_status: 'reddedildi' }] })), false)
})

test('miktar değişince talep şefe döner, mutabakattan sonra müdür son onayı verir', () => {
  const soru = req({ items: [ok(), { approval_status: 'mutabakat', quantity: 100, proposed_qty: 80 }] })
  assert.equal(at(soru), 'karar/Şantiye şefi')
  assert.equal(isMyTurn(soru, 'santiye_sefi', 'sef'), true)
  assert.equal(isMyTurn(soru, 'santiye_sefi', 'baska'), false)
  assert.equal(isMyTurn(soru, 'proje_yoneticisi', 'u'), false)
  const yanit = req({ items: [ok(), { approval_status: 'bekliyor', quantity: 100, proposed_qty: 80, requester_answer: 'kabul' }] })
  assert.equal(at(yanit), 'karar/Proje müdürü')
  assert.match(requestStage(yanit).text, /son onay/)
  assert.equal(isMyTurn(yanit, 'satin_alma_muhendisi', 'u', true), false)
  assert.equal(at(req({ items: [ok(), { approval_status: 'revize_onaylandi' }] })), 'teklif/Satın alma')
})

test('sıra kimde: satın alma mühendisi varken müdür onun işini görmez, yokken görür', () => {
  assert.equal(isMyTurn(req(), 'satin_alma_muhendisi', 'u', true), true)
  assert.equal(isMyTurn(req(), 'proje_yoneticisi', 'u', true), false)
  assert.equal(isMyTurn(req(), 'proje_yoneticisi', 'u', false), true)
  const teslim = req({ items: [ok({ unit_price: 5, order_no: 'S1' })] })
  assert.equal(isMyTurn(teslim, 'santiye_sefi', 'sef'), true)
  assert.equal(isMyTurn(teslim, 'santiye_sefi', 'baska'), false)
  assert.equal(isMyTurn(req(), 'tasarim_muhendisi', 'u', true), false)
})

test('eski tek kalemli talep: satın alma mühendisi varsa sıra onda, yoksa müdürde', () => {
  for (const status of ['teklif_toplama', 'pazarlik', 'onaylandi', 'siparis']) {
    const old = { status, is_multi_item: false, requested_by: 'sef' }
    assert.equal(isMyTurn(old, 'satin_alma_muhendisi', 'x', true), true, status)
    assert.equal(isMyTurn(old, 'proje_yoneticisi', 'x', true), false, status)
    assert.equal(isMyTurn(old, 'proje_yoneticisi', 'x', false), true, status)
  }
  assert.equal(isMyTurn({ status: 'pazarlik_onay_bekliyor' }, 'satin_alma_muhendisi', 'x', true), false)
})
