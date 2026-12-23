// Sayfa açıkken yeni sürüm yayınlanırsa eski parça dosyaları sunucudan kalkar ve yeni açılan ekran yüklenemez.
// Vite bunu 'vite:preloadError' ile bildirir: sayfa bir kez kendiliğinden yenilenir. Bir dakika içinde tekrar
// olursa (ör. internet yok) yenileme döngüsüne girilmez; hata ErrorBoundary'de görünür.
const KEY = 'stale-build-reload'

export function installStaleBuildReload(win = window) {
  win.addEventListener('vite:preloadError', event => {
    let last
    try {
      last = Number(win.sessionStorage.getItem(KEY)) || 0
      if (Date.now() - last < 60000) return
      win.sessionStorage.setItem(KEY, String(Date.now()))
    } catch { return }
    event.preventDefault()
    win.location.reload()
  })
}
