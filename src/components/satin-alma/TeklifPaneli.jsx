import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { withSignedStorageUrls } from '../../utils/storageUrls'
import { toUserMessage } from '../../utils/errors'
import { showAlert } from '../../utils/showAlert'
import { MIN_OFFERS } from '../../lib/satinAlma/stage'
import DosyaSec from '../ui/DosyaSec'

const money = (v, c) => `${Number(v || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${c === 'TRY' || !c ? 'TL' : c}`
const fmtDate = d => (d ? new Date(d).toLocaleDateString('tr-TR') : '')
const EMPTY = { supplier: '', amount: '', currency: 'TRY', valid_until: '', notes: '' }

// Çok kalemli talepte teklifler: satın alma ekler ve müdüre gönderir, müdür birini seçer ya da geri gönderir.
export default function TeklifPaneli({ request, canBuy, canDecide, open, onChanged }) {
  const [offers, setOffers] = useState(request.offers || [])
  const [suppliers, setSuppliers] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [file, setFile] = useState(null)
  const [adding, setAdding] = useState(false)
  const [returning, setReturning] = useState(false)
  const [note, setNote] = useState('')
  const [askDelete, setAskDelete] = useState(null) // silinmek istenen teklifin id'si
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    withSignedStorageUrls('teklif-ekleri', request.offers || []).then(rows => { if (alive) setOffers(rows) })
    return () => { alive = false }
  }, [request.offers])
  useEffect(() => {
    supabase.from('suppliers').select('id, name').order('name').then(({ data }) => setSuppliers(data || []))
  }, [])

  const supplierName = o => (o.supplier_id ? suppliers.find(s => s.id === o.supplier_id)?.name : o.supplier_name_freetext) || 'Tedarikçi'
  const cheapest = offers.length > 1 && new Set(offers.map(o => o.currency)).size === 1 ? Math.min(...offers.map(o => Number(o.amount))) : null
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }))

  async function call(fn, args) {
    setBusy(true); setError('')
    const { error: e } = await supabase.rpc(fn, args)
    setBusy(false)
    if (e) { setError(toUserMessage(e)); return false }
    await onChanged?.()
    return true
  }

  async function addOffer() {
    const name = form.supplier.trim()
    const amount = Number(String(form.amount).replace(/\./g, '').replace(',', '.'))
    if (!name) { setError('Tedarikçi adını yazın.'); return }
    if (!(amount > 0)) { setError('Teklif tutarını girin.'); return }
    setBusy(true); setError('')
    let path = null
    if (file) {
      path = `${request.id}/${Date.now()}-${file.name}`
      const { error: up } = await supabase.storage.from('teklif-ekleri').upload(path, file)
      if (up) { setBusy(false); setError('Dosya yüklenemedi. Tekrar deneyin.'); return }
    }
    const known = suppliers.find(s => s.name.trim().toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))
    const ok = await call('add_purchase_offer', {
      p_request_id: request.id, p_supplier_id: known?.id || null, p_supplier_name_freetext: known ? null : name,
      p_amount: amount, p_currency: form.currency, p_valid_until: form.valid_until || null, p_notes: form.notes.trim() || null, p_storage_path: path,
    })
    if (ok) { setForm(EMPTY); setFile(null); setAdding(false) }
  }

  const submitted = !!request.offers_submitted_at
  // Müdür geri gönderdiyse, satın alma yeniden gönderene kadar onay düğmesi görünmez.
  const returned = !submitted && !!request.stage_rejection_note
  if (!open && offers.length === 0) return null

  return (
    <section className="sd-box">
      <h3>Teklifler <span className="sd-tag">{offers.length}</span>
        {open && canBuy && !submitted && offers.length < MIN_OFFERS && <span className="sd-muted" style={{ fontWeight: 400, fontSize: 13 }}>En az {MIN_OFFERS} teklif önerilir</span>}
      </h3>
      {error && <div className="sd-pad" style={{ paddingBottom: 0 }}><div ref={showAlert} role="alert" className="sd-error" style={{ margin: 0 }}>{error}</div></div>}
      {open && returned && <div className="sd-pad" style={{ paddingBottom: 0 }}><span className="sd-tag amber">Müdür geri gönderdi</span> {request.stage_rejection_note}</div>}
      {offers.length === 0 && <div className="sd-empty">Henüz teklif girilmedi.</div>}
      {offers.map(o => {
        const selected = request.selected_offer_id === o.id
        return (
          <div key={o.id} className="sd-line">
            <div className="sd-line-top">
              <div>
                <div className="n">{supplierName(o)} {selected && <span className="sd-tag green">Seçilen teklif</span>} {!selected && cheapest === Number(o.amount) && <span className="sd-tag blue">En düşük</span>}</div>
                <div className="sd-muted">{[o.valid_until && `${fmtDate(o.valid_until)} tarihine kadar geçerli`, o.notes].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="sd-actions">
                <span className="n" style={{ fontVariantNumeric: 'tabular-nums' }}>{money(o.amount, o.currency)}</span>
                {o.signed_url && <a className="sd-btn small" href={o.signed_url} target="_blank" rel="noreferrer">Dosyayı aç</a>}
                {open && canDecide && !returned && !request.selected_offer_id && <button type="button" className="sd-btn small primary" disabled={busy} onClick={() => call('decide_purchase_offer', { p_request_id: request.id, p_offer_id: o.id, p_note: null })}>Bu teklifi onayla</button>}
                {open && canBuy && !submitted && askDelete !== o.id && <button type="button" className="sd-btn small danger" disabled={busy} onClick={() => setAskDelete(o.id)}>Sil</button>}
              </div>
            </div>
            {askDelete === o.id && (
              <div className="sd-actions" role="group" aria-label="Teklifi silme onayı">
                <span>Bu teklif silinsin mi? Geri alınamaz.</span>
                <button type="button" className="sd-btn small danger" disabled={busy} onClick={async () => { if (await call('delete_purchase_offer', { p_offer_id: o.id })) setAskDelete(null) }}>Evet, sil</button>
                <button type="button" className="sd-btn small" disabled={busy} onClick={() => setAskDelete(null)}>Vazgeç</button>
              </div>
            )}
          </div>
        )
      })}

      {adding && (
        <div className="sd-line">
          <datalist id="teklif-tedarikci">{suppliers.map(s => <option key={s.id} value={s.name} />)}</datalist>
          <div className="sd-grid">
            <label className="sd-field">Tedarikçi<input className="sd-input" list="teklif-tedarikci" value={form.supplier} onChange={set('supplier')} autoFocus /></label>
            <label className="sd-field">Tutar (KDV hariç)<input className="sd-input" inputMode="decimal" value={form.amount} onChange={set('amount')} /></label>
            <label className="sd-field">Para birimi<select className="sd-input" value={form.currency} onChange={set('currency')}><option value="TRY">TL</option><option value="USD">USD</option><option value="EUR">EUR</option></select></label>
            <label className="sd-field">Geçerlilik tarihi<input className="sd-input" type="date" value={form.valid_until} onChange={set('valid_until')} /></label>
            <label className="sd-field">Not<input className="sd-input" value={form.notes} onChange={set('notes')} /></label>
            <DosyaSec label="Teklif dosyası" onFiles={files => setFile(files[0] || null)} />
          </div>
          <div className="sd-actions">
            <button type="button" className="sd-btn primary" disabled={busy} onClick={addOffer}>{busy ? 'Kaydediliyor…' : 'Teklifi kaydet'}</button>
            <button type="button" className="sd-btn" disabled={busy} onClick={() => { setAdding(false); setError('') }}>Vazgeç</button>
          </div>
        </div>
      )}
      {returning && (
        <div className="sd-line">
          <label className="sd-field">Satın almaya not (ne eksik?)<input className="sd-input" value={note} onChange={e => setNote(e.target.value)} autoFocus /></label>
          <div className="sd-actions">
            <button type="button" className="sd-btn primary" disabled={busy || !note.trim()} onClick={async () => { if (await call('decide_purchase_offer', { p_request_id: request.id, p_offer_id: null, p_note: note.trim() })) { setReturning(false); setNote('') } }}>Geri gönder</button>
            <button type="button" className="sd-btn" onClick={() => setReturning(false)}>Vazgeç</button>
          </div>
        </div>
      )}
      {open && !adding && !returning && !request.selected_offer_id && ((canBuy && !submitted) || (canDecide && submitted)) && (
        <div className="sd-foot">
          {canBuy && !submitted && <button type="button" className="sd-btn" onClick={() => setAdding(true)}>+ Teklif ekle</button>}
          {canBuy && !submitted && offers.length > 0 && <button type="button" className="sd-btn primary" disabled={busy} onClick={() => call('submit_purchase_offers', { p_request_id: request.id })}>Müdür onayına gönder</button>}
          {canDecide && submitted && <button type="button" className="sd-btn" onClick={() => setReturning(true)}>Başka teklif iste</button>}
        </div>
      )}
    </section>
  )
}
