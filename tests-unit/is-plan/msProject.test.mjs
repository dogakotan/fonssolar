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
