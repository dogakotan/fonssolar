// MS Project düzenindeki zaman çizelgesi için saf hesaplar (React'e bağlı değil, birim testli).
import { addDays, addMonths, daysInclusive, diffDays, formatMonthLong, startOfMonth, startOfWeek, toKey, weekday } from './dates.js'

// Ölçek seçenekleri: gün başına piksel ve iki katlı başlığın birimleri.
export const ZOOM_LEVELS = {
  gun: { label: 'Gün', pxPerDay: 26, top: 'month', bottom: 'day' },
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
    out.push({ key: `${unit}-${cur}`, label, x: diffDays(cur, range.start) * pxPerDay, width: diffDays(segEnd, cur) * pxPerDay, weekend: unit === 'day' && [0, 6].includes(weekday(cur)) })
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
  const t = String(text ?? '').trim()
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
