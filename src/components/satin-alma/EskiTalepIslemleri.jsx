import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { toUserMessage } from '../../utils/errors'
import { normalizeStatus } from '../../utils/satinAlma'

// Eski tek kalemli talepler: yönetici onayı ve satın almanın "satın alındı" işlemi.
export default function EskiTalepIslemleri({ request, userId, canReview, canComplete, canCancel, onDone }) {
  const [note, setNote] = useState('')
  const [rejecting, setRejecting] = useState(false)
  const [supplierId, setSupplierId] = useState('')
  const [suppliers, setSuppliers] = useState([])
  const [delivery, setDelivery] = useState('tam')
  const [deliveryNote, setDeliveryNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (canComplete) supabase.from('suppliers').select('id, name').order('name').then(({ data }) => setSuppliers(data || []))
  }, [canComplete])

  async function finish(promise) {
    setBusy(true); setError('')
    const { data, error: e } = await promise
    setBusy(false)
    if (e) { setError(toUserMessage(e)); return }
    if (data === null) { setError('Talep bu arada değişmiş. Pencereyi kapatıp yeniden açın.'); return }
    onDone()
  }

  // Ham status iyimser kilit olarak kullanılır: talep bu arada değiştiyse satır güncellenmez.
  function setStatus(status) {
    const payload = { status, updated_at: new Date().toISOString() }
    if (canReview) Object.assign(payload, { approved_by: userId, approved_at: new Date().toISOString() })
    const notes = [request.notes, note.trim()].filter(Boolean).join('\n')
    if (notes) payload.notes = notes
    return finish(supabase.from('purchase_requests').update(payload).eq('id', request.id).eq('status', request.status).select('id').maybeSingle())
  }
  const complete = () => finish(supabase.rpc('complete_project_manager_purchase_request', {
    p_request_id: request.id, p_supplier_id: supplierId || null, p_delivery_status: delivery, p_delivery_note: deliveryNote.trim() || null,
  }))

  if (!canReview && !(canComplete && normalizeStatus(request.status) === 'onaylandi')) return null
  return (
    <section className="sd-box">
      <h3>{canReview ? 'Kararınız' : 'Satın alma sonucu'}</h3>
      <div className="sd-pad" style={{ display: 'grid', gap: 12 }}>
        {error && <div role="alert" className="sd-error" style={{ margin: 0 }}>{error}</div>}
        {canComplete && !rejecting && (
          <div className="sd-grid">
            <label className="sd-field">Tedarikçi<select className="sd-input" value={supplierId} onChange={e => setSupplierId(e.target.value)}><option value="">Belirtilmedi</option>{suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label className="sd-field">Teslimat<select className="sd-input" value={delivery} onChange={e => setDelivery(e.target.value)}><option value="tam">Tam geldi</option><option value="eksik">Eksik geldi</option><option value="hasarli">Hasarlı geldi</option></select></label>
            {delivery !== 'tam' && <label className="sd-field">Ne eksik ya da hasarlı?<input className="sd-input" value={deliveryNote} onChange={e => setDeliveryNote(e.target.value)} /></label>}
          </div>
        )}
        {rejecting && <label className="sd-field">{canReview ? 'Ret nedeni' : 'İptal nedeni'}<input className="sd-input" value={note} onChange={e => setNote(e.target.value)} autoFocus /></label>}
        <div className="sd-actions">
          {rejecting ? (
            <>
              <button type="button" className="sd-btn danger" disabled={busy || !note.trim()} onClick={() => setStatus(canReview ? 'reddedildi' : 'iptal')}>{canReview ? 'Talebi reddet' : 'Talebi iptal et'}</button>
              <button type="button" className="sd-btn" onClick={() => setRejecting(false)}>Vazgeç</button>
            </>
          ) : (
            <>
              {canReview && <button type="button" className="sd-btn primary" disabled={busy} onClick={() => setStatus('onaylandi')}>Talebi onayla</button>}
              {canComplete && <button type="button" className="sd-btn primary" disabled={busy || (delivery !== 'tam' && !deliveryNote.trim())} onClick={complete}>Satın alındı olarak kapat</button>}
              {(canReview || canCancel) && <button type="button" className="sd-btn danger" onClick={() => setRejecting(true)}>{canReview ? 'Reddet' : 'İptal et'}</button>}
            </>
          )}
        </div>
      </div>
    </section>
  )
}
