import { useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { todayKey } from '../../../lib/isPlan'

// İş Planı ilerleme girişi: miktarlı görevde "İlerleme gir" penceresi (add_task_progress),
// miktarsız (kilometre taşı) görevde satır içi durum seçici (set_task_milestone_status).
// Eskiden Detaylı İş Planı'ndaydı; o görünüm 18.12.2026'da kaldırıldı, Liste görünümü kullanıyor.

// Adim2IsKalemleri.jsx'teki wizard durum düzenleyicisiyle aynı 5 değer —
// yalnız target_qty'si olmayan (miktarla ölçülemeyen, kilometre taşı) iş
// kalemlerinde gösterilen durum güncelleme seçici için.
const MILESTONE_STATUS_OPTIONS = [
  { v: 'beklemede', l: 'Beklemede' },
  { v: 'devam_ediyor', l: 'Devam Ediyor' },
  { v: 'tamamlandi', l: 'Tamamlandı' },
  { v: 'askida', l: 'Askıda' },
  { v: 'iptal', l: 'İptal' },
]

// Tablo satırı içine sığan, kutu/etiket olmayan sade bir durum seçici —
// TabIsPlan.jsx'teki (Gantt detay panelindeki) MilestoneStatusControl'ün
// aynı RPC'yi (set_task_milestone_status) çağıran, satır-içi sıkıştırılmış hâli.
export function InlineMilestoneStatus({ task, onSaved }) {
  const [status, setStatus] = useState(task.status)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { setStatus(task.status) }, [task.id, task.status])

  async function handleChange(event) {
    const next = event.target.value
    const previous = status
    setStatus(next)
    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('set_task_milestone_status', {
      p_task_id: task.id,
      p_status: next,
    })
    setSaving(false)
    if (rpcError) {
      setError(rpcError.message || 'Durum güncellenemedi.')
      setStatus(previous)
      return
    }
    onSaved?.()
  }

  return (
    <div>
      <select
        value={status}
        onChange={handleChange}
        disabled={saving}
        style={{
          border: '1px solid var(--color-border-md)', borderRadius: 6,
          padding: '0 8px', height: 32, font: 'inherit', fontSize: 13, fontWeight: 500,
          color: 'var(--color-text)', background: '#fff', cursor: saving ? 'wait' : 'pointer',
        }}
      >
        {MILESTONE_STATUS_OPTIONS.map(opt => (
          <option key={opt.v} value={opt.v}>{opt.l}</option>
        ))}
      </select>
      {error && <p style={{ margin: '3px 0 0', fontSize: 9.5, color: 'var(--color-danger)', fontWeight: 600, whiteSpace: 'normal' }}>{error}</p>}
    </div>
  )
}

// TabIsPlan.jsx'in eski Gantt detay panelindeki modalın birebir aynısı —
// ilerleme girişi artık yalnızca burada, Detaylı İş Planı'nda yapılıyor.
export function ProgressEntryModal({ task, onClose, onSaved }) {
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const remaining = Math.max(0, Number(task.target_qty || 0) - Number(task.total_progress || 0))

  async function save() {
    const qty = Number(String(quantity).replace(',', '.'))
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('İlerleme miktarı sıfırdan büyük olmalıdır.')
      return
    }
    if (qty > remaining && !note.trim()) {
      setError('Hedef aşımı için açıklama girin.')
      return
    }

    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('add_task_progress', {
      p_task_id: task.id,
      p_qty: qty,
      p_note: note.trim() || null,
      // Bugün (Europe/Istanbul); eski toISOString() 00:00-03:00 arası girişi bir önceki güne yazıyordu.
      p_report_date: todayKey(),
    })
    setSaving(false)
    if (rpcError) {
      setError(rpcError.message || 'İlerleme kaydedilemedi.')
      return
    }
    onSaved()
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="İlerleme Gir"
      style={{
        position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(15,23,42,.45)',
        display: 'grid', placeItems: 'center', padding: 16,
      }}
      onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <div style={{ width: 'min(460px, 100%)', background: '#fff', borderRadius: 14, boxShadow: '0 24px 70px rgba(15,23,42,.28)', overflow: 'hidden' }}>
        <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--color-border)', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, color: 'var(--color-text)' }}>İlerleme Gir</h3>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--color-muted)' }}>{task.task_code} · {task.task_name}</p>
          </div>
          <button type="button" onClick={onClose} style={{ border: 'none', background: 'none', fontSize: 22, color: 'var(--color-muted)', cursor: 'pointer' }}>×</button>
        </div>
        <div style={{ padding: 18, display: 'grid', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            {[
              ['Hedef', `${Number(task.target_qty || 0).toLocaleString('tr-TR')} ${task.unit || ''}`],
              ['Tamamlanan', `${Number(task.total_progress || 0).toLocaleString('tr-TR')} ${task.unit || ''}`],
              ['Kalan', `${remaining.toLocaleString('tr-TR')} ${task.unit || ''}`],
            ].map(([label, value]) => (
              <div key={label} style={{ padding: 10, borderRadius: 9, background: 'var(--color-bg)' }}>
                <span style={{ display: 'block', fontSize: 10.5, color: 'var(--color-muted)' }}>{label}</span>
                <strong style={{ display: 'block', marginTop: 3, fontSize: 12.5, color: 'var(--color-text)' }}>{value}</strong>
              </div>
            ))}
          </div>
          <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: 'var(--color-text-sub)' }}>
            Bugünkü İlerleme ({task.unit || 'birim'})
            <input
              type="number"
              min="0"
              step="any"
              value={quantity}
              onChange={event => setQuantity(event.target.value)}
              autoFocus
              style={{ border: '1px solid var(--color-border-md)', borderRadius: 8, padding: '10px 11px', font: 'inherit' }}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: 'var(--color-text-sub)' }}>
            Not
            <textarea
              rows={3}
              value={note}
              onChange={event => setNote(event.target.value)}
              placeholder="Yapılan işi veya hedef aşımı nedenini yazın"
              style={{ border: '1px solid var(--color-border-md)', borderRadius: 8, padding: '10px 11px', font: 'inherit', resize: 'vertical' }}
            />
          </label>
          {error && <p style={{ margin: 0, fontSize: 12, color: 'var(--color-danger)', fontWeight: 600 }}>{error}</p>}
        </div>
        <div style={{ padding: '12px 18px', borderTop: '1px solid var(--color-border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} disabled={saving} style={{ border: '1px solid var(--color-border-md)', borderRadius: 8, padding: '9px 14px', background: '#fff', cursor: 'pointer' }}>İptal</button>
          <button type="button" onClick={save} disabled={saving} style={{ border: 'none', borderRadius: 8, padding: '9px 14px', background: 'var(--color-primary)', color: '#fff', fontWeight: 700, cursor: 'pointer', opacity: saving ? .65 : 1 }}>
            {saving ? 'Kaydediliyor…' : 'İlerlemeyi Kaydet'}
          </button>
        </div>
      </div>
    </div>
  )
}

