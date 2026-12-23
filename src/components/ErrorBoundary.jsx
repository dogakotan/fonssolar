import { Component } from 'react'

// Ekran çizilirken beklenmedik hata olursa boş sayfa yerine açıklama ve yenileme düğmesi gösterir.
export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.error('Ekran hatası:', error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div role="alert" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#F8FAFC', color: '#111827' }}>
        <div style={{ maxWidth: 420, textAlign: 'center' }}>
          <h1 style={{ margin: '0 0 8px', fontSize: 20 }}>Sayfa açılamadı</h1>
          <p style={{ margin: '0 0 18px', color: '#4B5563', lineHeight: 1.6 }}>Bağlantı kesilmiş ya da yeni bir sürüm yayınlanmış olabilir. Sayfayı yenileyin.</p>
          <button type="button" className="sd-btn primary" onClick={() => window.location.reload()}>Sayfayı yenile</button>
        </div>
      </div>
    )
  }
}
