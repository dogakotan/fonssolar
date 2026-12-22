import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { SEVERITY_OPTIONS } from '../../utils/ticketSeverity'
import { CATEGORY_META } from '../../utils/ticketStatus'
import { compressImageFile } from '../../utils/imageCompression'
import { hideTestProjects } from '../../utils/testProjects'

export default function YeniTicketModal({ onClose, onSaved, defaultProjectId }) {
  const { user, projectId } = useAuth()
  const fixed = defaultProjectId || projectId || ''
  const [projects, setProjects] = useState([])
  const [project, setProject] = useState(fixed)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('genel')
  const [severity, setSeverity] = useState('orta')
  const [location, setLocation] = useState('')
  const [files, setFiles] = useState([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.rpc('get_my_projects').then(({ data }) => {
      const list = Array.isArray(data) ? data : []
      setProjects(fixed ? list : hideTestProjects(list))
    })
  }, [fixed])

  async function submit(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    const { data: row, error: err } = await supabase.from('tickets').insert({
      project_id: project || null, created_by: user.id, title: title.trim(), description: description.trim() || title.trim(),
      category, severity, status: 'gönderildi', location: location.trim() || null,
    }).select('id').single()
    if (err) { setError('Sorun kaydedilemedi. Lütfen tekrar deneyin.'); setSaving(false); return }
    let failed = 0
    for (const file of files) {
      const upload = await compressImageFile(file)
      const path = `${row.id}/${Date.now()}-${upload.name}`
      const { error: upErr } = await supabase.storage.from('ticket-ekleri').upload(path, upload)
      const { error: rowErr } = upErr ? { error: upErr } : await supabase.from('ticket_attachments').insert({ ticket_id: row.id, storage_path: path, uploaded_by: user.id })
      if (rowErr) failed += 1
    }
    if (failed) window.alert(`Sorun kaydedildi ama ${failed} dosya yüklenemedi.`)
    onSaved?.(row.id)
  }

  const fixedName = projects.find(p => p.id === fixed)?.name

  return (
    <div className="sd-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !title && !description) onClose() }}>
      <form className="sd-dialog narrow" role="dialog" aria-modal="true" aria-labelledby="yeni-sorun-baslik" onSubmit={submit}>
        <header>
          <div><h2 id="yeni-sorun-baslik">Sorun bildir</h2>{fixed && fixedName && <p>{fixedName}</p>}</div>
          <button type="button" className="sd-x" aria-label="Kapat" onClick={onClose}>×</button>
        </header>
        <div className="sd-body">
          {error && <div role="alert" className="sd-error" style={{ margin: 0 }}>{error}</div>}
          {!fixed && (
            <label className="sd-field">Proje
              <select className="sd-input" required value={project} onChange={e => setProject(e.target.value)}>
                <option value="">Proje seçin</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label className="sd-field">Konu
            <input className="sd-input" required maxLength={100} autoFocus placeholder="Örneğin: B blokta kablo kanalı su alıyor" value={title} onChange={e => setTitle(e.target.value)} />
          </label>
          <label className="sd-field">Açıklama
            <textarea className="sd-input" rows={4} placeholder="Ne oldu, ne zaman fark edildi, işi durduruyor mu?" value={description} onChange={e => setDescription(e.target.value)} />
          </label>
          <div className="sd-grid">
            <label className="sd-field">Cins
              <select className="sd-input" value={category} onChange={e => setCategory(e.target.value)}>
                {Object.entries(CATEGORY_META).map(([key, m]) => <option key={key} value={key}>{m.label}</option>)}
              </select>
            </label>
            <label className="sd-field">Önem
              <select className="sd-input" value={severity} onChange={e => setSeverity(e.target.value)}>
                {SEVERITY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <label className="sd-field">Yer
              <input className="sd-input" maxLength={120} placeholder="Blok, sıra, trafo…" value={location} onChange={e => setLocation(e.target.value)} />
            </label>
          </div>
          <label className="sd-field">Fotoğraf veya dosya
            <input className="sd-input" type="file" multiple accept="image/*,.pdf,.xls,.xlsx" onChange={e => setFiles(Array.from(e.target.files || []))} />
          </label>
          <div className="sd-actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="sd-btn" onClick={onClose}>Vazgeç</button>
            <button type="submit" className="sd-btn primary" disabled={saving || !title.trim() || !(project || fixed)}>{saving ? 'Kaydediliyor…' : 'Sorunu bildir'}</button>
          </div>
        </div>
      </form>
    </div>
  )
}
