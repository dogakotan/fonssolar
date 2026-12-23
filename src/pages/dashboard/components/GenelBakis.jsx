import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import { useRealtimeRefresh } from '../../../hooks/useRealtimeRefresh'
import { ROLE, canManageTickets, seesAllProjects } from '../../../config/roles'
import { useScope } from '../../../context/ScopeContext'
import { hideTestProjects, isTestProject, showTestProjects, setShowTestProjects } from '../../../utils/testProjects'
import { requestNo } from '../../../utils/purchaseRequestNo'
import { requestStage, isMyTurn, isOpenRequest } from '../../../lib/satinAlma/stage'
import { isWorkday } from '../../../lib/isPlan/workdays'
import { isMyTicket, isOpenTicket, openDays, ticketNo, ticketTitle } from '../../../utils/ticketStatus'
import SahaTalepModal from '../../../components/satin-alma/SahaTalepModal'
import TalepDetayModal from '../../../components/satin-alma/TalepDetayModal'
import YeniTicketModal from '../../../components/tickets/YeniTicketModal'
import TicketDetayModal from '../../../components/tickets/TicketDetayModal'

const TODO_LIMIT = 8
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const day = s => new Date(`${s}T12:00:00`)
const ACTION = { karar: 'Karar ver', siparis: 'Sipariş gir', teslim: 'Teslim al' }
const URGENCY = { 'çok_acil': 2, acil: 1 }
const SEVERITY = { kritik: 2, yüksek: 1 }

// Bugünden önceki son iş günü: rapor bundan eskiyse gecikmiş sayılır.
function lastWorkday() {
  const d = new Date()
  do { d.setDate(d.getDate() - 1) } while (!isWorkday(iso(d)))
  return iso(d)
}
function reportText(p) {
  if (p.reported_today) return ['Bugün geldi', '']
  if (!p.last_report_date) return ['Hiç gelmedi', '']
  const text = day(p.last_report_date).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })
  return [text, p.last_report_date < lastWorkday() ? 'oz-bad' : '']
}

// Genel Bakış: üstte "sizi bekleyen işler" (tek liste, satırdan doğrudan yapılır), altta projelerin durumu.
// Şantiye şefinde üstte üç büyük düğme: rapor, malzeme, sorun.
export default function GenelBakis({ onNavigate, onOpenProject, onNewReport }) {
  const { user, profile, role, projectId, buyerExists } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState(null) // { type: 'talep' | 'sorun' | 'yeni-talep' | 'yeni-sorun', id }
  const [showAll, setShowAll] = useState(false)
  const isField = role === ROLE.SEF
  const { refetchProjects } = useScope()
  const wide = seesAllProjects(role)

  const load = useCallback(async () => {
    const [home, reqs, tks] = await Promise.all([
      supabase.rpc('get_home_overview'),
      supabase.rpc('get_purchase_requests_list', { p_project_id: null, p_filter_date: null, p_only_pending: false }),
      supabase.rpc('get_tickets_list', { p_project_id: null }),
    ])
    if (home.error && reqs.error && tks.error) { setError('Veriler yüklenemedi. Sayfayı yenileyip tekrar deneyin.'); return }
    setError(home.error || reqs.error || tks.error ? 'Bazı bilgiler yüklenemedi, liste eksik olabilir.' : '')
    const all = Array.isArray(home.data) ? home.data : []
    const projects = hideTestProjects(all)
    const ids = new Set(projects.map(p => p.id))
    const inScope = x => !x.project_id || !ids.size || ids.has(x.project_id)
    setData({
      projects,
      canToggleTest: all.some(isTestProject) && !all.every(isTestProject),
      requests: (reqs.data?.requests || []).filter(inScope),
      tickets: (Array.isArray(tks.data) ? tks.data : []).filter(inScope),
    })
  }, [])
  useEffect(() => { load() }, [load])
  useRealtimeRefresh(['purchase_requests', 'tickets', 'daily_reports'], load, { name: 'genel-' })
  const close = () => { setDialog(null); load() }

  if (!data) return error ? <div role="alert" className="sd-error">{error}</div> : <div className="sd-empty">Yükleniyor…</div>

  const myRequests = data.requests.filter(r => isMyTurn(r, role, user?.id, buyerExists)).map(r => {
    const s = requestStage(r)
    const urgent = URGENCY[r.urgency] || 0
    return {
      id: `r${r.id}`, kind: 'Satın alma', rank: urgent, at: r.created_at, title: r.title || 'Satın alma talebi',
      sub: [urgent ? (urgent === 2 ? 'Çok acil' : 'Acil') : '', requestNo(r), wide && r.project_name, s.text].filter(Boolean).join(' · '), late: urgent === 2,
      action: s.owner ? 'Yanıtla' : s.step === 'teklif' ? (r.offers_submitted_at ? 'Teklif seç' : 'Teklif gir') : ACTION[s.step] || 'Aç', open: { type: 'talep', id: r.id },
    }
  })
  const myTickets = data.tickets.filter(t => isMyTicket(t, user?.id, canManageTickets(role))).map(t => ({
    id: `t${t.id}`, kind: 'Sorun', rank: SEVERITY[t.severity] || 0, at: t.created_at, title: ticketTitle(t), late: t.severity === 'kritik',
    sub: [t.severity === 'kritik' ? 'Kritik' : '', ticketNo(t), wide && t.project_name, `${openDays(t)} gündür açık`].filter(Boolean).join(' · '),
    action: t.assigned_to ? 'Aç' : 'Sorumlu ata', open: { type: 'sorun', id: t.id },
  }))
  const own = data.projects.find(p => p.id === projectId) || data.projects[0]
  const reportDue = isField && own && !own.reported_today && isWorkday(iso(new Date()))
  const todo = [...myRequests, ...myTickets].sort((a, b) => b.rank - a.rank || new Date(a.at) - new Date(b.at))
  const shown = showAll ? todo : todo.slice(0, TODO_LIMIT)
  const count = todo.length + (reportDue ? 1 : 0)
  // Kendi açtığı ama sırası başkasında olanlar: "talebim nerede kaldı" sorusunun cevabı.
  const waiting = wide ? [] : [
    ...data.requests.filter(r => r.requested_by === user?.id && isOpenRequest(r) && !isMyTurn(r, role, user?.id, buyerExists)).map(r => { const s = requestStage(r); return { id: `r${r.id}`, title: r.title, who: s.who, sub: s.text, open: { type: 'talep', id: r.id } } }),
    ...data.tickets.filter(t => t.created_by === user?.id && isOpenTicket(t) && t.assigned_to !== user?.id).map(t => ({ id: `t${t.id}`, title: ticketTitle(t), who: t.assignee_name || 'Proje müdürü', sub: t.status === 'işlemde' ? 'İşlemde' : 'Yeni', open: { type: 'sorun', id: t.id } })),
  ]
  const firstName = (profile?.full_name || '').includes('@') ? '' : (profile?.full_name || '').split(' ')[0]

  return (
    <div className="sd-stack">
      <div>
        <h1 className="sd-hello">Merhaba{firstName ? ` ${firstName}` : ''}</h1>
        <span className="sd-muted">{new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}{isField && own ? ` · ${own.name}` : ''}</span>
      </div>
      {error && <div role="alert" className="sd-error" style={{ margin: 0 }}>{error}</div>}

      {isField && (
        <div className="sd-quick" style={{ margin: 0 }}>
          <button type="button" className={own?.reported_today ? 'second' : ''} onClick={onNewReport}>Günlük rapor<span>{own?.reported_today ? 'Bugün gönderildi, düzenleyebilirsiniz' : 'Bugünün raporunu gir'}</span></button>
          <button type="button" className="second" onClick={() => setDialog({ type: 'yeni-talep' })}>Malzeme iste<span>Satın alma talebi aç</span></button>
          <button type="button" className="second" onClick={() => setDialog({ type: 'yeni-sorun' })}>Sorun bildir<span>Fotoğrafla birlikte gönder</span></button>
        </div>
      )}

      <section className="sd-box">
        <h3>Sizi bekleyen işler <span className="sd-muted" style={{ fontWeight: 400 }}>{count}</span></h3>
        {count === 0 && <div className="sd-empty">Bekleyen işiniz yok.</div>}
        {reportDue && (
          <div className="sd-todo"><span className="k">Günlük rapor</span><div><div className="t">Bugünün raporu girilmedi</div><div className="s">{own.name}</div></div><button type="button" className="sd-btn primary" onClick={onNewReport}>Rapor gir</button></div>
        )}
        {shown.map(x => (
          <div key={x.id} className="sd-todo">
            <span className="k">{x.kind}</span>
            <div style={{ minWidth: 0 }}><div className="t">{x.title}</div><div className={`s${x.late ? ' late' : ''}`}>{x.sub}</div></div>
            <button type="button" className="sd-btn" onClick={() => setDialog(x.open)}>{x.action}</button>
          </div>
        ))}
        {todo.length > TODO_LIMIT && <div className="sd-foot"><button type="button" className="sd-link" onClick={() => setShowAll(v => !v)}>{showAll ? 'Kısalt' : `${todo.length - TODO_LIMIT} iş daha göster`}</button></div>}
      </section>

      {!wide && waiting.length > 0 && (
        <section className="sd-box">
          <h3>Başkasında bekleyenler <span className="sd-muted" style={{ fontWeight: 400 }}>{waiting.length}</span></h3>
          {waiting.slice(0, 10).map(x => (
            <button key={x.id} type="button" className="sd-item" onClick={() => setDialog(x.open)}>
              <div style={{ minWidth: 0 }}><div className="t">{x.title}</div></div>
              <div className="sd-who"><b>{x.who}</b><span>{x.sub}</span></div><span className="go" aria-hidden="true">›</span>
            </button>
          ))}
        </section>
      )}

      {(wide || data.projects.length > 1) && (
        <section className="sd-box">
          <h3>Projeler</h3>
          {data.projects.length === 0 ? <div className="sd-empty">Erişebildiğiniz proje yok.</div> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="sd-proj">
                <thead><tr><th>Proje</th><th>İlerleme</th><th>Son rapor</th><th className="num">Geciken iş</th><th className="num">Açık sorun</th><th className="num">Süren talep</th></tr></thead>
                <tbody>
                  {data.projects.map(p => {
                    const [text, cls] = reportText(p)
                    const pct = Math.round(Number(p.progress || 0))
                    const go = tab => e => { e.stopPropagation(); onOpenProject(p.id, tab) }
                    const cell = (n, tab, bad) => (n > 0 ? <button type="button" className={`sd-link${bad ? ' oz-bad' : ''}`} onClick={go(tab)}>{n}</button> : <span className="sd-muted">0</span>)
                    return (
                      <tr key={p.id} data-click onClick={() => onOpenProject(p.id, 'genel')}>
                        <td><button type="button" className="sd-link" style={{ color: '#0F172A' }} onClick={go('genel')}>{p.name}</button></td>
                        <td><span className="sd-prog" style={{ '--v': `${Math.min(100, pct)}%` }}><i />%{pct}</span></td>
                        <td><button type="button" className={`sd-link ${cls}`} style={{ fontWeight: 400, color: cls ? undefined : '#0F172A' }} onClick={go('raporlar')}>{text}</button></td>
                        <td className="num">{cell(Number(p.late_tasks || 0), 'gantt', true)}</td>
                        <td className="num">{cell(data.tickets.filter(t => t.project_id === p.id && isOpenTicket(t)).length, 'tickets')}</td>
                        <td className="num">{cell(data.requests.filter(r => r.project_id === p.id && isOpenRequest(r)).length, 'satin-alma')}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {data.canToggleTest && (
            <div className="sd-foot">
              <button type="button" className="sd-link" onClick={() => { setShowTestProjects(!showTestProjects()); refetchProjects(); load() }}>{showTestProjects() ? 'Test projelerini gizle' : 'Test projelerini göster'}</button>
            </div>
          )}
        </section>
      )}

      {isField && <button type="button" className="sd-link" style={{ justifySelf: 'start' }} onClick={() => onNavigate('is-plani')}>İş planını aç</button>}

      {dialog?.type === 'talep' && <TalepDetayModal talepId={dialog.id} request={data.requests.find(r => r.id === dialog.id)} onClose={close} />}
      {dialog?.type === 'sorun' && <TicketDetayModal ticketId={dialog.id} onClose={close} />}
      {dialog?.type === 'yeni-talep' && <SahaTalepModal defaultProjectId={projectId} onClose={() => setDialog(null)} onSaved={close} />}
      {dialog?.type === 'yeni-sorun' && <YeniTicketModal defaultProjectId={projectId} onClose={() => setDialog(null)} onSaved={close} />}
    </div>
  )
}
