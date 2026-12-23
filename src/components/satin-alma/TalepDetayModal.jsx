import { useCallback, useEffect, useState } from 'react'
import { HIDE_INVOICE_UI } from '../../config/fieldMode'
import { canDecideRequest, canPriceRequest, canReceiveAny, ROLE } from '../../config/roles'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { normalizeStatus, isAwaitingInvoice } from '../../utils/satinAlma'
import { requestNo } from '../../utils/purchaseRequestNo'
import { toUserMessage } from '../../utils/errors'
import { STEPS, requestStage, isMyTurn } from '../../lib/satinAlma/stage'
import FaturaOlusturModal from './FaturaOlusturModal'
import TeklifPazarlikSiparisPanel from './TeklifPazarlikSiparisPanel'
import CokKalemPanel from './CokKalemPanel'
import TeklifPaneli from './TeklifPaneli'
import EskiTalepIslemleri from './EskiTalepIslemleri'

const NEW_FLOW_STAGES = ['teklif_toplama', 'pazarlik_onay_bekliyor', 'pazarlik', 'siparis']
const URGENCY = { normal: 'Normal', acil: 'Acil', 'çok_acil': 'Çok acil (iş durur)' }
const DELIVERY = { tam: 'Tam geldi', eksik: 'Eksik geldi', hasarli: 'Hasarlı geldi' }
const fmtDate = d => (d ? new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '')

// "Sıra sizde" kutusunda ne yapılacağını söyleyen tek cümle.
function todoText(step, request, stage) {
  if (stage.owner) return 'Müdür miktarı değiştirdi. Kabul edin ya da ihtiyacınız olan miktarı yazıp geri gönderin.'
  if (step === 'karar') return 'Her kalem için onay, miktar değişikliği ya da ret kararı verin.'
  if (step === 'teklif') return request.offers_submitted_at ? 'Tekliflerden birini onaylayın ya da başka teklif isteyin.' : 'Teklifleri ekleyin, sonra müdür onayına gönderin.'
  if (step === 'siparis') return request.is_multi_item ? 'Tedarikçi, birim fiyat ve sipariş numarasını girin.' : 'Satın alma bittiğinde talebi kapatın.'
  if (step === 'teslim') return 'Sahaya gelen kalemleri teslim alındı olarak işaretleyin.'
  return ''
}

export default function TalepDetayModal({ request, talepId, onClose }) {
  const { isAdmin, isMuhasebe, role, user, buyerExists } = useAuth()
  const [data, setData] = useState(request || null)
  const [error, setError] = useState('')
  const [showFatura, setShowFatura] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelNote, setCancelNote] = useState('')
  const [busy, setBusy] = useState(false)
  const id = request?.id || talepId

  const reload = useCallback(async () => {
    if (!id) return
    const { data: res, error: e } = await supabase.rpc('get_purchase_request_detail', { p_id: id })
    if (e || !res?.authorized) { setError('Bu talep bulunamadı ya da görme yetkiniz yok.'); return }
    setError('')
    setData(prev => ({ ...prev, ...res.request }))
  }, [id])
  useEffect(() => { reload() }, [reload])
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const req = data || {}
  const items = req.items || []
  const multi = !!req.is_multi_item
  const status = normalizeStatus(req.status)
  const stage = requestStage(req)
  const stepIndex = STEPS.findIndex(s => s.key === stage.step)
  const mine = isMyTurn(req, role, user?.id, buyerExists)
  const owner = !!user?.id && req.requested_by === user.id
  const decide = canDecideRequest(role)
  const price = canPriceRequest(role)
  const receive = canReceiveAny(role) || (role === ROLE.SEF && owner)
  const undecided = multi ? items.every(i => i.approval_status === 'bekliyor') : ['talep_olusturuldu', 'teklif_toplama', 'fiyat_girildi', 'onay_bekliyor'].includes(req.status)
  const canDelete = owner && undecided && NEW_FLOW_STAGES.concat(['bekliyor']).includes(status) && stage.step !== 'kapali'
  const canCancel = decide && multi && stage.step !== 'kapali' && stage.step !== 'tamam' && req.status === 'teklif_toplama'
  const selectedOffer = (req.offers || []).find(o => o.id === req.selected_offer_id)

  async function remove() {
    if (!window.confirm('Bu talep silinecek ve geri alınamaz. Silinsin mi?')) return
    setBusy(true)
    const { error: e } = await supabase.from('purchase_requests').delete().eq('id', req.id).eq('requested_by', user.id)
    setBusy(false)
    if (e) { setError('Talep silinemedi. Yalnızca karar verilmemiş kendi talebinizi silebilirsiniz.'); return }
    onClose()
  }
  async function cancel() {
    setBusy(true)
    const { error: e } = await supabase.rpc('cancel_purchase_request_negotiation_flow', { p_request_id: req.id, p_note: cancelNote.trim() })
    setBusy(false)
    if (e) { setError(toUserMessage(e)); return }
    onClose()
  }

  const facts = [
    ['İsteyen', req.requester_name || req.requested_by_name],
    ['Talep tarihi', fmtDate(req.created_at)],
    ['Aciliyet', multi ? URGENCY[req.urgency] || 'Normal' : ''],
    ['Sahada olması gereken', fmtDate(req.needed_by)],
    ['Teslim alacak', [req.receiver_name, req.contact_phone].filter(Boolean).join(' · ')],
    ['Tedarikçi', req.suppliers?.name],
    ['Teslimat', DELIVERY[req.delivery_status]],
    ['Teslimat notu', req.delivery_note],
  ].filter(([, v]) => v)
  const note = req.request_note || req.description || req.notes

  return (
    <div className="sd-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sd-dialog" role="dialog" aria-modal="true" aria-labelledby="talep-baslik">
        <header>
          <div style={{ minWidth: 0 }}>
            <h2 id="talep-baslik">{req.title || req.material_name || 'Satın alma talebi'}</h2>
            <p>{[req.id && requestNo(req), req.project_name].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" className="sd-x" aria-label="Kapat" onClick={onClose}>×</button>
        </header>

        <div className="sd-body">
          {error && <div role="alert" className="sd-error" style={{ margin: 0 }}>{error}</div>}
          {req.id && (
            <div className={`sd-turn${mine ? ' mine' : ''}`}>
              {stage.step !== 'kapali' && (
                <ol className="sd-steps">
                  {STEPS.map((s, i) => <li key={s.key} className={i < stepIndex || stage.step === 'tamam' ? 'done' : i === stepIndex ? 'now' : ''} aria-current={i === stepIndex ? 'step' : undefined}>{s.label}</li>)}
                </ol>
              )}
              <strong>{mine ? `Sıra sizde: ${stage.text}` : stage.who ? `Sıra: ${stage.who}` : stage.text}</strong>
              {mine ? <p>{todoText(stage.step, req, stage)}</p> : stage.who && <p>{stage.text}</p>}
            </div>
          )}

          {multi && (
            <>
              {stage.step === 'teklif' && <TeklifPaneli request={req} canBuy={price} canDecide={decide} open onChanged={reload} />}
              <CokKalemPanel
                request={req} items={items} step={stage.step}
                canDecide={decide} canPrice={price} canReceive={receive}
                isRequester={owner}
                offerSupplier={selectedOffer?.supplier_name_freetext || ''}
                onChanged={reload}
              />
              {stage.step !== 'teklif' && <TeklifPaneli request={req} canBuy={price} canDecide={decide} open={false} onChanged={reload} />}
            </>
          )}

          {!multi && req.id && (
            <>
              <EskiTalepIslemleri request={req} userId={user?.id} canReview={isAdmin && status === 'bekliyor'} canComplete={price && status === 'onaylandi'} canCancel={decide} onDone={onClose} />
              {role !== ROLE.SEF && NEW_FLOW_STAGES.includes(status) && <TeklifPazarlikSiparisPanel request={req} status={status} onUpdated={reload} />}
              {items.length > 0 && (
                <section className="sd-box">
                  <h3>Kalem</h3>
                  {items.map(it => <div key={it.id} className="sd-line"><div className="sd-line-top"><span className="n">{it.name}</span><b className="q">{Number(it.quantity || 0).toLocaleString('tr-TR')} {it.unit}</b></div></div>)}
                </section>
              )}
            </>
          )}

          {(facts.length > 0 || note) && (
            <section className="sd-box">
              <h3>Talep bilgileri</h3>
              <div className="sd-pad" style={{ display: 'grid', gap: 14 }}>
                <dl className="sd-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
                {note && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}><span className="sd-muted">Not: </span>{note}</p>}
              </div>
            </section>
          )}

          {!HIDE_INVOICE_UI && (isAdmin || isMuhasebe) && isAwaitingInvoice(req) && (
            <button type="button" className="sd-btn primary" style={{ justifySelf: 'start' }} onClick={() => setShowFatura(true)}>Fatura Oluştur</button>
          )}

          {cancelling ? (
            <div className="sd-box sd-pad" style={{ display: 'grid', gap: 10 }}>
              <label className="sd-field">Talep neden iptal ediliyor?<input className="sd-input" value={cancelNote} onChange={e => setCancelNote(e.target.value)} autoFocus /></label>
              <div className="sd-actions">
                <button type="button" className="sd-btn danger" disabled={busy || !cancelNote.trim()} onClick={cancel}>Talebi iptal et</button>
                <button type="button" className="sd-btn" onClick={() => setCancelling(false)}>Vazgeç</button>
              </div>
            </div>
          ) : (canDelete || canCancel) && (
            <div className="sd-actions" style={{ justifyContent: 'flex-end' }}>
              {canDelete && <button type="button" className="sd-btn small danger" disabled={busy} onClick={remove}>Talebi sil</button>}
              {canCancel && !canDelete && <button type="button" className="sd-btn small danger" onClick={() => setCancelling(true)}>Talebi iptal et</button>}
            </div>
          )}
        </div>
      </div>
      {showFatura && <FaturaOlusturModal request={req} onClose={() => setShowFatura(false)} onSaved={() => { setShowFatura(false); onClose() }} />}
    </div>
  )
}
