// Demonun adımları. done: iş gerçekten yapıldı mı (ekrandan ya da "benim yerime yap" ile), auto: adımı kendisi yapar.
import { S, as, IZMIR, PEOPLE } from './backend'

const SEF = 'santiye_sefi', MUDUR = 'proje_yoneticisi', SATIN = 'satin_alma_muhendisi', TASARIM = 'tasarim_muhendisi'
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const request = () => S.requests.find(r => r.id === S.demo.request)
const ticket = () => S.tickets.find(t => t.id === S.demo.ticket)
const live = r => (r ? r.items.filter(i => i.approval_status !== 'reddedildi') : [])
const approved = r => live(r).length > 0 && live(r).every(i => ['onaylandi', 'revize_onaylandi'].includes(i.approval_status))
const talep = () => `/dashboard/satin-alma${request() ? `?talep=${request().id}` : ''}`
const sorun = () => `/dashboard/tickets${ticket() ? `?ticket=${ticket().id}` : ''}`

export const SENARYOLAR = [
  {
    key: 'satin-alma', label: 'Satın alma', intro: 'Sahadan gelen bir talep, miktar mutabakatıyla birlikte teslime kadar gider.',
    steps: [
      { role: SEF, title: 'Şef malzeme talebi açar', how: '"Yeni Satın Alma Talebi" düğmesine basın, başlık ve en az bir kalem yazıp kaydedin.', go: talep,
        done: () => !!request(),
        auto: () => as(SEF, 'create_purchase_request_multi', { p_project_id: IZMIR, p_title: 'Kablo tavası ve askı malzemesi', p_urgency: 'acil', p_needed_by: today(), p_receiver_name: PEOPLE[SEF].name, p_contact_phone: null, p_request_note: 'B blok DC hattı için',
          p_items: [{ name: 'Galvaniz kablo tavası 100x60', quantity: 500, unit: 'm', usage_area: 'B blok' }, { name: 'Tava askı takımı', quantity: 250, unit: 'adet', usage_area: 'B blok' }] }) },
      { role: MUDUR, title: 'Müdür miktarı değiştirir', how: 'Bir kalemde "Miktarı değiştir" deyin, yeni miktarı yazıp "Kararı kaydet" düğmesine basın. Talep satın almaya gitmez, şefe geri döner.', go: talep,
        done: () => approved(request()) || live(request()).some(i => i.proposed_qty != null),
        auto: () => as(MUDUR, 'review_purchase_request_items', { p_request_id: request().id, p_decisions: live(request()).map((i, n) => (n === 0 ? { item_id: i.id, status: 'mutabakat', approved_qty: Math.round(i.quantity * 0.8), note: 'Depoda kalan malzeme var' } : { item_id: i.id, status: 'onaylandi', note: '' })) }) },
      { role: SEF, title: 'Şef yeni miktarı yanıtlar', how: '"Yeni miktarı kabul et" deyin ya da "Başka miktar iste" ile kendi miktarınızı yazın.', go: talep,
        done: () => approved(request()) || (live(request()).some(i => i.requester_answer) && !live(request()).some(i => i.approval_status === 'mutabakat')),
        auto: () => as(SEF, 'respond_purchase_request_items', { p_request_id: request().id, p_answers: live(request()).filter(i => i.approval_status === 'mutabakat').map(i => ({ item_id: i.id, accept: true, qty: null, note: '' })) }) },
      { role: MUDUR, title: 'Müdür son onayı verir', how: 'Anlaşılan miktarı onaylayın. Talep ancak şimdi satın almaya geçer.', go: talep,
        done: () => approved(request()),
        auto: () => as(MUDUR, 'review_purchase_request_items', { p_request_id: request().id, p_decisions: live(request()).filter(i => i.approval_status === 'bekliyor').map(i => ({ item_id: i.id, status: i.proposed_qty != null ? 'revize_onaylandi' : 'onaylandi', approved_qty: i.proposed_qty ?? null, note: i.pm_note || '' })) }) },
      { role: SATIN, title: 'Satın alma teklifleri girer', how: '"+ Teklif ekle" ile tedarikçi ve tutar yazın, sonra "Müdür onayına gönder" deyin.', go: talep,
        done: () => !!(request()?.offers_submitted_at || request()?.selected_offer_id),
        auto: () => { [['Örnek Elektrik', 96500], ['Örnek Ticaret', 91200], ['Demo Metal', 104000]].slice(request().offers.length).forEach(([name, amount]) => as(SATIN, 'add_purchase_offer', { p_request_id: request().id, p_supplier_name_freetext: name, p_amount: amount, p_currency: 'TRY' })); as(SATIN, 'submit_purchase_offers', { p_request_id: request().id }) } },
      { role: MUDUR, title: 'Müdür teklifi seçer', how: 'Uygun teklifi onaylayın. Yetersizse "Başka teklif iste" ile geri gönderebilirsiniz.', go: talep,
        done: () => !!request()?.selected_offer_id,
        auto: () => as(MUDUR, 'decide_purchase_offer', { p_request_id: request().id, p_offer_id: [...request().offers].sort((a, b) => a.amount - b.amount)[0].id, p_note: null }) },
      { role: SATIN, title: 'Satın alma siparişi verir', how: 'Kalemlere birim fiyat ve sipariş no yazıp kaydedin.', go: talep,
        done: () => approved(request()) && live(request()).every(i => i.unit_price != null && i.order_no),
        auto: () => as(SATIN, 'save_purchase_request_item_pricing', { p_request_id: request().id, p_pricing: live(request()).map((i, n) => ({ item_id: i.id, supplier_name: request().offers.find(o => o.id === request().selected_offer_id)?.supplier_name_freetext || 'Örnek Ticaret', unit_price: [165, 72, 40][n % 3], freight_price: '', expected_delivery: today(), order_no: 'SIP-124' })) }) },
      { role: SEF, title: 'Şef malzemeyi teslim alır', how: 'Malzeme sahaya gelince kalemlerde "Teslim alındı" deyin.', go: talep,
        done: () => approved(request()) && live(request()).every(i => i.received_at),
        auto: () => live(request()).filter(i => !i.received_at).forEach(i => as(SEF, 'mark_purchase_request_item_received', { p_item_id: i.id, p_received: true })) },
    ],
  },
  {
    key: 'rapor', label: 'Günlük rapor', intro: 'Şef günün işini girer, iş planındaki ilerleme kendiliğinden güncellenir.',
    steps: [
      { role: SEF, title: 'Şef günün raporunu girer', how: 'Bölümleri sırayla doldurup raporu gönderin. "Personel ve makineyi son rapordan getir" düğmesi işi kısaltır.', go: () => '/dashboard/daily-report',
        done: () => !!S.demo.report,
        auto: () => as(SEF, 'save_daily_report', { p_project_id: IZMIR, p_report_date: today(), p_general_status: 'normal', p_worker_count: 36, p_weather: 'parçalı', p_weather_note: '9°C', p_notes: '',
          p_personnel: [{ shift: 'mühendis', department: 'idari', count: 2 }, { shift: 'usta', department: 'mekanik', count: 9 }, { shift: 'işçi', department: 'mekanik', count: 19 }, { shift: 'usta', department: 'elektrik', count: 6 }],
          p_machinery: [{ machine_type: 'ekskavatör', count: 2, status: 'çalışıyor' }], p_daily_tasks: [{ type: 'tamamlandı', description: 'B blok 1-6. sıra kazık çakımı bitti' }, { type: 'planlandı', description: 'B blok 7-12. sıra kazık çakımı' }],
          p_task_progress: [{ task_id: 't4', qty_added: 90, note: null }, { task_id: 't2', qty_added: 55, note: null }] }) },
      { role: MUDUR, title: 'Müdür raporu okur', how: 'Takvimde yeşil gün rapor geldi demektir. Bugünün raporu ve WBS ilerlemesi sağda açılır.', go: () => '/dashboard/rapor-listesi', look: true },
      { role: MUDUR, title: 'İlerleme iş planına işlenir', how: 'Kazık çakımı ve kablo kanalı satırlarında yüzdeler raporla birlikte artmıştır.', go: () => '/dashboard/is-plani', look: true },
    ],
  },
  {
    key: 'sorun', label: 'Sorun (NCR)', intro: 'Sahadaki bir sorun sorumlusuna gider, çözülünce açan kişiye haber verilir.',
    steps: [
      { role: SEF, title: 'Şef sorunu bildirir', how: '"Sorun bildir" düğmesine basın, konuyu yazıp kaydedin. Numarası SRN-015 (NCR) biçiminde verilir.', go: sorun,
        done: () => !!ticket(),
        auto: () => { S.demo.ticket = null; as(SEF, 'demo_ticket', { project_id: IZMIR, title: 'Kablo kanalı çizimle uyuşmuyor', description: 'C blokta kanal güzergâhı drenaj hattıyla çakışıyor.', category: 'elektrik', severity: 'yüksek', status: 'gönderildi', location: 'C blok', created_by: PEOPLE[SEF].id }) } },
      { role: MUDUR, title: 'Müdür sorumlu atar', how: '"Sorumlu seç" listesinden Can Yıldız (Tasarım Mühendisi) kişisini seçin.', go: sorun,
        done: () => !!ticket()?.assigned_to || ['işlemde', 'kapatıldı'].includes(ticket()?.status),
        auto: () => as(MUDUR, 'assign_ticket', { p_ticket_id: ticket().id, p_user_id: PEOPLE[TASARIM].id }) },
      { role: TASARIM, title: 'Sorumlu işe başlar ve çözer', how: '"İşe başla" deyin, iş bitince "Çözüldü" düğmesine basın.', go: sorun,
        done: () => ticket()?.status === 'kapatıldı',
        auto: () => { if (ticket().status !== 'işlemde') as(TASARIM, 'update_ticket_status', { p_ticket_id: ticket().id, p_action: 'basla' }); as(TASARIM, 'update_ticket_status', { p_ticket_id: ticket().id, p_action: 'cozuldu', p_note: 'Güzergâh düzeltildi, yeni çizim sahada.' }) } },
      { role: SEF, title: 'Şef sonucu görür', how: 'Zilde "Sorun çözüldü" bildirimi vardır, kayıtta kimin ne yaptığı yazar.', go: sorun, look: true },
    ],
  },
  {
    key: 'plan', label: 'İş programı', intro: 'Programı proje müdürü yapar, diğer roller görür.',
    steps: [
      { role: MUDUR, title: 'Müdür programı düzenler', how: 'MS Project gibi: en alttaki boş satıra görev adını yazıp Enter\'a basın ya da bir çubuğu sürükleyin. Bilgisayarda deneyin.', go: () => '/dashboard/is-plani',
        done: () => !!S.demo.plan,
        auto: () => as(MUDUR, 'save_project_plan', { p_project_id: IZMIR, p_changes: { insert: [{ id: crypto.randomUUID(), task_code: '2.4', task_name: 'Panel temizliği', name: 'Panel temizliği', group_label: 'Mekanik › Panel', planned_start: S.tasks.find(t => t.id === 't6').planned_end, planned_end: S.tasks.find(t => t.id === 't6').planned_end }] } }) },
      { role: TASARIM, title: 'Tasarım mühendisi yalnızca görür', how: 'Aynı ekran açılır ama düzenleme düğmeleri yoktur.', go: () => '/dashboard/is-plani', look: true },
      { role: SEF, title: 'Şef günlük ilerlemeyi girer', how: 'Liste görünümünde "İlerleme gir" ile bugün yapılan miktarı yazın.', go: () => '/dashboard/is-plani?view=sade', look: true },
    ],
  },
]
