import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh'
import { useUrlSyncedSelection } from '../../hooks/useUrlSyncedSelection'
import { hideTestProjects, isTestProject, showTestProjects } from '../../utils/testProjects'
import { SEVERITY_META } from '../../utils/ticketSeverity'
import { CATEGORY_META, STATUS_META, isMyTicket, isOpenTicket, openDays, ticketNo, ticketTitle } from '../../utils/ticketStatus'
import { canManageTickets } from '../../config/roles'
import Pager from '../ui/Pager'
import YeniTicketModal from './YeniTicketModal'
import TicketDetayModal from './TicketDetayModal'

const PAGE_SIZE = 12
const URGENT = { yüksek: 'amber', kritik: 'red' }

// Sorunlar: satırda konu, numara, proje, cins ve kaç gündür açık olduğu; sağda durum ve sorumlu.
// İşlemler satıra tıklayınca açılan detayda yapılır.
export default function TicketListesi({ projectId, openTicketId, onOpenedTicket, onSelectedTicketChange }) {
  const { user, role } = useAuth()
  const canManage = canManageTickets(role)
  const [tickets, setTickets] = useState(null)
  const [error, setError] = useState('')
  const [bucket, setBucket] = useState(null)
  const [project, setProject] = useState('')
  const [category, setCategory] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [selectedId, setSelectedId] = useState(null)
  const [showNew, setShowNew] = useState(false)
  useUrlSyncedSelection(selectedId, onSelectedTicketChange)

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('get_tickets_list', { p_project_id: projectId || null })
    if (e) { setError('Sorunlar yüklenemedi. Sayfayı yenileyip tekrar deneyin.'); setTickets(t => t || []); return }
    let rows = Array.isArray(data) ? data : []
    if (!projectId && !showTestProjects()) {
      const real = rows.filter(t => !isTestProject({ id: t.project_id, name: t.project_name }))
      if (real.length) rows = real
    }
    setError('')
    setTickets(rows)
  }, [projectId])
  useEffect(() => { load() }, [load])
  useRealtimeRefresh(['tickets'], load, { name: 'sorunlar-', filter: projectId ? { column: 'project_id', value: projectId } : undefined })

  const consumed = useRef(null)
  useEffect(() => {
    if (!openTicketId) { consumed.current = null; return }
    if (consumed.current === openTicketId) return
    consumed.current = openTicketId
    setSelectedId(openTicketId)
    onOpenedTicket?.()
  }, [openTicketId, onOpenedTicket])

  const projects = useMemo(() => {
    const map = new Map()
    ;(tickets || []).forEach(t => t.project_id && map.set(t.project_id, { id: t.project_id, name: t.project_name || t.project_id }))
    return hideTestProjects([...map.values()]).sort((a, b) => a.name.localeCompare(b.name, 'tr'))
  }, [tickets])

  const mine = t => isMyTicket(t, user?.id, canManage)
  const q = search.trim().toLocaleLowerCase('tr-TR')
  const scoped = (tickets || []).filter(t => (!project || t.project_id === project) && (!category || t.category === category)
    && (!q || `${ticketNo(t)} ${t.title || ''} ${t.description || ''}`.toLocaleLowerCase('tr-TR').includes(q)))
  const buckets = { bende: scoped.filter(mine), acik: scoped.filter(isOpenTicket), kapali: scoped.filter(t => !isOpenTicket(t)) }
  const active = bucket || (buckets.bende.length ? 'bende' : 'acik')
  const rows = buckets[active]
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const safePage = Math.min(page, pages - 1)

  return (
    <div>
      <div className="sd-bar">
        <div className="sd-seg" role="group" aria-label="Sorun süzgeci">
          {[['bende', 'Sıra bende'], ['acik', 'Açık'], ['kapali', 'Kapanan']].map(([key, label]) => (
            <button key={key} type="button" aria-pressed={active === key} onClick={() => { setBucket(key); setPage(0) }}>{label}<b>{buckets[key].length}</b></button>
          ))}
        </div>
        <div className="sd-right">
          {!projectId && projects.length > 1 && (
            <select className="sd-input auto" aria-label="Proje" value={project} onChange={e => { setProject(e.target.value); setPage(0) }}>
              <option value="">Tüm projeler</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <select className="sd-input auto" aria-label="Sorun cinsi" value={category} onChange={e => { setCategory(e.target.value); setPage(0) }}>
            <option value="">Tüm cinsler</option>
            {Object.entries(CATEGORY_META).map(([key, m]) => <option key={key} value={key}>{m.label}</option>)}
          </select>
          <input className="sd-input auto" type="search" placeholder="Konu veya numara ara" aria-label="Konu veya numara ara" value={search} onChange={e => { setSearch(e.target.value); setPage(0) }} />
          <button type="button" className="sd-btn primary" onClick={() => setShowNew(true)}>+ Sorun bildir</button>
        </div>
      </div>
      {error && <div role="alert" className="sd-error">{error}</div>}

      <div className="sd-box">
        {tickets === null && <div className="sd-empty">Yükleniyor…</div>}
        {tickets !== null && rows.length === 0 && (
          <div className="sd-empty">{q || project || category ? 'Aramaya uyan sorun yok.' : active === 'bende' ? 'Sizi bekleyen sorun yok.' : active === 'acik' ? 'Açık sorun yok.' : 'Kapanan sorun yok.'}</div>
        )}
        {rows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE).map(t => {
          const my = mine(t)
          const open = isOpenTicket(t)
          const days = openDays(t)
          return (
            <button key={t.id} type="button" className={`sd-item${my ? ' mine' : ''}`} onClick={() => setSelectedId(t.id)}>
              <div style={{ minWidth: 0 }}>
                <div className="t">{ticketTitle(t)} {open && URGENT[t.severity] && <span className={`sd-tag ${URGENT[t.severity]}`}>{SEVERITY_META[t.severity].label}</span>}</div>
                <div className="s">{[ticketNo(t), !projectId && (t.project_name || 'Projesiz'), CATEGORY_META[t.category]?.label, t.creator_name && `Açan: ${t.creator_name}`, open ? (days ? `${days} gündür açık` : 'Bugün açıldı') : new Date(t.updated_at || t.created_at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })].filter(Boolean).join(' · ')}</div>
              </div>
              <div className={`sd-who${my ? ' mine' : ''}${t.status === 'kapatıldı' ? ' done' : ''}`}>
                <b>{my ? 'Sıra sizde' : STATUS_META[t.status]?.label || t.status}</b>
                <span>{!open ? (t.updater_name || '') : t.assignee_name ? `Sorumlu: ${t.assignee_name}` : 'Sorumlu atanmadı'}</span>
              </div>
              <span className="go" aria-hidden="true">›</span>
            </button>
          )
        })}
      </div>
      <Pager page={safePage} totalPages={pages} onChange={setPage} />

      {showNew && <YeniTicketModal defaultProjectId={projectId} onClose={() => setShowNew(false)} onSaved={() => { setShowNew(false); setBucket('acik'); load() }} />}
      {selectedId && <TicketDetayModal ticketId={selectedId} onClose={() => { setSelectedId(null); load() }} />}
    </div>
  )
}
