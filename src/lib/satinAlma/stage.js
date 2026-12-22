// Bir satın alma talebinin hangi adımda ve sırasının kimde olduğu (saf). Çok kalemli talepte kalemlerden ve
// tekliflerden, eski tek kalemli talepte durum kolonundan türer. Liste, detay ve Genel Bakış aynı sonucu gösterir.
import { ROLE } from '../../config/roles.js'

export const STEPS = [
  { key: 'karar', label: 'Talep onayı' },
  { key: 'teklif', label: 'Teklif' },
  { key: 'siparis', label: 'Sipariş' },
  { key: 'teslim', label: 'Teslim' },
  { key: 'tamam', label: 'Tamamlandı' },
]
export const MIN_OFFERS = 3
const DECIDERS = [ROLE.YONETICI, ROLE.MUDUR]
const BUYERS = [ROLE.SATIN_ALMA, ROLE.YONETICI, ROLE.MUDUR]
export const isApproved = i => ['onaylandi', 'revize_onaylandi'].includes(i.approval_status)

const closed = text => ({ step: 'kapali', who: '', text, roles: [] })
const done = { step: 'tamam', who: '', text: 'Tamamlandı', roles: [] }

export function offerCount(request) {
  return Array.isArray(request.offers) ? request.offers.length : Number(request.offer_count || 0)
}

export function requestStage(request) {
  if (['reddedildi', 'red_edildi'].includes(request.status)) return closed('Reddedildi')
  if (request.status === 'iptal') return closed('İptal edildi')
  if (request.is_multi_item) {
    const items = request.items || []
    const live = items.filter(i => i.approval_status !== 'reddedildi')
    if (items.length && !live.length) return closed('Tüm kalemler reddedildi')
    // Müdür miktarı değiştirdiyse talebi açan kabul edene kadar son onay verilemez.
    const agree = live.filter(i => i.approval_status === 'mutabakat')
    if (agree.length) return { step: 'karar', who: 'Şantiye şefi', text: `${agree.length} kalemde miktar mutabakatı bekliyor`, roles: [], owner: true }
    const waiting = live.filter(i => !isApproved(i))
    const answered = waiting.filter(i => i.requester_answer)
    if (answered.length && answered.length === waiting.length) return { step: 'karar', who: 'Proje müdürü', text: `${answered.length} kalemde şef yanıtladı, son onay bekliyor`, roles: DECIDERS }
    if (waiting.length || !items.length) return { step: 'karar', who: 'Proje müdürü', text: `${waiting.length} kalem onay bekliyor`, roles: DECIDERS }
    const hasPrice = live.some(i => i.unit_price != null || i.order_no)
    if (!request.selected_offer_id && !hasPrice) {
      const n = offerCount(request)
      if (request.offers_submitted_at) return { step: 'teklif', who: 'Proje müdürü', text: `${n} tekliften biri seçilecek`, roles: DECIDERS }
      return { step: 'teklif', who: 'Satın alma', text: n ? `${n} teklif girildi, müdüre gönderilecek` : 'Teklif toplanacak', roles: BUYERS }
    }
    const missing = live.filter(i => i.unit_price == null || !i.order_no)
    if (missing.length) return { step: 'siparis', who: 'Satın alma', text: `${missing.length} kalemde fiyat veya sipariş no eksik`, roles: BUYERS }
    const notIn = live.filter(i => !i.received_at)
    if (notIn.length) return { step: 'teslim', who: 'Şantiye şefi', text: `${live.length - notIn.length}/${live.length} kalem teslim alındı`, roles: [ROLE.SEF] }
    return done
  }
  switch (request.status) {
    case 'talep_olusturuldu': case 'fiyat_girildi': case 'onay_bekliyor': case 'bekliyor':
      return { step: 'karar', who: 'Yönetici', text: 'Onay bekliyor', roles: [ROLE.YONETICI] }
    case 'pazarlik_onay_bekliyor': return { step: 'teklif', who: 'Yönetici', text: 'Teklif onayı bekliyor', roles: [ROLE.YONETICI] }
    case 'teklif_toplama': return { step: 'teklif', who: 'Proje müdürü', text: 'Teklif toplanıyor', roles: DECIDERS }
    case 'pazarlik': return { step: 'teklif', who: 'Proje müdürü', text: 'Pazarlık yapılıyor', roles: DECIDERS }
    case 'onaylandi': return { step: 'siparis', who: 'Proje müdürü', text: 'Onaylandı, satın alınacak', roles: DECIDERS }
    case 'siparis': return { step: 'teslim', who: 'Proje müdürü', text: 'Sipariş verildi, teslim bekleniyor', roles: DECIDERS }
    default: return done
  }
}

// Sıra bu kullanıcıda mı? Teslimde sıra, talebi açan şeftedir. Yönetici ve müdür, satın alma mühendisi
// tanımlıyken onun adımlarını kendi işi gibi görmesin diye buyerExists ile süzülür.
export function isMyTurn(request, role, userId, buyerExists = false) {
  const s = requestStage(request)
  if (s.owner) return request.requested_by === userId
  if (!s.roles.includes(role)) return false
  if (role === ROLE.SEF) return request.requested_by === userId
  if (buyerExists && s.who === 'Satın alma') return role === ROLE.SATIN_ALMA
  return true
}

export const isOpenRequest = request => !['tamam', 'kapali'].includes(requestStage(request).step)
