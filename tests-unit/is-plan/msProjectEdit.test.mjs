// Gantt Şeması düzenleme kuralları (saf): zincirleme kaydırma, kritik yol, girinti, kod, tarih.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cascadeSchedule, criticalTaskIds, indentGroup, outdentGroup, renameGroupPath, moveGroupPath, insertTaskCode, projectDate, taskCodeBefore, wouldCreateCycle,
} from '../../src/lib/isPlan/msProject.js'

const task = (id, s, e, o = {}) => ({ id, planned_start: s, planned_end: e, progress_pct: 0, status: 'beklemede', ...o })
const fs = (task_id, predecessor_id, o = {}) => ({ task_id, predecessor_id, dep_type: 'FS', lag_days: 0, ...o })
const obj = map => Object.fromEntries(map)

test('cascadeSchedule: bitişik ardıl ileri ve geri birlikte gider, süresi korunur', () => {
  const tasks = [task('a', '2026-12-01', '2026-12-05'), task('b', '2026-12-06', '2026-12-10'), task('c', '2026-12-11', '2026-12-11')]
  const deps = [fs('b', 'a'), fs('c', 'b')]
  assert.deepEqual(obj(cascadeSchedule(tasks, deps, new Map([['a', { start: '2026-12-01', end: '2026-12-08' }]]))), {
    a: { start: '2026-12-01', end: '2026-12-08' }, b: { start: '2026-12-09', end: '2026-12-13' }, c: { start: '2026-12-14', end: '2026-12-14' },
  })
  assert.equal(cascadeSchedule(tasks, deps, new Map([['a', { start: '2026-12-01', end: '2026-12-03' }]])).get('b').start, '2026-12-04')
})

test('cascadeSchedule: arada boşluk varsa ancak bağ bozulunca iter; başlamış görev oynamaz', () => {
  const gap = [task('a', '2026-12-01', '2026-12-05'), task('b', '2026-12-10', '2026-12-12')]
  assert.equal(cascadeSchedule(gap, [fs('b', 'a')], new Map([['a', { start: '2026-12-01', end: '2026-12-08' }]])).has('b'), false)
  assert.equal(cascadeSchedule(gap, [fs('b', 'a')], new Map([['a', { start: '2026-12-01', end: '2026-12-14' }]])).get('b').start, '2026-12-15')
  const started = [gap[0], task('b', '2026-12-06', '2026-12-12', { progress_pct: 20 })]
  assert.equal(cascadeSchedule(started, [fs('b', 'a')], new Map([['a', { start: '2026-12-01', end: '2026-12-09' }]])).has('b'), false)
})

test('kritik yol: bitişe bolluksuz zincir; paralel kısa iş dışarıda', () => {
  const tasks = [task('a', '2026-12-01', '2026-12-05'), task('b', '2026-12-06', '2026-12-10'), task('x', '2026-12-01', '2026-12-02')]
  assert.deepEqual([...criticalTaskIds(tasks, [fs('b', 'a')])].sort(), ['a', 'b'])
  assert.equal(wouldCreateCycle([fs('b', 'a')], 'a', ['b']), true)
})

test('girinti, özet adı ve taşıma grup yolunu günceller', () => {
  assert.equal(indentGroup('Mekanik', 'Kazık'), 'Mekanik › Kazık')
  assert.equal(outdentGroup('Mekanik › Kazık'), 'Mekanik')
  assert.equal(outdentGroup('Mekanik'), null)
  assert.equal(renameGroupPath('Mekanik › Kazık › A', 'Mekanik › Kazık', 'Temel'), 'Mekanik › Temel › A')
  assert.equal(renameGroupPath('Mekanik2', 'Mekanik', 'X'), 'Mekanik2')
  assert.equal(moveGroupPath('A › B › C', 'A › B', 'B'), 'B › C')
})

test('yeni görev kodu: sonda bir sonraki, arada alt kod, hep benzersiz', () => {
  assert.equal(insertTaskCode('1.3', ['1.1', '1.2', '1.3'], ['1.1', '1.2', '1.3']), '1.4')
  assert.equal(insertTaskCode('1.2', ['1.1', '1.2', '1.3'], ['1.1', '1.2', '1.3', '1.2.1']), '1.2.2')
  assert.equal(insertTaskCode('1.3', ['1.3'], ['1.3', '1.4']), '1.5')
  assert.equal(projectDate('2026-12-22'), 'Sal 22.12.26')
})

test('taskCodeBefore: araya alt kod, başa bir küçük kod, yer yoksa altına', () => {
  assert.equal(taskCodeBefore('1.3', ['1.1', '1.2', '1.3'], ['1.1', '1.2', '1.3']), '1.2.1')
  assert.equal(taskCodeBefore('1.1', ['1.1', '1.2'], ['1.1', '1.2']), '1.0')
  assert.equal(taskCodeBefore('1.0', ['1.0', '1.1'], ['1.0', '1.1']), '1.0.1')
})
