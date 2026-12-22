import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { splitTaskName } from '../../../utils/taskName'
import { buildGroupTree, collectNodeTasks, resolveGroup } from './TabIsPlan'
import { ProgressEntryModal } from './IsPlaniIlerleme'
import PlanSerit from '../../../components/isplani/PlanSerit'
import GorevBilgisi from '../../../components/isplani/GorevBilgisi'
import { useAuth } from '../../../context/AuthContext'
import { ROLE, canEditPlan } from '../../../config/roles'
import { addDays, daysInclusive, diffDays, formatDate, isTaskLate, todayKey, toKey } from '../../../lib/isPlan'
import {
  ZOOM_LEVELS, barGeometry, cascadeSchedule, chartRange, criticalTaskIds, endFromDuration, flattenTree, headerTier,
  indentGroup, insertTaskCode, isMilestone, moveGroupPath, outdentGroup, parseDateInput, parseDuration, parsePredecessors, taskCodeBefore,
  predecessorText, projectDate, renameGroupPath, taskIdMap, wouldCreateCycle,
} from '../../../lib/isPlan/msProject'

// İş planı, MS Project'teki Gantt Şeması gibi çalışır: solda tablo, sağda çubuklar, üstte şerit.
// Hücre seçilir (tık, ok tuşları), yazmaya başlayınca ya da F2 ile düzenlenir; Enter alta geçer.
// Son boş satıra yazınca görev eklenir. Çubuk sürüklenir (taşı), sağ ucundan uzatılır, başka bir
// çubuğun üstüne bırakılınca bağlanır. Tarih değişince bağlı ardıllar da kayar (cascadeSchedule).
// Bütün yazmalar tek RPC'den geçer (save_project_plan) ve bellekte tutulan ters değişiklikle geri alınır.
// Satırlar sanaldır: yalnız ekranda görünenler çizilir.

const ROW_H = 26
const HEADER_H = 46
const NEW_ROW = '__yeni'
const COLUMNS = [
  { key: 'id', label: 'Kimlik', width: 46, align: 'right' },
  { key: 'code', label: 'Kod', width: 54 },
  { key: 'name', label: 'Görev Adı', width: 250 },
  { key: 'dur', label: 'Süre', width: 62, align: 'right' },
  { key: 'start', label: 'Başlangıç', width: 96 },
  { key: 'end', label: 'Bitiş', width: 96 },
  { key: 'pred', label: 'Öncüller', width: 82 },
  { key: 'pct', label: '% Tamam.', width: 70, align: 'right' },
  { key: 'res', label: 'Kaynak Adları', width: 140 },
]
const EDITABLE = ['name', 'dur', 'start', 'end', 'pred', 'res']
const TASK_COLUMNS = ['task_name', 'group_label', 'category', 'planned_start', 'planned_end', 'responsible', 'notes', 'target_qty', 'unit']

function stored(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback } catch { return fallback }
}
function store(key, value) { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* gizli pencerede saklanmaz */ } }

function summaryPct(node) {
  // MS Project özet yüzdesi: süre ağırlıklı ortalama.
  let w = 0, sum = 0
  collectNodeTasks(node).forEach(t => {
    const d = daysInclusive(t.planned_start, t.planned_end) || 1
    w += d
    sum += d * Number(t.progress_pct || 0)
  })
  return w ? Math.round(sum / w) : 0
}
const taskLabel = t => splitTaskName(t.task_name).base || t.task_name

export default function TabIsPlaniProje({ tasks: serverTasks, project, projectId, asOf, onChanged }) {
  const { role } = useAuth()
  const canEdit = Boolean(projectId) && canEditPlan(role)
  const canProgress = Boolean(projectId) && (canEditPlan(role) || role === ROLE.SEF)

  // Yazılan değişiklik sunucu yanıtı gelmeden ekrana yansır; taze veri gelince bu katman kalkar.
  const [local, setLocal] = useState(null) // { tasks, deps }
  const [serverDeps, setServerDeps] = useState([])
  const tasks = local?.tasks || serverTasks
  const deps = local?.deps || serverDeps
  const [depsVersion, setDepsVersion] = useState(0)
  const queue = useRef(Promise.resolve())
  const pending = useRef(0)
  useEffect(() => {
    if (!projectId) { setServerDeps([]); return }
    let alive = true
    supabase.from('task_dependencies').select('task_id, predecessor_id, dep_type, lag_days').eq('project_id', projectId)
      .then(({ data }) => { if (alive && !pending.current) { setServerDeps(data || []); setLocal(null) } })
    return () => { alive = false }
  }, [projectId, serverTasks, depsVersion])

  const [zoom, setZoomState] = useState(() => { const z = stored('is-plani-olcek', 'hafta'); return ZOOM_LEVELS[z] ? z : 'hafta' })
  const [showCritical, setShowCritical] = useState(() => stored('is-plani-kritik', false))
  const [showLate, setShowLate] = useState(() => stored('is-plani-geciken', true))
  const [widths, setWidths] = useState(() => ({ ...Object.fromEntries(COLUMNS.map(c => [c.key, c.width])), ...stored('is-plani-sutunlar', {}) }))
  const [tableW, setTableW] = useState(() => stored('is-plani-ayirici', 606))
  const [collapsed, setCollapsed] = useState(new Set())
  const [full, setFull] = useState(false)
  const [active, setActive] = useState(null)          // { key, col }
  const [selected, setSelected] = useState([])        // satır anahtarları, seçim sırasıyla
  const [editing, setEditing] = useState(null)        // { key, col, text }
  const [message, setMessage] = useState(null)        // { type, text }
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState(null)              // görev id
  const [progressTask, setProgressTask] = useState(null)
  const [menu, setMenu] = useState(null)              // { x, y }
  const [askDelete, setAskDelete] = useState(false)
  const [drag, setDrag] = useState(null)
  const [history, setHistory] = useState({ undo: [], redo: [] })
  const [view, setView] = useState({ top: 0, height: 600 })
  const scrollRef = useRef(null)
  const tableBarRef = useRef(null)
  const [tableX, setTableX] = useState(0)
  const clickTimer = useRef(null)
  const z = ZOOM_LEVELS[zoom]
  const columns = COLUMNS.map(c => ({ ...c, width: widths[c.key] }))
  const fullTable = columns.reduce((s, c) => s + c.width, 0)
  const leftW = Math.min(tableW, fullTable)

  useEffect(() => { setHistory({ undo: [], redo: [] }); setSelected([]); setActive(null); setMessage(null) }, [projectId])
  useEffect(() => store('is-plani-kritik', showCritical), [showCritical])
  useEffect(() => store('is-plani-geciken', showLate), [showLate])
  function setZoom(k) { setZoomState(k); store('is-plani-olcek', k); didScroll.current = false }

  const tree = useMemo(() => buildGroupTree(tasks), [tasks])
  const rows = useMemo(() => flattenTree(tree, collapsed), [tree, collapsed])
  const idMap = useMemo(() => taskIdMap(tree), [tree])
  const taskByRowId = useMemo(() => new Map([...idMap].map(([taskId, rowId]) => [rowId, taskId])), [idMap])
  const byId = useMemo(() => new Map(tasks.map(t => [t.id, t])), [tasks])
  const depsByTask = useMemo(() => {
    const m = new Map()
    deps.forEach(d => { if (!m.has(d.task_id)) m.set(d.task_id, []); m.get(d.task_id).push(d) })
    return m
  }, [deps])
  const critical = useMemo(() => showCritical ? criticalTaskIds(tasks, deps) : new Set(), [tasks, deps, showCritical])
  const rowIndex = useMemo(() => new Map(rows.map((r, i) => [r.key, i])), [rows])
  const selection = selected.map(k => rows[rowIndex.get(k)]).filter(Boolean)
  const selectedTasks = selection.filter(r => r.kind === 'task').map(r => r.task)
  const lineCount = rows.length + (canEdit ? 1 : 0)

  const range = useMemo(() => chartRange(
    tasks.flatMap(t => [t.planned_start, t.planned_end]).concat([project?.start_date, project?.target_date]), zoom, asOf,
  ), [tasks, project, zoom, asOf])
  const chartW = range ? Math.ceil(range.days * z.pxPerDay) + 160 : 0
  const topTier = useMemo(() => range ? headerTier(range, z.top, z.pxPerDay) : [], [range, z])
  const bottomTier = useMemo(() => range ? headerTier(range, z.bottom, z.pxPerDay) : [], [range, z])
  const todayX = range && asOf >= range.start && asOf <= range.end ? barGeometry(asOf, asOf, range, z.pxPerDay).x + z.pxPerDay / 2 : null

  // ── Kaydırma ve görünür satırlar ──
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const read = () => setView(v => (v.top === el.scrollTop && v.height === el.clientHeight) ? v : { top: el.scrollTop, height: el.clientHeight })
    read()
    el.addEventListener('scroll', read, { passive: true })
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => { el.removeEventListener('scroll', read); ro.disconnect() }
  }, [])
  const first = Math.max(0, Math.floor(view.top / ROW_H) - 8)
  const last = Math.min(lineCount, Math.ceil((view.top + view.height) / ROW_H) + 8)

  const didScroll = useRef(false)
  useEffect(() => {
    if (didScroll.current || !tasks.length || !range || !scrollRef.current) return
    didScroll.current = true
    // Plan bugünü kapsamıyorsa boş çizelge yerine planın başı gösterilir.
    const starts = tasks.map(t => toKey(t.planned_start)).filter(Boolean).sort()
    const ends = tasks.map(t => toKey(t.planned_end)).filter(Boolean).sort()
    const inPlan = todayX !== null && asOf >= starts[0] && asOf <= ends[ends.length - 1]
    const x = inPlan || !starts.length ? (todayX ?? 0) - 220 : barGeometry(starts[0], starts[0], range, z.pxPerDay).x - 40
    scrollRef.current.scrollLeft = Math.max(0, x)
  }, [todayX, tasks, range, asOf, z.pxPerDay])

  function showColumn(col) {
    let x = 0
    for (const c of columns) { if (c.key === col) break; x += c.width }
    const bar = tableBarRef.current
    if (!bar) return
    if (x < bar.scrollLeft) bar.scrollLeft = x
    else if (x + widths[col] > bar.scrollLeft + leftW) bar.scrollLeft = x + widths[col] - leftW
  }
  function showRow(i) {
    const el = scrollRef.current
    if (!el) return
    const top = i * ROW_H
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + ROW_H > el.scrollTop + el.clientHeight - HEADER_H) el.scrollTop = top + ROW_H - el.clientHeight + HEADER_H
  }
  function scrollToSelection() {
    const r = selection[0]
    const start = r ? (r.kind === 'task' ? r.task.planned_start : r.node.rangeStart) : null
    const x = start && range ? barGeometry(start, start, range, z.pxPerDay)?.x : todayX
    if (x !== null && x !== undefined && scrollRef.current) scrollRef.current.scrollTo({ left: Math.max(0, x - 120), behavior: 'smooth' })
  }
  const focusGrid = () => scrollRef.current?.focus({ preventScroll: true })

  // ── Değişiklik uygulama ve geri alma ──
  // change: { update:[{id,…}], insert:[{id,…}], remove:[id], deps:[{task_id, items}], project:{start_date,target_date} }
  const applyLocal = useCallback((change) => {
    const removed = new Set(change.remove || [])
    const patch = new Map((change.update || []).map(u => [u.id, u]))
    const depMap = new Map((change.deps || []).map(d => [d.task_id, d.items]))
    setLocal({
      tasks: tasks.filter(t => !removed.has(t.id)).map(t => patch.has(t.id) ? { ...t, ...patch.get(t.id) } : t)
        .concat((change.insert || []).map(t => ({ progress_pct: 0, total_progress: 0, status: 'beklemede', ...t }))),
      deps: deps.filter(d => !depMap.has(d.task_id) && !removed.has(d.task_id) && !removed.has(d.predecessor_id))
        .concat([...depMap].flatMap(([task_id, items]) => items.map(i => ({ ...i, task_id })))),
    })
  }, [tasks, deps])

  function inverseOf(change) {
    const inv = {}
    if (change.update) inv.update = change.update.map(u => { const t = byId.get(u.id); const o = { id: u.id }; Object.keys(u).forEach(k => { if (k !== 'id') o[k] = t[k] ?? null }); return o })
    if (change.insert) inv.remove = change.insert.map(t => t.id)
    const removed = new Set(change.remove || [])
    const touched = new Set((change.deps || []).map(d => d.task_id))
    if (removed.size) {
      inv.insert = change.remove.map(id => { const t = byId.get(id); return { id, task_code: t.task_code, ...Object.fromEntries(TASK_COLUMNS.map(k => [k, t[k] ?? null])) } })
      deps.forEach(d => { if (removed.has(d.task_id) || removed.has(d.predecessor_id)) touched.add(d.task_id) })
    }
    const inserted = new Set((change.insert || []).map(t => t.id))
    const list = [...touched].filter(id => !inserted.has(id))
    if (list.length) inv.deps = list.map(id => ({ task_id: id, items: (depsByTask.get(id) || []).map(({ predecessor_id, dep_type, lag_days }) => ({ predecessor_id, dep_type, lag_days })) }))
    if (change.project) inv.project = { start_date: project?.start_date || null, target_date: project?.target_date || null }
    return inv
  }

  // Yazmalar sıraya girer: önceki kayıt sürerken yapılan düzenleme kaybolmaz. Taze veri son kayıttan sonra okunur.
  function run(change, text, mode = 'do') {
    const inverse = inverseOf(change)
    applyLocal(change)
    pending.current += 1
    setBusy(true)
    setMessage(null)
    setHistory(h => mode === 'undo' ? { undo: h.undo.slice(0, -1), redo: [...h.redo, inverse] }
      : mode === 'redo' ? { undo: [...h.undo, inverse], redo: h.redo.slice(0, -1) }
        : { undo: [...h.undo.slice(-49), inverse], redo: [] })
    const job = queue.current.then(async () => {
      const { error } = await supabase.rpc('save_project_plan', { p_project_id: projectId, p_changes: change })
      pending.current -= 1
      if (error) {
        // Sonraki kayıtlar bu değişikliğe dayanıyor olabilir; geri alma geçmişi sıfırlanır, ekran sunucudaki hâle döner.
        setHistory({ undo: [], redo: [] })
        setMessage({ type: 'error', text: /progress_daily/.test(error.message) ? 'Bu göreve ilerleme girilmiş, silinemez.' : `Kaydedilemedi. ${error.message}` })
      } else if (text) setMessage({ type: 'ok', text })
      if (!pending.current) {
        setBusy(false)
        await onChanged?.()
        setDepsVersion(v => v + 1)
      }
      return !error
    })
    queue.current = job.catch(() => { pending.current = 0; setBusy(false); setLocal(null) })
    return job
  }
  const undo = () => history.undo.length && run(history.undo[history.undo.length - 1], 'Son değişiklik geri alındı.', 'undo')
  const redo = () => history.redo.length && run(history.redo[history.redo.length - 1], 'Değişiklik yeniden uygulandı.', 'redo')

  // Tarih değişikliği + bağlı görevlerin kayması → tek güncelleme listesi.
  function schedule(dates, { constrained = [], nextDeps = deps, extra = new Map() } = {}) {
    const moved = cascadeSchedule(tasks, nextDeps, dates, constrained)
    const update = new Map([...extra].map(([id, patch]) => [id, { id, ...patch }]))
    moved.forEach((v, id) => {
      const t = byId.get(id)
      if (toKey(t.planned_start) === v.start && toKey(t.planned_end) === v.end) return
      update.set(id, { ...(update.get(id) || { id }), planned_start: v.start, planned_end: v.end })
    })
    const others = [...moved.keys()].filter(id => !dates.has(id)).length
    const held = constrained.some(id => dates.has(id) && moved.get(id)?.start !== dates.get(id).start)
    return { update: [...update.values()], note: held ? 'Öncülü bitmeden başlayamaz; başlangıç bağa göre ayarlandı.' : others ? `Bağlı ${others} görev de kaydırıldı.` : null }
  }
  const datesOf = t => ({ start: toKey(t.planned_start), end: toKey(t.planned_end) })

  // Hücre değeri → değişiklik. Hata metni döner ya da null.
  function saveCell(row, col, raw) {
    const text = String(raw ?? '').trim()
    if (row.key === NEW_ROW) {
      if (!text) return null
      const patch = {}
      if (col === 'name') patch.task_name = text
      else return 'Önce görev adını yazın.'
      addTask(patch, true)
      return null
    }
    if (row.kind === 'summary') {
      if (col !== 'name' || !text || text === row.label) return null
      if (text.includes('›')) return 'Özet görev adında › kullanılamaz.'
      const update = collectNodeTasks(row.node).map(t => ({ id: t.id, group_label: renameGroupPath(resolveGroup(t), row.key, text) }))
      run({ update })
      return null
    }
    const t = row.task
    const cur = datesOf(t)
    if (col === 'name') {
      if (!text) return 'Görev adı boş olamaz.'
      if (text !== t.task_name) run({ update: [{ id: t.id, task_name: text }] })
      return null
    }
    if (col === 'res') {
      if (text !== (t.responsible || '')) run({ update: [{ id: t.id, responsible: text || null }] })
      return null
    }
    if (col === 'pred') return savePredecessors(t, row.id, text)
    let next
    if (col === 'dur') {
      const zero = /^0\s*(g|gün|gun|d)?$/i.test(text)
      const n = zero ? 1 : parseDuration(text)
      if (!n) return 'Süre anlaşılamadı. Örnek: 12 gün'
      next = { start: cur.start, end: endFromDuration(cur.start, n) }
    } else {
      const d = parseDateInput(text)
      if (!d) return 'Tarih anlaşılamadı. Örnek: 15.01.27'
      if (col === 'start') next = { start: d, end: addDays(d, daysInclusive(cur.start, cur.end) - 1) }
      else if (d < cur.start) return 'Bitiş, başlangıçtan önce olamaz.'
      else next = { start: cur.start, end: d }
    }
    if (next.start === cur.start && next.end === cur.end) return null
    const { update, note } = schedule(new Map([[t.id, next]]), { constrained: col === 'start' ? [t.id] : [] })
    if (update.length) run({ update }, note)
    else if (note) setMessage({ type: 'ok', text: note })
    return null
  }

  function savePredecessors(t, rowId, text) {
    const parsed = parsePredecessors(text, taskByRowId, rowId)
    if (parsed.error) return parsed.error
    if (wouldCreateCycle(deps, t.id, parsed.deps.map(d => d.predecessor_id))) return 'Bu bağ bir döngü oluşturur.'
    if (predecessorText(parsed.deps, idMap) === predecessorText(depsByTask.get(t.id) || [], idMap)) return null
    const nextDeps = deps.filter(d => d.task_id !== t.id).concat(parsed.deps.map(d => ({ ...d, task_id: t.id })))
    const { update, note } = schedule(new Map(), { constrained: [t.id], nextDeps })
    run({ update, deps: [{ task_id: t.id, items: parsed.deps }] }, update.length ? (note || 'Bağ kuruldu, tarihler güncellendi.') : null)
    return null
  }

  async function saveInfo({ patch, start, end, pred }) {
    const t = byId.get(info)
    const cur = datesOf(t)
    let nextDeps = deps
    const change = {}
    if (pred !== null) {
      const parsed = parsePredecessors(pred, taskByRowId, idMap.get(t.id))
      if (parsed.error) return parsed.error
      if (wouldCreateCycle(deps, t.id, parsed.deps.map(d => d.predecessor_id))) return 'Bu bağ bir döngü oluşturur.'
      nextDeps = deps.filter(d => d.task_id !== t.id).concat(parsed.deps.map(d => ({ ...d, task_id: t.id })))
      change.deps = [{ task_id: t.id, items: parsed.deps }]
    }
    const moved = start !== cur.start || end !== cur.end
    const { update, note } = schedule(moved ? new Map([[t.id, { start, end }]]) : new Map(), {
      constrained: start !== cur.start || pred !== null ? [t.id] : [], nextDeps,
      extra: Object.keys(patch).length ? new Map([[t.id, patch]]) : new Map(),
    })
    if (update.length) change.update = update
    if (!change.update && !change.deps) { closeInfo(); return null }
    if (!await run(change, note)) return 'Kaydedilemedi. Tekrar deneyin.'
    closeInfo()
    return null
  }
  function closeInfo() { setInfo(null); setTimeout(focusGrid) }

  // MS Project gibi: Insert seçili görevin üstüne ekler; seçim yoksa ya da en alttaki boş satırdan sona ekler.
  function addTask(patch = {}, atEnd = false) {
    const above = !atEnd && selection[0]?.kind === 'task'
    const anchor = atEnd ? rows[rows.length - 1] : (selection[0] || rows[rows.length - 1])
    const sameGroup = anchor ? (anchor.kind === 'task' ? tasks.filter(t => resolveGroup(t) === resolveGroup(anchor.task)) : anchor.node.tasks) : []
    const ordered = [...sameGroup].sort((a, b) => (idMap.get(a.id) || 0) - (idMap.get(b.id) || 0))
    const model = anchor?.kind === 'task' ? anchor.task : ordered[ordered.length - 1] || (anchor && collectNodeTasks(anchor.node)[0])
    const start = anchor ? toKey(anchor.kind === 'task' ? (above ? anchor.task.planned_start : anchor.task.planned_end) : anchor.node.rangeStart) : toKey(project?.start_date) || asOf || todayKey()
    const task = {
      id: crypto.randomUUID(),
      task_code: above
        ? taskCodeBefore(anchor.task.task_code, ordered.map(t => t.task_code), tasks.map(t => t.task_code))
        : insertTaskCode(anchor?.kind === 'task' ? anchor.task.task_code : null, ordered.map(t => t.task_code), tasks.map(t => t.task_code)),
      task_name: 'Yeni görev', category: model?.category || 'mobilizasyon',
      group_label: anchor ? (anchor.kind === 'task' ? resolveGroup(anchor.task) : anchor.key) : 'Genel',
      planned_start: start, planned_end: addDays(start, 0), ...patch,
    }
    run({ insert: [task] })
    if (atEnd) { setActive({ key: NEW_ROW, col: 'name' }); return }
    setSelected([task.id])
    setActive({ key: task.id, col: 'name' })
    setEditing({ key: task.id, col: 'name', text: task.task_name })
  }

  function addSummary() {
    if (!selectedTasks.length) return
    const parent = resolveGroup(selectedTasks[0])
    let name = 'Yeni özet görev'
    for (let n = 2; tasks.some(t => resolveGroup(t).startsWith(`${parent} › ${name}`)); n += 1) name = `Yeni özet görev ${n}`
    const key = indentGroup(parent, name)
    run({ update: selectedTasks.map(t => ({ id: t.id, group_label: key })) }, 'Özet görev eklendi. Adını yazın.')
    setSelected([key]); setActive({ key, col: 'name' }); setEditing({ key, col: 'name', text: name })
  }

  function shiftLevel(dir) {
    const update = new Map()
    let warn = null
    selection.forEach(r => {
      if (r.kind === 'summary') {
        const parts = r.key.split(' › ')
        let nextKey
        if (dir < 0) nextKey = parts.length > 1 ? [...parts.slice(0, -2), r.label].join(' › ') : null
        else {
          const siblings = rows.filter(x => x.kind === 'summary' && x.depth === r.depth && x.key.split(' › ').slice(0, -1).join(' › ') === parts.slice(0, -1).join(' › '))
          const prev = siblings[siblings.findIndex(x => x.key === r.key) - 1]
          nextKey = prev ? `${prev.key} › ${r.label}` : null
        }
        if (!nextKey) { warn = dir < 0 ? 'Bu satır zaten en üst düzeyde.' : 'Üstünde altına girebileceği bir görev yok.'; return }
        collectNodeTasks(r.node).forEach(t => update.set(t.id, { id: t.id, group_label: moveGroupPath(resolveGroup(t), r.key, nextKey) }))
        return
      }
      const own = resolveGroup(r.task)
      if (dir < 0) {
        const up = outdentGroup(own)
        if (up) update.set(r.key, { id: r.key, group_label: up }); else warn = 'Bu satır zaten en üst düzeyde.'
        return
      }
      // Üstteki seçili olmayan komşu görev, MS Project'teki gibi özet görevin adını verir.
      let i = rowIndex.get(r.key) - 1
      while (i >= 0 && rows[i].kind === 'task' && selected.includes(rows[i].key)) i -= 1
      const above = rows[i]
      if (!above || above.kind !== 'task') { warn = 'Üstünde altına girebileceği bir görev yok.'; return }
      const key = indentGroup(own, taskLabel(above.task))
      update.set(above.key, { id: above.key, group_label: key })
      update.set(r.key, { id: r.key, group_label: key })
    })
    if (update.size) run({ update: [...update.values()] })
    else if (warn) setMessage({ type: 'error', text: warn })
  }

  function linkTasks(ids, type = 'FS') {
    const touched = new Map()
    let nextDeps = deps
    for (let i = 1; i < ids.length; i += 1) {
      const task_id = ids[i], predecessor_id = ids[i - 1]
      if (nextDeps.some(d => d.task_id === task_id && d.predecessor_id === predecessor_id)) continue
      const mine = nextDeps.filter(d => d.task_id === task_id)
      if (wouldCreateCycle(nextDeps, task_id, [...mine.map(d => d.predecessor_id), predecessor_id])) { setMessage({ type: 'error', text: 'Bu bağ bir döngü oluşturur.' }); return }
      nextDeps = nextDeps.concat({ task_id, predecessor_id, dep_type: type, lag_days: 0 })
      touched.set(task_id, true)
    }
    if (!touched.size) return
    const { update } = schedule(new Map(), { constrained: [...touched.keys()], nextDeps })
    run({ update, deps: [...touched.keys()].map(id => ({ task_id: id, items: nextDeps.filter(d => d.task_id === id).map(({ predecessor_id, dep_type, lag_days }) => ({ predecessor_id, dep_type, lag_days })) })) },
      update.length ? 'Görevler bağlandı, tarihler bağa göre ayarlandı.' : 'Görevler bağlandı.')
  }
  function unlinkTasks() {
    const ids = new Set(selectedTasks.map(t => t.id))
    // Birden çok seçimde aralarındaki, tek seçimde görevin bütün bağları kalkar.
    const drop = deps.filter(d => ids.size > 1 ? ids.has(d.task_id) && ids.has(d.predecessor_id) : ids.has(d.task_id) || ids.has(d.predecessor_id))
    if (!drop.length) { setMessage({ type: 'ok', text: 'Kaldırılacak bağ yok.' }); return }
    const touched = [...new Set(drop.map(d => d.task_id))]
    run({ deps: touched.map(id => ({ task_id: id, items: deps.filter(d => d.task_id === id && !drop.includes(d)).map(({ predecessor_id, dep_type, lag_days }) => ({ predecessor_id, dep_type, lag_days })) })) }, 'Bağ kaldırıldı.')
  }
  function removeTasks() {
    setAskDelete(false)
    const withProgress = selectedTasks.filter(t => Number(t.progress_pct || 0) > 0 || Number(t.total_progress || 0) > 0)
    if (withProgress.length) { setMessage({ type: 'error', text: `"${taskLabel(withProgress[0])}" görevine ilerleme girilmiş, silinemez.` }); return }
    const i = Math.min(...selectedTasks.map(t => rowIndex.get(t.id)))
    run({ remove: selectedTasks.map(t => t.id) }, `${selectedTasks.length} görev silindi. Ctrl+Z ile geri gelir.`)
    setSelected([])
    if (rows[i - 1]) setActive({ key: rows[i - 1].key, col: 'name' })
    focusGrid()
  }
  function moveProject(date) {
    const firstDay = firstStart
    const delta = diffDays(date, firstDay)
    run({
      update: tasks.map(t => ({ id: t.id, planned_start: addDays(t.planned_start, delta), planned_end: addDays(t.planned_end, delta) })),
      project: { start_date: project?.start_date ? addDays(project.start_date, delta) : date, target_date: project?.target_date ? addDays(project.target_date, delta) : null },
    }, `Plan ${Math.abs(delta)} gün ${delta > 0 ? 'ileri' : 'geri'} taşındı.`)
  }
  const firstStart = useMemo(() => tasks.map(t => toKey(t.planned_start)).filter(Boolean).sort()[0] || null, [tasks])

  async function setStatus(task, status) {
    setBusy(true)
    const { error } = await supabase.rpc('set_task_milestone_status', { p_task_id: task.id, p_status: status })
    setBusy(false)
    if (error) { setMessage({ type: 'error', text: error.message }); return }
    setMessage(null)
    await onChanged?.()
  }
  function enterProgress(task) {
    if (Number(task.target_qty || 0) > 0) setProgressTask(task)
    else { setActive({ key: task.id, col: 'pct' }); setEditing({ key: task.id, col: 'pct', text: '' }) }
  }

  // ── Seçim, klavye ──
  function pick(key, col, e) {
    const r = rowIndex.has(key)
    if (r && (e?.ctrlKey || e?.metaKey)) setSelected(s => s.includes(key) ? s.filter(k => k !== key) : [...s, key])
    else if (r && e?.shiftKey && active && rowIndex.has(active.key)) {
      const a = rowIndex.get(active.key), b = rowIndex.get(key)
      setSelected(rows.slice(Math.min(a, b), Math.max(a, b) + 1).map(x => x.key))
      return
    } else setSelected(r ? [key] : [])
    setActive({ key, col })
    showColumn(col)
  }
  function move(dRow, dCol) {
    const i = active ? (active.key === NEW_ROW ? rows.length : rowIndex.get(active.key) ?? 0) : 0
    const j = active ? COLUMNS.findIndex(c => c.key === active.col) : 2
    const ni = Math.min(lineCount - 1, Math.max(0, i + dRow))
    const nj = Math.min(COLUMNS.length - 1, Math.max(0, j + dCol))
    pick(ni === rows.length ? NEW_ROW : rows[ni].key, COLUMNS[nj].key)
    showRow(ni)
  }
  function rowOf(key) { return key === NEW_ROW ? { key: NEW_ROW, kind: 'new' } : rows[rowIndex.get(key)] }
  function canEditCell(row, col) {
    if (!row) return false
    if (row.kind === 'new') return canEdit && col === 'name'
    if (col === 'pct') return canProgress && row.kind === 'task'
    return canEdit && EDITABLE.includes(col) && (row.kind === 'task' || (col === 'name' && row.key !== '_diger'))
  }
  function cellText(row, col) {
    if (row.kind === 'new') return ''
    if (row.kind === 'summary') return col === 'name' ? row.label : ''
    const t = row.task
    return { name: t.task_name, dur: String(daysInclusive(t.planned_start, t.planned_end) || 1), start: formatDate(t.planned_start, { shortYear: true }), end: formatDate(t.planned_end, { shortYear: true }), pred: predecessorText(depsByTask.get(t.id) || [], idMap), res: t.responsible || '' }[col] ?? ''
  }
  function startEdit(key, col, typed) {
    clearTimeout(clickTimer.current)
    const row = rowOf(key)
    if (!canEditCell(row, col)) return
    if (col === 'pct' && Number(row.task.target_qty || 0) > 0) { setProgressTask(row.task); return }
    setMessage(null)
    setEditing({ key, col, text: typed ?? cellText(row, col), typed: typed !== undefined })
  }
  function finishEdit(value, dRow = 0, dCol = 0, unchanged = false) {
    const cell = editing
    setEditing(null)
    if (!cell) return
    const row = rowOf(cell.key)
    const err = unchanged || !row ? null : saveCell(row, cell.col, value)
    if (err) setMessage({ type: 'error', text: err })
    focusGrid()
    if (!err && (dRow || dCol) && cell.key !== NEW_ROW) move(dRow, dCol)
  }
  function onKeyDown(e) {
    clearTimeout(clickTimer.current)
    if (editing || e.target !== scrollRef.current) return
    const mod = e.ctrlKey || e.metaKey
    const k = e.key
    const act = fn => { e.preventDefault(); fn() }
    if (mod && k.toLowerCase() === 'z') return act(e.shiftKey ? redo : undo)
    if (mod && k.toLowerCase() === 'y') return act(redo)
    if (canEdit && e.altKey && e.shiftKey && k === 'ArrowRight') return act(() => shiftLevel(1))
    if (canEdit && e.altKey && e.shiftKey && k === 'ArrowLeft') return act(() => shiftLevel(-1))
    if (canEdit && mod && k === 'F2') return act(() => e.shiftKey ? unlinkTasks() : linkTasks(selectedTasks.map(t => t.id)))
    if (e.shiftKey && k === 'F2') return act(() => selectedTasks.length === 1 && setInfo(selectedTasks[0].id))
    if (k === 'Escape') return act(() => { setMenu(null); setAskDelete(false); if (full) setFull(false) })
    if (mod || e.altKey) return
    if (e.shiftKey && (k === 'ArrowDown' || k === 'ArrowUp') && active && rowIndex.has(active.key)) {
      return act(() => {
        const idx = selected.map(x => rowIndex.get(x)).filter(x => x !== undefined)
        const a = rowIndex.get(active.key)
        const lo = Math.min(...idx, a), hi = Math.max(...idx, a)
        const d = k === 'ArrowDown' ? 1 : -1
        const edge = d > 0 ? (lo < a ? lo + 1 : hi + 1) : (hi > a ? hi - 1 : lo - 1)
        const [f, l] = d > 0 ? (lo < a ? [edge, a] : [a, edge]) : (hi > a ? [a, edge] : [edge, a])
        if (f < 0 || l >= rows.length) return
        setSelected(rows.slice(f, l + 1).map(x => x.key))
        showRow(d > 0 ? l : f)
      })
    }
    const steps = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-15, 0], PageDown: [15, 0], Enter: [1, 0], Home: [0, -99], End: [0, 99] }
    if (steps[k]) return act(() => move(...steps[k]))
    if (k === 'Tab' && active) return act(() => move(0, e.shiftKey ? -1 : 1))
    if (!active) return
    if (k === 'F2') return act(() => startEdit(active.key, active.col))
    if (k === 'Insert' && canEdit) return act(() => addTask())
    if (k === 'Delete' || k === 'Backspace') {
      return act(() => {
        if (!canEdit || !selectedTasks.length) return
        if (active.col === 'pred' || active.col === 'res') { const err = saveCell(rowOf(active.key), active.col, ''); if (err) setMessage({ type: 'error', text: err }) } else if (k === 'Delete') setAskDelete(true)
      })
    }
    if (k.length === 1 && canEditCell(rowOf(active.key), active.col)) act(() => startEdit(active.key, active.col, k))
  }

  function onCellClick(e, key, col) {
    clearTimeout(clickTimer.current)
    if (editing) return
    const again = active && active.key === key && active.col === col && selected.length <= 1 && !e.shiftKey && !e.ctrlKey && !e.metaKey
    pick(key, col, e)
    focusGrid()
    // Seçili hücreye ikinci kez tıklanınca yazma açılır (çift tık görev bilgilerini açar).
    if (again && e.detail === 1) clickTimer.current = setTimeout(() => startEdit(key, col), 280)
  }
  function onCellDouble(key) {
    clearTimeout(clickTimer.current)
    if (rowOf(key)?.kind === 'task') { setEditing(null); setInfo(key) } else if (rowOf(key)) startEdit(key, 'name')
  }
  function openMenu(e, key) {
    if (!rowIndex.has(key)) return
    e.preventDefault()
    if (!selected.includes(key)) pick(key, active?.col || 'name')
    setMenu({ x: Math.min(e.clientX, window.innerWidth - 240), y: Math.min(e.clientY, window.innerHeight - 330) })
  }
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    window.addEventListener('mousedown', close)
    window.addEventListener('wheel', close, true)
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('wheel', close, true) }
  }, [menu])

  // ── Fareyle: çubuk taşıma/uzatma/bağlama, ayırıcı, sütun genişliği ──
  function track(onMove, onEnd) {
    const mv = ev => onMove(ev)
    const up = ev => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); onEnd?.(ev) }
    window.addEventListener('pointermove', mv)
    window.addEventListener('pointerup', up)
  }
  function startBar(e, task, mode) {
    if (e.button !== 0) return
    e.stopPropagation()
    pick(task.id, active?.col || 'name', e)
    focusGrid()
    if (!canEdit) return
    e.preventDefault()
    const x0 = e.clientX, y0 = e.clientY
    const index = rowIndex.get(task.id)
    const box = scrollRef.current.getBoundingClientRect()
    let cur = null
    track(ev => {
      const dy = ev.clientY - y0
      if (mode === 'move' && Math.abs(dy) > ROW_H * 0.7) {
        const i = Math.floor((ev.clientY - box.top - HEADER_H + scrollRef.current.scrollTop) / ROW_H)
        const target = rows[i]
        cur = { id: task.id, mode: 'link', target: target?.kind === 'task' && i !== index ? target.key : null, x: ev.clientX, y: ev.clientY }
      } else {
        const days = Math.round((ev.clientX - x0) / z.pxPerDay)
        cur = { id: task.id, mode, days, x: ev.clientX, y: ev.clientY }
      }
      setDrag(cur)
    }, () => {
      setDrag(null)
      if (!cur) return
      if (cur.mode === 'link') { if (cur.target) linkTasks([task.id, cur.target]); return }
      if (!cur.days) return
      const next = dragDates(task, cur)
      const { update, note } = schedule(new Map([[task.id, next]]), { constrained: mode === 'move' ? [task.id] : [] })
      if (update.length) run({ update }, note); else if (note) setMessage({ type: 'ok', text: note })
    })
  }
  function dragDates(t, d) {
    const { start, end } = datesOf(t)
    if (d.mode === 'end') { const e = addDays(end, d.days); return { start, end: e < start ? start : e } }
    return { start: addDays(start, d.days), end: addDays(end, d.days) }
  }
  function startSplit(e) {
    e.preventDefault()
    const x0 = e.clientX, w0 = leftW
    let w = w0
    track(ev => { w = Math.max(120, Math.min(fullTable, w0 + ev.clientX - x0)); setTableW(w) }, () => store('is-plani-ayirici', w))
  }
  function startColumn(e, col) {
    e.preventDefault(); e.stopPropagation()
    const x0 = e.clientX, w0 = widths[col]
    let next = widths
    track(ev => { next = { ...widths, [col]: Math.max(36, w0 + ev.clientX - x0) }; setWidths(next) }, () => store('is-plani-sutunlar', next))
  }

  const setAll = open => setCollapsed(open ? new Set() : new Set((function keys(nodes) { return nodes.flatMap(n => [n.key, ...keys(n.childList)]) })(tree)))
  const toggle = key => setCollapsed(p => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n })

  // ── Çizim ──
  function cellContent(row, col) {
    if (editing && editing.key === row.key && editing.col === col) {
      if (col === 'pct') return (
        <select className="msp-input" autoFocus aria-label="Durum" defaultValue={row.task.status}
          onKeyDown={e => { if (e.key === 'Escape') { setEditing(null); focusGrid() } }} onBlur={() => setEditing(null)}
          onChange={e => { setEditing(null); setStatus(row.task, e.target.value); focusGrid() }}>
          {[['beklemede', 'Başlamadı'], ['devam_ediyor', 'Devam ediyor'], ['tamamlandi', 'Bitti'], ['askida', 'Askıda'], ['iptal', 'İptal']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      )
      return <CellEditor key={`${row.key}-${col}`} cell={editing} date={col === 'start' || col === 'end' ? toKey(row.task?.[col === 'start' ? 'planned_start' : 'planned_end']) : null}
        indent={col === 'name' && row.depth !== undefined ? row.depth * 16 + 12 : 0} label={COLUMNS.find(c => c.key === col).label} onDone={finishEdit} onCancel={() => { setEditing(null); focusGrid() }} />
    }
    if (row.kind === 'new') return ''
    if (col === 'id') return row.id
    if (row.kind === 'summary') {
      const n = row.node
      if (col === 'name') return (
        <span className="msp-name" style={{ paddingLeft: row.depth * 16 }} title={row.label}>
          <button type="button" tabIndex={-1} className="msp-caret" aria-label={row.open ? 'Alt görevleri gizle' : 'Alt görevleri göster'} aria-expanded={row.open} onClick={e => { e.stopPropagation(); toggle(row.key) }}>{row.open ? '◢' : '▷'}</button>
          {row.label === '_diger' ? 'Diğer' : row.label}
        </span>
      )
      return { dur: n.rangeStart ? `${daysInclusive(n.rangeStart, n.rangeEnd)} gün` : '', start: projectDate(n.rangeStart), end: projectDate(n.rangeEnd), pct: `%${summaryPct(n)}` }[col] || ''
    }
    const t = row.task
    if (col === 'name') return <span className="msp-name" style={{ paddingLeft: row.depth * 16 + 14 }} title={t.task_name}>{taskLabel(t)}</span>
    if (col === 'code') return t.task_code
    if (col === 'dur') return isMilestone(t) && !Number(t.target_qty) ? '0 gün' : `${daysInclusive(t.planned_start, t.planned_end) || ''} gün`
    if (col === 'start') return projectDate(t.planned_start)
    if (col === 'end') return showLate && isTaskLate(t, asOf) ? <span className="msp-late" title="Bitiş tarihi geçti">{projectDate(t.planned_end)}</span> : projectDate(t.planned_end)
    if (col === 'pred') return predecessorText(depsByTask.get(t.id) || [], idMap)
    if (col === 'pct') return `%${Math.round(Number(t.progress_pct || 0))}`
    return t.responsible || ''
  }

  function bar(row) {
    if (!range || row.kind === 'new') return null
    if (row.kind === 'summary') {
      const g = barGeometry(row.node.rangeStart, row.node.rangeEnd, range, z.pxPerDay)
      return g && <div className="msp-summary" style={{ left: g.x, width: g.width }} title={`${row.label} · %${summaryPct(row.node)}`} />
    }
    const t = row.task
    const dragging = drag && drag.id === t.id && drag.mode !== 'link'
    const { start, end } = dragging ? dragDates(t, drag) : datesOf(t)
    const g = barGeometry(start, end, range, z.pxPerDay)
    if (!g) return null
    const pct = Math.min(100, Math.max(0, Number(t.progress_pct || 0)))
    const title = `${taskLabel(t)}\n${projectDate(start)} - ${projectDate(end)}\n%${Math.round(pct)} tamamlandı`
    const target = drag?.mode === 'link' && drag.target === t.id ? ' is-target' : ''
    const tone = critical.has(t.id) ? ' is-critical' : showLate && isTaskLate(t, asOf) ? ' is-late' : ''
    if (isMilestone(t) && !Number(t.target_qty)) return (
      <>
        <span className={`msp-milestone${target}${critical.has(t.id) ? ' is-critical' : ''}`} style={{ left: g.x + g.width / 2 - 7 }} title={title} onPointerDown={e => startBar(e, t, 'move')} onDoubleClick={() => onCellDouble(t.id)} />
        <span className="msp-bar-label" style={{ left: g.x + g.width / 2 + 11 }}>{formatDate(start, { shortYear: true })}</span>
      </>
    )
    return (
      <>
        <div className={`msp-bar${tone}${target}${canEdit ? ' can-edit' : ''}`} style={{ left: g.x, width: g.width }} title={drag ? undefined : title} onPointerDown={e => startBar(e, t, 'move')} onDoubleClick={() => onCellDouble(t.id)}>
          <span className="msp-bar-fill" style={{ width: `${pct}%` }} />
          {canEdit && <span className="msp-bar-end" onPointerDown={e => startBar(e, t, 'end')} />}
        </div>
        {t.responsible && <span className="msp-bar-label" style={{ left: g.x + g.width + 6 }}>{t.responsible}</span>}
      </>
    )
  }

  const arrows = useMemo(() => {
    if (!range) return []
    return deps.map(d => {
      const ti = rowIndex.get(d.task_id), pi = rowIndex.get(d.predecessor_id)
      if (ti === undefined || pi === undefined) return null
      const tb = barGeometry(rows[ti].task.planned_start, rows[ti].task.planned_end, range, z.pxPerDay)
      const pb = barGeometry(rows[pi].task.planned_start, rows[pi].task.planned_end, range, z.pxPerDay)
      if (!tb || !pb) return null
      const type = d.dep_type || 'FS'
      const fromX = type[0] === 'F' ? pb.x + pb.width : pb.x
      const toX = type[1] === 'S' ? tb.x : tb.x + tb.width
      const y1 = pi * ROW_H + ROW_H / 2, y2 = ti * ROW_H + ROW_H / 2
      const down = y2 > y1
      let path
      if (type === 'FS' && toX >= fromX) path = `M${fromX},${y1} H${toX + 5} V${y2 + (down ? -7 : 7)}`
      else if (type === 'FS') path = `M${fromX},${y1} h7 V${y1 + (down ? ROW_H / 2 : -ROW_H / 2)} H${toX - 8} V${y2} H${toX - 1}`
      else if (type[1] === 'S') path = `M${fromX},${y1} H${Math.min(fromX, toX) - 8} V${y2} H${toX - 1}`
      else path = `M${fromX},${y1} H${Math.max(fromX, toX) + 8} V${y2} H${toX + 1}`
      return { key: `${d.predecessor_id}-${d.task_id}`, path, lo: Math.min(ti, pi), hi: Math.max(ti, pi), critical: critical.has(d.task_id) && critical.has(d.predecessor_id) }
    }).filter(Boolean)
  }, [deps, rowIndex, rows, range, z, critical])

  // Düzenlenen satır başka bir kullanıcı tarafından silindiyse yazma alanı kapanır.
  useEffect(() => { if (editing && editing.key !== NEW_ROW && !rowIndex.has(editing.key)) setEditing(null) }, [editing, rowIndex])

  const infoTask = info && byId.get(info)
  const dragTask = drag && byId.get(drag.id)
  const bodyH = Math.max(lineCount * ROW_H, view.height - HEADER_H - 2)
  const visible = []
  for (let i = first; i < last; i += 1) visible.push([i, i === rows.length ? { key: NEW_ROW, kind: 'new' } : rows[i]])
  const menuItem = (label, fn, disabled) => <button type="button" role="menuitem" disabled={disabled} onMouseDown={e => e.stopPropagation()} onClick={() => { setMenu(null); fn(); }}>{label}</button>

  return (
    <div className={`msp-window${full ? ' is-full' : ''}`}>
      <PlanSerit canEdit={canEdit} canProgress={canProgress} canMoveProject={role === ROLE.YONETICI || role === ROLE.MUDUR}
        state={{ zoom, showCritical, showLate, selection, canUndo: history.undo.length > 0, canRedo: history.redo.length > 0, busy, full, firstStart }}
        on={{
          undo, redo, addTask: () => addTask(), addSummary, indent: () => shiftLevel(1), outdent: () => shiftLevel(-1),
          link: () => linkTasks(selectedTasks.map(t => t.id)), unlink: unlinkTasks, info: () => setInfo(selectedTasks[0].id),
          progress: () => enterProgress(selectedTasks[0]), remove: () => setAskDelete(true), zoom: setZoom, critical: setShowCritical, late: setShowLate,
          expandAll: () => setAll(true), collapseAll: () => setAll(false), scrollTo: scrollToSelection, full: () => setFull(v => !v), moveProject,
        }} />
      <div className="msp-scroll" ref={scrollRef} role="table" aria-label="Zaman çizelgesi" tabIndex={0} onKeyDown={onKeyDown}>
        <div style={{ width: leftW + 6 + chartW, position: 'relative' }}>
          <div className="msp-head" role="row" style={{ height: HEADER_H }}>
            <div className="msp-left" style={{ width: leftW }}>
              <div className="msp-cols" style={{ transform: `translateX(${-tableX}px)` }}>
                {columns.map(c => (
                  <div key={c.key} role="columnheader" className={`msp-th${active?.col === c.key ? ' is-active' : ''}`} style={{ width: c.width, justifyContent: c.align === 'right' ? 'flex-end' : undefined }}>
                    {c.label}<i className="msp-resize" onPointerDown={e => startColumn(e, c.key)} />
                  </div>
                ))}
              </div>
            </div>
            <div className="msp-splitter" style={{ left: leftW }} onPointerDown={startSplit} role="separator" aria-label="Tablo genişliği" title="Sürükleyerek tabloyu daralt ya da genişlet" />
            <div className="msp-timescale" style={{ width: chartW }}>
              <div className="msp-tier">{topTier.map(s => <span key={s.key} style={{ left: s.x, width: s.width }}>{s.width >= 26 ? s.label : ''}</span>)}</div>
              <div className="msp-tier is-bottom">{bottomTier.map(s => <span key={s.key} className={s.weekend ? 'is-weekend' : ''} style={{ left: s.x, width: s.width }}>{s.width >= 16 ? s.label : ''}</span>)}</div>
            </div>
          </div>

          <div className="msp-body" style={{ height: bodyH }}>
            <div className="msp-grid" style={{ left: leftW + 6, width: chartW }}>
              {bottomTier.map(s => <span key={s.key} className={s.weekend ? 'is-weekend' : ''} style={{ left: s.x, width: s.width }} />)}
              {todayX !== null && <span className="msp-today" style={{ left: todayX }} title={`Bugün ${formatDate(asOf)}`} />}
            </div>
            <svg className="msp-arrows" style={{ left: leftW + 6 }} width={chartW} height={bodyH} aria-hidden="true">
              <defs>
                <marker id="msp-arrow" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#44546A" /></marker>
                <marker id="msp-arrow-c" markerWidth="7" markerHeight="7" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#C0392B" /></marker>
              </defs>
              {arrows.filter(a => a.hi >= first && a.lo < last).map(a => <path key={a.key} d={a.path} fill="none" stroke={a.critical ? '#C0392B' : '#44546A'} strokeWidth="1" markerEnd={`url(#msp-arrow${a.critical ? '-c' : ''})`} />)}
            </svg>
            {visible.map(([i, row]) => (
              <div key={row.key} role="row" data-task={row.kind === 'task' ? row.key : undefined}
                className={`msp-row${row.kind === 'summary' ? ' is-summary' : ''}${row.kind === 'new' ? ' is-new' : ''}${selected.includes(row.key) ? ' is-selected' : ''}`}
                style={{ top: i * ROW_H, height: ROW_H }} onContextMenu={e => openMenu(e, row.key)}>
                <div className="msp-left" style={{ width: leftW }}>
                  <div className="msp-cols" style={{ transform: `translateX(${-tableX}px)` }}>
                    {columns.map(c => (
                      <div key={c.key} role="cell" className={`msp-td col-${c.key}${active && active.key === row.key && active.col === c.key ? ' is-active' : ''}${row.kind !== 'new' && !canEditCell(row, c.key) ? ' is-fixed' : ''}`}
                        style={{ width: c.width, justifyContent: c.align === 'right' ? 'flex-end' : undefined }}
                        onClick={e => onCellClick(e, row.key, c.key)} onDoubleClick={() => onCellDouble(row.key)}>
                        {row.kind === 'new' && c.key === 'name' && !editing ? <span className="msp-ghost">Yeni görev adı yazın</span> : cellContent(row, c.key)}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="msp-chart" style={{ left: leftW + 6, width: chartW }}>{bar(row)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="msp-hbars">
        <div ref={tableBarRef} style={{ width: leftW }} onScroll={e => setTableX(e.currentTarget.scrollLeft)}><i style={{ width: fullTable }} /></div>
      </div>
      <div className="msp-status">
        {askDelete ? (
          <span role="alertdialog" aria-label="Silme onayı" className="msp-ask">
            {selectedTasks.length === 1 ? `"${taskLabel(selectedTasks[0])}" silinsin mi?` : `Seçili ${selectedTasks.length} görev silinsin mi?`} Aylık plan miktarı girildiyse o da silinir.
            <button type="button" className="is-danger" autoFocus onClick={removeTasks}>Sil</button>
            <button type="button" onClick={() => { setAskDelete(false); focusGrid() }}>Vazgeç</button>
          </span>
        ) : message ? <span className={`is-${message.type}`} role={message.type === 'error' ? 'alert' : 'status'}>{message.text}</span>
          : <span>{busy ? 'Kaydediliyor…' : canEdit ? 'Hazır. Hücreyi seçip yazın, çubuğu sürükleyin, sağ tıkla menüyü açın.' : 'Salt okunur. Görev bilgisi için çift tıklayın.'}</span>}
        <span className="msp-status-right">{tasks.length} görev{firstStart ? ` · ${formatDate(firstStart)} - ${formatDate(tasks.map(t => toKey(t.planned_end)).sort().pop())}` : ''}</span>
      </div>

      {drag && dragTask && (
        <div className="msp-tip" style={{ left: Math.min(drag.x + 14, window.innerWidth - 370), top: drag.y + 16 }}>
          {drag.mode === 'link' ? (drag.target ? `Bağla: ${taskLabel(dragTask)} bitince ${taskLabel(byId.get(drag.target))}` : 'Bağlamak için başka bir çubuğun üstüne bırakın')
            : `${projectDate(dragDates(dragTask, drag).start)} - ${projectDate(dragDates(dragTask, drag).end)} · ${daysInclusive(dragDates(dragTask, drag).start, dragDates(dragTask, drag).end)} gün`}
        </div>
      )}
      {menu && (
        <div className="msp-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          {menuItem('Görev bilgileri…', () => setInfo(selectedTasks[0].id), selectedTasks.length !== 1)}
          {canProgress && menuItem('İlerleme gir…', () => enterProgress(selectedTasks[0]), selectedTasks.length !== 1)}
          {menuItem('Göreve kaydır', scrollToSelection)}
          {canEdit && <>
            <hr />
            {menuItem('Görev ekle', () => addTask())}
            {menuItem('Özet görev ekle', addSummary, !selectedTasks.length)}
            {menuItem('Görevi sil', () => setAskDelete(true), !selectedTasks.length)}
            <hr />
            {menuItem('Girintiyi artır', () => shiftLevel(1))}
            {menuItem('Girintiyi azalt', () => shiftLevel(-1))}
            {menuItem('Görevleri bağla', () => linkTasks(selectedTasks.map(t => t.id)), selectedTasks.length < 2)}
            {menuItem('Bağı kaldır', unlinkTasks, !selectedTasks.length)}
          </>}
        </div>
      )}
      {infoTask && <GorevBilgisi key={infoTask.id} task={infoTask} rowId={idMap.get(infoTask.id)} predText={predecessorText(depsByTask.get(infoTask.id) || [], idMap)} canEdit={canEdit} busy={busy} onSave={saveInfo} onClose={closeInfo} />}
      {progressTask && <ProgressEntryModal task={progressTask} onClose={() => { setProgressTask(null); focusGrid() }} onSaved={() => { setProgressTask(null); setMessage({ type: 'ok', text: 'İlerleme kaydedildi.' }); onChanged?.(); focusGrid() }} />}
    </div>
  )
}

function CellEditor({ cell, date, indent, label, onDone, onCancel }) {
  const [text, setText] = useState(cell.text)
  const ref = useRef(null)
  const dateRef = useRef(null)
  const done = useRef(false)
  useEffect(() => {
    const el = ref.current
    el.focus()
    if (cell.typed) el.setSelectionRange(el.value.length, el.value.length); else el.select()
  }, [cell.typed])
  // Değişmemiş hücre yazılmaz; yalnızca seçim ilerler.
  const finish = (v, r, c) => { if (done.current) return; done.current = true; onDone(v, r, c, !cell.typed && v === cell.text) }
  return (
    <span className="msp-editor" style={{ paddingLeft: indent }} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) finish(text) }}>
      <input ref={ref} className="msp-input" aria-label={label} value={text} onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); finish(text, e.shiftKey ? -1 : 1, 0) }
          if (e.key === 'Tab') { e.preventDefault(); finish(text, 0, e.shiftKey ? -1 : 1) }
          if (e.key === 'Escape') { done.current = true; onCancel() }
        }} />
      {date && (
        <>
          <button type="button" tabIndex={-1} className="msp-date" aria-label="Takvimden seç" onMouseDown={e => e.preventDefault()} onClick={() => dateRef.current?.showPicker?.()}>▾</button>
          <input ref={dateRef} type="date" tabIndex={-1} aria-hidden="true" className="msp-date-native" defaultValue={date} onChange={e => { if (e.target.value) finish(e.target.value) }} />
        </>
      )}
    </span>
  )
}
