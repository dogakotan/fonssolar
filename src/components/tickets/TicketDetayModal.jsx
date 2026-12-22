import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { withSignedStorageUrls } from '../../utils/storageUrls'
import { useAuth } from '../../context/AuthContext'
import { SEVERITY_META } from '../../utils/ticketSeverity'
import { CATEGORY_META, NEW_STATUSES, STATUS_META, isMyTicket, isOpenTicket, ticketNo, ticketTitle } from '../../utils/ticketStatus'
import { canManageTickets } from '../../config/roles'

const when = d => (d ? new Date(d).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '')
const FIELD = { status: ['Durum', STATUS_META], severity: ['Önem', SEVERITY_META], category: ['Cins', CATEGORY_META] }

// Geçmiş satırı: "Durum: Yeni → İşlemde" gibi okunur cümle. Teknik kolonlar gösterilmez.
function historyText(h) {
  if (h.field === 'assigned_to') return h.new_name ? `Sorumlu: ${h.new_name}` : 'Sorumlu kaldırıldı'
  const f = FIELD[h.field]
  if (!f) return null
  return `${f[0]}: ${f[1][h.old_value]?.label || '-'} → ${f[1][h.new_value]?.label || '-'}`
}

export default function TicketDetayModal({ ticketId, onClose }) {
  const { user, role } = useAuth()
  const [data, setData] = useState(null)
  const [files, setFiles] = useState([])
  const [people, setPeople] = useState([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const canManage = canManageTickets(role)

  const load = useCallback(async () => {
    const { data: d, error: e } = await supabase.rpc('get_ticket_detail', { p_ticket_id: ticketId })
    if (e || !d?.ticket) { setError('Sorun yüklenemedi. Silinmiş olabilir ya da bu projeye erişiminiz yoktur.'); return }
    setData(d)
    setFiles(await withSignedStorageUrls('ticket-ekleri', d.attachments || []))
  }, [ticketId])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (canManage) supabase.rpc('get_ticket_assignees', { p_ticket_id: ticketId }).then(({ data: d }) => setPeople(Array.isArray(d) ? d : []))
  }, [canManage, ticketId])
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function run(fn, params) {
    setBusy(true)
    setError('')
    const { error: e } = await supabase.rpc(fn, { p_ticket_id: ticketId, ...params })
    if (e) setError(e.message || 'İşlem kaydedilemedi.')
    else { setNote(''); await load() }
    setBusy(false)
    return !e
  }
  // Yazılmış not varsa durum değişikliğiyle birlikte aynı işlemde kaydedilir.
  const act = action => run('update_ticket_status', { p_action: action, p_note: note.trim() || null })

  const t = data?.ticket
  if (!t) {
    return (
      <div className="sd-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
        <div className="sd-dialog narrow" role="dialog" aria-modal="true" aria-label="Sorun">
          <header><h2>Sorun</h2><button type="button" className="sd-x" aria-label="Kapat" onClick={onClose}>×</button></header>
          <div className="sd-body">{error ? <div role="alert" className="sd-error" style={{ margin: 0 }}>{error}</div> : <div className="sd-empty">Yükleniyor…</div>}</div>
        </div>
      </div>
    )
  }

  const open = isOpenTicket(t)
  const isNew = NEW_STATUSES.includes(t.status)
  const mine = isMyTicket(t, user?.id, canManage)
  const canWork = canManage || t.assigned_to === user?.id
  const canReopen = !open && (canManage || t.created_by === user?.id)
  const canDelete = isNew && t.created_by === user?.id && !canManage
  const step = !open ? 3 : isNew ? 1 : 2
  const timeline = [
    ...(data.comments || []).map(c => ({ at: c.created_at, who: c.user_name, text: c.content, comment: true, id: `c${c.id}` })),
    ...(data.history || []).map(h => ({ at: h.created_at, who: h.user_name, text: historyText(h), id: `h${h.id}` })).filter(h => h.text),
  ].sort((a, b) => new Date(a.at) - new Date(b.at))
  const turnText = !open ? (t.status === 'iptal_edildi' ? 'Bu sorun iptal edildi.' : 'Bu sorun çözüldü.')
    : isNew ? (t.assigned_to ? 'Sorumlu işe başladığında "İşe başla" demeli.' : 'Bir sorumlu seçin ya da işe kendiniz başlayın.')
      : 'İş bitince "Çözüldü" deyin; sorunu açan kişiye haber gider.'

  async function remove() {
    if (!window.confirm('Bu sorun tamamen silinsin mi? Bu işlem geri alınamaz.')) return
    if (await run('delete_own_open_ticket', {})) onClose()
  }

  return (
    <div className="sd-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !note) onClose() }}>
      <div className="sd-dialog narrow" role="dialog" aria-modal="true" aria-labelledby="sorun-baslik">
        <header>
          <div style={{ minWidth: 0 }}>
            <h2 id="sorun-baslik">{ticketTitle(t)}</h2>
            <p>{[ticketNo(t), t.project_name || 'Projesiz', t.creator_name && `${t.creator_name} açtı`, when(t.created_at)].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" className="sd-x" aria-label="Kapat" onClick={onClose}>×</button>
        </header>
        <div className="sd-body">
          {error && <div role="alert" className="sd-error" style={{ margin: 0 }}>{error}</div>}
          <section className={`sd-turn${mine ? ' mine' : ''}`}>
            {t.status !== 'iptal_edildi' && (
              <ol className="sd-steps" aria-label="Sorunun adımı">
                {['Yeni', 'İşlemde', 'Çözüldü'].map((label, i) => <li key={label} className={i + 1 < step || step === 3 ? 'done' : i + 1 === step ? 'now' : ''}>{label}</li>)}
              </ol>
            )}
            <strong>{mine ? 'Sıra sizde' : open ? (t.assignee_name ? `Sıra: ${t.assignee_name}` : 'Sıra: Proje müdürü') : STATUS_META[t.status]?.label}</strong>
            <p>{turnText}</p>
            <div className="sd-actions" style={{ marginTop: 12 }}>
              {canWork && isNew && <button type="button" className="sd-btn primary" disabled={busy} onClick={() => act('basla')}>İşe başla</button>}
              {canWork && open && <button type="button" className={`sd-btn${isNew ? '' : ' primary'}`} disabled={busy} onClick={() => act('cozuldu')}>Çözüldü</button>}
              {canManage && open && (
                <select className="sd-input auto" aria-label="Sorumlu" disabled={busy} value={t.assigned_to || ''} onChange={e => run('assign_ticket', { p_user_id: e.target.value || null })}>
                  <option value="">Sorumlu seç…</option>
                  {people.map(p => <option key={p.id} value={p.id}>{p.full_name} ({p.role_name})</option>)}
                </select>
              )}
              {canManage && open && <button type="button" className="sd-btn danger" disabled={busy} onClick={() => window.confirm('Sorun iptal edilsin mi?') && act('iptal')}>İptal et</button>}
              {canReopen && <button type="button" className="sd-btn" disabled={busy} onClick={() => act('yeniden_ac')}>Yeniden aç</button>}
              {canDelete && <button type="button" className="sd-btn danger" disabled={busy} onClick={remove}>Sil</button>}
            </div>
          </section>

          <section className="sd-box">
            <div className="sd-pad" style={{ display: 'grid', gap: 14 }}>
              {t.description && <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.55, overflowWrap: 'anywhere' }}>{t.description}</p>}
              <dl className="sd-facts">
                <div><dt>Cins</dt><dd>{CATEGORY_META[t.category]?.label || t.category}</dd></div>
                <div><dt>Önem</dt><dd>{SEVERITY_META[t.severity]?.label || t.severity}</dd></div>
                <div><dt>Sorumlu</dt><dd>{t.assignee_name || 'Atanmadı'}</dd></div>
                {t.location && <div><dt>Yer</dt><dd>{t.location}</dd></div>}
              </dl>
              {files.length > 0 && (
                <div className="sd-actions">
                  {files.map(f => /\.(jpe?g|png|gif|webp)$/i.test(f.storage_path)
                    ? <a key={f.id} href={f.signed_url} target="_blank" rel="noreferrer"><img src={f.signed_url} alt="Sorun fotoğrafı" style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 8, display: 'block' }} /></a>
                    : <a key={f.id} className="sd-btn small" href={f.signed_url} target="_blank" rel="noreferrer">{f.storage_path.split('/').pop().replace(/^\d+-/, '')}</a>)}
                </div>
              )}
            </div>
          </section>

          <section className="sd-box">
            <h3>Yazışma ve geçmiş</h3>
            {timeline.length === 0 && <div className="sd-empty" style={{ padding: 20 }}>Henüz not yok.</div>}
            {timeline.map(x => (
              <div key={x.id} className="sd-line" style={{ gap: 3, padding: '11px 18px' }}>
                <div className="sd-muted" style={{ fontSize: 13 }}>{x.who || 'Sistem'} · {when(x.at)}</div>
                <div className={x.comment ? '' : 'sd-muted'} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{x.text}</div>
              </div>
            ))}
            <div className="sd-foot">
              <input className="sd-input" style={{ flex: '1 1 240px', width: 'auto' }} placeholder="Not yazın" aria-label="Not yazın" value={note} maxLength={1000} onChange={e => setNote(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && note.trim() && !busy) run('add_ticket_comment', { p_content: note.trim() }) }} />
              <button type="button" className="sd-btn" disabled={busy || !note.trim()} onClick={() => run('add_ticket_comment', { p_content: note.trim() })}>Gönder</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
