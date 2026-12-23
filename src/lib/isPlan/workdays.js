// İş günü takvimi (saf). Sahada pazartesi-cumartesi çalışılır, yalnızca pazar atlanır.
// Süre her yerde iş günüdür; pazara denk gelen eski tarihler olduğu gibi gösterilir, dokunulunca iş gününe oturur.
import { addDays, dayNumber, toKey, weekday } from './dates.js'

export const WORK_WEEK = 6
export const isWorkday = key => weekday(key) !== 0

// Günün kendisi ya da sonraki / önceki iş günü.
export function nextWorkday(key) {
  let k = toKey(key)
  while (!isWorkday(k)) k = addDays(k, 1)
  return k
}
export function prevWorkday(key) {
  let k = toKey(key)
  while (!isWorkday(k)) k = addDays(k, -1)
  return k
}

// n iş günü ilerisi (eksiyse gerisi); n = 0 ise günün kendisi ya da sonraki iş günü.
export function addWorkdays(key, n) {
  if (!n) return nextWorkday(key)
  const step = n > 0 ? 1 : -1
  let k = toKey(key)
  for (let left = Math.abs(n); left > 0;) {
    k = addDays(k, step)
    if (isWorkday(k)) left -= 1
  }
  return k
}

// Pazartesi 1970-01-05'ten bu yana, günün başına kadar geçen iş günü sayısı.
function workNumber(key) {
  const n = dayNumber(key) - 4
  const week = Math.floor(n / 7)
  return week * WORK_WEEK + Math.min(WORK_WEEK, n - week * 7)
}

// Başlangıç ve bitiş dahil iş günü sayısı; tarih yoksa 0, en az 1.
export function workdaysInclusive(start, end) {
  const s = toKey(start)
  const e = toKey(end)
  if (!s || !e) return 0
  return Math.max(1, workNumber(addDays(e, 1)) - workNumber(s))
}

// a gününden sonra b gününe kadar (b dahil) iş günü sayısı; b önceyse eksi.
export function workdaysBetween(a, b) {
  return workNumber(addDays(b, 1)) - workNumber(addDays(a, 1))
}
