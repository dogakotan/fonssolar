// Saha akışı için kurgu veri: talepler, sorunlar, günlük raporlar, iş planı. Tarihler bugüne göre üretilir, test eskimez.
const pad = n => String(n).padStart(2, '0')
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const dayFrom = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return iso(d) }
const at = (n, h = 9) => `${dayFrom(n)}T0${h}:15:00+03:00`

export const U = {
  admin: '00000000-0000-4000-8000-000000000001', pm: '00000000-0000-4000-8000-000000000002', sef: '00000000-0000-4000-8000-000000000003',
  satin: '00000000-0000-4000-8000-000000000005', tasarim: '00000000-0000-4000-8000-000000000006',
}
const NAME = { [U.admin]: 'Kurgu Yönetici', [U.pm]: 'Kurgu Müdür', [U.sef]: 'Kurgu Şef', [U.satin]: 'Kurgu Satınalma', [U.tasarim]: 'Kurgu Tasarım' }
const IZ = { project_id: 'kurgu-izmir', project_name: 'Kurgu İzmir GES' }
const DY = { project_id: 'kurgu-diyarbakir', project_name: 'Kurgu Diyarbakır GES' }

const item = (n, name, quantity, unit, o = {}) => ({ id: `11111111-0000-4000-8000-0000000000${pad(n)}`, item_no: (n % 10) || 10, name, quantity, unit, approval_status: 'bekliyor', approved_quantity: null, decision_note: null, unit_price: null, currency: 'TRY', vat_rate: 20, order_no: null, received_at: null, spec: null, usage_area: null, ...o })
const ok = { approval_status: 'onaylandi' }
const req = (n, no, title, base, o) => ({ id: `22222222-0000-4000-8000-0000000000${pad(n)}`, request_no: no, title, ...base, is_multi_item: true, status: 'teklif_toplama', urgency: 'normal', requested_by: U.sef, requester_name: 'Kurgu Şef', created_at: at(-n), required_date: dayFrom(10 - n), offer_count: 0, selected_offer_id: null, offers_submitted_at: null, notes: null, items: [], offers: [], ...o })
const offer = (n, supplier, total, days, o = {}) => ({ id: `33333333-0000-4000-8000-0000000000${pad(n)}`, supplier_name_freetext: supplier, amount: total, currency: 'TRY', delivery_days: days, note: null, attachment_path: null, created_at: at(-2), ...o })

export const REQUESTS = [
  req(1, 'SAT-2026-041', 'Kablo kanalı ve bağlantı malzemesi', IZ, { urgency: 'çok_acil', items: [item(1, 'Galvaniz kablo kanalı 200x60', 480, 'm'), item(2, 'Kanal bağlantı takımı', 240, 'adet'), item(3, 'M10 dübel', 1000, 'adet')] }),
  req(2, 'SAT-2026-040', 'DC kablo 6 mm²', DY, { items: [item(11, 'Solar kablo 6 mm² siyah', 4000, 'm', ok), item(12, 'Solar kablo 6 mm² kırmızı', 4000, 'm', ok)], offer_count: 1, offers: [offer(1, 'Kurgu Kablo A.Ş.', 312000, 10)] }),
  req(3, 'SAT-2026-038', 'Topraklama malzemesi', IZ, { items: [item(21, 'Galvaniz şerit 30x3,5', 600, 'm', ok), item(22, 'Topraklama kazığı 2 m', 40, 'adet', ok)], offer_count: 3, offers_submitted_at: at(-1), offers: [offer(2, 'Kurgu Elektrik', 96500, 5), offer(3, 'Örnek Ticaret', 91200, 12), offer(4, 'Deneme Metal', 104000, 3)] }),
  req(4, 'SAT-2026-035', 'Konnektör MC4', IZ, { urgency: 'acil', items: [item(31, 'MC4 konnektör çifti', 800, 'adet', ok)], offer_count: 3, selected_offer_id: '33333333-0000-4000-8000-000000000005', offers: [offer(5, 'Kurgu Elektrik', 48000, 4), offer(6, 'Örnek Ticaret', 52000, 6), offer(7, 'Deneme Metal', 50500, 8)] }),
  req(5, 'SAT-2026-031', 'İş güvenliği malzemesi', IZ, { items: [item(41, 'Baret', 30, 'adet', { ...ok, unit_price: 210, order_no: 'SIP-118' }), item(42, 'Emniyet kemeri', 12, 'adet', { ...ok, unit_price: 1450, order_no: 'SIP-118', received_at: at(-1) })], selected_offer_id: 'x', offer_count: 3 }),
  req(9, 'SAT-2026-022', 'Beton C25', IZ, { items: [item(51, 'Hazır beton C25', 60, 'm³', { ...ok, unit_price: 2900, order_no: 'SIP-101', received_at: at(-3) })], selected_offer_id: 'x', offer_count: 3 }),
]

const ticket = (n, no, title, base, o) => ({ id: `44444444-0000-4000-8000-0000000000${pad(n)}`, ticket_no: no, title, description: title, ...base, category: 'genel', severity: 'orta', status: 'gönderildi', created_by: U.sef, creator_name: 'Kurgu Şef', assigned_to: null, assignee_name: null, updater_name: null, location: null, created_at: at(-n), updated_at: at(-n), comment_count: 0, ...o })
export const TICKETS = [
  ticket(2, 14, 'Trafo köşkü temelinde su birikiyor', IZ, { severity: 'kritik', location: 'Köşk 1', description: 'Dünkü yağmurdan sonra temel çukurunda 20 cm su var. Beton dökümü duruyor, pompa gerekiyor.' }),
  ticket(4, 13, 'String planı sahadaki sıra sayısıyla uyuşmuyor', IZ, { category: 'elektrik', severity: 'yüksek', status: 'işlemde', assigned_to: U.tasarim, assignee_name: 'Kurgu Tasarım', location: 'B blok' }),
  ticket(6, 12, 'Kazık çakım makinesinin hidroliği kaçırıyor', DY, { category: 'mekanik', status: 'gönderildi', assigned_to: U.pm, assignee_name: 'Kurgu Müdür' }),
  ticket(12, 9, 'Şantiye girişinde aydınlatma yok', IZ, { status: 'kapatıldı', updater_name: 'Kurgu Müdür' }),
]

const task = (id, code, name, group, s, e, pct, qty = 0, unit = null) => ({ id, task_code: code, task_name: name, name, group_label: group, category: 'mekanik', planned_start: dayFrom(s), planned_end: dayFrom(e), progress_pct: pct, status: pct >= 100 ? 'tamamlandi' : pct > 0 ? 'devam_ediyor' : 'bekliyor', target_qty: qty, unit, total_progress: qty * pct / 100, responsible: 'Kurgu Usta', crew: 'Ekip A', notes: null })
export const TASKS = [
  task('t1', '1.1', 'Saha temizliği ve tesviye', 'İnşaat › Hafriyat', -80, -61, 100, 12000, 'm²'),
  task('t2', '1.2', 'Kablo kanalı kazısı', 'İnşaat › Hafriyat', -65, -20, 80, 4200, 'm'),
  task('t3', '1.3', 'Çevre çiti', 'İnşaat › Çit', -50, -11, 60, 2100, 'm'),
  task('t4', '2.1', 'Kazık çakımı', 'Mekanik › Taşıyıcı', -40, 5, 45, 3600, 'adet'),
  task('t5', '2.2', 'Konstrüksiyon montajı', 'Mekanik › Taşıyıcı', -18, 32, 10, 900, 'masa'),
  task('t6', '2.3', 'Panel montajı', 'Mekanik › Panel', 33, 74, 0, 21600, 'adet'),
  task('t7', '3.1', 'DC kablolama', 'Elektrik › DC', 27, 71, 0, 90000, 'm'),
  task('t8', '3.2', 'İnverter montajı', 'Elektrik › AC', 44, 63, 0, 24, 'adet'),
  task('t9', '3.3', 'Trafo köşkü', 'Elektrik › AC', -30, -6, 30),
  task('t10', '4.1', 'Kabul ve devreye alma', 'Devreye Alma', 75, 89, 0),
  task('t11', '4.2', 'Geçici kabul', 'Devreye Alma', 94, 94, 0),
]
export const DEPS = [
  { task_id: 't2', predecessor_id: 't1', dep_type: 'SS', lag_days: 15 },
  { task_id: 't5', predecessor_id: 't4', dep_type: 'SS', lag_days: 22 },
  { task_id: 't6', predecessor_id: 't5', dep_type: 'FS', lag_days: 0 },
  { task_id: 't10', predecessor_id: 't6', dep_type: 'FS', lag_days: 0 },
]
export const GANTT = { authorized: true, project: { id: IZ.project_id, name: IZ.project_name, start_date: dayFrom(-80), target_date: dayFrom(100) }, tasks: TASKS, task_progress: {} }

const REPORT_DAYS = [-1, -2, -3, -4, -6, -7, -8, -9, -10, -13, -14, -15, -16]
export const REPORTS = REPORT_DAYS.map((n, i) => ({ id: `55555555-0000-4000-8000-0000000000${pad(i + 1)}`, report_date: dayFrom(n), ...IZ, created_by: U.sef, creator_name: 'Kurgu Şef', weather: 'bulutlu', general_status: 'normal', worker_count: 34, created_at: at(n), notes: '' }))
function reportDetail(id) {
  const r = REPORTS.find(x => x.id === id) || REPORTS[0]
  const p = (task_id, qty_added, note = null) => { const t = TASKS.find(x => x.id === task_id); return { id: `${id}-${task_id}`, task_id, qty_added, note, source: 'daily_report', progress_items: { name: t.task_name, unit: t.unit, target_qty: t.target_qty, total_progress: t.total_progress } } }
  return {
    authorized: true, report: { ...r, weather_loss_day: false, weather_note: '8°C', profiles: { full_name: 'Kurgu Şef' }, notes: `__REPORT_NOTES_META__${JSON.stringify({ isg_notes: 'Sabah iş güvenliği konuşması yapıldı.', incident_notes: 'Kontrol ekibi sahayı gezdi.', description: 'B blokta zemin sert, çakım yavaşladı.' })}` },
    project: { id: IZ.project_id, name: IZ.project_name },
    personnel: [{ shift: 'mühendis', department: 'idari', count: 2 }, { shift: 'usta', department: 'mekanik', count: 8 }, { shift: 'işçi', department: 'mekanik', count: 18 }, { shift: 'usta', department: 'elektrik', count: 6 }],
    machinery: [{ machine_type: 'ekskavatör', count: 2, status: 'çalışıyor' }, { machine_type: 'gayk_delici', count: 1, status: 'arızalı', notes: 'Hidrolik kaçağı' }],
    tasks: [{ type: 'tamamlandı', description: 'A blok 4-9. sıra kazık çakımı bitti' }, { type: 'tamamlandı', description: 'Kablo kanalı 60 m kazıldı' }, { type: 'planlandı', description: 'A blok 10-14. sıra kazık çakımı' }],
    progress: [p('t2', 60), p('t4', 85, 'Zemin sert'), p('t5', 12)], materials: [], photos: [], issues: [],
  }
}

const HOME = [
  { id: IZ.project_id, name: IZ.project_name, progress: 38, target_date: dayFrom(100), last_report_date: dayFrom(-1), reported_today: false, late_tasks: 3 },
  { id: DY.project_id, name: DY.project_name, progress: 12, target_date: dayFrom(210), last_report_date: dayFrom(-9), reported_today: false, late_tasks: 1 },
]
const PROJECT = {
  authorized: true, project: { id: IZ.project_id, name: IZ.project_name, status: 'aktif', project_type: 'arazi_ges', location: 'İzmir', start_date: dayFrom(-80), target_date: dayFrom(100), capacity_kwp: 12400, capacity_kwe: 10000, panel_count: 21600, inverter_count: 24 },
  report: { id: REPORTS[0].id, report_date: dayFrom(-1), worker_count: 34, creator_name: 'Kurgu Şef' }, overall_pct: 38, tasks: TASKS, weather_lost_days: 2,
  category_weights: [{ category: 'mekanik', weight_pct: 50, avg_progress: 42 }, { category: 'elektrik_dc', weight_pct: 30, avg_progress: 11 }, { category: 'topraklama', weight_pct: 20, avg_progress: 55 }],
}
export const NOTIFICATIONS = [
  { id: '66666666-0000-4000-8000-000000000001', project_id: IZ.project_id, entity_type: 'purchase_request', entity_id: REQUESTS[0].id, event_type: 'created', title: 'Onayınızı bekleyen talep: Kablo kanalı ve bağlantı malzemesi', body: 'Kurgu İzmir GES · 3 kalem · Kurgu Şef açtı', is_read: false, created_at: new Date(Date.now() - 9 * 60000).toISOString() },
  { id: '66666666-0000-4000-8000-000000000002', project_id: IZ.project_id, entity_type: 'ticket', entity_id: TICKETS[0].id, event_type: 'created', title: 'Yeni sorun: Trafo köşkü temelinde su birikiyor', body: 'SRN-014 · Kurgu İzmir GES · Kritik', is_read: false, created_at: new Date(Date.now() - 50 * 60000).toISOString() },
  { id: '66666666-0000-4000-8000-000000000003', project_id: IZ.project_id, entity_type: 'daily_report', entity_id: REPORTS[0].id, event_type: 'created', title: 'Kurgu İzmir GES günlük raporu geldi', body: 'Kurgu Şef · 34 kişi sahada', is_read: true, created_at: at(-1) },
]

// Rolün göreceği satırlar: şef yalnızca kendi projesini görür.
export function rpc(fn, args, role) {
  const scope = rows => rows.filter(r => (role !== 'santiye_sefi' || r.project_id === IZ.project_id) && (!args.p_project_id || r.project_id === args.p_project_id))
  switch (fn) {
    case 'has_purchasing_engineer': return true
    case 'get_home_overview': return role === 'santiye_sefi' ? HOME.slice(0, 1) : HOME
    case 'get_purchase_requests_list': return { authorized: true, requests: scope(REQUESTS) }
    case 'get_purchase_request_detail': { const r = REQUESTS.find(x => x.id === (args.p_request_id || args.p_id)); return r ? { authorized: true, request: r, items: r.items, offers: r.offers, requester_name: r.requester_name, suppliers: [] } : { authorized: false } }
    case 'get_tickets_list': return scope(TICKETS)
    case 'get_ticket_detail': {
      const t = TICKETS.find(x => x.id === args.p_ticket_id)
      return { ticket: t, attachments: [], comments: [{ id: 1, content: 'Pompa akşama sahada olur.', user_name: NAME[U.pm], created_at: at(-1) }], history: [{ id: 1, field: 'severity', old_value: 'yüksek', new_value: 'kritik', user_name: NAME[U.pm], created_at: at(-1, 8) }] }
    }
    case 'get_ticket_assignees': return [{ id: U.pm, full_name: NAME[U.pm], role_name: 'Proje müdürü' }, { id: U.tasarim, full_name: NAME[U.tasarim], role_name: 'Tasarım mühendisi' }, { id: U.sef, full_name: NAME[U.sef], role_name: 'Şantiye şefi' }]
    case 'get_daily_reports_list': return { authorized: true, reports: scope(REPORTS), total_count: REPORTS.length }
    case 'get_daily_report_detail': return reportDetail(args.p_report_id)
    case 'get_project_by_date': return PROJECT
    case 'get_project_gantt': return GANTT
    default: return undefined
  }
}
export function rest(table) {
  if (table === 'task_dependencies') return DEPS
  if (table === 'project_tasks') return TASKS
  if (table === 'projects') return HOME.map(h => ({ id: h.id, name: h.name, progress: h.progress, target_date: h.target_date, status: 'aktif' }))
  if (table === 'progress_daily') return TASKS.filter(t => t.target_qty && t.total_progress).map(t => ({ task_id: t.id, qty_added: t.total_progress, daily_reports: { report_date: dayFrom(-2), project_id: IZ.project_id } }))
  if (table === 'notifications') return NOTIFICATIONS
  return undefined
}

// Yazılanı hatırlayan iş planı: save_project_plan çağrısını uygular, sonraki okuma yeni hâli döner.
export async function installPlanState(page, { gantt = GANTT, deps = DEPS } = {}) {
  const state = { tasks: gantt.tasks.map(t => ({ ...t })), deps: deps.map(d => ({ ...d })), changes: [] }
  const send = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  await page.route(/rpc\/get_project_gantt/, r => send(r, { ...gantt, tasks: state.tasks }))
  await page.route(/rest\/v1\/task_dependencies/, r => send(r, state.deps))
  await page.route(/rpc\/save_project_plan/, r => {
    const c = JSON.parse(r.request().postData()).p_changes
    state.changes.push(c)
    const gone = new Set(c.remove || [])
    state.tasks = state.tasks.filter(t => !gone.has(t.id)).map(t => ({ ...t, ...(c.update || []).find(u => u.id === t.id) }))
      .concat((c.insert || []).map(t => ({ progress_pct: 0, total_progress: 0, status: 'beklemede', ...t })))
    const set = new Map((c.deps || []).map(d => [d.task_id, d.items]))
    state.deps = state.deps.filter(d => !set.has(d.task_id) && !gone.has(d.task_id) && !gone.has(d.predecessor_id))
      .concat([...set].flatMap(([task_id, items]) => items.map(i => ({ ...i, task_id }))))
    return send(r, null)
  })
  return state
}
