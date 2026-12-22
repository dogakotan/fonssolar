import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { useRealtimeRefresh } from './useRealtimeRefresh'
import { dedupeNotifications } from '../utils/notifications'

const LIMIT = 200

// Zil ve Bildirimler sayfası aynı listeyi okur. Realtime kopunca 60 sn'lik yoklama, sekmeye geri
// dönünce anında tazeleme vardır; name: iki ekran birlikte açıkken kanal adları çakışmasın.
export function useNotifications(name, { onArrive } = {}) {
  const { user } = useAuth()
  const [items, setItems] = useState(null)
  const known = useRef(null) // daha önce görülen id → created_at; yeni gelen bunun dışında kalandır
  const arrive = useRef(onArrive)
  arrive.current = onArrive

  const refetch = useCallback(async () => {
    if (!user?.id) return
    // Rastgele .neq sonucu değiştirmez; tarayıcının aynı adrese eski yanıtı vermesini önler.
    const { data, error } = await supabase.from('notifications')
      .select('id, project_id, entity_type, entity_id, event_type, title, body, is_read, created_at')
      .neq('id', crypto.randomUUID()).order('created_at', { ascending: false }).limit(LIMIT)
    if (error) return
    const list = dedupeNotifications(data || [])
    if (known.current) {
      const fresh = list.filter(n => !n.is_read && known.current.get(n.id) !== n.created_at)
      if (fresh.length) arrive.current?.(fresh)
    }
    known.current = new Map(list.map(n => [n.id, n.created_at]))
    setItems(list)
  }, [user?.id])

  useEffect(() => {
    known.current = null
    refetch()
    const back = () => { if (document.visibilityState === 'visible') refetch() }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('focus', back)
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('focus', back) }
  }, [refetch])
  useRealtimeRefresh(['notifications'], refetch, { enabled: Boolean(user?.id), filter: user?.id ? { column: 'recipient_id', value: user.id } : undefined, name })

  const patch = (test, value) => setItems(list => (list || []).map(n => test(n) ? { ...n, ...value } : n))
  async function markRead(id) {
    patch(n => n.id === id, { is_read: true })
    await supabase.from('notifications').update({ is_read: true, read_at: new Date().toISOString() }).eq('id', id)
  }
  async function markAllRead() {
    patch(() => true, { is_read: true })
    await supabase.from('notifications').update({ is_read: true, read_at: new Date().toISOString() }).eq('is_read', false)
    refetch()
  }
  async function remove(id) {
    setItems(list => (list || []).filter(n => n.id !== id))
    await supabase.from('notifications').delete().eq('id', id)
  }
  return { items: items || [], loading: items === null, unread: (items || []).filter(n => !n.is_read).length, markRead, markAllRead, remove }
}

// Bildirime tıklanınca açılacak kayıt.
export function openNotification(n, { onGoToTicket, onOpenReport, onGoToRequest, onGoToInvoice, onGoToMalzemeListesi }) {
  switch (n.entity_type) {
    case 'ticket': return onGoToTicket?.(n.entity_id)
    case 'daily_report': return onOpenReport?.(n.entity_id, n.project_id)
    // Hatırlatmanın kaydı yok: müdür projenin raporlarına, şantiye şefi forma gider.
    case 'daily_report_reminder': return onOpenReport?.(null, n.project_id)
    case 'purchase_request': return onGoToRequest?.(n.entity_id)
    case 'invoice': return onGoToInvoice?.(n.entity_id, n.project_id)
    case 'procurement_item_change_request': return onGoToMalzemeListesi?.(n.project_id, n.entity_id)
    default: return undefined
  }
}
