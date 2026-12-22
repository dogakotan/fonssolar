// Sorun (tickets) etiketleri tek yerde: durum, cins, okunur numara. Ekranda "ticket" kelimesi geçmez.
export const STATUS_META = {
  'gönderildi':   { tag: 'blue',  color: '#185FA5', label: 'Yeni' },
  'açık':         { tag: 'blue',  color: '#185FA5', label: 'Yeni' },
  'işlemde':      { tag: 'amber', color: '#92400E', label: 'İşlemde' },
  'kapatıldı':    { tag: 'green', color: '#166534', label: 'Çözüldü' },
  'iptal_edildi': { tag: '',      color: '#64748B', label: 'İptal' },
}
export const CATEGORY_META = {
  genel:    { label: 'Genel' },
  elektrik: { label: 'Elektrik' },
  mekanik:  { label: 'Mekanik' },
}
export const NEW_STATUSES = ['gönderildi', 'açık']
export const isOpenTicket = t => ['gönderildi', 'açık', 'işlemde'].includes(t.status)

// Herkesin telefonda söyleyebileceği numara: SRN-014 (NCR). NCR: uygunsuzluk raporu, sahada bilinen adı.
export const ticketNo = t => (t?.ticket_no ? `SRN-${String(t.ticket_no).padStart(3, '0')} (NCR)` : '')

// Eski kayıtlarda konu, açıklamanın ilk 60 harfidir; cümle ortasında kesildiyse belli edilir.
export function ticketTitle(t) {
  const title = (t?.title || '').trim()
  const text = (t?.description || '').trim()
  if (!title) return text.slice(0, 80) || 'Sorun'
  return text.length > title.length && text.startsWith(title) && title.length >= 58 ? `${title}…` : title
}

export function openDays(t) {
  return Math.max(0, Math.floor((Date.now() - new Date(t.created_at).getTime()) / 86400000))
}

// Sıra bu kişide mi: sorumlu atanmışsa sorumluda, atanmamış yeni sorunda müdür ve yöneticide.
export function isMyTicket(t, userId, canManage) {
  if (!isOpenTicket(t)) return false
  if (t.assigned_to) return t.assigned_to === userId
  return canManage
}
