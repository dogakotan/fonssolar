import { useState } from 'react'
import Pager from '../../../components/ui/Pager'
import { NotificationRow } from '../../../components/ui/NotificationBell'
import { openNotification, useNotifications } from '../../../hooks/useNotifications'
import { todayKey } from '../../../lib/isPlan'
import { NOTIFICATION_KIND } from '../../../utils/notifications'

const PAGE_SIZE = 15

function dayTitle(iso) {
  const day = todayKey(undefined, new Date(iso))
  if (day === todayKey()) return 'Bugün'
  if (day === todayKey(undefined, new Date(Date.now() - 86400000))) return 'Dün'
  return new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', timeZone: 'Europe/Istanbul' })
}

export default function TabBildirimler(targets) {
  const { items, loading, unread, markRead, markAllRead, remove } = useNotifications('sayfa-')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const kinds = [...new Set(items.map(n => NOTIFICATION_KIND[n.entity_type]).filter(Boolean))]
  const list = items.filter(n => !filter || (filter === 'yeni' ? !n.is_read : NOTIFICATION_KIND[n.entity_type] === filter))
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE))
  const safe = Math.min(page, pages - 1)
  const shown = list.slice(safe * PAGE_SIZE, (safe + 1) * PAGE_SIZE)
  const pick = v => { setFilter(v); setPage(0) }
  const open = n => { if (!n.is_read) markRead(n.id); openNotification(n, targets) }
  let last = null

  return (
    <div className="sd">
      <div className="sd-bar">
        <div className="sd-seg">
          <button type="button" aria-pressed={!filter} onClick={() => pick('')}>Tümü</button>
          <button type="button" aria-pressed={filter === 'yeni'} onClick={() => pick('yeni')}>Okunmamış <b>{unread}</b></button>
          {kinds.length > 1 && kinds.map(k => <button key={k} type="button" aria-pressed={filter === k} onClick={() => pick(k)}>{k}</button>)}
        </div>
        {unread > 0 && <div className="sd-right"><button type="button" className="sd-btn" onClick={markAllRead}>Tümünü okundu yap</button></div>}
      </div>
      <div className="sd-box">
        {loading ? <div className="sd-empty">Yükleniyor…</div> : !shown.length ? <div className="sd-empty">{filter ? 'Bu süzgeçte bildirim yok.' : 'Henüz bildirim yok.'}</div>
          : shown.map(n => {
            const title = dayTitle(n.created_at)
            const head = title !== last
            last = title
            return (
              <div key={n.id}>
                {head && <div className="bld-day">{title}</div>}
                <NotificationRow n={n} onOpen={open}><button type="button" className="sd-x" aria-label="Bildirimi sil" onClick={() => remove(n.id)}>×</button></NotificationRow>
              </div>
            )
          })}
      </div>
      <Pager page={safe} totalPages={pages} onChange={setPage} />
    </div>
  )
}
