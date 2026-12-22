import { INVOICE_STATUS, TK_STATUS } from '../components/ui/StatusBadge'
import { statusLabel as purchaseStatusLabel } from './satinAlma'

// Bir kaydın birden çok bildirimi varsa yalnızca en günceli gösterilir. Aynı anda oluşan role özel
// bildirim, genel status_changed kaydından önceliklidir.
export function dedupeNotifications(items = []) {
  const seen = new Set()
  const ordered = [...items].sort((a, b) => {
    const dateDiff = new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    if (dateDiff) return dateDiff
    return Number(a.event_type === 'status_changed') - Number(b.event_type === 'status_changed')
  })
  return ordered.filter(item => {
    const key = item.entity_id
      ? `${item.entity_type ?? ''}\u001f${item.entity_id}`
      : `${item.entity_type ?? ''}\u001f${item.event_type ?? ''}\u001f${item.title ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export const NOTIFICATION_KIND = {
  purchase_request: 'Satın alma',
  procurement_item_change_request: 'Satın alma',
  ticket: 'Sorun',
  daily_report: 'Günlük rapor',
  daily_report_reminder: 'Günlük rapor',
  invoice: 'Fatura',
}

// Metin veritabanında yazılır. 22.12.2026 öncesi satırlarda ham durum anahtarı ve "ticket" sözcüğü
// kalmıştır; yalnızca onlar okunur hâle çevrilir.
export function notificationDisplay({ entity_type: type, title = '', body = '' }) {
  const label = raw => {
    if (type === 'ticket') return TK_STATUS[raw]?.label || raw
    if (type === 'invoice') return INVOICE_STATUS[raw]?.label || raw
    if (type === 'purchase_request') return purchaseStatusLabel(raw)
    return raw
  }
  const clean = text => String(text || '')
    .replace(/((?:Yeni|Güncel) durum:\s*)([^\s.—]+)/i, (_, head, raw) => `${head}${label(raw)}`)
    .replace(/\bticket['’]?(?:ı|i)?\b/gi, m => (m[0] === 'T' ? 'Sorun' : 'sorun'))
  return { title: clean(title), body: clean(body) }
}

export function timeAgo(iso, now = Date.now()) {
  const min = Math.floor((now - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'şimdi'
  if (min < 60) return `${min} dk önce`
  if (min < 1440) return `${Math.floor(min / 60)} sa önce`
  return `${Math.floor(min / 1440)} gün önce`
}
