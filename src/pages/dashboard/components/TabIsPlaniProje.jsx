import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { splitTaskName } from '../../../utils/taskName'
import { buildGroupTree, collectNodeTasks } from './TabIsPlan'
import { useAuth } from '../../../context/AuthContext'
import { addDays, diffDays, daysInclusive, formatDate, isTaskLate, todayKey, toKey } from '../../../lib/isPlan'
import {
  ZOOM_LEVELS, barGeometry, chartRange, durationText, endFromDuration, flattenTree, headerTier,
  isMilestone, nextTaskCode, parseDateInput, parseDuration, parsePredecessors, predecessorText,
  taskIdMap, wouldCreateCycle,
} from '../../../lib/isPlan/msProject'

// MS Project düzeninde zaman çizelgesi (18.12.2026): solda görev tablosu (Kimlik, Görev Adı,
// Süre, Başlangıç, Bitiş, Öncüller, % Tamamlanan, Kaynak), sağda aynı satırlarda Gantt.
// Özet görevler siyah köşeli çubuk, kilometre taşı elmas, ilerleme çubuk içinde koyu dolgu,
// öncül okları task_dependencies'ten, kırmızı çizgi bugün. Tablo ve çizelge tek kaydırma
// alanında olduğu için satırlar hep hizalı; aradaki ayırıcı sürüklenebilir.
// Düzenleme (admin ve proje yöneticisi, "Düzenle" düğmesiyle): görev adı, başlangıç, bitiş, süre
// ve öncüller hücreye çift tıklanarak değişir; görev eklenir/silinir. Yazma yetkisi RLS'te
// (project_tasks ve task_dependencies: admin + has_project_access olan proje yöneticisi).

const ROW_H = 28
const HEADER_H = 46
const COLUMNS = [
  { key: 'id', label: 'Kimlik', width: 48, align: 'right' },
  { key: 'name', label: 'Görev Adı', width: 230 },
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

export default function TabIsPlaniProje({ tasks, project, projectId, asOf, onChanged }) {
  const { role } = useAuth()
  const canEdit = Boolean(projectId && ['admin', 'proje_yoneticisi'].includes(role))
  const [editMode, setEditMode] = useState(false)
  const [editing, setEditing] = useState(null) // { key, field }
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null) // { type: 'error'|'ok', text }
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [shiftDate, setShiftDate] = useState('')
  const [shiftAsk, setShiftAsk] = useState(false)
  const cancelRef = useRef(false)
  const [zoom, setZoom] = useState(readZoom)
  const [collapsed, setCollapsed] = useState(new Set())
  const [tableW, setTableW] = useState(TABLE_FULL)
  const [deps, setDeps] = useState([])
  const [selected, setSelected] = useState(null)
  const scrollRef = useRef(null)
  const z = ZOOM_LEVELS[zoom]

  useEffect(() => { try { localStorage.setItem('is-plani-proje-zoom', zoom) } catch { /* yok say */ } }, [zoom])

  const [depsVersion, setDepsVersion] = useState(0)
  useEffect(() => {
    if (!projectId) { setDeps([]); return }
    let alive = true
    supabase.from('task_dependencies').select('task_id, predecessor_id, dep_type, lag_days').eq('project_id', projectId)
      .then(({ data }) => { if (alive) setDeps(data || []) })
    return () => { alive = false }
  }, [projectId, tasks, depsVersion])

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

  const taskByRowId = useMemo(() => new Map([...idMap].map(([taskId, rowId]) => [rowId, taskId])), [idMap])
  const selectedRow = rows.find(r => r.key === selected) || null

  async function afterWrite(okText) {
    setMessage(okText ? { type: 'ok', text: okText } : null)
    setDepsVersion(v => v + 1)
    await onChanged?.()
  }

  async function saveField(row, field, text) {
    const task = row.task
    setMessage(null)
    const fail = text2 => { setMessage({ type: 'error', text: text2 }); return false }
    try {
      setBusy(true)
      if (field === 'name') {
        const name = String(text).trim()
        if (!name) return fail('Görev adı boş olamaz.')
        if (name === task.task_name) return true
        const { error } = await supabase.from('project_tasks').update({ task_name: name }).eq('id', task.id)
        if (error) return fail(error.message)
      } else if (field === 'start' || field === 'end' || field === 'dur') {
        const curStart = toKey(task.planned_start)
        const curEnd = toKey(task.planned_end)
        const dur = daysInclusive(curStart, curEnd) || 1
        let start = curStart
        let end = curEnd
        if (field === 'start') {
          start = parseDateInput(text)
          if (!start) return fail('Tarih anlaşılamadı. Örnek: 15.01.27')
          end = addDays(start, dur - 1) // MS Project gibi: başlangıç kayınca süre korunur
        } else if (field === 'end') {
          end = parseDateInput(text)
          if (!end) return fail('Tarih anlaşılamadı. Örnek: 15.01.27')
          if (end < curStart) return fail('Bitiş, başlangıçtan önce olamaz.')
        } else {
          const n = parseDuration(text)
          if (!n) return fail('Süre en az 1 gün olmalı. Örnek: 12 gün')
          end = endFromDuration(curStart, n)
        }
        if (start === curStart && end === curEnd) return true
        const { error } = await supabase.from('project_tasks').update({ planned_start: start, planned_end: end }).eq('id', task.id)
        if (error) return fail(error.message)
      } else if (field === 'pred') {
        const parsed = parsePredecessors(text, taskByRowId, row.id)
        if (parsed.error) return fail(parsed.error)
        const newIds = parsed.deps.map(d => d.predecessor_id)
        if (wouldCreateCycle(deps, task.id, newIds)) return fail('Bu öncüller bir döngü oluşturur.')
        const payload = parsed.deps.map(d => ({ ...d, task_id: task.id, project_id: projectId }))
        if (payload.length) {
          const { error } = await supabase.from('task_dependencies').upsert(payload, { onConflict: 'task_id,predecessor_id' })
          if (error) return fail(error.message)
        }
        const removed = deps.filter(d => d.task_id === task.id && !newIds.includes(d.predecessor_id)).map(d => d.predecessor_id)
        if (removed.length) {
          const { error } = await supabase.from('task_dependencies').delete().eq('task_id', task.id).in('predecessor_id', removed)
          if (error) return fail(error.message)
        }
      }
      await afterWrite()
      return true
    } finally {
      setBusy(false)
    }
  }

  function commitEdit(row, field, text) {
    if (cancelRef.current) { cancelRef.current = false; setEditing(null); return }
    setEditing(null)
    saveField(row, field, text)
  }

  async function addTask() {
    if (!selectedRow) return
    setMessage(null)
    const node = selectedRow.kind === 'summary' ? selectedRow.node : null
    const sibling = selectedRow.kind === 'task' ? selectedRow.task : (node ? collectNodeTasks(node)[0] : null) || tasks[0]
    const groupLabel = selectedRow.kind === 'task' ? selectedRow.task.group_label : node.key
    const groupCodes = selectedRow.kind === 'task'
      ? tasks.filter(t => (t.group_label || '') === (selectedRow.task.group_label || '')).map(t => t.task_code)
      : collectNodeTasks(node).map(t => t.task_code)
    const code = nextTaskCode(groupCodes.length ? groupCodes : tasks.map(t => t.task_code))
    const start = toKey(selectedRow.kind === 'task' ? selectedRow.task.planned_end : node.rangeEnd) || asOf || todayKey()
    setBusy(true)
    const { error } = await supabase.from('project_tasks').insert({
      project_id: projectId,
      task_code: code,
      task_name: 'Yeni görev',
      group_label: groupLabel || null,
      category: sibling?.category || 'mobilizasyon',
      planned_start: start,
      planned_end: addDays(start, 6),
      status: 'beklemede',
    })
    setBusy(false)
    if (error) { setMessage({ type: 'error', text: error.code === '23505' ? `"${code}" kodlu bir görev zaten var.` : error.message }); return }
    await afterWrite(`"${code}" kodlu yeni görev eklendi. Adını değiştirmek için hücreye çift tıklayın.`)
  }

  const firstStart = useMemo(() => tasks.map(t => t.planned_start).filter(Boolean).sort()[0] || null, [tasks])
  const shiftDelta = shiftDate && firstStart ? diffDays(shiftDate, firstStart) : 0

  async function shiftProject() {
    if (!shiftDelta) return
    setBusy(true)
    let failed = null
    for (const t of tasks) {
      if (!t.planned_start || !t.planned_end) continue
      const { error } = await supabase.from('project_tasks').update({
        planned_start: addDays(t.planned_start, shiftDelta),
        planned_end: addDays(t.planned_end, shiftDelta),
      }).eq('id', t.id)
      if (error) { failed = error.message; break }
    }
    if (!failed && project?.start_date) {
      const upd = { start_date: addDays(project.start_date, shiftDelta) }
      if (project.target_date) upd.target_date = addDays(project.target_date, shiftDelta)
      const { error } = await supabase.from('projects').update(upd).eq('id', projectId)
      if (error) failed = error.message
    }
    setBusy(false)
    setShiftAsk(false)
    setShiftDate('')
    if (failed) { setMessage({ type: 'error', text: `Kaydırma yarım kaldı: ${failed}. Sayfayı yenileyip plana bakın.` }); await afterWrite(); return }
    await afterWrite(`Plan ${Math.abs(shiftDelta)} gün ${shiftDelta > 0 ? 'ileri' : 'geri'} kaydırıldı.`)
  }

  async function deleteSelected() {
    if (selectedRow?.kind !== 'task') return
    setBusy(true)
    const { error } = await supabase.from('project_tasks').delete().eq('id', selectedRow.task.id)
    setBusy(false)
    setConfirmDelete(false)
    if (error) { setMessage({ type: 'error', text: error.message }); return }
    setSelected(null)
    await afterWrite('Görev silindi.')
  }

  function editCell(row, field, display, value) {
    const isEditing = editing && editing.key === row.key && editing.field === field
    if (isEditing) {
      return (
        <input
          className="msp-input"
          autoFocus
          defaultValue={value}
          aria-label={`${field} düzenle`}
          onKeyDown={e => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') { cancelRef.current = true; e.currentTarget.blur() }
          }}
          onBlur={e => commitEdit(row, field, e.currentTarget.value)}
        />
      )
    }
    if (!editMode || row.kind !== 'task') return display
    return (
      <span className="msp-editable" title="Değiştirmek için çift tıklayın" onDoubleClick={() => { setSelected(row.key); setEditing({ key: row.key, field }) }}>
        {display === '' || display === undefined ? '\u00a0' : display}
      </span>
    )
  }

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
      name: (
        <span className={`msp-name${late ? ' is-late' : ''}`} style={{ paddingLeft: row.depth * 16 + 14 }} title={t.task_name}>
          {t.task_code ? <em>{t.task_code}</em> : null}
          {editCell(row, 'name', splitTaskName(t.task_name).base || t.task_name, t.task_name)}
        </span>
      ),
      dur: editCell(row, 'dur', isMilestone(t) ? '0 gün' : durationText(t.planned_start, t.planned_end), String(daysInclusive(t.planned_start, t.planned_end) || 1)),
      start: editCell(row, 'start', t.planned_start ? formatDate(t.planned_start, { shortYear: true }) : '', t.planned_start ? formatDate(t.planned_start, { shortYear: true }) : ''),
      end: editCell(row, 'end', t.planned_end ? formatDate(t.planned_end, { shortYear: true }) : '', t.planned_end ? formatDate(t.planned_end, { shortYear: true }) : ''),
      pred: editCell(row, 'pred', predecessorText(depsByTask.get(t.id) || [], idMap), predecessorText(depsByTask.get(t.id) || [], idMap)),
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
          {canEdit && (
            <>
              <span className="msp-sep" />
              <button type="button" aria-pressed={editMode} className={editMode ? 'is-on' : ''} onClick={() => { setEditMode(v => !v); setEditing(null); setMessage(null); setConfirmDelete(false) }}>
                {editMode ? 'Düzenlemeyi bitir' : 'Düzenle'}
              </button>
              {editMode && (
                <>
                  <button type="button" disabled={!selectedRow || busy} title={selectedRow ? 'Seçili satırın grubuna yeni görev ekler' : 'Önce bir satır seçin'} onClick={addTask}>+ Görev ekle</button>
                  <input type="date" className="msp-shift-date" value={shiftDate} title="Planın ilk görevi bu tarihe gelecek şekilde tüm görevleri kaydırır" onChange={e => { setShiftDate(e.target.value); setShiftAsk(false) }} />
                  {shiftAsk ? (
                    <>
                      <button type="button" className="is-danger" disabled={busy} onClick={shiftProject}>Evet, {Math.abs(shiftDelta)} gün {shiftDelta > 0 ? 'ileri' : 'geri'} kaydır</button>
                      <button type="button" onClick={() => setShiftAsk(false)}>Vazgeç</button>
                    </>
                  ) : (
                    <button type="button" disabled={!shiftDelta || busy} title="Tüm görevlerin tarihini, süreleri koruyarak kaydırır" onClick={() => setShiftAsk(true)}>Proje başlangıcını kaydır</button>
                  )}
                  {confirmDelete ? (
                    <>
                      <button type="button" className="is-danger" disabled={busy} onClick={deleteSelected}>Evet, sil</button>
                      <button type="button" onClick={() => setConfirmDelete(false)}>Vazgeç</button>
                    </>
                  ) : (
                    <button type="button" disabled={selectedRow?.kind !== 'task' || busy} title="Seçili görevi siler" onClick={() => setConfirmDelete(true)}>Görevi sil</button>
                  )}
                </>
              )}
            </>
          )}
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

      <p className="msp-legend is-top">
        <span><i className="lg-bar" /> Görev (koyu kısım tamamlanan)</span>
        <span><i className="lg-late" /> Kırmızı = planlanan bitişi geçmiş, bitmemiş görev</span>
        <span><i className="lg-summary" /> Özet görev</span>
        <span><i className="lg-ms" /> Kilometre taşı</span>
        <span><i className="lg-today" /> Bugün</span>
      </p>
      {editMode && (
        <p className="msp-hint">Düzenleme açık: görev satırında bir hücreye çift tıklayın (ad, süre, başlangıç, bitiş, öncüller). Enter kaydeder, Esc vazgeçer. Öncül örneği: <b>3; 5SS+2 g</b> (3 numaralı görev bitince, 5 numaralı görevle birlikte başlayıp 2 gün sonra).</p>
      )}
      {message && <p className={`msp-msg is-${message.type}`} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</p>}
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
                  <div key={row.key} role="row" className={`msp-row${row.kind === 'summary' ? ' is-summary' : ''}${selected === row.key ? ' is-selected' : ''}`} style={{ top: i * ROW_H, height: ROW_H }} onClick={() => { setSelected(row.key); setConfirmDelete(false) }}>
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

    </div>
  )
}
