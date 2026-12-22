// Demo sunucusu: Supabase isteklerini tarayıcı içinde karşılar. Kurallar canlıdaki fonksiyonların kısa karşılığıdır.
import * as seed from '../tests-register-mock/sahaVerisi.js'

const { U, dayFrom } = seed
export const HOST = 'https://demo.invalid'
export const PEOPLE = {
  admin: { id: U.admin, name: 'Selim Aydın', label: 'Yönetici' },
  proje_yoneticisi: { id: U.pm, name: 'Deniz Arslan', label: 'Proje Müdürü' },
  satin_alma_muhendisi: { id: U.satin, name: 'Elif Şahin', label: 'Satın Alma Mühendisi' },
  tasarim_muhendisi: { id: U.tasarim, name: 'Can Yıldız', label: 'Tasarım Mühendisi' },
  santiye_sefi: { id: U.sef, name: 'Murat Kaya', label: 'Şantiye Şefi' },
}
const MENU = {
  admin: ['genel', 'is-plani', 'satin-alma', 'rapor-listesi', 'tickets', 'projeler', 'proje-ekle', 'kullanicilar'],
  proje_yoneticisi: ['genel', 'is-plani', 'satin-alma', 'rapor-listesi', 'tickets', 'projeler', 'proje-ekle', 'kullanicilar'],
  satin_alma_muhendisi: ['genel', 'satin-alma', 'tickets', 'projeler'],
  tasarim_muhendisi: ['genel', 'is-plani', 'satin-alma', 'rapor-listesi', 'tickets', 'projeler'],
  santiye_sefi: ['genel', 'is-plani', 'satin-alma', 'rapor-listesi', 'tickets'],
}
export const IZMIR = 'ornek-izmir'
const nameOf = id => Object.values(PEOPLE).find(p => p.id === id)?.name || null
const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const NAMES = [['kurgu-', 'ornek-'], ['Kurgu Yönetici', 'Selim Aydın'], ['Kurgu Müdür', 'Deniz Arslan'], ['Kurgu Şef', 'Murat Kaya'], ['Kurgu Satınalma', 'Elif Şahin'], ['Kurgu Tasarım', 'Can Yıldız'], ['Kurgu Usta', 'Ali Usta'], ['SRN-014 ·', 'SRN-014 (NCR) ·'], ['Deneme Metal', 'Demo Metal'], ['Kurgu ', 'Örnek ']]
const real = value => JSON.parse(NAMES.reduce((s, [a, b]) => s.replaceAll(a, b), JSON.stringify(value)))

export const session = { role: 'proje_yoneticisi' }
const me = () => PEOPLE[session.role]
const listeners = new Set()
export const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = () => { S.version += 1; listeners.forEach(fn => fn()) }

export let S
export function reset() {
  const requests = real(seed.REQUESTS).map(r => ({ ...r, needed_by: r.required_date, status_log: [], items: r.items.map(i => ({ ...i, supplier_name: i.unit_price ? 'Örnek Ticaret' : null })), offers: r.offers.map(o => ({ ...o, notes: o.delivery_days ? `${o.delivery_days} günde teslim` : null })) }))
  requests[3].selected_offer_id = requests[3].offers[0].id
  const tasks = real(seed.TASKS).map(t => ({ ...t, project_id: IZMIR }))
  const dyTasks = real(seed.TASKS).slice(0, 6).map((t, i) => ({ ...t, id: `d${i + 1}`, project_id: 'ornek-diyarbakir', progress_pct: [100, 20, 0, 0, 0, 0][i], total_progress: t.target_qty * [1, 0.2, 0, 0, 0, 0][i], status: i === 0 ? 'tamamlandi' : i === 1 ? 'devam_ediyor' : 'bekliyor' }))
  const reports = real(seed.REPORTS)
  const progress = [], details = {}
  reports.forEach((r, i) => {
    const d = real(seed.rpc('get_daily_report_detail', { p_report_id: r.id }))
    const qty = { t2: 40 + (i % 3) * 5, t4: 55 + (i % 4) * 8, t5: 4 }
    details[r.id] = { personnel: d.personnel, machinery: d.machinery, tasks: d.tasks, photos: [], weather_note: '8°C', weather_loss_day: false, notes: d.report.notes }
    Object.entries(qty).forEach(([task_id, qty_added]) => progress.push({ id: uid(), task_id, qty_added, note: task_id === 't4' && i === 0 ? 'Zemin sert' : null, report_id: r.id, project_id: IZMIR, report_date: r.report_date }))
  })
  tasks.filter(t => t.target_qty && t.total_progress).forEach(t => {
    const rest = t.total_progress - progress.filter(p => p.task_id === t.id).reduce((s, p) => s + p.qty_added, 0)
    if (rest > 0) progress.push({ id: uid(), task_id: t.id, qty_added: rest, note: null, report_id: null, project_id: IZMIR, report_date: dayFrom(-30) })
  })
  const notifications = real(seed.NOTIFICATIONS).flatMap(n => [U.admin, U.pm].map(recipient_id => ({ ...n, id: uid(), recipient_id })))
  notifications.push({ id: uid(), recipient_id: U.satin, project_id: 'ornek-diyarbakir', entity_type: 'purchase_request', entity_id: requests[1].id, event_type: 'approved', title: 'Teklif toplanacak talep: DC kablo 6 mm²', body: 'SAT-2026-040 · Örnek Diyarbakır GES · 2 kalem', is_read: false, created_at: new Date(Date.now() - 36e5).toISOString() })
  notifications.push({ id: uid(), recipient_id: U.tasarim, project_id: IZMIR, entity_type: 'ticket', entity_id: seed.TICKETS[1].id, event_type: 'status_changed', title: 'Size atanan sorun: String planı sahadaki sıra sayısıyla uyuşmuyor', body: 'SRN-013 (NCR) · Örnek İzmir GES', is_read: false, created_at: new Date(Date.now() - 72e5).toISOString() })
  notifications.push({ id: uid(), recipient_id: U.sef, project_id: IZMIR, entity_type: 'purchase_request', entity_id: requests[4].id, event_type: 'status_changed', title: 'Sipariş verildi: İş güvenliği malzemesi', body: 'SAT-2026-031 · Örnek İzmir GES · Malzeme gelince teslim aldığınızı işaretleyin', is_read: false, created_at: new Date(Date.now() - 9e6).toISOString() })
  S = {
    version: (S?.version || 0) + 1, requests, tasks: [...tasks, ...dyTasks], reports, details, progress, notifications,
    deps: seed.DEPS.map(d => ({ ...d, project_id: IZMIR })),
    tickets: real(seed.TICKETS).map(t => ({ ...t, attachments: [], comments: [], history: [] })),
    drafts: [], files: {}, requestNo: 42, ticketNo: 15, demo: {},
    projects: [
      { id: IZMIR, name: 'Örnek İzmir GES', location: 'İzmir', start_date: dayFrom(-80), target_date: dayFrom(100), capacity_kwp: 12400, capacity_kwe: 10000, panel_count: 21600, inverter_count: 24 },
      { id: 'ornek-diyarbakir', name: 'Örnek Diyarbakır GES', location: 'Diyarbakır', start_date: dayFrom(-80), target_date: dayFrom(210), capacity_kwp: 8200, capacity_kwe: 6600, panel_count: 14200, inverter_count: 16 },
    ].map(p => ({ ...p, status: 'aktif', project_type: 'arazi_ges', created_at: `${dayFrom(-90)}T08:00:00Z` })),
  }
  S.tickets[0].comments.push({ id: uid(), content: 'Pompa akşama sahada olur.', user_name: 'Deniz Arslan', created_at: new Date(Date.now() - 24e5).toISOString() })
  listeners.forEach(fn => fn())
}
reset()

const projectName = id => S.projects.find(p => p.id === id)?.name || 'Genel'
const myProjects = () => (session.role === 'santiye_sefi' ? S.projects.slice(0, 1) : S.projects)
const mine = rows => rows.filter(r => !r.project_id || myProjects().some(p => p.id === r.project_id))
const scoped = (rows, pid) => mine(rows).filter(r => !pid || r.project_id === pid)
const newest = rows => [...rows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
const fail = message => { throw new Error(message) }
const only = (...roles) => { if (!roles.includes(session.role)) fail('Bu işlem için yetkiniz yok.') }

function notify(recipient, project_id, entity_type, entity_id, event_type, title, body) {
  if (!recipient || recipient === me().id) return
  S.notifications = S.notifications.filter(n => !(n.recipient_id === recipient && n.entity_id === entity_id))
  S.notifications.push({ id: uid(), recipient_id: recipient, project_id, entity_type, entity_id, event_type, title, body, is_read: false, created_at: now() })
}
function notifyRequest(target, r, event, title, text) {
  const to = { talep_sahibi: [r.requested_by], onaylayan: [U.pm, U.admin], satin_alma: [U.satin] }[target]
  to.forEach(id => notify(id, r.project_id, 'purchase_request', r.id, event, `${title}: ${r.title}`, [r.request_no, projectName(r.project_id), text].filter(Boolean).join(' · ')))
}
const ticketLine = t => `SRN-${String(t.ticket_no).padStart(3, '0')} (NCR) · ${projectName(t.project_id)}`
const requestOf = id => S.requests.find(r => r.id === id) || fail('Talep bulunamadı.')
const ticketOf = id => S.tickets.find(t => t.id === id) || fail('Sorun bulunamadı.')
const APPROVED = ['onaylandi', 'revize_onaylandi']

function addProgress(task_id, qty_added, report_date, report_id = null, note = null) {
  const t = S.tasks.find(x => x.id === task_id)
  if (!t) return
  S.progress.push({ id: uid(), task_id, qty_added: Number(qty_added), note, report_id, project_id: t.project_id, report_date })
  refreshTask(t)
}
function refreshTask(t) {
  if (!Number(t.target_qty)) return
  t.total_progress = S.progress.filter(p => p.task_id === t.id).reduce((s, p) => s + Number(p.qty_added), 0)
  t.progress_pct = Math.min(100, Math.round((t.total_progress / t.target_qty) * 100))
  t.status = t.progress_pct >= 100 ? 'tamamlandi' : t.progress_pct > 0 ? 'devam_ediyor' : 'bekliyor'
}
const overall = pid => { const l = S.tasks.filter(t => t.project_id === pid); const w = t => Math.max(1, (new Date(t.planned_end) - new Date(t.planned_start)) / 864e5); return l.length ? Math.round(l.reduce((s, t) => s + t.progress_pct * w(t), 0) / l.reduce((s, t) => s + w(t), 0)) : 0 }
const reportsOf = pid => S.reports.filter(r => r.project_id === pid).sort((a, b) => b.report_date.localeCompare(a.report_date))

const RPC = {
  get_my_role: () => session.role,
  get_my_projects: () => myProjects(),
  has_purchasing_engineer: () => true,
  get_profile_names: a => (a.p_ids || []).map(id => ({ id, full_name: nameOf(id) })).filter(x => x.full_name),
  get_home_overview: () => myProjects().map(p => {
    const last = reportsOf(p.id)[0]?.report_date || null
    return { id: p.id, name: p.name, progress: overall(p.id), target_date: p.target_date, last_report_date: last, reported_today: last === dayFrom(0), late_tasks: S.tasks.filter(t => t.project_id === p.id && t.progress_pct < 100 && t.planned_end < dayFrom(0)).length }
  }),
  get_project_by_date: a => {
    const p = S.projects.find(x => x.id === a.p_project_id)
    if (!p) return { authorized: false }
    const r = reportsOf(p.id)[0]
    const cats = [...new Set(S.tasks.filter(t => t.project_id === p.id).map(t => t.category))]
    return { authorized: true, project: { ...p, progress: overall(p.id) }, report: r || null, overall_pct: overall(p.id), tasks: S.tasks.filter(t => t.project_id === p.id), weather_lost_days: 0, category_weights: cats.map(category => ({ category, weight_pct: Math.round(100 / cats.length), avg_progress: overall(p.id) })) }
  },
  get_project_gantt: a => {
    const p = S.projects.find(x => x.id === a.p_project_id)
    return p ? { authorized: true, project: p, tasks: S.tasks.filter(t => t.project_id === p.id), task_progress: {} } : { authorized: false }
  },
  get_purchase_requests_list: a => ({ authorized: true, requests: newest(scoped(S.requests, a.p_project_id)) }),
  get_purchase_request_detail: a => { const r = S.requests.find(x => x.id === (a.p_id || a.p_request_id)); return r ? { authorized: true, request: r } : { authorized: false } },
  get_tickets_list: a => newest(scoped(S.tickets, a.p_project_id)).map(t => ({ ...t, comment_count: t.comments.length, project_name: projectName(t.project_id) })),
  get_ticket_detail: a => { const t = ticketOf(a.p_ticket_id); return { ticket: { ...t, project_name: projectName(t.project_id) }, attachments: t.attachments, comments: t.comments, history: t.history } },
  get_ticket_assignees: () => Object.values(PEOPLE).map(p => ({ id: p.id, full_name: p.name, role_name: p.label })),
  get_daily_reports_list: a => { const l = scoped(S.reports, a.p_project_id).sort((x, y) => y.report_date.localeCompare(x.report_date)); return { authorized: true, reports: l, total_count: l.length } },
  get_daily_report_detail: a => {
    const r = S.reports.find(x => x.id === a.p_report_id)
    if (!r) return { authorized: false }
    const d = S.details[r.id]
    return { authorized: true, report: { ...r, ...d, profiles: { full_name: r.creator_name } }, project: { id: r.project_id, name: projectName(r.project_id) }, personnel: d.personnel, machinery: d.machinery, tasks: d.tasks, photos: d.photos, materials: [], issues: [],
      progress: S.progress.filter(p => p.report_id === r.id).map(p => { const t = S.tasks.find(x => x.id === p.task_id); return t && { ...p, source: 'daily_report', progress_items: { name: t.task_name, unit: t.unit, target_qty: t.target_qty, total_progress: t.total_progress } } }).filter(Boolean) }
  },

  create_purchase_request_multi: a => {
    const r = { id: uid(), request_no: `SAT-2026-0${S.requestNo++}`, title: a.p_title, project_id: a.p_project_id, project_name: projectName(a.p_project_id), is_multi_item: true, status: 'teklif_toplama', urgency: a.p_urgency, requested_by: me().id, requester_name: me().name, created_at: now(), needed_by: a.p_needed_by, receiver_name: a.p_receiver_name, contact_phone: a.p_contact_phone, request_note: a.p_request_note, selected_offer_id: null, offers_submitted_at: null, offer_count: 0, offers: [],
      items: a.p_items.map((i, n) => ({ ...i, requester_note: i.note, id: uid(), item_no: n + 1, quantity: Number(i.quantity), approval_status: 'bekliyor', approved_qty: null, unit_price: null, order_no: null, received_at: null })) }
    S.requests.push(r)
    if (session.role === 'santiye_sefi') S.demo.request = r.id
    notifyRequest('onaylayan', r, 'created', 'Onayınızı bekleyen talep', `${me().name} açtı`)
    window.demoToast(session.role === 'proje_yoneticisi' ? 'Talep kaydedildi. "Sıra bende" listesinde onayınızı bekliyor.' : 'Talep proje müdürüne düştü. Görmek için panelden "Proje müdürü" rolüne geçin.')
    return r.id
  },
  review_purchase_request_items: a => {
    only('admin', 'proje_yoneticisi')
    const r = requestOf(a.p_request_id)
    let ask = 0
    for (const d of a.p_decisions) {
      const i = r.items.find(x => x.id === d.item_id)
      const qty = Number(d.approved_qty) || null
      Object.assign(i, { approval_status: d.status, approved_qty: d.status === 'revize_onaylandi' ? qty : d.status === 'onaylandi' ? i.quantity : null, pm_note: d.note?.trim() || null })
      if (d.status === 'mutabakat') { ask += 1; Object.assign(i, { proposed_qty: qty, requester_answer: null, requester_answer_note: null }) }
    }
    const ok = r.items.filter(i => APPROVED.includes(i.approval_status)).length
    if (ask) notifyRequest('talep_sahibi', r, 'status_changed', 'Miktar değişikliği yanıtınızı bekliyor', `${ask} kalem`)
    if (!r.items.some(i => ['bekliyor', 'mutabakat'].includes(i.approval_status))) {
      notifyRequest('talep_sahibi', r, 'approved', ok ? 'Talebiniz onaylandı' : 'Talebiniz reddedildi', ok ? `${ok} kalem onaylandı` : '')
      if (ok) notifyRequest('satin_alma', r, 'approved', 'Teklif toplanacak talep', `${ok} kalem`)
    }
  },
  respond_purchase_request_items: a => {
    const r = requestOf(a.p_request_id)
    if (r.requested_by !== me().id) fail('Miktar değişikliğini yalnızca talebi açan yanıtlar.')
    let counter = 0
    for (const x of a.p_answers) {
      const i = r.items.find(it => it.id === x.item_id)
      if (!x.accept) counter += 1
      Object.assign(i, { approval_status: 'bekliyor', proposed_qty: x.accept ? i.proposed_qty : Number(x.qty), requester_answer: x.accept ? 'kabul' : 'karsi', requester_answer_note: x.note || null })
    }
    if (!r.items.some(i => i.approval_status === 'mutabakat')) notifyRequest('onaylayan', r, 'status_changed', 'Son onayınızı bekleyen talep', counter ? `Şef ${counter} kalemde başka miktar istedi` : 'Şef yeni miktarı kabul etti')
  },
  add_purchase_offer: a => {
    const r = requestOf(a.p_request_id)
    r.offers = [...r.offers, { id: uid(), supplier_id: a.p_supplier_id, supplier_name_freetext: a.p_supplier_name_freetext, amount: a.p_amount, currency: a.p_currency, valid_until: a.p_valid_until, notes: a.p_notes, storage_path: a.p_storage_path, created_at: now() }]
    r.offer_count = r.offers.length
  },
  delete_purchase_offer: a => { S.requests.forEach(r => { r.offers = r.offers.filter(o => o.id !== a.p_offer_id); r.offer_count = r.offers.length || r.offer_count }) },
  submit_purchase_offers: a => {
    const r = requestOf(a.p_request_id)
    if (r.items.some(i => ['bekliyor', 'mutabakat'].includes(i.approval_status))) fail('Önce bütün kalemler onaylanmalı.')
    Object.assign(r, { offers_submitted_at: now(), stage_rejection_note: null })
    notifyRequest('onaylayan', r, 'status_changed', 'Teklif seçiminizi bekleyen talep', `${r.offers.length} teklif var`)
  },
  decide_purchase_offer: a => {
    only('admin', 'proje_yoneticisi')
    const r = requestOf(a.p_request_id)
    if (!a.p_offer_id) { Object.assign(r, { offers_submitted_at: null, stage_rejection_note: a.p_note }); notifyRequest('satin_alma', r, 'status_changed', 'Başka teklif istendi', a.p_note); return }
    r.selected_offer_id = a.p_offer_id
    notifyRequest('satin_alma', r, 'status_changed', 'Teklif onaylandı, sipariş verin', r.offers.find(o => o.id === a.p_offer_id)?.supplier_name_freetext)
  },
  save_purchase_request_item_pricing: a => {
    const r = requestOf(a.p_request_id)
    a.p_pricing.forEach(x => Object.assign(r.items.find(i => i.id === x.item_id), { supplier_name: x.supplier_name, unit_price: x.unit_price === '' ? null : Number(x.unit_price), freight_price: Number(x.freight_price) || null, expected_delivery: x.expected_delivery, order_no: x.order_no || null }))
    if (r.items.filter(i => APPROVED.includes(i.approval_status)).every(i => i.unit_price != null && i.order_no)) notifyRequest('talep_sahibi', r, 'status_changed', 'Sipariş verildi', 'Malzeme gelince teslim aldığınızı işaretleyin')
  },
  mark_purchase_request_item_received: a => {
    const r = S.requests.find(x => x.items.some(i => i.id === a.p_item_id))
    r.items.find(i => i.id === a.p_item_id).received_at = a.p_received ? now() : null
    if (r.items.filter(i => APPROVED.includes(i.approval_status)).every(i => i.received_at)) { notifyRequest('onaylayan', r, 'status_changed', 'Malzeme teslim alındı', `${me().name} teslim aldı`); notifyRequest('satin_alma', r, 'status_changed', 'Malzeme teslim alındı', `${me().name} teslim aldı`) }
  },
  cancel_purchase_request_negotiation_flow: a => { Object.assign(requestOf(a.p_request_id), { status: 'iptal', notes: a.p_note }) },

  assign_ticket: a => {
    only('admin', 'proje_yoneticisi')
    const t = ticketOf(a.p_ticket_id)
    const id = a.p_user_id || null
    t.history.push({ id: uid(), field: 'assigned_to', new_name: nameOf(id), user_name: me().name, created_at: now() })
    Object.assign(t, { assigned_to: id, assignee_name: nameOf(id), updated_at: now() })
    notify(id, t.project_id, 'ticket', t.id, 'status_changed', `Size atanan sorun: ${t.title}`, ticketLine(t))
  },
  update_ticket_status: a => {
    const t = ticketOf(a.p_ticket_id)
    const next = { basla: 'işlemde', cozuldu: 'kapatıldı', iptal: 'iptal_edildi', yeniden_ac: 'gönderildi' }[a.p_action]
    t.history.push({ id: uid(), field: 'status', old_value: t.status, new_value: next, user_name: me().name, created_at: now() })
    if (a.p_note) t.comments.push({ id: uid(), content: a.p_note, user_name: me().name, created_at: now() })
    Object.assign(t, { status: next, updater_name: me().name, updated_at: now() })
    const title = { işlemde: 'Sorun işleme alındı', kapatıldı: 'Sorun çözüldü', iptal_edildi: 'Sorun iptal edildi', gönderildi: 'Sorun yeniden açıldı' }[next]
    ;[t.created_by, U.pm].forEach(id => notify(id, t.project_id, 'ticket', t.id, 'status_changed', `${title}: ${t.title}`, ticketLine(t)))
  },
  add_ticket_comment: a => { const t = ticketOf(a.p_ticket_id); t.comments.push({ id: uid(), content: a.p_content, user_name: me().name, created_at: now() }) },
  delete_own_open_ticket: a => { S.tickets = S.tickets.filter(t => t.id !== a.p_ticket_id) },

  save_daily_report: a => {
    let r = S.reports.find(x => x.project_id === a.p_project_id && x.report_date === a.p_report_date)
    if (!r) { r = { id: uid(), project_id: a.p_project_id, project_name: projectName(a.p_project_id), report_date: a.p_report_date, created_by: me().id, creator_name: me().name, created_at: now() }; S.reports.push(r) }
    Object.assign(r, { weather: a.p_weather, general_status: a.p_general_status, worker_count: a.p_worker_count, updated_at: now() })
    S.details[r.id] = { personnel: a.p_personnel, machinery: a.p_machinery, tasks: a.p_daily_tasks, photos: S.details[r.id]?.photos || [], weather_note: a.p_weather_note, weather_loss_day: false, notes: a.p_notes || '' }
    const touched = new Set(S.progress.filter(p => p.report_id === r.id).map(p => p.task_id))
    S.progress = S.progress.filter(p => p.report_id !== r.id)
    S.tasks.filter(t => touched.has(t.id)).forEach(refreshTask)
    ;(a.p_task_progress || []).forEach(p => addProgress(p.task_id, p.qty_added, a.p_report_date, r.id, p.note))
    if (session.role === 'santiye_sefi') S.demo.report = r.id
    window.demoToast('Rapor proje müdürüne düştü. Görmek için panelden "Proje müdürü" rolüne geçin.')
    ;[U.pm, U.admin].forEach(id => notify(id, r.project_id, 'daily_report', r.id, 'created', `${r.project_name} günlük raporu geldi`, `${me().name} · ${r.worker_count} kişi sahada`))
    return r.id
  },
  add_task_progress: a => { addProgress(a.p_task_id, a.p_qty, a.p_report_date, null, a.p_note) },
  set_task_milestone_status: a => {
    const t = S.tasks.find(x => x.id === a.p_task_id)
    Object.assign(t, { status: a.p_status, progress_pct: a.p_status === 'tamamlandi' ? 100 : a.p_status === 'devam_ediyor' ? Math.max(t.progress_pct, 10) % 100 : 0 })
  },
  save_project_plan: a => {
    only('admin', 'proje_yoneticisi')
    const c = a.p_changes, gone = new Set(c.remove || [])
    S.tasks = S.tasks.filter(t => !gone.has(t.id)).map(t => ({ ...t, ...(c.update || []).find(u => u.id === t.id) }))
      .concat((c.insert || []).map(t => ({ progress_pct: 0, total_progress: 0, target_qty: 0, status: 'bekliyor', category: 'mekanik', project_id: a.p_project_id, ...t })))
    S.tasks.filter(t => t.project_id === a.p_project_id).forEach(refreshTask)
    const set = new Map((c.deps || []).map(d => [d.task_id, d.items]))
    S.deps = S.deps.filter(d => !set.has(d.task_id) && !gone.has(d.task_id) && !gone.has(d.predecessor_id)).concat([...set].flatMap(([task_id, items]) => items.map(i => ({ ...i, task_id, project_id: a.p_project_id }))))
    if (c.project) Object.assign(S.projects.find(p => p.id === a.p_project_id), c.project)
    S.demo.plan = true
  },
}
RPC.demo_ticket = row => INSERT.tickets(row).id
const reads = fn => /^(get_|has_)/.test(fn)

export function call(fn, args = {}) {
  if (!RPC[fn]) { if (reads(fn)) return null; fail('Bu işlem demoda kapalı, gerçek sistemde çalışır.') }
  const out = RPC[fn](args)
  if (!reads(fn)) changed()
  // Ekranın elindeki satır, sonraki değişikliklerle sessizce değişmesin diye kopya döner.
  return out === undefined ? null : JSON.parse(JSON.stringify(out))
}
export const as = (role, fn, args) => { const back = session.role; session.role = role; try { return call(fn, args) } finally { session.role = back } }

// Aylık plan: miktarı görevin aylarına eşit dağıtır.
function monthly() {
  return S.tasks.filter(t => Number(t.target_qty) > 0).flatMap(t => {
    const months = []
    for (let d = new Date(`${t.planned_start.slice(0, 7)}-01T12:00:00`); d <= new Date(`${t.planned_end}T12:00:00`); d.setMonth(d.getMonth() + 1)) months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`)
    return months.map(month => ({ id: `${t.id}-${month}`, project_id: t.project_id, task_id: t.id, month, planned_qty: Math.round(t.target_qty / months.length), actual_qty: S.progress.filter(p => p.task_id === t.id && p.report_date.slice(0, 7) === month.slice(0, 7)).reduce((s, p) => s + p.qty_added, 0), source: 'plan', note: null }))
  })
}
const TABLES = {
  projects: () => myProjects().map(p => ({ ...p, progress: overall(p.id) })),
  project_tasks: () => mine(S.tasks), task_dependencies: () => S.deps, daily_reports: () => S.reports, daily_report_drafts: () => S.drafts,
  daily_tasks: () => Object.entries(S.details).flatMap(([report_id, d]) => (d.tasks || []).map((t, i) => ({ id: `${report_id}-${i}`, order_index: i, ...t, report_id }))),
  progress_daily: () => S.progress.map(p => ({ ...p, daily_reports: { report_date: p.report_date, project_id: p.project_id } })),
  notifications: () => S.notifications.filter(n => n.recipient_id === me().id),
  profiles: () => Object.entries(PEOPLE).map(([key, p]) => ({ id: p.id, full_name: p.name, email: `${key}@ornek.test`, role_key: key, project_id: key === 'santiye_sefi' ? IZMIR : null, created_at: '2026-10-01T08:00:00Z' })),
  suppliers: () => ['Örnek Elektrik', 'Örnek Kablo A.Ş.', 'Örnek Ticaret', 'Demo Metal'].map((name, i) => ({ id: `77777777-0000-4000-8000-00000000000${i}`, name })),
  procurement_items: () => [['Galvaniz kablo kanalı 200x60', 'elektrik'], ['Solar kablo 6 mm² siyah', 'elektrik'], ['M10 dübel', 'mekanik'], ['Topraklama kazığı 2 m', 'topraklama'], ['MC4 konnektör çifti', 'elektrik']].map(([equipment, category], i) => ({ id: `88888888-0000-4000-8000-00000000000${i}`, project_id: IZMIR, equipment, category })),
  tickets: () => mine(S.tickets), purchase_requests: () => mine(S.requests),
  vw_task_monthly_plan_vs_actual: monthly, task_monthly_plan: monthly,
  roles: () => Object.entries(PEOPLE).map(([key, p]) => ({
    key, display_name: p.label, is_manager: key === 'admin', tabs_unrestricted: key === 'admin', default_tab: 'genel',
    role_allowed_tabs: [...MENU[key], 'bildirimler', 'daily-report'].map((tab_key, order_index) => ({ tab_key, order_index })),
    role_sidebar_items: MENU[key].map((item_key, order_index) => ({ item_key, order_index })),
  })),
}
const at = (row, path) => path.split('.').reduce((v, k) => v?.[k], row)
const OPS = {
  eq: (v, x) => String(v) === x, neq: (v, x) => String(v) !== x, is: (v, x) => (x === 'null' ? v == null : String(v) === x),
  lt: (v, x) => cmp(v, x) < 0, lte: (v, x) => cmp(v, x) <= 0, gt: (v, x) => cmp(v, x) > 0, gte: (v, x) => cmp(v, x) >= 0,
  in: (v, x) => x.slice(1, -1).split(',').map(s => s.replace(/^"|"$/g, '')).includes(String(v)),
}
const cmp = (a, b) => (typeof a === 'number' ? a - Number(b) : String(a ?? '').localeCompare(b))
function filterRows(rows, params) {
  let out = rows
  for (const [key, value] of params) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or', 'and'].includes(key)) continue
    const dot = value.indexOf('.')
    const op = OPS[value.slice(0, dot)]
    if (op) out = out.filter(r => op(at(r, key), value.slice(dot + 1)))
  }
  const order = params.get('order')
  if (order) out = [...out].sort((a, b) => { for (const part of order.split(',')) { const [k, dir] = part.split('.'); const d = typeof a[k] === 'number' ? a[k] - b[k] : String(a[k] ?? '').localeCompare(String(b[k] ?? ''), 'tr'); if (d) return dir === 'desc' ? -d : d } return 0 })
  const from = Number(params.get('offset') || 0)
  return params.get('limit') ? out.slice(from, from + Number(params.get('limit'))) : out
}
const INSERT = {
  tickets: row => {
    const t = { id: uid(), ...row, ticket_no: S.ticketNo++, project_name: projectName(row.project_id), creator_name: me().name, assigned_to: null, assignee_name: null, created_at: now(), updated_at: now(), attachments: [], comments: [], history: [] }
    S.tickets.push(t)
    if (session.role === 'santiye_sefi') S.demo.ticket = t.id
    window.demoToast('Sorun proje müdürüne düştü. Görmek için panelden "Proje müdürü" rolüne geçin.')
    ;[U.pm, U.admin].forEach(id => notify(id, t.project_id, 'ticket', t.id, 'created', `Yeni sorun: ${t.title}`, ticketLine(t)))
    return t
  },
  ticket_attachments: row => { const f = { id: uid(), ...row }; ticketOf(row.ticket_id).attachments.push(f); return f },
  daily_report_photos: row => { const f = { id: uid(), ...row }; S.details[row.report_id].photos.push(f); return f },
  daily_report_drafts: row => { S.drafts = S.drafts.filter(d => !(d.project_id === row.project_id && d.report_date === row.report_date && d.user_id === row.user_id)); S.drafts.push({ id: uid(), ...row }); return row },
}
const STORE = { notifications: 'notifications', daily_reports: 'reports', daily_report_drafts: 'drafts', purchase_requests: 'requests', tickets: 'tickets' }

function table(name, method, params, body, single) {
  const rows = TABLES[name]?.() || []
  if (method === 'GET' || method === 'HEAD') {
    const out = filterRows(rows, params)
    return single ? out[0] ?? null : out
  }
  if (method === 'POST') {
    if (!INSERT[name]) fail('Bu işlem demoda kapalı, gerçek sistemde çalışır.')
    const out = (Array.isArray(body) ? body : [body]).map(INSERT[name])
    changed()
    return single ? out[0] : out
  }
  if (!STORE[name]) fail('Bu işlem demoda kapalı, gerçek sistemde çalışır.')
  const hit = new Set(filterRows(rows, params).map(r => r.id))
  const list = S[STORE[name]]
  const out = list.filter(r => hit.has(r.id))
  if (method === 'PATCH') out.forEach(r => Object.assign(r, body))
  if (method === 'DELETE') S[STORE[name]] = list.filter(r => !hit.has(r.id))
  if (name !== 'notifications') changed()
  return single ? out[0] ?? null : out
}

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body ?? null), { status, headers: { 'Content-Type': 'application/json', ...headers } })
const wmoDay = { weathercode: [2, 3], temperature_2m_max: [12, 11], temperature_2m_min: [4, 3], precipitation_probability_max: [10, 35] }

export function installFetch() {
  const original = window.fetch.bind(window)
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url || String(input), window.location.href)
    if (url.host.startsWith('geocoding-api')) return json({ results: [{ latitude: 38.4, longitude: 27.1 }] })
    if (url.host.endsWith('open-meteo.com')) return json({ current: { temperature_2m: 9, weathercode: 2, windspeed_10m: 14, relativehumidity_2m: 62 }, daily: wmoDay })
    if (/generate-pdf|tcmb-kurlar/.test(url.pathname)) return json({ message: 'Demoda dosya hazırlanmaz, gerçek sistemde iner.' }, 503)
    if (url.origin !== HOST) return url.protocol === 'blob:' || url.origin === window.location.origin ? original(input, init) : json({ message: 'Demoda dış bağlantı yok.' }, 503)
    const method = (init.method || 'GET').toUpperCase()
    const headers = new Headers(init.headers)
    try {
      if (url.pathname.startsWith('/auth/v1/')) return json(authUser())
      if (url.pathname.startsWith('/functions/v1/')) return url.pathname.endsWith('agent-chat') ? json({ text: 'Bu bir demo, asistan burada kapalı. Gerçek sistemde sorularınızı yanıtlar.' }) : json({ error: 'Bu işlem demoda kapalı, gerçek sistemde çalışır.' }, 400)
      const body = typeof init.body === 'string' && init.body ? JSON.parse(init.body) : {}
      const name = url.pathname.split('/').pop()
      if (url.pathname.startsWith('/rest/v1/rpc/')) return json(call(name, body))
      const single = (headers.get('accept') || '').includes('vnd.pgrst.object')
      const out = table(name, method, url.searchParams, body, single)
      if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'Content-Range': `*/${out.length}` } })
      return json(out)
    } catch (e) {
      return json({ message: e.message, code: 'P0001' }, 400)
    }
  }
}

const b64 = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const authUser = () => ({ id: me().id, aud: 'authenticated', role: 'authenticated', email: `${session.role}@ornek.test`, user_metadata: { full_name: me().name }, app_metadata: {} })
export function tokenFor(role) {
  session.role = role
  const exp = Math.floor(Date.now() / 1000) + 86400 * 30
  return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: me().id, role: 'authenticated', exp })}.c2ln`, refresh_token: 'demo' }
}

// Yüklenen dosyalar tarayıcıda kalır.
export const storage = {
  upload: async (path, file) => { S.files[path] = URL.createObjectURL(file); return { data: { path }, error: null } },
  remove: async () => ({ data: [], error: null }),
  createSignedUrls: async paths => ({ data: paths.map(path => ({ path, signedUrl: S.files[path] || null })), error: null }),
  createSignedUrl: async path => ({ data: { signedUrl: S.files[path] || null }, error: null }),
  getPublicUrl: path => ({ data: { publicUrl: S.files[path] || '' } }),
}
