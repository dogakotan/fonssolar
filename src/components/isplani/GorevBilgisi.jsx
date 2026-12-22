import { useState } from 'react'
import { daysInclusive, toKey } from '../../lib/isPlan'
import { endFromDuration, parseDuration } from '../../lib/isPlan/msProject'

const num = v => Number(v || 0).toLocaleString('tr-TR')

// MS Project'teki "Görev Bilgileri" penceresi. Kaydet, değişen alanları tek seferde bildirir.
export default function GorevBilgisi({ task, rowId, predText, canEdit, busy, onSave, onClose }) {
  const [f, setF] = useState({
    task_name: task.task_name || '', dur: String(daysInclusive(task.planned_start, task.planned_end) || 1),
    start: toKey(task.planned_start) || '', end: toKey(task.planned_end) || '', pred: predText,
    responsible: task.responsible || '', notes: task.notes || '',
    target_qty: task.target_qty ? String(task.target_qty) : '', unit: task.unit || '',
  })
  const [error, setError] = useState('')
  const set = (k, v) => setF(p => {
    const n = { ...p, [k]: v }
    if (k === 'dur' && parseDuration(v) && p.start) n.end = endFromDuration(p.start, parseDuration(v))
    if (k === 'start' && v && parseDuration(p.dur)) n.end = endFromDuration(v, parseDuration(p.dur))
    if (k === 'end' && v && p.start && v >= p.start) n.dur = String(daysInclusive(p.start, v))
    return n
  })
  const started = Number(task.total_progress || 0) > 0
  async function save(e) {
    e.preventDefault()
    if (!f.task_name.trim()) return setError('Görev adı boş olamaz.')
    if (!f.start || !f.end || f.end < f.start) return setError('Bitiş, başlangıçtan önce olamaz.')
    const qty = f.target_qty.trim() ? Number(f.target_qty.replace(',', '.')) : 0
    if (!Number.isFinite(qty) || qty < 0) return setError('Miktar sayı olmalı.')
    if (qty > 0 && !f.unit.trim()) return setError('Miktar için birim yazın (adet, m, m²).')
    const patch = {}
    const put = (k, v, old) => { if ((v ?? null) !== (old ?? null)) patch[k] = v }
    put('task_name', f.task_name.trim(), task.task_name)
    put('responsible', f.responsible.trim() || null, task.responsible || null)
    put('notes', f.notes.trim() || null, task.notes || null)
    if (!started) { put('target_qty', qty, Number(task.target_qty || 0)); put('unit', f.unit.trim() || null, task.unit || null) }
    const err = await onSave({ patch, start: f.start, end: f.end, pred: f.pred === predText ? null : f.pred })
    if (err) setError(err)
  }
  return (
    <div className="sd-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <form className="sd-dialog msp-info" role="dialog" aria-modal="true" aria-label="Görev bilgileri" onSubmit={save} onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
        <header>
          <div><h2>Görev Bilgileri</h2><p>Kimlik {rowId}{task.task_code ? ` · Kod ${task.task_code}` : ''}</p></div>
          <button type="button" className="sd-x" aria-label="Kapat" onClick={onClose}>×</button>
        </header>
        <div className="sd-body">
          {error && <div className="sd-error" role="alert">{error}</div>}
          <fieldset disabled={!canEdit || busy}>
            <label className="sd-field wide">Görev adı<input className="sd-input" autoFocus value={f.task_name} onChange={e => set('task_name', e.target.value)} /></label>
            <label className="sd-field">Süre (gün)<input className="sd-input" inputMode="numeric" value={f.dur} onChange={e => set('dur', e.target.value)} /></label>
            <label className="sd-field">Başlangıç<input className="sd-input" type="date" value={f.start} onChange={e => set('start', e.target.value)} /></label>
            <label className="sd-field">Bitiş<input className="sd-input" type="date" value={f.end} onChange={e => set('end', e.target.value)} /></label>
            <label className="sd-field wide">Öncüller<input className="sd-input" placeholder="Örnek: 3; 5SS+2 g" value={f.pred} onChange={e => set('pred', e.target.value)} /></label>
            <label className="sd-field wide">Kaynak (sorumlu)<input className="sd-input" value={f.responsible} onChange={e => set('responsible', e.target.value)} /></label>
            <label className="sd-field">Hedef miktar<input className="sd-input" inputMode="decimal" disabled={started} value={f.target_qty} onChange={e => set('target_qty', e.target.value)} /></label>
            <label className="sd-field">Birim<input className="sd-input" disabled={started} value={f.unit} onChange={e => set('unit', e.target.value)} /></label>
            <div className="sd-field">Tamamlanan<strong className="msp-done">{Number(task.target_qty) > 0 ? `${num(task.total_progress)} / ${num(task.target_qty)} ${task.unit || ''} ` : ''}%{Math.round(Number(task.progress_pct || 0))}</strong></div>
            <label className="sd-field wide">Notlar<textarea className="sd-input" rows={3} value={f.notes} onChange={e => set('notes', e.target.value)} /></label>
          </fieldset>
          {started && canEdit && <p className="sd-muted">Bu göreve ilerleme girildiği için hedef miktar ve birim buradan değişmez.</p>}
          <div className="msp-info-foot">
            {canEdit && <button type="submit" className="sd-btn primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Tamam'}</button>}
            <button type="button" className="sd-btn" onClick={onClose}>{canEdit ? 'İptal' : 'Kapat'}</button>
          </div>
        </div>
      </form>
    </div>
  )
}
