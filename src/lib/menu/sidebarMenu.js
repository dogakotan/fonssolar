// Sol menü bölümleri ve register uyarıları — saf yardımcılar (React/Supabase bağımlılığı yok; tests-unit'ten test edilir).
// Menü satırları ve bölümleri veritabanından gelir (role_sidebar_items.section_key, sidebar_sections).
import { canViewRegister } from '../register/registerConfig.js'

// Menü anahtarı → register kodu, menü etiketi, rozetin saydığı uyarı türü.
export const REGISTER_MENU_ITEMS = {
  'register-rfi':               { register: 'rfi',               label: 'RFI',              alert: 'rfi_overdue' },
  'register-action':            { register: 'action',            label: 'Aksiyonlar',       alert: 'action_overdue' },
  'register-decision':          { register: 'decision',          label: 'Kararlar',         alert: 'decision_overdue' },
  'register-risk':              { register: 'risk',              label: 'Riskler' },
  'register-interface':         { register: 'interface',         label: 'Arayüzler' },
  'register-document':          { register: 'document',          label: 'Dokümanlar' },
  'register-drawing':           { register: 'drawing',           label: 'Çizimler' },
  'register-submittal':         { register: 'submittal',         label: 'Teknik sunumlar' },
  'register-material-approval': { register: 'material_approval', label: 'Malzeme onayları' },
  'register-change':            { register: 'change',            label: 'Değişiklikler' },
  'register-claim':             { register: 'claim',             label: 'Claim',            alert: 'claim_notice_due' },
}

export function registerForTab(tabKey) {
  return REGISTER_MENU_ITEMS[tabKey]?.register ?? null
}

const TEKNIK = ['admin', 'proje_yoneticisi', 'santiye_sefi']

// v_register_alerts 20261023134000'den beri register satırlarını register_view_allowed ile süzüyor; yalnızca
// 'procurement' (critical_material_due) satırı rol süzgeçsiz (purchase_requests RLS'i). Ekranda rolün göremediği
// register'ın uyarısı yine gösterilmez: görüntü süzgeci, yetki değil (görünüm eski haline dönerse de doğru kalır).
export function canSeeAlert(role, alert) {
  const code = alert?.register_code
  if (code === 'risk' || code === 'procurement') return TEKNIK.includes(role)
  return canViewRegister(role, code)
}

export function alertCounts(alerts, role) {
  const counts = {}
  for (const a of alerts || []) {
    if (!canSeeAlert(role, a)) continue
    counts[a.alert_type] = (counts[a.alert_type] || 0) + 1
  }
  return counts
}

export function menuBadge(tabKey, counts) {
  const type = REGISTER_MENU_ITEMS[tabKey]?.alert
  const n = type ? counts?.[type] || 0 : 0
  return n > 0 ? n : null
}

// Sayfa grubundaki toplam uyarı (gruptaki sayfaların rozetleri); yoksa null.
export function groupBadge(pageKeys, counts) {
  const n = (pageKeys || []).reduce((sum, key) => sum + (menuBadge(key, counts) || 0), 0)
  return n > 0 ? n : null
}

// Sade menü: en fazla 7 öğe. Birbirine yakın sayfalar tek menü öğesinde toplanır; öğenin içinde sayfanın üstünde
// sekmeler olarak görünür (sayfaların kendi adresleri, ör. /dashboard/odemeler, aynen kalır).
// Rol erişimi yine veritabanından (role_sidebar_items) gelir; burası yalnızca gruplama ve sıra.
// Bildirimler menüde yok: sağ üstteki zilden açılır. Burada olmayan bir anahtar kendi başına sona eklenir.
export const MENU_GROUPS = [
  { key: 'genel', label: 'Genel Bakış', pages: ['genel'] },
  { key: 'is-plani', label: 'İş Planı', pages: ['is-plani'] },
  { key: 'satin-alma', label: 'Satın Alma', pages: ['satin-alma'] },
  { key: 'rapor-listesi', label: 'Günlük Raporlar', pages: ['rapor-listesi'] },
  { key: 'tickets', label: 'Sorunlar', pages: ['tickets'] },
  { key: 'projeler', label: 'Projeler', pages: ['projeler'] },
  { key: 'finans', label: 'Finans', pages: ['finans', 'odemeler'] },
  // Kayıtlar (11 register) menüde gizli (18.12.2026, 2. sadeleştirme). Sayfalar adresle açılır
  // (/dashboard/register-rfi…) ve açılınca sekme şeridi yine görünür. Geri almak için hidden'ı silin.
  { key: 'kayitlar', label: 'Kayıtlar', pages: Object.keys(REGISTER_MENU_ITEMS), hidden: true },
  { key: 'yonetim', label: 'Yönetim', pages: ['proje-ekle', 'kullanicilar'] },
]

// Menüde hiç gösterilmeyen anahtarlar (bildirimler zilde; eski tek "register" öğesi Kayıtlar'a dahil;
// eski Teklif / Pazarlık / Sipariş sayfasının işi talep detayında yapılıyor, sayfa adresle açılır).
export const HIDDEN_MENU_KEYS = ['bildirimler', 'register', 'daily-report', 'teklif-pazarlik-siparis']

// visibleKeys: rolün menü anahtarları. Dönüş: [{ key, label, pages }], yalnızca rolün gördüğü sayfalarla; boş grup yok.
export function buildMenu(visibleKeys, groups = MENU_GROUPS) {
  const visible = new Set(visibleKeys)
  const placed = new Set(groups.flatMap(g => g.pages))
  const out = groups
    .filter(g => !g.hidden)
    .map(g => ({ key: g.key, label: g.label, pages: g.pages.filter(k => visible.has(k)) }))
    .filter(g => g.pages.length > 0)
  for (const k of visibleKeys) {
    if (!placed.has(k) && !HIDDEN_MENU_KEYS.includes(k)) out.push({ key: k, label: null, pages: [k] })
  }
  return out
}

// Sayfanın ait olduğu grup (yoksa null).
export function menuGroupOf(pageKey, groups = MENU_GROUPS) {
  return groups.find(g => g.pages.includes(pageKey)) || null
}

// Genel ekrandaki uyarı kartları. tab: karta tıklayınca açılan menü sayfası.
export const ALERT_CARDS = [
  { type: 'rfi_overdue',           label: 'Gecikmiş RFI',                    tab: 'register-rfi' },
  { type: 'decision_overdue',      label: 'Süresi geçen karar',              tab: 'register-decision' },
  { type: 'action_overdue',        label: 'Geciken aksiyon',                 tab: 'register-action' },
  { type: 'claim_notice_due',      label: 'Claim bildirim süresi yaklaşan',  tab: 'register-claim' },
  { type: 'critical_material_due', label: 'Sahada gerekli kritik malzeme',   tab: 'satin-alma' },
]

// Rolün görebildiği ve sayısı 0'dan büyük kartlar.
export function visibleAlertCards(counts) {
  return ALERT_CARDS.filter(c => (counts?.[c.type] || 0) > 0).map(c => ({ ...c, count: counts[c.type] }))
}
