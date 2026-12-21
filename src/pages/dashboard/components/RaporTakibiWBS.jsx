import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { withSignedStorageUrls } from '../../../utils/storageUrls'
import { buildGroupTree } from './TabIsPlan'

// Günlük rapor takibi — WBS'e göre: hangi gün rapor geldi/gelmedi, seçilen günde
// her iş kaleminde ne kadar ilerleme girildi, kümülatif durum ve o günün fotoğrafları.
// Yalnızca okur; mevcut tablolardan (daily_reports, progress_daily, project_tasks,
// daily_report_photos) beslenir, DB değişikliği yok.

const DAY_COUNT = 14
const fmtNum = n => Number(n || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 })
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const dayLabel = s => {
  const d = new Date(`${s}T12:00:00`)
  return d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', weekday: 'short' })
}

function lastDays(endIso, count) {
  const end = new Date(`${endIso}T12:00:00`)
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(end)
    d.setDate(end.getDate() - (count - 1 - i))
    return iso(d)
  })
}

async function fetchAllProgress(projectId) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('progress_daily')
      .select('task_id, qty_added, daily_reports!inner(report_date, project_id)')
      .eq('daily_reports.project_id', projectId)
      .range(from, from + 999)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < 1000) break
  }
  return rows
}

export default function RaporTakibiWBS({ projectId, onOpenReport }) {
  const today = iso(new Date())
  const [endDay, setEndDay] = useState(today)
  const [selected, setSelected] = useState(today)
  const [state, setState] = useState({ loading: true, error: null, tasks: [], reports: [], progress: [], photos: [] })
  const [open, setOpen] = useState({})
  const [photoUrls, setPhotoUrls] = useState([])
  const [onlyWorked, setOnlyWorked] = useState(true)

  const days = useMemo(() => lastDays(endDay, DAY_COUNT), [endDay])

  useEffect(() => {
    if (!projectId) return
    let alive = true
    setState(s => ({ ...s, loading: true, error: null }))
    ;(async () => {
      try {
        const [tasksRes, reportsRes, photosRes, progress] = await Promise.all([
          supabase.from('project_tasks')
            .select('id, task_code, task_name, group_label, category, planned_start, planned_end, target_qty, unit')
            .eq('project_id', projectId),
          supabase.from('daily_reports').select('id, report_date').eq('project_id', projectId)
            .order('report_date', { ascending: false }).limit(1000),
          supabase.from('daily_report_photos').select('report_date, storage_path, caption')
            .eq('project_id', projectId).gte('report_date', days[0]).lte('report_date', days[days.length - 1]),
          fetchAllProgress(projectId),
        ])
        const err = tasksRes.error || reportsRes.error || photosRes.error
        if (err) throw err
        if (!alive) return
        setState({ loading: false, error: null, tasks: tasksRes.data || [], reports: reportsRes.data || [], progress, photos: photosRes.data || [] })
      } catch (e) {
        if (alive) setState(s => ({ ...s, loading: false, error: e.message || 'Veri yüklenemedi' }))
      }
    })()
    return () => { alive = false }
  }, [projectId, days])

  const reportByDate = useMemo(() => {
    const m = new Map()
    state.reports.forEach(r => m.set(r.report_date, r))
    return m
  }, [state.reports])

  const photoCountByDate = useMemo(() => {
    const m = new Map()
    state.photos.forEach(p => m.set(p.report_date, (m.get(p.report_date) || 0) + 1))
    return m
  }, [state.photos])

  // Seçilen güne kadar kümülatif ve o günün miktarı, görev bazında
  const perTask = useMemo(() => {
    const m = new Map()
    state.progress.forEach(row => {
      const date = row.daily_reports?.report_date
      if (!date || date > selected) return
      const cur = m.get(row.task_id) || { day: 0, cum: 0 }
      cur.cum += Number(row.qty_added || 0)
      if (date === selected) cur.day += Number(row.qty_added || 0)
      m.set(row.task_id, cur)
    })
    return m
  }, [state.progress, selected])

  const tree = useMemo(() => buildGroupTree(state.tasks), [state.tasks])

  useEffect(() => {
    const dayPhotos = state.photos.filter(p => p.report_date === selected)
    let alive = true
    withSignedStorageUrls('saha-fotolari', dayPhotos).then(rows => { if (alive) setPhotoUrls(rows || []) }).catch(() => alive && setPhotoUrls([]))
    return () => { alive = false }
  }, [state.photos, selected])

  const receivedCount = days.filter(d => reportByDate.has(d)).length
  const selectedReport = reportByDate.get(selected)

  function nodeStats(node) {
    let dayQty = 0, workedTasks = 0
    const walk = n => {
      n.tasks.forEach(t => { const p = perTask.get(t.id); if (p?.day > 0) { dayQty += p.day; workedTasks += 1 } })
      n.childList.forEach(walk)
    }
    walk(node)
    return { workedTasks }
  }

  function renderTask(t, depth) {
    const p = perTask.get(t.id) || { day: 0, cum: 0 }
    if (onlyWorked && !(p.day > 0)) return null
    const target = Number(t.target_qty || 0)
    const pct = target > 0 ? Math.round((p.cum / target) * 100) : null
    return (
      <div key={t.id} className="rtk-row" style={{ paddingLeft: 12 + depth * 18, opacity: p.day > 0 ? 1 : 0.7 }}>
        <div className="rtk-name"><span className="rtk-code">{t.task_code}</span> {t.task_name}</div>
        <div className="rtk-num">{target > 0 ? `${fmtNum(target)} ${t.unit || ''}` : '—'}</div>
        <div className="rtk-num" style={{ fontWeight: p.day > 0 ? 700 : 400, color: p.day > 0 ? 'var(--color-success, #15803d)' : undefined }}>
          {p.day > 0 ? `+${fmtNum(p.day)} ${t.unit || ''}` : '—'}
        </div>
        <div className="rtk-num">{target > 0 ? `${fmtNum(p.cum)} ${t.unit || ''}` : '—'}</div>
        <div className="rtk-pct">
          {pct == null ? '—' : (
            <>
              <div className="rtk-bar"><div style={{ width: `${Math.min(100, pct)}%` }} /></div>
              <span>%{pct}</span>
            </>
          )}
        </div>
      </div>
    )
  }

  function renderNode(node) {
    const isOpen = open[node.key] ?? (onlyWorked || node.depth === 0)
    const { workedTasks } = nodeStats(node)
    if (onlyWorked && workedTasks === 0) return null
    return (
      <div key={node.key}>
        <button type="button" className="rtk-group" style={{ paddingLeft: 12 + node.depth * 18 }}
          onClick={() => setOpen(o => ({ ...o, [node.key]: !isOpen }))}>
          <span>{isOpen ? '▾' : '▸'} {node.label}</span>
          {workedTasks > 0 && <span className="rtk-badge">{workedTasks} kalemde ilerleme</span>}
        </button>
        {isOpen && node.tasks.map(t => renderTask(t, node.depth + 1))}
        {isOpen && node.childList.map(renderNode)}
      </div>
    )
  }

  return (
    <div className="rtk">
      <style>{`
        .rtk-days{display:flex;flex-wrap:wrap;gap:6px;padding:4px 0 10px}
        .rtk-day{flex:0 0 auto;width:46px;display:flex;flex-direction:column;align-items:center;border:1px solid var(--color-border,#e5e7eb);border-radius:10px;padding:6px 4px;background:#fff;cursor:pointer;text-align:left;font:inherit}
        .rtk-day.sel{border-color:#1d4ed8;box-shadow:0 0 0 2px rgba(29,78,216,.15)}
        .rtk-day small{display:block;color:#6b7280}
        .rtk-ok{color:#15803d;font-weight:700}.rtk-miss{color:#b91c1c;font-weight:700}
        .rtk-head,.rtk-row{display:grid;grid-template-columns:minmax(220px,1fr) 110px 90px 100px 130px;gap:8px;align-items:center;padding:6px 12px;font-size:13px}
        .rtk-head{font-weight:700;color:#475569;border-bottom:2px solid #e5e7eb;background:#f8fafc}
        .rtk-row{border-bottom:1px solid #f1f5f9}
        .rtk-code{color:#64748b;margin-right:4px}
        .rtk-num{text-align:right}
        .rtk-group{display:flex;justify-content:space-between;width:100%;border:0;background:#eef2f7;padding:8px 12px;font:inherit;font-weight:700;cursor:pointer;text-align:left}
        .rtk-badge{font-weight:600;font-size:12px;color:#15803d}
        .rtk-bar{height:6px;background:#e5e7eb;border-radius:4px;flex:1}.rtk-bar div{height:100%;background:#1d4ed8;border-radius:4px}
        .rtk-pct{display:flex;align-items:center;gap:6px;justify-content:flex-end}
        .rtk-photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px;margin-top:8px}
        .rtk-photos img{width:100%;height:110px;object-fit:cover;border-radius:8px}
        .rtk-scroll{overflow-x:auto}.rtk-inner{min-width:640px}
      `}</style>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <strong>Son {DAY_COUNT} günde {receivedCount} rapor geldi</strong>
          <span style={{ color: '#6b7280', marginLeft: 8 }}>{DAY_COUNT - receivedCount} gün rapor yok</span>
        </div>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
          Tarihe git
          <input type="date" value={selected} max={today} onChange={e => { const v = e.target.value; if (v) { setSelected(v); setEndDay(v > endDay || v < days[0] ? (v > today ? today : v) : endDay) } }} />
        </label>
      </div>

      <div className="rtk-days">
        {days.map(d => {
          const has = reportByDate.has(d)
          const pc = photoCountByDate.get(d) || 0
          return (
            <button key={d} type="button" className={`rtk-day${d === selected ? ' sel' : ''}`} onClick={() => setSelected(d)} title={`${dayLabel(d)} — ${has ? `rapor geldi, ${pc} fotoğraf` : 'rapor yok'}`}>
              <span style={{ fontSize: 11, color: '#6b7280' }}>{new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', { weekday: 'short' })}</span>
              <strong>{d.slice(8)}</strong>
              <span className={has ? 'rtk-ok' : 'rtk-miss'} style={{ fontSize: 14 }}>{has ? '●' : '○'}</span>
            </button>
          )
        })}
      </div>

      {state.error && <div style={{ color: '#b91c1c', margin: '8px 0' }}>Veri yüklenemedi: {state.error}</div>}
      {state.loading && <div style={{ color: '#6b7280', margin: '8px 0' }}>Yükleniyor…</div>}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '6px 0' }}>
        <strong>{dayLabel(selected)} — {selectedReport ? 'rapor geldi' : 'bu gün için rapor girilmemiş'}</strong>
        {selectedReport && onOpenReport && (
          <button type="button" className="btn-secondary" onClick={() => onOpenReport(selectedReport.id)}>Raporu aç</button>
        )}
      </div>

      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, margin: '4px 0' }}>
        <input type="checkbox" checked={onlyWorked} onChange={e => setOnlyWorked(e.target.checked)} /> Yalnızca bu gün ilerleme girilen kalemleri göster
      </label>
      <div className="rtk-scroll">
        <div className="rtk-inner">
          <div className="rtk-head">
            <div>İş kalemi (WBS)</div><div style={{ textAlign: 'right' }}>Plan</div>
            <div style={{ textAlign: 'right' }}>Bugün</div><div style={{ textAlign: 'right' }}>Kümülatif</div>
            <div style={{ textAlign: 'right' }}>Tamamlanma</div>
          </div>
          {tree.length === 0 && !state.loading && <div style={{ padding: 16, color: '#6b7280' }}>Bu projede iş kalemi yok.</div>}
          {tree.map(renderNode)}
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <strong>Saha fotoğrafları ({photoUrls.length})</strong>
        {photoUrls.length === 0
          ? <div style={{ color: '#6b7280', marginTop: 4 }}>Bu gün için fotoğraf yok.</div>
          : <div className="rtk-photos">{photoUrls.map((p, i) => (
              <a key={p.storage_path || i} href={p.signed_url} target="_blank" rel="noreferrer" title={p.caption || ''}>
                <img src={p.signed_url} alt={p.caption || 'Saha fotoğrafı'} loading="lazy" />
              </a>
            ))}</div>}
      </div>
    </div>
  )
}
