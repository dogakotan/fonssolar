import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh'
import { useUrlSyncedSelection } from '../../hooks/useUrlSyncedSelection'
import { hideTestProjects, isTestProject, showTestProjects } from '../../utils/testProjects'
import { requestNo } from '../../utils/purchaseRequestNo'
import { requestStage, isMyTurn, isOpenRequest } from '../../lib/satinAlma/stage'
import { canCreateRequest } from '../../config/roles'
import SahaTalepModal from './SahaTalepModal'
import TalepDetayModal from './TalepDetayModal'
import Pager from '../ui/Pager'

const PAGE_SIZE = 12
const fmtDate = d => (d ? new Date(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' }) : '')
const URGENT = { acil: ['amber', 'Acil'], 'çok_acil': ['red', 'Çok acil'] }

// Satın alma talepleri: üç kova (Sıra bende / Devam eden / Biten), satırda "sıra kimde". Bütün işlemler
// talebe tıklayınca açılan detayda yapılır; listede düğme yok.
export default function TalepListesi({ projectId, openRequestId, onOpenedRequest, onSelectedRequestChange }) {
  const { user, role, buyerExists } = useAuth()
  const [requests, setRequests] = useState(null)
  const [error, setError] = useState('')
  const [bucket, setBucket] = useState(null)
  const [project, setProject] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [selectedId, setSelectedId] = useState(null)
  const [showNew, setShowNew] = useState(false)
  useUrlSyncedSelection(selectedId, onSelectedRequestChange)

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('get_purchase_requests_list', { p_project_id: projectId || null, p_filter_date: null, p_only_pending: false })
    if (e || !data?.authorized) { setError('Satın alma talepleri yüklenemedi. Sayfayı yenileyip tekrar deneyin.'); setRequests(r => r || []); return }
    let rows = data.requests || []
    if (!projectId && !showTestProjects()) {
      const real = rows.filter(r => !isTestProject({ id: r.project_id, name: r.project_name }))
      if (real.length) rows = real
    }
    setError('')
    setRequests(rows)
  }, [projectId])
  useEffect(() => { load() }, [load])
  useRealtimeRefresh(['purchase_requests'], load, { name: 'talepler-', filter: projectId ? { column: 'project_id', value: projectId } : undefined })

  // Bildirimden ya da adresten gelen talep doğrudan detayıyla açılır.
  const consumed = useRef(null)
  useEffect(() => {
    if (!openRequestId) { consumed.current = null; return }
    if (consumed.current === openRequestId) return
    consumed.current = openRequestId
    setSelectedId(openRequestId)
    onOpenedRequest?.()
  }, [openRequestId, onOpenedRequest])

  const projects = useMemo(() => {
    const map = new Map()
    ;(requests || []).forEach(r => map.set(r.project_id, { id: r.project_id, name: r.project_name || r.project_id }))
    return hideTestProjects([...map.values()]).sort((a, b) => a.name.localeCompare(b.name, 'tr'))
  }, [requests])

  const mine = r => isMyTurn(r, role, user?.id, buyerExists)
  const q = search.trim().toLocaleLowerCase('tr-TR')
  const scoped = (requests || []).filter(r => (!project || r.project_id === project) && (!q || `${requestNo(r)} ${r.title || ''} ${(r.items || []).map(i => i.name).join(' ')}`.toLocaleLowerCase('tr-TR').includes(q)))
  const buckets = {
    bende: scoped.filter(mine),
    devam: scoped.filter(isOpenRequest),
    biten: scoped.filter(r => !isOpenRequest(r)),
  }
  const active = bucket || (buckets.bende.length ? 'bende' : 'devam')
  const rows = buckets[active]
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const safePage = Math.min(page, pages - 1)
  const pick = key => { setBucket(key); setPage(0) }

  return (
    <div>
      <div className="sd-bar">
        <div className="sd-seg" role="group" aria-label="Talep süzgeci">
          {[['bende', 'Sıra bende'], ['devam', 'Devam eden'], ['biten', 'Biten']].map(([key, label]) => (
            <button key={key} type="button" aria-pressed={active === key} onClick={() => pick(key)}>{label}<b>{buckets[key].length}</b></button>
          ))}
        </div>
        <div className="sd-right">
          {!projectId && projects.length > 1 && (
            <select className="sd-input auto" aria-label="Proje" value={project} onChange={e => { setProject(e.target.value); setPage(0) }}>
              <option value="">Tüm projeler</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          <input className="sd-input auto" type="search" placeholder="Talep veya malzeme ara" aria-label="Talep veya malzeme ara" value={search} onChange={e => { setSearch(e.target.value); setPage(0) }} />
          {canCreateRequest(role) && <button type="button" className="sd-btn primary" onClick={() => setShowNew(true)}>+ Yeni Satın Alma Talebi</button>}
        </div>
      </div>
      {error && <div role="alert" className="sd-error">{error}</div>}

      <div className="sd-box">
        {requests === null && <div className="sd-empty">Yükleniyor…</div>}
        {requests !== null && rows.length === 0 && (
          <div className="sd-empty">{q || project ? 'Aramaya uyan talep yok.' : active === 'bende' ? 'Sizi bekleyen talep yok.' : active === 'devam' ? 'Devam eden talep yok.' : 'Biten talep yok.'}</div>
        )}
        {rows.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE).map(r => {
          const s = requestStage(r)
          const my = mine(r)
          const urgent = URGENT[r.urgency]
          return (
            <button key={r.id} type="button" className={`sd-item${my ? ' mine' : ''}`} onClick={() => setSelectedId(r.id)}>
              <div style={{ minWidth: 0 }}>
                <div className="t">{r.title || r.material_name || 'Satın alma talebi'} {urgent && isOpenRequest(r) && <span className={`sd-tag ${urgent[0]}`}>{urgent[1]}</span>}</div>
                <div className="s">{[requestNo(r), !projectId && r.project_name, r.is_multi_item && `${(r.items || []).length} kalem`, r.requester_name, fmtDate(r.created_at)].filter(Boolean).join(' · ')}</div>
              </div>
              <div className={`sd-who${my ? ' mine' : ''}${s.step === 'tamam' ? ' done' : ''}`}>
                <b>{my ? 'Sıra sizde' : s.who || s.text}</b>
                {s.who && <span>{s.text}</span>}
              </div>
              <span className="go" aria-hidden="true">›</span>
            </button>
          )
        })}
      </div>
      <Pager page={safePage} totalPages={pages} onChange={setPage} />

      {selectedId && <TalepDetayModal talepId={selectedId} request={(requests || []).find(r => r.id === selectedId)} onClose={() => { setSelectedId(null); load() }} />}
      {showNew && <SahaTalepModal defaultProjectId={projectId} onClose={() => setShowNew(false)} onSaved={() => { setShowNew(false); setBucket('devam'); load() }} />}
    </div>
  )
}
