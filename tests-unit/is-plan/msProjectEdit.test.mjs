// Gantt Şeması düzenleme kuralları (saf): zincirleme kaydırma, kritik yol, girinti, kod, tarih.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cascadeSchedule, criticalTaskIds, indentGroup, outdentGroup, renameGroupPath, moveGroupPath, codeBetween, parseClipboard, projectDate, wouldCreateCycle,
} from '../../src/lib/isPlan/msProject.js'
import { addWorkdays, nextWorkday, prevWorkday, workdaysBetween, workdaysInclusive } from '../../src/lib/isPlan/workdays.js'

const task = (id, s, e, o = {}) => ({ id, planned_start: s, planned_end: e, progress_pct: 0, status: 'beklemede', ...o })
const fs = (task_id, predecessor_id, o = {}) => ({ task_id, predecessor_id, dep_type: 'FS', lag_days: 0, ...o })
const obj = map => Object.fromEntries(map)

test('iş günü: cumartesi çalışılır, pazar atlanır', () => {
  assert.equal(workdaysInclusive('2026-12-21', '2026-12-27'), 6)
  assert.equal(workdaysInclusive('2026-12-25', '2026-12-28'), 3)
  assert.equal(workdaysInclusive('2026-12-27', '2026-12-27'), 1) // yalnız pazar: en az 1
  assert.equal(nextWorkday('2026-12-27'), '2026-12-28')
  assert.equal(prevWorkday('2026-12-27'), '2026-12-26')
  assert.equal(addWorkdays('2026-12-26', 1), '2026-12-28')
  assert.equal(addWorkdays('2026-12-28', -1), '2026-12-26')
  assert.equal(workdaysBetween('2026-12-26', '2026-12-28'), 1)
  assert.equal(workdaysBetween('2026-12-28', '2026-12-26'), -1)
  for (let n = 1; n < 40; n += 1) assert.equal(workdaysInclusive('2026-12-23', addWorkdays('2026-12-23', n - 1)), n)
})

test('cascadeSchedule: bitişik ardıl ileri ve geri birlikte gider, iş günü süresi korunur', () => {
  // a 1-5 Ara (Sal-Cmt), b 7-9 Ara (Pzt-Çar), c 10 Ara
  const tasks = [task('a', '2026-12-01', '2026-12-05'), task('b', '2026-12-07', '2026-12-09'), task('c', '2026-12-10', '2026-12-10')]
  const deps = [fs('b', 'a'), fs('c', 'b')]
  assert.deepEqual(obj(cascadeSchedule(tasks, deps, new Map([['a', { start: '2026-12-01', end: '2026-12-09' }]]))), {
    a: { start: '2026-12-01', end: '2026-12-09' }, b: { start: '2026-12-10', end: '2026-12-12' }, c: { start: '2026-12-14', end: '2026-12-14' },
  })
  assert.equal(cascadeSchedule(tasks, deps, new Map([['a', { start: '2026-12-01', end: '2026-12-02' }]])).get('b').start, '2026-12-03')
})

test('cascadeSchedule: arada boşluk varsa ancak bağ bozulunca iter; başlamış görev oynamaz', () => {
  const gap = [task('a', '2026-12-01', '2026-12-04'), task('b', '2026-12-10', '2026-12-11')]
  assert.equal(cascadeSchedule(gap, [fs('b', 'a')], new Map([['a', { start: '2026-12-01', end: '2026-12-08' }]])).has('b'), false)
  assert.equal(cascadeSchedule(gap, [fs('b', 'a')], new Map([['a', { start: '2026-12-01', end: '2026-12-12' }]])).get('b').start, '2026-12-14')
  const started = [gap[0], task('b', '2026-12-07', '2026-12-11', { progress_pct: 20 })]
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

test('codeBetween: iki komşunun arasında, sıralı ve benzersiz', () => {
  assert.equal(codeBetween('1.3', null, ['1.1', '1.2', '1.3']), '1.4')
  assert.equal(codeBetween('1.3', null, ['1.3', '1.4']), '1.5')
  assert.equal(codeBetween('1.2', '1.3', ['1.2', '1.3']), '1.2.1')
  assert.equal(codeBetween('1.2.1', '1.3', ['1.2', '1.2.1', '1.3']), '1.2.2')
  assert.equal(codeBetween(null, '1.3', ['1.3']), '1.2')
  assert.equal(codeBetween(null, null, []), 'Y1')
  // Aynı yere üst üste 40 kez Insert: her kod bir öncekinin önünde, alt sınırın ardında.
  const less = (a, b) => a.localeCompare(b, 'tr', { numeric: true }) < 0
  for (const lo of ['1.2', null]) {
    let hi = '1.3'
    const all = ['1.2', '1.3']
    for (let i = 0; i < 40; i += 1) {
      const c = codeBetween(lo, hi, all)
      assert.ok(!all.includes(c) && less(c, hi) && (!lo || less(lo, c)), `${lo} < ${c} < ${hi}`)
      all.push(c); hi = c
    }
  }
  assert.equal(projectDate('2026-12-22'), 'Sal 22.12.26')
})

test('parseClipboard: Excel satırları; boş satırlar atılır', () => {
  assert.deepEqual(parseClipboard('Kazı\t5 gün\r\n\r\nSerim\t\r\n'), [['Kazı', '5 gün'], ['Serim', '']])
})
