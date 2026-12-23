import { useState } from 'react'
import { supabase } from '../../lib/supabase'
import { toUserMessage } from '../../utils/errors'
import { showAlert } from '../../utils/showAlert'
import { isApproved } from '../../lib/satinAlma/stage'

const TAG = { bekliyor: ['', 'Onay bekliyor'], mutabakat: ['amber', 'Şefin yanıtı bekleniyor'], onaylandi: ['green', 'Onaylandı'], revize_onaylandi: ['amber', 'Miktarı değişti'], reddedildi: ['red', 'Reddedildi'] }
const num = v => Number(v || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 })
const money = v => Number(v || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const fmtDate = d => (d ? new Date(d).toLocaleDateString('tr-TR') : '')
const PRICE_KEYS = ['supplier_name', 'unit_price', 'freight_price', 'expected_delivery', 'order_no']

// Çok kalemli talebin kalemleri. Hangi adımdaysa yalnızca o adımın işlemi görünür: onay, fiyat ve sipariş, teslim.
export default function CokKalemPanel({ request, items, step, canDecide, canPrice, canReceive, isRequester, offerSupplier, onChanged }) {
  const [draft, setDraft] = useState({})
  const [price, setPrice] = useState({})
  const [editPrice, setEditPrice] = useState(false)
  const [reopen, setReopen] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const sorted = [...items].sort((a, b) => (a.item_no || 0) - (b.item_no || 0))
  const open = request.status === 'teklif_toplama'
  const deciding = it => open && canDecide && (it.approval_status === 'bekliyor' || reopen[it.id])
  const pending = sorted.filter(deciding)
  const chosen = pending.filter(it => draft[it.id]?.status)
  const asked = open && isRequester ? sorted.filter(it => it.approval_status === 'mutabakat') : []
  // Şef yanıtladıysa onaylanacak miktar iki tarafın üzerinde anlaştığı miktardır.
  const agreed = it => (it.requester_answer && it.proposed_qty != null ? Number(it.proposed_qty) : null)
  const shownQty = it => Number(it.approved_qty ?? (it.approval_status === 'bekliyor' ? agreed(it) : null) ?? it.quantity)
  const approve = (it, note = '') => {
    const q = agreed(it)
    return q != null && q !== Number(it.quantity)
      ? { item_id: it.id, status: 'revize_onaylandi', approved_qty: q, note: note || it.pm_note || '' }
      : { item_id: it.id, status: 'onaylandi', approved_qty: null, note }
  }
  const approved = sorted.filter(isApproved)
  const pricing = open && canPrice && approved.length > 0 && (step === 'siparis' || editPrice)
  // Teklif seçilmeden fiyat girmek yalnızca müdür ve yöneticiye açık (küçük alımlar için).
  const canEditPrice = open && canPrice && (step !== 'teklif' || canDecide)
  const qty = it => Number(it.approved_qty ?? it.quantity) || 0
  const total = approved.reduce((s, it) => s + qty(it) * (Number(it.unit_price) || 0) + (Number(it.freight_price) || 0), 0)

  const setD = (it, patch) => setDraft(s => ({ ...s, [it.id]: { qty: '', note: '', ...s[it.id], ...patch } }))
  const p = it => price[it.id] || { supplier_name: it.supplier_name || offerSupplier || '', unit_price: it.unit_price ?? '', freight_price: it.freight_price ?? '', expected_delivery: it.expected_delivery || '', order_no: it.order_no || '' }
  const setP = (it, key) => e => setPrice(s => ({ ...s, [it.id]: { ...p(it), [key]: e.target.value } }))

  async function run(calls) {
    setBusy(true); setError('')
    for (const [fn, args] of calls) {
      const { error: e } = await supabase.rpc(fn, args)
      if (e) { setBusy(false); setError(toUserMessage(e)); await onChanged?.(); return false }
    }
    setBusy(false)
    await onChanged?.()
    return true
  }

  async function saveDecisions(all) {
    const list = all
      ? pending.map(it => approve(it))
      : chosen.map(it => {
        const d = draft[it.id]
        if (d.status === 'onaylandi') return approve(it, d.note)
        // Miktar değişikliği talebi açana döner; müdür kendi talebinde doğrudan değiştirir.
        if (d.status === 'degistir') return { item_id: it.id, status: isRequester ? 'revize_onaylandi' : 'mutabakat', approved_qty: Number(d.qty), note: d.note }
        return { item_id: it.id, status: 'reddedildi', approved_qty: null, note: d.note }
      })
    const bad = list.find(d => (['mutabakat', 'revize_onaylandi'].includes(d.status) && !(d.approved_qty > 0)) || (d.status === 'reddedildi' && !d.note.trim()))
    if (bad) { setError(bad.status === 'reddedildi' ? 'Reddedilen kalem için nedenini yazın.' : 'Önerdiğiniz yeni miktarı yazın.'); return }
    if (await run([['review_purchase_request_items', { p_request_id: request.id, p_decisions: list }]])) { setDraft({}); setReopen({}) }
  }

  async function saveAnswers(all) {
    const list = asked.filter(it => all || draft[it.id]?.status).map(it => {
      const d = draft[it.id]
      return !all && d.status === 'karsi' ? { item_id: it.id, accept: false, qty: Number(d.qty), note: d.note } : { item_id: it.id, accept: true, qty: null, note: '' }
    })
    if (list.some(a => !a.accept && !(a.qty > 0))) { setError('İhtiyacınız olan miktarı yazın.'); return }
    if (await run([['respond_purchase_request_items', { p_request_id: request.id, p_answers: list }]])) setDraft({})
  }

  async function savePricing() {
    const rows = approved.map(it => ({ item_id: it.id, ...p(it), expected_delivery: p(it).expected_delivery || null, note: it.purchasing_note || '' }))
    if (await run([['save_purchase_request_item_pricing', { p_request_id: request.id, p_pricing: rows }]])) { setPrice({}); setEditPrice(false) }
  }

  // İlk kalemde yazılan tedarikçi, sipariş no ve teslim tarihini bütün kalemlere taşır.
  function copyFirst() {
    const first = p(approved[0])
    setPrice(Object.fromEntries(approved.map(it => [it.id, { ...p(it), supplier_name: first.supplier_name, order_no: first.order_no, expected_delivery: first.expected_delivery }])))
  }

  const receive = (list, received) => run(list.map(it => ['mark_purchase_request_item_received', { p_item_id: it.id, p_received: received }]))
  const waiting = approved.filter(it => !it.received_at)

  return (
    <section className="sd-box">
      <h3>Kalemler <span className="sd-tag">{sorted.length}</span></h3>
      {error && <div className="sd-pad" style={{ paddingBottom: 0 }}><div ref={showAlert} role="alert" className="sd-error" style={{ margin: 0 }}>{error}</div></div>}
      {sorted.map(it => {
        const [tone, label] = it.received_at ? ['green', `Teslim alındı ${fmtDate(it.received_at)}`] : TAG[it.approval_status] || ['', it.approval_status]
        const d = draft[it.id] || {}
        return (
          <div key={it.id} className="sd-line">
            <div className="sd-line-top">
              <div style={{ minWidth: 0 }}>
                <div className="n">{it.item_no ? `${it.item_no}. ` : ''}{it.name}</div>
                <div className="sd-muted">{[it.description, it.brand && `Marka: ${it.brand}`, it.usage_area && `Yer: ${it.usage_area}`, it.requester_note && `Şef notu: ${it.requester_note}`].filter(Boolean).join(' · ')}</div>
                {it.proposed_qty != null && it.approval_status === 'mutabakat' && <div>Şef {num(it.quantity)} {it.unit} istedi, müdür <b>{num(it.proposed_qty)} {it.unit}</b> önerdi.</div>}
                {it.requester_answer && it.approval_status === 'bekliyor' && <div>{it.requester_answer === 'kabul' ? <>Şef <b>{num(it.proposed_qty)} {it.unit}</b> miktarını kabul etti.</> : <>Şef <b>{num(it.proposed_qty)} {it.unit}</b> istiyor.</>}{it.requester_answer_note && ` Notu: ${it.requester_answer_note}`}</div>}
                {it.pm_note && <div className="sd-muted">Müdür notu: {it.pm_note}</div>}
              </div>
              <div className="sd-actions">
                <span className="q"><b>{num(shownQty(it))} {it.unit}</b>{shownQty(it) !== Number(it.quantity) && <span className="sd-muted"> (istenen {num(it.quantity)})</span>}</span>
                <span className={`sd-tag ${tone}`}>{label}</span>
              </div>
            </div>

            {deciding(it) && (
              <>
                <div className="sd-actions">
                  <button type="button" aria-pressed={d.status === 'onaylandi'} className={`sd-btn small${d.status === 'onaylandi' ? ' on' : ''}`} onClick={() => setD(it, { status: 'onaylandi' })}>{agreed(it) != null ? `${num(agreed(it))} ${it.unit} onayla` : 'Onayla'}</button>
                  <button type="button" aria-pressed={d.status === 'degistir'} className={`sd-btn small${d.status === 'degistir' ? ' on' : ''}`} onClick={() => setD(it, { status: 'degistir' })}>Miktarı değiştir</button>
                  <button type="button" aria-pressed={d.status === 'reddedildi'} className={`sd-btn small danger${d.status === 'reddedildi' ? ' on' : ''}`} onClick={() => setD(it, { status: 'reddedildi' })}>Reddet</button>
                </div>
                {d.status && d.status !== 'onaylandi' && (
                  <div className="sd-grid">
                    {d.status === 'degistir' && <label className="sd-field">Yeni miktar ({it.unit})<input className="sd-input" type="number" min="0" step="any" value={d.qty} onChange={e => setD(it, { qty: e.target.value })} /></label>}
                    <label className="sd-field">{d.status === 'reddedildi' ? 'Ret nedeni' : 'Not (isteğe bağlı)'}<input className="sd-input" value={d.note} onChange={e => setD(it, { note: e.target.value })} /></label>
                  </div>
                )}
              </>
            )}

            {asked.includes(it) && (
              <>
                <div className="sd-actions">
                  <button type="button" aria-pressed={d.status === 'kabul'} className={`sd-btn small${d.status === 'kabul' ? ' on' : ''}`} onClick={() => setD(it, { status: 'kabul' })}>Kabul et</button>
                  <button type="button" aria-pressed={d.status === 'karsi'} className={`sd-btn small${d.status === 'karsi' ? ' on' : ''}`} onClick={() => setD(it, { status: 'karsi' })}>Başka miktar iste</button>
                </div>
                {d.status === 'karsi' && (
                  <div className="sd-grid">
                    <label className="sd-field">İhtiyacınız olan miktar ({it.unit})<input className="sd-input" type="number" min="0" step="any" value={d.qty} onChange={e => setD(it, { qty: e.target.value })} /></label>
                    <label className="sd-field">Nedeni (isteğe bağlı)<input className="sd-input" value={d.note} onChange={e => setD(it, { note: e.target.value })} /></label>
                  </div>
                )}
              </>
            )}

            {isApproved(it) && pricing && (
              <div className="sd-grid">
                <label className="sd-field">Tedarikçi<input className="sd-input" value={p(it).supplier_name} onChange={setP(it, 'supplier_name')} /></label>
                <label className="sd-field">Birim fiyat (TL)<input className="sd-input" type="number" min="0" step="any" value={p(it).unit_price} onChange={setP(it, 'unit_price')} /></label>
                <label className="sd-field">Nakliye (TL)<input className="sd-input" type="number" min="0" step="any" value={p(it).freight_price} onChange={setP(it, 'freight_price')} /></label>
                <label className="sd-field">Teslim tarihi<input className="sd-input" type="date" value={p(it).expected_delivery} onChange={setP(it, 'expected_delivery')} /></label>
                <label className="sd-field">Sipariş no<input className="sd-input" value={p(it).order_no} onChange={setP(it, 'order_no')} /></label>
              </div>
            )}
            {isApproved(it) && !pricing && it.unit_price != null && (
              <div>{[it.supplier_name, `${money(it.unit_price)} TL / ${it.unit}`, `toplam ${money(qty(it) * Number(it.unit_price) + (Number(it.freight_price) || 0))} TL`, it.order_no && `sipariş no ${it.order_no}`, it.expected_delivery && !it.received_at && `${fmtDate(it.expected_delivery)} bekleniyor`].filter(Boolean).join(' · ')}</div>
            )}

            {isApproved(it) && canReceive && !pricing && (step === 'teslim' || step === 'tamam') && (
              <div className="sd-actions">
                {it.received_at
                  ? <button type="button" className="sd-link" disabled={busy} onClick={() => receive([it], false)}>Teslimi geri al</button>
                  : <button type="button" className="sd-btn small primary" disabled={busy} onClick={() => receive([it], true)}>Teslim alındı</button>}
              </div>
            )}
            {open && canDecide && !['bekliyor', 'mutabakat'].includes(it.approval_status) && !reopen[it.id] && !it.received_at && !PRICE_KEYS.some(k => it[k]) && (
              <button type="button" className="sd-link" style={{ justifySelf: 'start', fontSize: 13 }} onClick={() => setReopen(s => ({ ...s, [it.id]: true }))}>Kararı değiştir</button>
            )}
          </div>
        )
      })}

      {asked.length > 0 && (
        <div className="sd-foot">
          {asked.some(it => draft[it.id]?.status)
            ? <button type="button" className="sd-btn primary" disabled={busy} onClick={() => saveAnswers(false)}>{busy ? 'Gönderiliyor…' : 'Yanıtı müdüre gönder'}</button>
            : <button type="button" className="sd-btn primary" disabled={busy} onClick={() => saveAnswers(true)}>{asked.length > 1 ? `${asked.length} kalemin yeni miktarını kabul et` : 'Yeni miktarı kabul et'}</button>}
          <span className="sd-muted">Kabul ettikten sonra müdür son onayı verir, talep satın almaya geçer.</span>
        </div>
      )}
      {pending.length > 0 && (
        <div className="sd-foot">
          {chosen.length > 0
            ? <button type="button" className="sd-btn primary" disabled={busy} onClick={() => saveDecisions(false)}>{busy ? 'Kaydediliyor…' : `Kararı kaydet (${chosen.length} kalem)`}</button>
            : <button type="button" className="sd-btn primary" disabled={busy} onClick={() => saveDecisions(true)}>{pending.length > 1 ? `${pending.length} kalemin hepsini onayla` : 'Kalemi onayla'}</button>}
          <span className="sd-muted">Tek tek karar vermek için kalemin altındaki düğmeleri kullanın.</span>
        </div>
      )}
      {pricing && (
        <div className="sd-foot">
          <button type="button" className="sd-btn primary" disabled={busy} onClick={savePricing}>{busy ? 'Kaydediliyor…' : 'Fiyat ve sipariş bilgisini kaydet'}</button>
          {approved.length > 1 && <button type="button" className="sd-btn" onClick={copyFirst}>İlk kalemin tedarikçi, sipariş no ve tarihini hepsine yaz</button>}
          {editPrice && step !== 'siparis' && <button type="button" className="sd-btn" onClick={() => { setEditPrice(false); setPrice({}) }}>Vazgeç</button>}
        </div>
      )}
      {!pricing && pending.length === 0 && (total > 0 || (canEditPrice && approved.length > 0 && step !== 'karar')) && (
        <div className="sd-foot">
          {canReceive && step === 'teslim' && waiting.length > 1 && <button type="button" className="sd-btn primary" disabled={busy} onClick={() => receive(waiting, true)}>Kalan {waiting.length} kalemin hepsi geldi</button>}
          {canEditPrice && <button type="button" className="sd-link" onClick={() => setEditPrice(true)}>{step === 'teklif' ? 'Teklif toplamadan fiyat gir' : 'Fiyat ve sipariş bilgisini düzelt'}</button>}
          {total > 0 && <span className="sd-right">Genel toplam <b>{money(total)} TL</b></span>}
        </div>
      )}
    </section>
  )
}
