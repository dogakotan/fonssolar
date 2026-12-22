// Rol yetkileri tek yerde (ekran tarafı). Asıl yetki veritabanında: RLS ve RPC'ler aynı kuralı uygular.
// satin_alma_muhendisi ve tasarim_muhendisi rolleri veritabanına eklenene kadar bu anahtarlar kimseye denk gelmez.
export const ROLE = {
  YONETICI: 'admin',
  MUDUR: 'proje_yoneticisi',
  SATIN_ALMA: 'satin_alma_muhendisi',
  TASARIM: 'tasarim_muhendisi',
  SEF: 'santiye_sefi',
  MUHASEBE: 'muhasebe',
}
const has = (...list) => role => list.includes(role)

export const canDecideRequest = has(ROLE.YONETICI, ROLE.MUDUR)                    // kalem onayı
export const canPriceRequest = has(ROLE.YONETICI, ROLE.MUDUR, ROLE.SATIN_ALMA)    // fiyat, sipariş no
export const canReceiveAny = has(ROLE.YONETICI, ROLE.MUDUR, ROLE.SATIN_ALMA)      // her talepte teslim
export const canCreateRequest = has(ROLE.YONETICI, ROLE.MUDUR, ROLE.SATIN_ALMA, ROLE.TASARIM, ROLE.SEF)
export const canEditPlan = has(ROLE.YONETICI, ROLE.MUDUR, ROLE.TASARIM)
export const canManageTickets = has(ROLE.YONETICI, ROLE.MUDUR)
export const seesAllProjects = has(ROLE.YONETICI, ROLE.MUDUR, ROLE.SATIN_ALMA, ROLE.TASARIM)
export const ROLE_LABEL = {
  admin: 'Yönetici',
  proje_yoneticisi: 'Proje müdürü',
  satin_alma_muhendisi: 'Satın alma mühendisi',
  tasarim_muhendisi: 'Tasarım mühendisi',
  santiye_sefi: 'Şantiye şefi',
  muhasebe: 'Muhasebe',
}
