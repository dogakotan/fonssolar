// MS Project düzenindeki zaman çizelgesi için saf hesaplar (React'e bağlı değil, birim testli).
import { addDays, addMonths, daysInclusive, diffDays, formatMonthLong, startOfMonth, startOfWeek, toKey, weekday } from './dates.js'

// Ölçek seçenekleri: gün başına piksel ve iki katlı başlığın birimleri.
export const ZOOM_LEVELS = {
  gun: { label: 'Gün', pxPerDay: 24, top: 'weekLong', bottom: 'dayInitial' },
  hafta: { label: 'Hafta', pxPerDay: 7, top: 'month', bottom: 'week' },
  ay: { label: 'Ay', pxPerDay: 2.2, top: 'year', bottom: 'month' },
}

const MONTH_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']

// Grup ağacını (buildGroupTree) MS Project gibi düz satır listesine açar.
// Her satıra sıra numarası (Kimlik) verilir; kapalı özet satırlarının altı atlanır ama
// numaralar sabit kalsın diye kapalı dallar da sayılır.
export function flattenTree(nodes, collapsed = new Set()) {
  const rows = []
  let id = 0
  function walk(node, hidden) {
    id += 1
    const open = !collapsed.has(node.key)
    if (!hidden) rows.push({ kind: 'summary', id, key: node.key, label: node.label, depth: node.depth, open, node })
    node.tasks.forEach(task => {
      id += 1
      if (!hidden && open) rows.push({ kind: 'task', id, key: task.id, depth: node.depth + 1, task })
    })
    node.childList.forEach(child => walk(child, hidden || !open))
  }
  nodes.forEach(n => walk(n, false))
  return rows
}

// Görev kimliği → satır numarası (öncül metni için; kapalı dallardaki görevler de dahil).
export function taskIdMap(nodes) {
  const map = new Map()
  let id = 0
  function walk(node) {
    id += 1
    node.tasks.forEach(task => { id += 1; map.set(task.id, id) })
    node.childList.forEach(walk)
  }
  nodes.forEach(walk)
  return map
}

// "5FS+2 g" biçiminde öncül metni. FS ve sıfır gecikme MS Project'teki gibi yalnız numara.
export function predecessorText(deps, idMap) {
  return deps
    .map(d => {
      const n = idMap.get(d.predecessor_id)
      if (!n) return null
      const type = d.dep_type && d.dep_type !== 'FS' ? d.dep_type : ''
      const lag = Number(d.lag_days || 0)
      const lagText = lag ? `${type ? '' : 'FS'}${lag > 0 ? '+' : ''}${lag} g` : ''
      return `${n}${type}${lagText}`
    })
    .filter(Boolean)
    .join('; ')
}

export function durationText(start, end) {
  const d = daysInclusive(start, end)
  return d ? `${d} gün` : '—'
}

// Kilometre taşı: miktarsız ve tek günlük (ya da başlangıç = bitiş) görev.
export function isMilestone(task) {
  const s = toKey(task.planned_start)
  const e = toKey(task.planned_end)
  return Boolean(s && e && s === e)
}

// Çizelgenin gün aralığı: tüm tarihler + iki yanda pay; ölçeğe göre hafta/ay başına hizalı.
export function chartRange(keys, zoom, asOf) {
  const list = keys.map(toKey).filter(Boolean)
  if (asOf) list.push(asOf)
  if (!list.length) return null
  list.sort()
  let start = addDays(list[0], -7)
  let end = addDays(list[list.length - 1], 14)
  if (zoom === 'ay') { start = startOfMonth(start); end = addDays(addMonths(end, 1), -1) }
  else { start = startOfWeek(start); end = addDays(startOfWeek(end), 6) }
  return { start, end, days: diffDays(end, start) + 1 }
}

// Başlık katmanları: [{ key, label, x, width }] (piksel).
export function headerTier(range, unit, pxPerDay) {
  const out = []
  let cur = range.start
  while (cur <= range.end) {
    let next
    let label
    if (unit === 'day') {
      next = addDays(cur, 1)
      label = String(Number(cur.slice(8, 10)))
    } else if (unit === 'dayInitial') {
      next = addDays(cur, 1)
      label = 'PPSÇPCC'[weekday(cur)]
    } else if (unit === 'weekLong') {
      next = addDays(startOfWeek(cur), 7)
      label = `${Number(cur.slice(8, 10))} ${MONTH_SHORT[Number(cur.slice(5, 7)) - 1]} '${cur.slice(2, 4)}`
    } else if (unit === 'week') {
      next = addDays(startOfWeek(cur), 7)
      label = `${cur.slice(8, 10)}.${cur.slice(5, 7)}`
    } else if (unit === 'month') {
      next = addMonths(cur, 1)
      label = pxPerDay >= 6 ? formatMonthLong(cur) : MONTH_SHORT[Number(cur.slice(5, 7)) - 1]
    } else {
      next = `${Number(cur.slice(0, 4)) + 1}-01-01`
      label = cur.slice(0, 4)
    }
    const segEnd = next > range.end ? addDays(range.end, 1) : next
    out.push({ key: `${unit}-${cur}`, label, x: diffDays(cur, range.start) * pxPerDay, width: diffDays(segEnd, cur) * pxPerDay, weekend: unit.startsWith('day') && [0, 6].includes(weekday(cur)) })
    cur = next
  }
  return out
}

// Çubuk konumu (piksel): başlangıç gününün solu → bitiş gününün sağı.
export function barGeometry(start, end, range, pxPerDay) {
  const s = toKey(start)
  const e = toKey(end)
  if (!s || !e || !range) return null
  const x = diffDays(s, range.start) * pxPerDay
  const width = Math.max(pxPerDay, (diffDays(e, s) + 1) * pxPerDay)
  return { x, width }
}

// ── Düzenleme yardımcıları (saf) ──

// Süre metni: "12", "12 gün", "12g", "12 d" → 12; geçersizse null. En az 1 gün.
export function parseDuration(text) {
  const m = /^\s*(\d+)\s*(g|gün|gun|d)?\s*$/i.exec(String(text ?? ''))
  if (!m) return null
  const n = Number(m[1])
  return n >= 1 ? n : null
}

// Başlangıç + süre (dahil gün) → bitiş. Süre 1 gün = başlangıçla aynı gün.
export function endFromDuration(start, days) {
  const s = toKey(start)
  return s && days >= 1 ? addDays(s, days - 1) : null
}

// Tarih metni: "gg.aa.yy", "gg.aa.yyyy" veya "YYYY-MM-DD" → "YYYY-MM-DD"; geçersizse null.
export function parseDateInput(text) {
  const t = String(text ?? '').trim().replace(/^[a-zçğıöşü]+\.?\s+/i, '') // "Sal 22.12.26" da kabul
  if (toKey(t)) return toKey(t)
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(t)
  if (!m) return null
  const year = m[3].length === 2 ? `20${m[3]}` : m[3]
  return toKey(`${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`)
}

// "3; 5SS+2; 7FS-1 g" → [{ rowId, dep_type, lag_days }]. Hata varsa { error }.
// rowId = tablodaki Kimlik numarası; taskByRowId: Map(Kimlik → görev uuid).
export function parsePredecessors(text, taskByRowId, selfRowId) {
  const out = []
  const seen = new Set()
  const parts = String(text ?? '').split(/[;,]/).map(s => s.trim()).filter(Boolean)
  for (const part of parts) {
    const m = /^(\d+)\s*(FS|SS|FF|SF)?\s*(?:([+-])\s*(\d+)\s*(?:g|gün|gun|d)?)?$/i.exec(part)
    if (!m) return { error: `"${part}" anlaşılamadı. Örnek: 3; 5SS+2 g` }
    const rowId = Number(m[1])
    if (rowId === selfRowId) return { error: 'Bir görev kendisinin öncülü olamaz.' }
    const predecessorId = taskByRowId.get(rowId)
    if (!predecessorId) return { error: `${rowId} numaralı bir görev yok (özet satırlar öncül olamaz).` }
    if (seen.has(predecessorId)) return { error: `${rowId} iki kez yazılmış.` }
    seen.add(predecessorId)
    const lag = m[4] ? Number(m[4]) * (m[3] === '-' ? -1 : 1) : 0
    out.push({ predecessor_id: predecessorId, dep_type: (m[2] || 'FS').toUpperCase(), lag_days: lag })
  }
  return { deps: out }
}

// Yeni öncül kümesi döngü yaratır mı? deps: mevcut tüm bağlar; taskId'nin öncülleri newPredIds ile değişir.
export function wouldCreateCycle(deps, taskId, newPredIds) {
  const preds = new Map()
  deps.forEach(d => {
    if (d.task_id === taskId) return
    if (!preds.has(d.task_id)) preds.set(d.task_id, [])
    preds.get(d.task_id).push(d.predecessor_id)
  })
  preds.set(taskId, newPredIds)
  // taskId'den öncüllere doğru gidilirken tekrar taskId'ye varılırsa döngü.
  const stack = [...newPredIds]
  const visited = new Set()
  while (stack.length) {
    const cur = stack.pop()
    if (cur === taskId) return true
    if (visited.has(cur)) continue
    visited.add(cur)
    ;(preds.get(cur) || []).forEach(p => stack.push(p))
  }
  return false
}

// Grup içinde bir sonraki görev kodu: "2.3" varsa "2.4"; kodlar sayısal değilse "Y1", "Y2"… (benzersiz).
export function nextTaskCode(codes) {
  const taken = new Set(codes.map(c => String(c || '').trim()))
  const numeric = [...taken].map(c => /^(.*?)(\d+)$/.exec(c)).filter(Boolean)
  if (numeric.length) {
    const last = numeric.sort((a, b) => Number(a[2]) - Number(b[2])).pop()
    let n = Number(last[2])
    let code
    do { n += 1; code = `${last[1]}${n}` } while (taken.has(code))
    return code
  }
  let i = 1
  while (taken.has(`Y${i}`)) i += 1
  return `Y${i}`
}

// ── MS Project davranışları (saf): bağlı görevleri kaydırma, kritik yol, girinti ──

// Bağın ardıl görevi izin verdiği en erken başlangıç. dur: ardılın gün sayısı.
function earliestStart(dep, pred, dur) {
  const lag = Number(dep.lag_days || 0)
  switch (dep.dep_type || 'FS') {
    case 'SS': return addDays(pred.start, lag)
    case 'FF': return addDays(pred.end, lag - dur + 1)
    case 'SF': return addDays(pred.start, lag - dur + 1)
    default: return addDays(pred.end, 1 + lag)
  }
}

// Bir ya da birkaç görevin tarihi değişince ardılları da kaydırır (MS Project "otomatik zamanlama").
// Öncülüne bitişik duran ardıl onunla birlikte ileri ve geri gider; arada boşluk varsa yalnızca bağ
// bozulursa ileri itilir. Başlamış veya bitmiş görev yerinden oynatılmaz.
// changes: Map(id → {start,end}); constrained: kendi öncüllerine göre de denetlenecek görevler.
// Dönüş: Map(id → {start,end}), değişenler dahil.
export function cascadeSchedule(tasks, deps, changes, constrained = []) {
  const before = new Map()
  tasks.forEach(t => { const s = toKey(t.planned_start), e = toKey(t.planned_end); if (s && e) before.set(t.id, { start: s, end: e }) })
  const byId = new Map(tasks.map(t => [t.id, t]))
  const now = new Map(before)
  const out = new Map()
  changes.forEach((v, id) => { now.set(id, v); out.set(id, v) })
  const predsOf = new Map(), succOf = new Map()
  deps.forEach(d => {
    if (!predsOf.has(d.task_id)) predsOf.set(d.task_id, [])
    predsOf.get(d.task_id).push(d)
    if (!succOf.has(d.predecessor_id)) succOf.set(d.predecessor_id, [])
    succOf.get(d.predecessor_id).push(d.task_id)
  })
  const limit = (id, map, dur) => {
    let max = null
    ;(predsOf.get(id) || []).forEach(d => {
      const p = map.get(d.predecessor_id)
      if (!p) return
      const s = earliestStart(d, p, dur)
      if (!max || s > max) max = s
    })
    return max
  }
  const queue = [...constrained]
  changes.forEach((_, id) => (succOf.get(id) || []).forEach(s => queue.push(s)))
  let guard = 0
  while (queue.length && guard < 20000) {
    guard += 1
    const id = queue.shift()
    const cur = now.get(id)
    const task = byId.get(id)
    if (!cur || !task) continue
    if (Number(task.progress_pct || 0) > 0 || ['tamamlandi', 'iptal'].includes(task.status)) continue
    const dur = diffDays(cur.end, cur.start) + 1
    const newLimit = limit(id, now, dur)
    if (!newLimit) continue
    const orig = before.get(id)
    const oldLimit = constrained.includes(id) ? null : limit(id, before, dur)
    const driven = !changes.has(id) && oldLimit && orig && orig.start === oldLimit
    const start = driven ? newLimit : (cur.start < newLimit ? newLimit : cur.start)
    if (start === cur.start) continue
    const v = { start, end: addDays(start, dur - 1) }
    now.set(id, v)
    out.set(id, v)
    ;(succOf.get(id) || []).forEach(s => queue.push(s))
  }
  return out
}

// Kritik yol: bağ zinciri proje bitişine bolluksuz ulaşan görevler (bolluk = 0 gün).
export function criticalTaskIds(tasks, deps) {
  const span = new Map()
  tasks.forEach(t => { const s = toKey(t.planned_start), e = toKey(t.planned_end); if (s && e) span.set(t.id, { start: s, end: e }) })
  if (!span.size) return new Set()
  const finish = [...span.values()].map(v => v.end).sort().pop()
  const succ = new Map()
  deps.forEach(d => { if (!succ.has(d.predecessor_id)) succ.set(d.predecessor_id, []); succ.get(d.predecessor_id).push(d) })
  const memo = new Map()
  function slack(id, trail) {
    if (memo.has(id)) return memo.get(id)
    if (trail.has(id)) return 0
    trail.add(id)
    const me = span.get(id)
    let best = diffDays(finish, me.end)
    ;(succ.get(id) || []).forEach(d => {
      const s = span.get(d.task_id)
      if (!s) return
      const gap = diffDays(s.start, earliestStart(d, me, diffDays(s.end, s.start) + 1))
      best = Math.min(best, Math.max(0, gap) + slack(d.task_id, trail))
    })
    trail.delete(id)
    memo.set(id, best)
    return best
  }
  return new Set([...span.keys()].filter(id => slack(id, new Set()) <= 0))
}

const PATH_SEP = ' › '
// Girinti artır: görev, üstündeki görevle birlikte o görevin adını taşıyan yeni bir özet görevin altına girer.
export function indentGroup(groupLabel, previousTaskName) {
  return [groupLabel, String(previousTaskName || '').replaceAll('›', '-').trim()].filter(Boolean).join(PATH_SEP)
}
// Girinti azalt: bir üst özet görevin altına çıkar; en üstteyse null.
export function outdentGroup(groupLabel) {
  const parts = String(groupLabel || '').split(PATH_SEP).filter(Boolean)
  return parts.length > 1 ? parts.slice(0, -1).join(PATH_SEP) : null
}
// Özet görevin adı değişince altındaki görevlerin yeni grup yolu.
export function renameGroupPath(groupLabel, oldKey, newName) {
  if (groupLabel !== oldKey && !String(groupLabel).startsWith(oldKey + PATH_SEP)) return groupLabel
  const parts = oldKey.split(PATH_SEP)
  parts[parts.length - 1] = newName
  return parts.join(PATH_SEP) + String(groupLabel).slice(oldKey.length)
}
// Bir özet görevi (alt dallarıyla) başka bir yola taşır: "A › B › C" içinde "A › B" → "B" gibi.
export function moveGroupPath(groupLabel, oldKey, newKey) {
  if (groupLabel !== oldKey && !String(groupLabel).startsWith(oldKey + PATH_SEP)) return groupLabel
  return newKey + String(groupLabel).slice(oldKey.length)
}

// Seçili görevin hemen altına girecek yeni görevin kodu: sondaysa "1.3" → "1.4",
// aradaysa "1.2" → "1.2.1" (kod sırası 1.2, 1.2.1, 1.3 olur). groupCodes ekrandaki sırada.
export function insertTaskCode(afterCode, groupCodes, allCodes) {
  const taken = new Set(allCodes.map(c => String(c || '').trim()))
  const after = String(afterCode || '').trim()
  const isLast = !after || String(groupCodes[groupCodes.length - 1] || '').trim() === after
  if (!isLast) {
    let n = 1
    while (taken.has(`${after}.${n}`)) n += 1
    return `${after}.${n}`
  }
  const base = nextTaskCode(groupCodes.length ? groupCodes : allCodes)
  if (!taken.has(base)) return base
  const m = /^(.*?)(\d+)$/.exec(base)
  let n = m ? Number(m[2]) : 1
  const prefix = m ? m[1] : `${base}.`
  while (taken.has(`${prefix}${n}`)) n += 1
  return `${prefix}${n}`
}

// Seçili görevin hemen üstüne girecek kod: "1.2" ile "1.3" arasına "1.2.1"; grubun ilkiyse "1.1" → "1.0".
// Üste sığacak kod yoksa altına girecek kod döner.
export function taskCodeBefore(beforeCode, groupCodes, allCodes) {
  const taken = new Set(allCodes.map(c => String(c || '').trim()))
  const before = String(beforeCode || '').trim()
  const i = groupCodes.findIndex(c => String(c || '').trim() === before)
  if (i > 0) return insertTaskCode(groupCodes[i - 1], groupCodes, allCodes)
  const m = /^(.*?)(\d+)$/.exec(before)
  if (m && Number(m[2]) > 0) {
    const code = `${m[1]}${Number(m[2]) - 1}`
    if (!taken.has(code)) return code
  }
  return insertTaskCode(beforeCode, groupCodes, allCodes)
}

const WEEKDAY_SHORT = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt']
// MS Project tarih biçimi: "Sal 22.12.26".
export function projectDate(value) {
  const k = toKey(value)
  if (!k) return ''
  return `${WEEKDAY_SHORT[weekday(k)]} ${k.slice(8, 10)}.${k.slice(5, 7)}.${k.slice(2, 4)}`
}
