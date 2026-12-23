// Uyarı kutusu ekranın dışında açılırsa görünür yere kaydırır: <div ref={showAlert} role="alert">
export function showAlert(el) {
  el?.scrollIntoView({ block: 'nearest' })
}
