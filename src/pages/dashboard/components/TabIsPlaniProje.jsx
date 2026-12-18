import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { splitTaskName } from '../../../utils/taskName'
import { buildGroupTree, collectNodeTasks } from './TabIsPlan'
import { formatDate, isTaskLate, toKey } from '../../../lib/isPlan'
import {
  ZOOM_LEVELS, barGeometry, chartRange, durationText, flattenTree, headerTier,
  isMilestone, predecessorText, taskIdMap,
} from '../../../lib/isPlan/msProject'

// MS Project düzeninde zaman çizelgesi (18.12.2026): solda görev tablosu (Kimlik, Görev Adı,
// Süre, Başlangıç, Bitiş, Öncüller, % Tamamlanan, Kaynak), sağda aynı satırlarda Gantt.
// Özet görevler siyah köşeli çubuk, kilometre taşı elmas, ilerleme çubuk içinde koyu dolgu,
// öncül okları task_dependencies'ten, kırmızı çizgi bugün. Tablo ve çizelge tek kaydırma
// alanında olduğu için satırlar hep hizalı; aradaki ayırıcı sürüklenebilir. Salt okunur.

const ROW_H = 28
const HEADER_H = 46
const COLUMNS = [
  { key: 'id', label: 'Kimlik', width: 48, align: 'right' },
  { key: 'name', label: 'Görev Adı', width: 280 },
  { key: 'dur', label: 'Süre', width: 70, align: 'right' },
  { key: 'start', label: 'Başlangıç', width: 82 },
  { key: 'end', label: 'Bitiş', width: 82 },
  { key: 'pred', label: 'Öncüller', width: 86 },
  { key: 'pct', label: '% Tamam.', width: 70, align: 'right' },
  { key: 'res', label: 'Kaynak Adları', width: 120 },
]
const TABLE_FULL = COLUMNS.reduce((s, c) => s + c.width, 0)

function readZoom() {
  try { return ZOOM_LEVELS[localStorage.getItem('is-plani-proje-zoom')] ? localStorage.getItem('is-plani-proje-zoom') : 'hafta' } catch { return 'hafta' }
}

function summaryPct(node) {
  // MS Project özet yüzdesi: süre ağırlıklı ortalama.
  let w = 0
  let sum = 0
  collectNodeTasks(node).forEach(t => {
    const s = toKey(t.planned_start)
    const e = toKey(t.planned_end)
    const d = s && e ? Math.max(1, (Date.parse(e) - Date.parse(s)) / 86400000 + 1) : 1
    w += d
    sum += d * Number(t.progress_pct || 0)
  })
  return w ? Math.round(sum / w) : 0
}

export default function TabIsPlaniProje({ tasks, project, projectId, asOf }) {
  const [zoom, setZoom] = useState(readZoom)
  const [collapsed, setCollapsed] = useState(new Set())
  const [tableW, setTableW] = useState(Math.min(TABLE_FULL, 640))
  const [deps, setDeps] = useState([])
  const [selected, setSelected] = useState(null)
  const scrollRef = useRef(null)
  const z = ZOOM_LEVELS[zoom]

  useEffect(() => { try { localStorage.setItem('is-plani-proje-zoom', zoom) } catch { /* yok say */ } }, [zoom])

  useEffect(() => {
    if (!projectId) { setDeps([]); return }
    let alive = true
    supabase.from('task_dependencies').select('task_id, predecessor_id, dep_type, lag_days').eq('project_id', projectId)
      .then(({ data }) => { if (alive) setDeps(data || []) })
    return () => { alive = false }
  }, [projectId, tasks])

  const tree = useMemo(() => buildGroupTree(tasks), [tasks])
  const rows = useMemo(() => flattenTree(tree, collapsed), [tree, collapsed])
  const idMap = useMemo(() => taskIdMap(tree), [tree])
  const depsByTask = useMemo(() => {
    const m = new Map()
    deps.forEach(d => { if (!m.has(d.task_id)) m.set(d.task_id, []); m.get(d.task_id).push(d) })
    return m
  }, [deps])

  const range = useMemo(() => chartRange(
    tasks.flatMap(t => [t.planned_start, t.planned_end]).concat([project?.start_date, project?.target_date]),
    zoom, asOf,
  ), [tasks, project, zoom, asOf])
  const chartW = range ? Math.ceil(range.days * z.pxPerDay) : 0
  const topTier = useMemo(() => range ? headerTier(range, z.top, z.pxPerDay) : [], [range, z])
  const bottomTier = useMemo(() => range ? headerTier(range, z.bottom, z.pxPerDay) : [], [range, z])
  const todayX = range && asOf >= range.start && asOf <= range.end ? barGeometry(asOf, asOf, range, z.pxPerDay).x + z.pxPerDay / 2 : null

  // İlk açılışta bugüne kaydır.
  const didScroll = useRef(false)
  useEffect(() => {
    if (didScroll.current || todayX === null || !scrollRef.current) return
    didScroll.current = true
    scrollRef.current.scrollLeft = Math.max(0, todayX - 200)
  }, [todayX])

  // Ok çizimi için satır konumu (yalnız görünen görevler).
  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.key, i])), [rows])
  const arrows = useMemo(() => {
    if (!range) return []
    const out = []
    deps.forEach(d => {
      const ti = rowIndex.get(d.task_id)
      const pi = rowIndex.get(d.predecessor_id)
      if (ti === undefined || pi === undefined) return
      const t = rows[ti].task
      const p = rows[pi].task
      const tb = barGeometry(t.planned_start, t.planned_end, range, z.pxPerDay)
      const pb = barGeometry(p.planned_start, p.planned_end, range, z.pxPerDay)
      if (!tb || !pb) return
      const type = d.dep_type || 'FS'
      const fromX = type[0] === 'F' ? pb.x + pb.width : pb.x
      const toX = type[1] === 'S' ? tb.x : tb.x + tb.width
      const y1 = pi * ROW_H + ROW_H / 2
      const y2 = ti * ROW_H + ROW_H / 2
      const midX = type[1] === 'S' ? Math.min(fromX + 8, toX - 6) : Math.max(fromX, toX) + 8
      const path = `M${fromX},${y1} H${midX} V${y2} H${toX}`
      out.push({ key: `${d.predecessor_id}-${d.task_id}`, path, toX, y2, left: type[1] === 'F' })
    })
    return out
  }, [deps, rowIndex, rows, range, z])

  function toggle(key) {
    setCollapsed(prev => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n })
  }
  function setAll(open) {
    if (open) { setCollapsed(new Set()); return }
    const keys = []
    const walk = n => { keys.push(n.key); n.childList.forEach(walk) }
    tree.forEach(walk)
    setCollapsed(new Set(keys))
  }

  function startDrag(e) {
    e.preventDefault()
    const x0 = e.clientX
    const w0 = tableW
    const move = ev => setTableW(Math.max(200, Math.min(TABLE_FULL, w0 + ev.clientX - x0)))
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up) }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  function cells(row) {
    if (row.kind === 'summary') {
      const n = row.node
      return {
        id: row.id,
        name: (
          <button type="button" className="msp-toggle" onClick={() => toggle(row.key)} aria-expanded={row.open} style={{ paddingLeft: row.depth * 16 }}>
            <span className="msp-caret">{row.open ? '◢' : '▷'}</span>{row.label}
          </button>
        ),
        dur: durationText(n.rangeStart, n.rangeEnd),
        start: n.rangeStart ? formatDate(n.rangeStart, { shortYear: true }) : '',
        end: n.rangeEnd ? formatDate(n.rangeEnd, { shortYear: true }) : '',
        pred: '',
        pct: `%${summaryPct(n)}`,
        res: '',
      }
    }
    const t = row.task
    const late = isTaskLate(t, asOf)
    return {
      id: row.id,
      name: <span className={`msp-name${late ? ' is-late' : ''}`} style={{ paddingLeft: row.depth * 16 + 14 }} title={t.task_name}>{t.task_code ? <em>{t.task_code}</em> : null}{splitTaskName(t.task_name).base || t.task_name}</span>,
      dur: isMilestone(t) ? '0 gün' : durationText(t.planned_start, t.planned_end),
      start: t.planned_start ? formatDate(t.planned_start, { shortYear: true }) : '',
      end: t.planned_end ? formatDate(t.planned_end, { shortYear: true }) : '',
      pred: predecessorText(depsByTask.get(t.id) || [], idMap),
      pct: `%${Math.round(Number(t.progress_pct || 0))}`,
      res: t.responsible || t.responsible_role || '',
    }
  }

  function bar(row) {
    if (!range) return null
    if (row.kind === 'summary') {
      const g = barGeometry(row.node.rangeStart, row.node.rangeEnd, range, z.pxPerDay)
      if (!g) return null
      const pct = summaryPct(row.node)
      return (
        <div className="msp-summary" style={{ left: g.x, width: g.width }} title={`${row.label} · %${pct}`}>
          <span className="msp-summary-fill" style={{ width: `${pct}%` }} />
        </div>
      )
    }
    const t = row.task
    const g = barGeometry(t.planned_start, t.planned_end, range, z.pxPerDay)
    if (!g) return null
    const pct = Math.min(100, Math.max(0, Number(t.progress_pct || 0)))
    const label = `${splitTaskName(t.task_name).base || t.task_name} · ${formatDate(t.planned_start)} – ${formatDate(t.planned_end)} · %${Math.round(pct)}`
    if (isMilestone(t)) {
      return (
        <>
          <span className="msp-milestone" style={{ left: g.x + g.width / 2 - 7 }} title={label} />
          <span className="msp-bar-label" style={{ left: g.x + g.width / 2 + 10 }}>{formatDate(t.planned_start, { shortYear: true })}</span>
        </>
      )
    }
    const late = isTaskLate(t, asOf)
    return (
      <>
        <div className={`msp-bar${late ? ' is-late' : ''}`} style={{ left: g.x, width: g.width }} title={label}>
          <span className="msp-bar-fill" style={{ width: `${pct}%` }} />
        </div>
        <span className="msp-bar-label" style={{ left: g.x + g.width + 6 }}>{t.responsible || ''}</span>
      </>
    )
  }

  return (
    <div className="card msp-card">
      <div className="msp-toolbar">
        <div>
          <h3>Zaman Çizelgesi</h3>
          <p>{project?.name ? `${project.name} · ` : ''}{tasks.length} görev{range ? ` · ${formatDate(range.start)} – ${formatDate(range.end)}` : ''}</p>
        </div>
        <div className="msp-tools">
          <button type="button" onClick={() => setAll(true)}>Tümünü aç</button>
          <button type="button" onClick={() => setAll(false)}>Özet görevler</button>
          <span className="msp-sep" />
          <span className="msp-zoom-label">Ölçek:</span>
          {Object.entries(ZOOM_LEVELS).map(([k, v]) => (
            <button key={k} type="button" aria-pressed={zoom === k} className={zoom === k ? 'is-on' : ''} onClick={() => setZoom(k)}>{v.label}</button>
          ))}
          {todayX !== null && (
            <button type="button" onClick={() => { if (scrollRef.current) scrollRef.current.scrollLeft = Math.max(0, todayX - 200) }}>Bugüne git</button>
          )}
        </div>
      </div>

      {rows.length === 0 ? <p className="msp-empty">Henüz iş kalemi eklenmemiş.</p> : (
        <div className="msp-scroll" ref={scrollRef} role="table" aria-label="Zaman çizelgesi">
          <div style={{ width: tableW + 6 + chartW, position: 'relative' }}>
            {/* Başlık */}
            <div className="msp-head" role="row" style={{ height: HEADER_H }}>
              <div className="msp-left" style={{ width: tableW }}>
                {COLUMNS.map(c => <div key={c.key} role="columnheader" className="msp-th" style={{ width: c.width, textAlign: c.align || 'left' }}>{c.label}</div>)}
              </div>
              <div className="msp-splitter" style={{ left: tableW }} onMouseDown={startDrag} role="separator" aria-label="Tablo genişliği" title="Sürükleyerek tabloyu genişlet" />
              <div className="msp-timescale" style={{ width: chartW }}>
                <div className="msp-tier">{topTier.map(s => <span key={s.key} style={{ left: s.x, width: s.width }}>{s.label}</span>)}</div>
                <div className="msp-tier is-bottom">{bottomTier.map(s => <span key={s.key} className={s.weekend ? 'is-weekend' : ''} style={{ left: s.x, width: s.width }}>{s.width >= 16 ? s.label : ''}</span>)}</div>
              </div>
            </div>

            {/* Gövde */}
            <div className="msp-body" style={{ height: rows.length * ROW_H }}>
              <div className="msp-grid" style={{ left: tableW + 6, width: chartW }}>
                {bottomTier.map(s => <span key={s.key} className={s.weekend ? 'is-weekend' : ''} style={{ left: s.x, width: s.width }} />)}
                {todayX !== null && <span className="msp-today" style={{ left: todayX }} title={`Bugün ${formatDate(asOf)}`} />}
              </div>
              <svg className="msp-arrows" style={{ left: tableW + 6 }} width={chartW} height={rows.length * ROW_H} aria-hidden="true">
                <defs><marker id="msp-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#475569" /></marker></defs>
                {arrows.map(a => <path key={a.key} d={a.path} fill="none" stroke="#475569" strokeWidth="1" markerEnd="url(#msp-arrow)" />)}
              </svg>
              {rows.map((row, i) => {
                const c = cells(row)
                return (
                  <div key={row.key} role="row" className={`msp-row${row.kind === 'summary' ? ' is-summary' : ''}${selected === row.key ? ' is-selected' : ''}`} style={{ top: i * ROW_H, height: ROW_H }} onClick={() => setSelected(row.key)}>
                    <div className="msp-left" style={{ width: tableW }}>
                      {COLUMNS.map(col => <div key={col.key} role="cell" className={`msp-td col-${col.key}`} style={{ width: col.width, textAlign: col.align || 'left' }}>{c[col.key]}</div>)}
                    </div>
                    <div className="msp-chart" style={{ left: tableW + 6, width: chartW }}>{bar(row)}</div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
      <p className="msp-legend">
        <span><i className="lg-bar" /> Görev (koyu kısım tamamlanan)</span>
        <span><i className="lg-late" /> Geciken görev</span>
        <span><i className="lg-summary" /> Özet görev</span>
        <span><i className="lg-ms" /> Kilometre taşı</span>
        <span><i className="lg-today" /> Bugün</span>
      </p>
    </div>
  )
}
