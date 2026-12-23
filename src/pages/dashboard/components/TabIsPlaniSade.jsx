import { useMemo, useState } from 'react'
import { splitTaskName } from '../../../utils/taskName'
import { buildGroupTree, collectNodeTasks } from './TabIsPlan'
import { InlineMilestoneStatus, ProgressEntryModal } from './IsPlaniIlerleme'
import { computeSapma, diffDays, formatDate, isTaskLate, toKey } from '../../../lib/isPlan'

// Sade İş Planı (18.12.2026): Genel (Gantt) ile Detaylı tablonun yerine varsayılan tek görünüm.
// Her görev tek satır: ad, tarih, takvimde nerede olduğu (ince çubuk), ilerleme ve durum.
// Ayrıntılı sütunlar ve büyük Gantt "Diğer görünümler" seçicisinde duruyor.

const STATUS = {
  tamamlandi: { label: 'Bitti', tone: 'success' },
  devam_ediyor: { label: 'Devam ediyor', tone: 'primary' },
  bekliyor: { label: 'Başlamadı', tone: 'muted' },
  beklemede: { label: 'Başlamadı', tone: 'muted' },
  askida: { label: 'Askıda', tone: 'warning' },
  iptal: { label: 'İptal', tone: 'muted' },
}

const FILTERS = [
  { key: 'all', label: 'Tümü' },
  { key: 'geciken', label: 'Geciken' },
  { key: 'devam', label: 'Devam eden' },
  { key: 'bitti', label: 'Biten' },
]

function matchesFilter(task, filter, asOf) {
  if (filter === 'geciken') return isTaskLate(task, asOf)
  if (filter === 'devam') return task.status === 'devam_ediyor'
  if (filter === 'bitti') return task.status === 'tamamlandi'
  return true
}

function shortRange(start, end) {
  const a = toKey(start) ? formatDate(start, { shortYear: true }) : null
  const b = toKey(end) ? formatDate(end, { shortYear: true }) : null
  if (!a && !b) return 'Tarih yok'
  return `${a || '?'} – ${b || '?'}`
}

// Görevin proje takvimindeki yeri: tüm görevlerin kapsadığı aralıkta yüzde olarak sol/genişlik.
function useTimeline(tasks, project, asOf) {
  return useMemo(() => {
    const keys = tasks.flatMap(t => [toKey(t.planned_start), toKey(t.planned_end)])
      .concat([toKey(project?.start_date), toKey(project?.target_date)])
      .filter(Boolean)
      .sort()
    if (!keys.length) return null
    const min = keys[0]
    const max = keys[keys.length - 1]
    const total = Math.max(1, diffDays(max, min) + 1)
    const pos = key => Math.min(100, Math.max(0, (diffDays(key, min) / total) * 100))
    return {
      min, max,
      bar(task) {
        const s = toKey(task.planned_start)
        const e = toKey(task.planned_end)
        if (!s || !e) return null
        return { left: pos(s), width: Math.max(1.5, ((diffDays(e, s) + 1) / total) * 100) }
      },
      today: asOf >= min && asOf <= max ? pos(asOf) : null,
    }
  }, [tasks, project, asOf])
}

function TimelineBar({ task, timeline, late }) {
  if (!timeline) return null
  const bar = timeline.bar(task)
  const pct = Math.min(100, Math.max(0, Number(task.progress_pct || 0)))
  return (
    <div className="isp-track" aria-hidden="true">
      {timeline.today !== null && <span className="isp-today" style={{ left: `${timeline.today}%` }} />}
      {bar && (
        <span className={`isp-bar${late ? ' is-late' : ''}`} style={{ left: `${bar.left}%`, width: `${bar.width}%` }}>
          <span className="isp-bar-fill" style={{ width: `${pct}%` }} />
        </span>
      )}
    </div>
  )
}

export default function TabIsPlaniSade({ tasks, project, asOf, canAddProgress = false, onProgressSaved }) {
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState(new Set())
  const [progressTask, setProgressTask] = useState(null)
  const timeline = useTimeline(tasks, project, asOf)

  const counts = useMemo(() => Object.fromEntries(FILTERS.map(f => [f.key, tasks.filter(t => matchesFilter(t, f.key, asOf)).length])), [tasks, asOf])
  const overall = tasks.length ? Math.round(tasks.reduce((s, t) => s + Number(t.progress_pct || 0), 0) / tasks.length) : 0

  const tree = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('tr-TR')
    const visible = tasks.filter(t => matchesFilter(t, filter, asOf)
      && (!term || `${t.task_code || ''} ${t.task_name || ''}`.toLocaleLowerCase('tr-TR').includes(term)))
    return buildGroupTree(visible)
  }, [tasks, filter, search, asOf])

  function toggle(key) {
    setCollapsed(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key); else next.add(key)
      return next
    })
  }

  function renderTask(task, depth) {
    const late = isTaskLate(task, asOf)
    const sapma = late ? computeSapma(task, asOf) : null
    const pct = Math.round(Number(task.progress_pct || 0))
    const st = STATUS[task.status] || { label: task.status || '—', tone: 'muted' }
    return (
      <div key={task.id} className="isp-row" role="row" style={{ '--girinti': `${14 + depth * 16}px` }}>
        <div className="isp-name" role="cell" style={{ paddingLeft: 14 + depth * 16 }}>
          <span className="isp-code">{task.task_code}</span>
          <span className="isp-title" title={task.task_name}>{splitTaskName(task.task_name).base || task.task_name}</span>
        </div>
        <div className="isp-date" role="cell">{shortRange(task.planned_start, task.planned_end)}</div>
        <div className="isp-time" role="cell"><TimelineBar task={task} timeline={timeline} late={late} /></div>
        <div className="isp-progress" role="cell">
          <span className="isp-pbar"><span style={{ width: `${Math.min(100, pct)}%` }} /></span>
          <b>%{pct}</b>
        </div>
        <div className="isp-status" role="cell">
          <span className={`isp-dot tone-${late ? 'danger' : st.tone}`} />
          {late ? <span className="isp-late">{sapma > 0 ? `${sapma} gün gecikti` : 'Gecikmede'}</span> : st.label}
        </div>
        {canAddProgress && (
          <div className="isp-action" role="cell">
            {task.status === 'tamamlandi' || task.status === 'iptal' ? null : Number(task.target_qty || 0) > 0
              ? <button type="button" className="isp-btn" onClick={() => setProgressTask(task)}>İlerleme gir</button>
              : <InlineMilestoneStatus task={task} onSaved={onProgressSaved} />}
          </div>
        )}
      </div>
    )
  }

  function renderNode(node) {
    const open = !collapsed.has(node.key)
    const all = collectNodeTasks(node)
    const avg = all.length ? Math.round(all.reduce((s, t) => s + Number(t.progress_pct || 0), 0) / all.length) : 0
    return [
      <button key={`g-${node.key}`} type="button" className={`isp-group depth-${Math.min(node.depth, 2)}`} aria-expanded={open}
        onClick={() => toggle(node.key)} style={{ paddingLeft: 12 + node.depth * 16 }}>
        <span className="isp-caret">{open ? '▾' : '▸'}</span>
        <span>{node.label}</span>{' '}
        <small>{all.length} iş · %{avg}</small>
      </button>,
      ...(open ? [...node.tasks.map(t => renderTask(t, node.depth + 1)), ...node.childList.flatMap(renderNode)] : []),
    ]
  }

  // Başlıktaki aralık Gantt Şeması'yla aynı: ilk görevin başlangıcı, son görevin bitişi.
  const starts = tasks.map(t => toKey(t.planned_start)).filter(Boolean).sort()
  const ends = tasks.map(t => toKey(t.planned_end)).filter(Boolean).sort()
  const taskRange = starts.length && ends.length ? [starts[0], ends[ends.length - 1]] : null

  return (
    <div className="card isp-card">
      <div className="isp-head">
        <div>
          <h3>İş Planı</h3>
          <p>
            {tasks.length} iş · genel ilerleme <b>%{overall}</b>
            {taskRange && ` · ${formatDate(taskRange[0])} – ${formatDate(taskRange[1])}`}
          </p>
        </div>
        <input className="isp-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="İş ara…" aria-label="İş ara" />
      </div>
      <div className="isp-filters" role="group" aria-label="Süzgeç">
        {FILTERS.map(f => (
          <button key={f.key} type="button" aria-pressed={filter === f.key} className={`isp-chip${filter === f.key ? ' is-on' : ''}${f.key === 'geciken' && counts.geciken ? ' is-alert' : ''}`} onClick={() => setFilter(f.key)}>
            {f.label} <span>{counts[f.key]}</span>
          </button>
        ))}
      </div>

      <div className="isp-table" role="table" aria-label="İş planı">
        <div className={`isp-row isp-header${canAddProgress ? '' : ' no-action'}`} role="row">
          <div role="columnheader">İş</div>
          <div role="columnheader">Tarih</div>
          <div role="columnheader">Takvim {timeline?.today !== null && timeline ? <em>· kırmızı çizgi bugün</em> : null}</div>
          <div role="columnheader">İlerleme</div>
          <div role="columnheader">Durum</div>
          {canAddProgress && <div role="columnheader" />}
        </div>
        {tree.length === 0
          ? <p className="isp-empty">{tasks.length ? 'Bu süzgece uyan iş yok.' : 'Henüz iş kalemi eklenmemiş.'}</p>
          : <div className={canAddProgress ? '' : 'no-action'}>{tree.flatMap(renderNode)}</div>}
      </div>

      {progressTask && (
        <ProgressEntryModal
          task={progressTask}
          onClose={() => setProgressTask(null)}
          onSaved={() => { setProgressTask(null); onProgressSaved?.() }}
        />
      )}
    </div>
  )
}
