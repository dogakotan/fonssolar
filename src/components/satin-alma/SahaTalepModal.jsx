import { useState, useEffect } from 'react'
import { hideTestProjects } from '../../utils/testProjects'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { ROLE } from '../../config/roles'

// Saha Talep Formu (Excel) ile aynı alanlar: başlıkta aciliyet/tarih/teslim alacak kişi,
// satırlarda malzeme, açıklama, marka, birim, miktar, kullanım yeri, not. En fazla 30 kalem.
const MAX_ITEMS = 30
const UNITS = ['Adet', 'Kutu', 'Paket', 'Takım', 'Çift', 'Kg', 'Ton', 'm', 'm²', 'm³', 'Lt', 'Top', 'Rulo', 'Torba', 'Teneke']
const URGENCY = [
  { value: 'normal', label: 'Normal' },
  { value: 'acil', label: 'Acil' },
  { value: 'çok_acil', label: 'Çok Acil (iş durur)' },
]
const INPUT = { border: '1px solid #E5E7EB', borderRadius: 8, padding: '8px 10px', fontSize: 14, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' }
const LABEL = { fontSize: 12, fontWeight: 500, color: '#6B7280', display: 'block', marginBottom: 4 }
const emptyItem = () => ({ name: '', description: '', brand: '', quantity: '', unit: 'Adet', usage_area: '', note: '' })

export default function SahaTalepModal({ onClose, onSaved, defaultProjectId }) {
  const { user, profile, role } = useAuth()
  const [projects, setProjects] = useState([])
  const [bomOptions, setBomOptions] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [form, setForm] = useState({ project_id: defaultProjectId || (role === ROLE.SEF && profile?.project_id) || '', title: '', urgency: 'normal', needed_by: '', receiver_name: role === ROLE.SEF ? profile?.full_name || '' : '', contact_phone: '', request_note: '' })
  const [items, setItems] = useState([emptyItem()])

  useEffect(() => {
    supabase.from('projects').select('id, name').order('name').then(({ data }) => {
      const list = hideTestProjects(data || [])
      setProjects(list)
      if (!form.project_id && list.length === 1) setForm(f => ({ ...f, project_id: list[0].id }))
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!form.project_id) { setBomOptions([]); return }
    supabase.from('procurement_items').select('id, equipment, category').eq('project_id', form.project_id)
      .then(({ data }) => setBomOptions(data || []))
  }, [form.project_id])

  const setF = key => e => setForm(f => ({ ...f, [key]: e.target.value }))
  const setItemField = (idx, key, value) => setItems(list => list.map((it, i) => (i === idx ? { ...it, [key]: value } : it)))

  async function handleSubmit() {
    if (!form.project_id) { setError('Proje seçimi zorunludur.'); return }
    if (!form.title.trim()) { setError('Talep başlığı zorunludur.'); return }
    const filled = items.filter(it => it.name.trim() || it.quantity)
    if (!filled.length) { setError('En az bir kalem girin.'); return }
    const bad = filled.findIndex(it => !it.name.trim() || !(Number(it.quantity) > 0))
    if (bad >= 0) { setError(`${bad + 1}. kalemde malzeme adı ve miktar zorunludur.`); return }

    setSaving(true)
    setError(null)
    const payload = filled.map(it => {
      const bom = bomOptions.find(o => o.equipment && o.equipment.trim().toLowerCase() === it.name.trim().toLowerCase())
      return {
        name: it.name.trim(), description: it.description.trim() || null, brand: it.brand.trim() || null,
        quantity: Number(it.quantity), unit: it.unit, usage_area: it.usage_area.trim() || null, note: it.note.trim() || null,
        bom_item_id: bom?.id || null, material_category: bom?.category || null,
      }
    })
    const { error: rpcError } = await supabase.rpc('create_purchase_request_multi', {
      p_project_id: form.project_id, p_title: form.title.trim(), p_request_note: form.request_note.trim() || null,
      p_requested_by: user.id, p_items: payload, p_urgency: form.urgency, p_needed_by: form.needed_by || null,
      p_receiver_name: form.receiver_name.trim() || null, p_contact_phone: form.contact_phone.trim() || null, p_category: 'malzeme',
    })
    setSaving(false)
    if (rpcError) { setError(rpcError.message || 'Talep kaydedilemedi.'); return }
    onSaved()
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div className="modal-centered-box" style={{ width: '100%', maxWidth: 760, maxHeight: '94vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #E5E7EB', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600 }}>Saha Talep Formu</h2>
          <button type="button" onClick={onClose} aria-label="Kapat" style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: '#9CA3AF' }}>×</button>
        </div>

        <div style={{ padding: '16px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <div>
              <label style={LABEL}>Proje *</label>
              <select value={form.project_id} onChange={setF('project_id')} style={INPUT} disabled={!!defaultProjectId}>
                <option value="">— Proje seçin —</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label style={LABEL}>Talep başlığı *</label>
              <input value={form.title} onChange={setF('title')} style={INPUT} placeholder="Örn. Kablo ve ankraj malzemesi" />
            </div>
            <div>
              <label style={LABEL}>Aciliyet</label>
              <select value={form.urgency} onChange={setF('urgency')} style={INPUT}>
                {URGENCY.map(u => <option key={u.value} value={u.value}>{u.label}</option>)}
              </select>
            </div>
            <div>
              <label style={LABEL}>Sahada olması gereken tarih</label>
              <input type="date" value={form.needed_by} onChange={setF('needed_by')} style={INPUT} />
            </div>
            <div>
              <label style={LABEL}>Teslim alacak kişi</label>
              <input value={form.receiver_name} onChange={setF('receiver_name')} style={INPUT} />
            </div>
            <div>
              <label style={LABEL}>Telefon</label>
              <input type="tel" value={form.contact_phone} onChange={setF('contact_phone')} style={INPUT} />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Kalemler ({items.length}/{MAX_ITEMS})</div>
            <datalist id="saha-talep-bom">{bomOptions.map(o => <option key={o.id} value={o.equipment} />)}</datalist>
            {items.map((it, idx) => (
              <div key={idx} style={{ border: '1px solid #E5E7EB', borderRadius: 10, padding: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, background: '#FAFAFA' }}>
                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#6B7280' }}>
                  <strong>{idx + 1}. kalem</strong>
                  {items.length > 1 && <button type="button" onClick={() => setItems(l => l.filter((_, i) => i !== idx))} style={{ background: 'none', border: 'none', color: '#6B7280', textDecoration: 'underline', cursor: 'pointer', fontSize: 12 }}>Kaldır</button>}
                </div>
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={LABEL}>Malzeme adı *</label>
                  <input list="saha-talep-bom" value={it.name} onChange={e => setItemField(idx, 'name', e.target.value)} style={INPUT} />
                </div>
                <div>
                  <label style={LABEL}>Miktar *</label>
                  <input type="number" min="0" step="any" value={it.quantity} onChange={e => setItemField(idx, 'quantity', e.target.value)} style={INPUT} />
                </div>
                <div>
                  <label style={LABEL}>Birim</label>
                  <select value={it.unit} onChange={e => setItemField(idx, 'unit', e.target.value)} style={INPUT}>{UNITS.map(u => <option key={u}>{u}</option>)}</select>
                </div>
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={LABEL}>Açıklama / teknik özellik</label>
                  <input value={it.description} onChange={e => setItemField(idx, 'description', e.target.value)} style={INPUT} />
                </div>
                <div>
                  <label style={LABEL}>Marka / tercih</label>
                  <input value={it.brand} onChange={e => setItemField(idx, 'brand', e.target.value)} style={INPUT} />
                </div>
                <div>
                  <label style={LABEL}>Kullanım yeri / imalat</label>
                  <input value={it.usage_area} onChange={e => setItemField(idx, 'usage_area', e.target.value)} style={INPUT} />
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={LABEL}>Şantiye şefi notu</label>
                  <input value={it.note} onChange={e => setItemField(idx, 'note', e.target.value)} style={INPUT} />
                </div>
              </div>
            ))}
            {items.length < MAX_ITEMS && (
              <button type="button" onClick={() => setItems(l => [...l, emptyItem()])} style={{ alignSelf: 'flex-start', border: '1px dashed #9CA3AF', background: '#fff', borderRadius: 8, padding: '8px 14px', cursor: 'pointer', fontSize: 13 }}>+ Kalem ekle</button>
            )}
          </div>

          <div>
            <label style={LABEL}>Genel not</label>
            <textarea value={form.request_note} onChange={setF('request_note')} rows={2} style={INPUT} />
          </div>
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid #E5E7EB', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
          {error && <div role="alert" style={{ flex: '1 1 220px', color: '#B91C1C', fontSize: 13 }}>{error}</div>}
          <button type="button" onClick={onClose} style={{ padding: '9px 16px', border: '1px solid #E5E7EB', borderRadius: 8, background: '#fff', cursor: 'pointer' }}>İptal</button>
          <button type="button" onClick={handleSubmit} disabled={saving} style={{ padding: '9px 18px', border: 'none', borderRadius: 8, background: '#185FA5', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>{saving ? 'Kaydediliyor…' : 'Talebi Gönder'}</button>
        </div>
      </div>
    </div>
  )
}
