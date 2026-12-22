import { useState, useEffect } from 'react'
import { HIDE_INVOICE_UI, INVOICE_TAB_KEYS } from '../../config/fieldMode'
import { createPortal } from 'react-dom'
import { useAuth } from '../../context/AuthContext'
import { useRegisterAlerts } from '../../hooks/useRegisterAlerts'
import { REGISTER_MENU_ITEMS, MENU_GROUPS, buildMenu, groupBadge } from '../../lib/menu/sidebarMenu'

const svg = children => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">{children}</svg>
)

// Register menü öğelerinin ikonları (etiketler sidebarMenu.REGISTER_MENU_ITEMS'ta).
const REGISTER_ICONS = {
  'register-rfi': svg(<><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><line x1="12" y1="17" x2="12.01" y2="17"/></>),
  'register-action': svg(<><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></>),
  'register-decision': svg(<><path d="m14 13-7.5 7.5a2.12 2.12 0 0 1-3-3L11 10"/><path d="m16 16 6-6"/><path d="m8 8 6-6"/><path d="m9 7 8 8"/></>),
  'register-risk': svg(<><path d="M12 3 2 21h20L12 3z"/><line x1="12" y1="10" x2="12" y2="14"/><line x1="12" y1="17.5" x2="12.01" y2="17.5"/></>),
  'register-interface': svg(<><rect x="3" y="8" width="7" height="8" rx="1"/><rect x="14" y="8" width="7" height="8" rx="1"/><line x1="10" y1="12" x2="14" y2="12"/></>),
  'register-document': svg(<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></>),
  'register-drawing': svg(<><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15l6-6 4 4 3-3 5 5"/></>),
  'register-submittal': svg(<><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></>),
  'register-material-approval': svg(<><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m9 12 2 2 4-4"/></>),
  'register-change': svg(<><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></>),
  'register-claim': svg(<><path d="M12 2v20"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></>),
}

const GROUP_ICONS = {
  kayitlar: svg(<><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/></>),
  yonetim: svg(<><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></>),
}

export default function Sidebar({ active, onTab, onLogout, isOpen }) {
  const { navigation, isMuhasebe } = useAuth()
  const alertCountsByType = useRegisterAlerts()
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('sidebar-collapsed-v2') === 'true' } catch { return false }
  })
  // İkon-only moddaki nav-item tooltip'i .sidebar'ın kendisi overflow-x:hidden
  // olduğundan (nav listesinin dikey scroll'u için gerekli) saf CSS ::after ile
  // kutunun dışına taşamıyor, görünmez kalıyordu — document.body'ye portal'lanan
  // gerçek bir DOM node'u bu kısıtlamayı by-pass eder.
  const [tooltip, setTooltip] = useState(null) // { label, top, left } | null

  useEffect(() => {
    try { localStorage.setItem('sidebar-collapsed-v2', String(collapsed)) } catch {}
  }, [collapsed])

  const showFull = !collapsed || isOpen

  function showTooltip(e, label) {
    if (showFull) return
    const r = e.currentTarget.getBoundingClientRect()
    setTooltip({ label, top: r.top + r.height / 2, left: r.right + 10 })
  }
  function hideTooltip() {
    setTooltip(null)
  }

  const items = [
    {
      key: 'genel', label: 'Genel Bakış',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
          <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
        </svg>
      ),
    },
    {
      key: 'is-plani', label: 'İş Planı',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="4" width="18" height="18" rx="2"/>
          <line x1="3" y1="10" x2="21" y2="10"/>
          <line x1="7" y1="14" x2="13" y2="14"/>
          <line x1="7" y1="17" x2="17" y2="17"/>
        </svg>
      ),
    },
    {
      key: 'rapor-listesi', label: 'Günlük Raporlar',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M9 11l3 3L22 4"/>
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
        </svg>
      ),
    },
    {
      key: 'projeler', label: 'Projeler',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2 20h20"/><path d="M5 20V8l7-6 7 6v12"/><path d="M9 20v-6h6v6"/>
        </svg>
      ),
    },
    {
      // "Bekleyenler" yalnızca muhasebe için — muhasebe bu sekmede yalnızca
      // fatura kesilmeyi bekleyen (satin_alindi) talepleri görür, diğer
      // rollerde tam satın alma talebi listesi (tüm durumlar) olduğundan
      // "Satın Alma" daha doğru.
      key: 'satin-alma', label: isMuhasebe ? 'Bekleyenler' : 'Satın Alma',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>
          <line x1="3" x2="21" y1="6" y2="6"/>
          <path d="M16 10a4 4 0 0 1-8 0"/>
        </svg>
      ),
    },
    {
      key: 'teklif-pazarlik-siparis', label: 'Teklif / Pazarlık / Sipariş',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="m16 3 4 4-4 4"/><path d="M20 7H4"/>
          <path d="m8 21-4-4 4-4"/><path d="M4 17h16"/>
        </svg>
      ),
    },
    {
      key: 'finans', label: 'Finans',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
          <line x1="16" x2="8" y1="13" y2="13"/>
          <line x1="16" x2="8" y1="17" y2="17"/>
          <polyline points="10 9 9 9 8 9"/>
        </svg>
      ),
    },
    {
      key: 'odemeler', label: 'Ödemeler',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="2" y="5" width="20" height="14" rx="2"/>
          <line x1="2" x2="22" y1="10" y2="10"/>
          <line x1="6" x2="10" y1="15" y2="15"/>
        </svg>
      ),
    },
    {
      key: 'tickets', label: 'Sorunlar',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
          <line x1="12" y1="9" x2="12" y2="13"/>
          <line x1="12" y1="17" x2="12.01" y2="17"/>
        </svg>
      ),
    },
    {
      key: 'proje-ekle', label: 'Proje Yönetimi',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
        </svg>
      ),
    },
    {
      key: 'kullanicilar', label: 'Kullanıcılar',
      icon: (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
          <circle cx="9" cy="7" r="4"/>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
          <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
        </svg>
      ),
    },
    ...Object.entries(REGISTER_MENU_ITEMS).map(([key, meta]) => ({ key, label: meta.label, icon: REGISTER_ICONS[key] })),
  ]
  const itemByKey = new Map(items.map(item => [item.key, item]))

  // Erişim veritabanından (role_sidebar_items); gruplama ve sıra sidebarMenu.MENU_GROUPS'tan.
  // Tanınmayan anahtar atlanır. Bildirimler menüde yok, sağ üstteki zilden açılır.
  const sidebarKeys = navigation ? [...(navigation.sidebarItems || [])] : []
  const menu = buildMenu(sidebarKeys.filter(k => itemByKey.has(k) && !(HIDE_INVOICE_UI && INVOICE_TAB_KEYS.includes(k))))

  function renderGroup(group) {
    const first = itemByKey.get(group.pages[0])
    const configured = MENU_GROUPS.find(g => g.key === group.key)
    // Grupta rolün gördüğü tek sayfa varsa o sayfanın kendi adı kullanılır (ör. muhasebede "Bekleyenler").
    const label = configured && (configured.pages.length === 1 || group.pages.length > 1 || group.key === 'kayitlar')
      ? configured.label : first.label
    const icon = GROUP_ICONS[group.key] || first.icon
    const isActive = group.pages.includes(active)
    const badge = groupBadge(group.pages, alertCountsByType)
    return (
      <button
        key={group.key}
        className={`nav-item${isActive ? ' active' : ''}`}
        onClick={() => onTab(isActive ? active : group.pages[0])}
        title={label}
        aria-label={badge ? `${label}, ${badge} uyarı` : label}
        aria-current={isActive ? 'page' : undefined}
        onMouseEnter={e => showTooltip(e, badge ? `${label} (${badge})` : label)}
        onMouseLeave={hideTooltip}
        onFocus={e => showTooltip(e, label)}
        onBlur={hideTooltip}
      >
        {icon}
        {showFull && <span className="nav-label">{label}</span>}
        {badge && <span className="nav-badge" aria-hidden="true">{badge}</span>}
      </button>
    )
  }

  return (
    <aside className={`sidebar${collapsed ? ' collapsed' : ''}${isOpen ? ' open' : ''}`}>
      <div
        className="sidebar-brand"
        onClick={() => setCollapsed(c => !c)}
        title={collapsed ? 'Menüyü genişlet' : 'Menüyü daralt'}
      >
        <img src="/images/fons-logo.jpeg" alt="Fons Solar" />
        {showFull && (
          <div>
            <strong>Fons Solar</strong>
            <span>GES Dashboard</span>
          </div>
        )}
      </div>

      <nav className="sidebar-nav" aria-label="Ana menü">
        <div className="nav-section">{menu.map(renderGroup)}</div>
      </nav>

      {tooltip && createPortal(
        <div
          className="sidebar-nav-tooltip"
          style={{ top: tooltip.top, left: tooltip.left }}
        >
          {tooltip.label}
        </div>,
        document.body
      )}

      <div className="sidebar-bottom">
        <button className="sidebar-logout-btn" onClick={onLogout} title="Çıkış Yap">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
            <polyline points="16 17 21 12 16 7"/>
            <line x1="21" x2="9" y1="12" y2="12"/>
          </svg>
          {showFull && <span>Çıkış</span>}
        </button>
      </div>
    </aside>
  )
}
