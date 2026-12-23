// Proje bazlı sayfalarda (İş Planı, Günlük Raporlar) son seçilen proje; tarayıcı başına hatırlanır.
const KEY = 'secili-proje'

export function savedProject() {
  try { return window.localStorage.getItem(KEY) || '' } catch { return '' }
}

export function saveProject(id) {
  try { window.localStorage.setItem(KEY, id) } catch { /* gizli pencerede saklanmaz */ }
}
