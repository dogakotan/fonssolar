// Test projelerini (id'si "test-" ile başlayan veya adında "TEST" geçen) liste/seçicilerden gizler.
// Veri silinmez; yalnızca arayüz filtresidir. Tarayıcı başına, Genel Bakış'taki "Test projelerini göster" ile açılır.
// Kullanıcının erişebildiği TEK tür proje test projesiyse (ör. test hesapları) filtre uygulanmaz.
const KEY = 'show-test-projects'
let homeProjectId = null

// Kullanıcının kendi (ana) projesi test projesi olsa da gizlenmez; oturum açılınca AuthContext bildirir.
export function setHomeProject(id) {
  homeProjectId = id || null
}

export function isTestProject(p) {
  if (!p) return false
  const id = String(p.id || '')
  if (id && id === homeProjectId) return false
  const name = String(p.name || '')
  return id.startsWith('test-') || /(^|[\s–-])test($|[\s–-])/i.test(name)
}

export function showTestProjects() {
  try { return window.localStorage.getItem(KEY) === '1' } catch { return false }
}

export function setShowTestProjects(on) {
  try { window.localStorage.setItem(KEY, on ? '1' : '0') } catch { /* yok say */ }
}

export function hideTestProjects(list) {
  const rows = list || []
  if (showTestProjects()) return rows
  const real = rows.filter(p => !isTestProject(p))
  return real.length ? real : rows
}
