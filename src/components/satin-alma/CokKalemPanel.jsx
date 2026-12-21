import { useState } from 'react'
import { supabase } from '../../lib/supabase'

// Çok kalemli (is_multi_item) talepte kalem listesi, PM/admin kalem bazlı onayı ve fiyat girişi.
const STATUS_LABEL = { bekliyor: 'Bekliyor', onaylandi: 'Onaylandı', revize_onaylandi: 'Revize Onaylandı', reddedildi: 'Reddedildi' }
const STATUS_COLOR = { bekliyor: '#64748B', onaylandi: '#16A34A', revize_onaylandi: '#D97706', reddedildi: '#DC2626' }
const IN = { border: '1px solid #E5E7EB', borderRadius: 6, padding: '5px 7px', fontSize: 13, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' }
const fmtMoney = v => (v == null || v === '' ? '—' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))

export default function CokKalemPanel({ request, items, canManage, canReceive, onChanged }) {
  const stage = request.status === 'teklif_toplama'
  const [draft, setDraft] = useState({})
  const [price, setPrice] = useState({})
  const [reopen, setReopen] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const sorted = [...items].sort((a, b) => (a.item_no || 0) - (b.item_no || 0))
  const d = it => draft[it.id] || { status: it.approval_status === 'bekliyor' ? '' : it.approval_status, qty: it.approved_qty ?? '', note: it.pm_note || '' }
  const p = it => price[it.id] || { supplier_name: it.supplier_name || '', unit_price: it.unit_price ?? '', freight_price: it.freight_price ?? '', expected_delivery: it.expected_delivery || '', note: it.purchasing_note || '' }
  const setD = (it, patch) => setDraft(s => ({ ...s, [it.id]: { ...d(it), ...patch } }))
  const setP = (it, patch) => setPrice(s => ({ ...s, [it.id]: { ...p(it), ...patch } }))

  async function saveApprovals() {
    const decisions = sorted.filter(it => d(it).status).map(it => ({ item_id: it.id, status: d(it).status, approved_qty: d(it).status === 'revize_onaylandi' ? Number(d(it).qty) : null, note: d(it).note }))
    if (!decisions.length) { setError('En az bir kalem için karar seçin.'); return }
    setSaving(true); setError('')
    const { error: e } = await supabase.rpc('review_purchase_request_items', { p_request_id: request.id, p_decisions: decisions })
    setSaving(false)
    if (e) { setError(e.message); return }
    setDraft({}); setReopen({}); onChanged?.()
  }

  async function savePricing() {
    const rows = sorted.filter(it => ['onaylandi', 'revize_onaylandi'].includes(it.approval_status)).map(it => ({ item_id: it.id, supplier_name: p(it).supplier_name, unit_price: p(it).unit_price, freight_price: p(it).freight_price, expected_delivery: p(it).expected_delivery || null, note: p(it).note }))
    if (!rows.length) { setError('Fiyat girilecek onaylı kalem yok.'); return }
    setSaving(true); setError('')
    const { error: e } = await supabase.rpc('save_purchase_request_item_pricing', { p_request_id: request.id, p_pricing: rows })
    setSaving(false)
    if (e) { setError(e.message); return }
    setPrice({}); onChanged?.()
  }

  async function saveOrderNo(it, value) {
    if ((value || '') === (it.order_no || '')) return
    setError('')
    const { error: e } = await supabase.rpc('save_purchase_request_item_order_no', { p_item_id: it.id, p_order_no: value })
    if (e) { setError(e.message); return }
    onChanged?.()
  }

  async function toggleReceived(it) {
    setError('')
    const { error: e } = await supabase.rpc('mark_purchase_request_item_received', { p_item_id: it.id, p_received: !it.received_at })
    if (e) { setError(e.message); return }
    onChanged?.()
  }

  const approvedItems = sorted.filter(it => ['onaylandi', 'revize_onaylandi'].includes(it.approval_status))
  const total = approvedItems.reduce((s, it) => s + (Number(it.approved_qty ?? it.quantity) || 0) * (Number(it.unit_price) || 0) + (Number(it.freight_price) || 0), 0)

  return (
    <section style={{ background: '#fff', border: '1px solid #E5E7EB', borderRadius: 10, padding: 14 }}>
      <h3 style={{ margin: '0 0 10px', fontSize: 14 }}>Kalemler ({sorted.length})</h3>
      <p style={{ margin: '0 0 8px', fontSize: 12.5, color: '#475569' }}>Aciliyet: <b style={{ color: request.urgency === 'çok_acil' ? '#DC2626' : request.urgency === 'acil' ? '#D97706' : undefined }}>{request.urgency === 'çok_acil' ? 'Çok Acil (iş durur)' : request.urgency === 'acil' ? 'Acil' : 'Normal'}</b>{request.needed_by ? <> · Sahada olması gereken: <b>{request.needed_by}</b></> : null}{request.receiver_name ? ` · Teslim alacak: ${request.receiver_name}` : ''}{request.contact_phone ? ` · ${request.contact_phone}` : ''}</p>
      <div style={{ display: 'grid', gap: 8 }}>
        {sorted.map(it => (
          <div key={it.id} style={{ border: '1px solid #EEF2F7', borderRadius: 8, padding: 10, display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div><b>{it.item_no}. {it.name}</b>{it.description ? <span style={{ color: '#64748B' }}> — {it.description}</span> : null}</div>
              <span style={{ fontWeight: 700, fontSize: 12.5, color: STATUS_COLOR[it.approval_status] }}>● {STATUS_LABEL[it.approval_status] || it.approval_status}</span>
            </div>
            <div style={{ fontSize: 12.5, color: '#475569' }}>
              {it.quantity} {it.unit}{it.approved_qty != null && Number(it.approved_qty) !== Number(it.quantity) ? ` → onaylanan ${it.approved_qty}` : ''}
              {it.brand ? ` · ${it.brand}` : ''}{it.usage_area ? ` · ${it.usage_area}` : ''}{it.requester_note ? ` · Şef: ${it.requester_note}` : ''}{it.pm_note ? ` · PM: ${it.pm_note}` : ''}
            </div>
            {canManage && stage && (it.approval_status === 'bekliyor' || reopen[it.id]) && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 6 }}>
                <select value={d(it).status} onChange={e => setD(it, { status: e.target.value })} style={IN}>
                  <option value="">Karar seçin</option><option value="onaylandi">Onaylandı</option><option value="revize_onaylandi">Revize Onaylandı</option><option value="reddedildi">Reddedildi</option>
                </select>
                {d(it).status === 'revize_onaylandi' && <input type="number" min="0" step="any" placeholder="Onaylanan miktar" value={d(it).qty} onChange={e => setD(it, { qty: e.target.value })} style={IN} />}
                <input placeholder={d(it).status === 'reddedildi' ? 'Ret notu (zorunlu)' : 'Not'} value={d(it).note} onChange={e => setD(it, { note: e.target.value })} style={IN} />
              </div>
            )}
            {canManage && stage && it.approval_status !== 'bekliyor' && !reopen[it.id] && (
              <button type="button" onClick={() => setReopen(r => ({ ...r, [it.id]: true }))} style={{ justifySelf: 'start', background: 'none', border: 'none', color: '#64748B', textDecoration: 'underline', cursor: 'pointer', fontSize: 12 }}>Kararı değiştir</button>
            )}
            {canManage && ['onaylandi', 'revize_onaylandi'].includes(it.approval_status) && !reopen[it.id] && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 6 }}>
                <input placeholder="Tedarikçi" value={p(it).supplier_name} onChange={e => setP(it, { supplier_name: e.target.value })} style={IN} />
                <input type="number" min="0" step="any" placeholder="Birim fiyat (TL)" value={p(it).unit_price} onChange={e => setP(it, { unit_price: e.target.value })} style={IN} />
                <input type="number" min="0" step="any" placeholder="Nakliye (TL)" value={p(it).freight_price} onChange={e => setP(it, { freight_price: e.target.value })} style={IN} />
                <input type="date" value={p(it).expected_delivery} onChange={e => setP(it, { expected_delivery: e.target.value })} style={IN} />
                <input placeholder="Satınalma notu" value={p(it).note} onChange={e => setP(it, { note: e.target.value })} style={IN} />
              </div>
            )}
            {['onaylandi', 'revize_onaylandi'].includes(it.approval_status) && (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }}>
                {canManage ? (
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>Sipariş no
                    <input defaultValue={it.order_no || ''} onBlur={e => saveOrderNo(it, e.target.value)} placeholder="ör. SP-001" style={{ ...IN, width: 130 }} />
                  </label>
                ) : it.order_no ? <span>Sipariş no: <b>{it.order_no}</b></span> : null}
                {it.received_at
                  ? <span style={{ color: '#16A34A', fontWeight: 700 }}>✓ Teslim alındı ({new Date(it.received_at).toLocaleDateString('tr-TR')})</span>
                  : <span style={{ color: '#64748B' }}>Teslim bekleniyor</span>}
                {(canManage || canReceive) && (
                  <button type="button" onClick={() => toggleReceived(it)} style={{ padding: '4px 10px', border: '1px solid #185FA5', borderRadius: 6, background: '#fff', color: '#185FA5', cursor: 'pointer', fontSize: 12.5 }}>
                    {it.received_at ? 'Geri al' : 'Teslim alındı'}
                  </button>
                )}
              </div>
            )}
            {it.unit_price != null && ['onaylandi', 'revize_onaylandi'].includes(it.approval_status) && (
              <div style={{ fontSize: 12.5, color: '#0F172A' }}>
                Malzeme {fmtMoney((Number(it.approved_qty ?? it.quantity) || 0) * Number(it.unit_price))} TL
                {it.freight_price != null ? ` + nakliye ${fmtMoney(it.freight_price)} TL` : ''} = <b>{fmtMoney((Number(it.approved_qty ?? it.quantity) || 0) * Number(it.unit_price) + (Number(it.freight_price) || 0))} TL</b>
                {it.supplier_name ? ` · ${it.supplier_name}` : ''}{it.expected_delivery ? ` · teslim ${it.expected_delivery}` : ''}
              </div>
            )}
          </div>
        ))}
      </div>
      {error && <div role="alert" style={{ color: '#B91C1C', fontSize: 12.5, marginTop: 8 }}>{error}</div>}
      {canManage && (
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {stage && sorted.some(it => it.approval_status === 'bekliyor' || reopen[it.id]) && <button type="button" disabled={saving} onClick={saveApprovals} style={{ padding: '8px 14px', border: 'none', borderRadius: 8, background: '#185FA5', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Kalem kararlarını kaydet</button>}
          {approvedItems.length > 0 && <button type="button" disabled={saving} onClick={savePricing} style={{ padding: '8px 14px', border: '1px solid #185FA5', borderRadius: 8, background: '#fff', color: '#185FA5', fontWeight: 600, cursor: 'pointer' }}>Fiyatları kaydet</button>}
          {total > 0 && <span style={{ fontSize: 13, marginLeft: 'auto' }}>Genel toplam: <b>{fmtMoney(total)} TL</b> (reddedilenler hariç)</span>}
        </div>
      )}
    </section>
  )
}
