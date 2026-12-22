import { useEffect, useRef, useState } from 'react'
import { openNotification, useNotifications } from '../../hooks/useNotifications'
import { NOTIFICATION_KIND, notificationDisplay, timeAgo } from '../../utils/notifications'

export function NotificationRow({ n, onOpen, children }) {
  const text = notificationDisplay(n)
  return (
    <div className={`bld-row${n.is_read ? '' : ' is-new'}`} data-notification-id={n.id} data-entity-id={n.entity_id || undefined}>
      <button type="button" onClick={() => onOpen(n)}>
        <b>{text.title}</b>
        {text.body && <span>{text.body}</span>}
        <small>{NOTIFICATION_KIND[n.entity_type] || 'Bildirim'} · {timeAgo(n.created_at)}</small>
      </button>
      {children}
    </div>
  )
}

export default function NotificationBell({ onViewAll, ...targets }) {
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState(null)
  const boxRef = useRef(null)
  const { items, unread, markRead, markAllRead } = useNotifications('zil-', { onArrive: fresh => setToast(fresh[0]) })

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 8000)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    if (!open) return
    const outside = e => { if (!boxRef.current?.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', outside)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc) }
  }, [open])

  function go(n) {
    setOpen(false)
    setToast(null)
    if (!n.is_read) markRead(n.id)
    openNotification(n, targets)
  }

  return (
    <div ref={boxRef} className="bld">
      <button type="button" className="bld-bell" onClick={() => setOpen(v => !v)} aria-expanded={open} aria-label={`Bildirimler, ${unread} okunmamış`}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>
        {unread > 0 && <i>{unread > 99 ? '99+' : unread}</i>}
      </button>
      {open && (
        <div className="bld-pop" role="dialog" aria-label="Bildirimler">
          <header><b>Bildirimler</b>{unread > 0 && <button type="button" className="sd-link" onClick={markAllRead}>Tümünü okundu yap</button>}</header>
          <div className="bld-list">
            {items.length ? items.slice(0, 15).map(n => <NotificationRow key={n.id} n={n} onOpen={go} />) : <div className="sd-empty">Henüz bildirim yok.</div>}
          </div>
          {onViewAll && <footer><button type="button" className="sd-link" onClick={() => { setOpen(false); onViewAll() }}>Tümünü gör</button></footer>}
        </div>
      )}
      {toast && !open && (
        <div className="bld-toast" role="status">
          <NotificationRow n={toast} onOpen={go}><button type="button" className="sd-x" aria-label="Kapat" onClick={() => setToast(null)}>×</button></NotificationRow>
        </div>
      )}
    </div>
  )
}
