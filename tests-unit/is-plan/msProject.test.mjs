// MS Project düzenli zaman çizelgesinin saf hesapları (node:test).
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  flattenTree, taskIdMap, predecessorText, durationText, isMilestone, chartRange, headerTier, barGeometry, ZOOM_LEVELS,
} from '../../src/lib/isPlan/msProject.js'

const tree = [{
  key: 'A', label: 'A', depth: 0, tasks: [{ id: 't1' }, { id: 't2' }],
  childList: [{ key: 'A›B', label: 'B', depth: 1, tasks: [{ id: 't3' }], childList: [] }],
}]

test('flattenTree: MS Project gibi sıra numarası; kapalı özet alt satırları gizler ama numara korur', () => {
  assert.deepEqual(flattenTree(tree).map(r => [r.kind, r.id]), [['summary', 1], ['task', 2], ['task', 3], ['summary', 4], ['task', 5]])
  assert.deepEqual(flattenTree(tree, new Set(['A'])).map(r => r.id), [1])
  assert.deepEqual(flattenTree(tree, new Set(['A›B'])).map(r => r.id), [1, 2, 3, 4])
  assert.deepEqual([...taskIdMap(tree)], [['t1', 2], ['t2', 3], ['t3', 5]])
})

test('predecessorText: 3; 2SS+4 g; 5FS-1 g', () => {
  const ids = taskIdMap(tree)
  assert.equal(predecessorText([
    { predecessor_id: 't2', dep_type: 'FS', lag_days: 0 },
    { predecessor_id: 't1', dep_type: 'SS', lag_days: 4 },
    { predecessor_id: 't3', dep_type: 'FS', lag_days: -1 },
    { predecessor_id: 'yok', dep_type: 'FS', lag_days: 0 },
  ], ids), '3; 2SS+4 g; 5FS-1 g')
})

test('süre, kilometre taşı, aralık, başlık ve çubuk', () => {
  assert.equal(durationText('2026-10-01', '2026-10-20'), '20 gün')
  assert.equal(durationText(null, '2026-10-20'), '—')
  assert.equal(isMilestone({ planned_start: '2027-03-20', planned_end: '2027-03-20' }), true)
  assert.equal(isMilestone({ planned_start: '2027-03-20', planned_end: '2027-03-21' }), false)
  const r = chartRange(['2026-10-07', '2026-10-20'], 'hafta', '2026-10-10')
  assert.equal(r.start, '2026-09-28') // pazartesiye hizalı, 7 gün pay
  assert.equal(r.end.length, 10)
  const months = headerTier(chartRange(['2026-10-15', '2026-12-10'], 'ay'), 'month', ZOOM_LEVELS.ay.pxPerDay)
  assert.deepEqual(months.map(m => m.label), ['Eki', 'Kas', 'Ara'])
  assert.deepEqual(barGeometry('2026-09-29', '2026-09-30', r, 10), { x: 10, width: 20 })
})

import { parseDuration, endFromDuration, parseDateInput, parsePredecessors, wouldCreateCycle, nextTaskCode } from '../../src/lib/isPlan/msProject.js'

test('düzenleme: süre, bitiş, tarih girişi', () => {
  assert.equal(parseDuration('12 gün'), 12)
  assert.equal(parseDuration('5'), 5)
  assert.equal(parseDuration('0'), null)
  assert.equal(parseDuration('abc'), null)
  assert.equal(endFromDuration('2026-10-01', 1), '2026-10-01')
  assert.equal(endFromDuration('2026-10-01', 20), '2026-10-20')
  assert.equal(parseDateInput('01.10.26'), '2026-10-01')
  assert.equal(parseDateInput('1.10.2026'), '2026-10-01')
  assert.equal(parseDateInput('2026-10-01'), '2026-10-01')
  assert.equal(parseDateInput('31.02.26'), null)
  assert.equal(parseDateInput('x'), null)
})

test('düzenleme: öncül metni ayrıştırma ve döngü', () => {
  const map = new Map([[2, 'a'], [3, 'b'], [5, 'c']])
  assert.deepEqual(parsePredecessors('3; 5SS+2 g; 2FS-1', map, 9).deps, [
    { predecessor_id: 'b', dep_type: 'FS', lag_days: 0 },
    { predecessor_id: 'c', dep_type: 'SS', lag_days: 2 },
    { predecessor_id: 'a', dep_type: 'FS', lag_days: -1 },
  ])
  assert.deepEqual(parsePredecessors('', map, 9).deps, [])
  assert.match(parsePredecessors('9', map, 9).error, /kendisinin/)
  assert.match(parsePredecessors('7', map, 9).error, /yok/)
  assert.match(parsePredecessors('3; 3', map, 9).error, /iki kez/)
  assert.match(parsePredecessors('3XX', map, 9).error, /anlaşılamadı/)
  // a ← b ← c (c, b'nin öncülü; b, a'nın öncülü): a'yı c'nin ardılı yapmak döngü.
  const deps = [{ task_id: 'b', predecessor_id: 'a' }, { task_id: 'c', predecessor_id: 'b' }]
  assert.equal(wouldCreateCycle(deps, 'a', ['c']), true)
  assert.equal(wouldCreateCycle(deps, 'c', ['a']), false)
  assert.equal(wouldCreateCycle([], 'a', ['b']), false)
})

test('düzenleme: sonraki görev kodu', () => {
  assert.equal(nextTaskCode(['2.1', '2.2', '2.10']), '2.11')
  assert.equal(nextTaskCode(['M1', 'M2']), 'M3')
  assert.equal(nextTaskCode([]), 'Y1')
  assert.equal(nextTaskCode(['x', 'Y1']), 'Y2')
})
