// Bir haftanın ya da ayın günlük raporlarından özet rapor (PDF / Excel).
import { supabase } from '../lib/supabase'
import { withSignedStorageUrls } from './storageUrls'
import { exportPeriodReportPdf, exportPeriodReportExcel } from './exportUtils'

function norm(value) {
  return String(value || '').toLocaleLowerCase('tr-TR')
}

function decodeStoredMeta(prefix, value) {
  const text = String(value || '')
  if (!text.startsWith(prefix)) return { description: text }
  try {
    return JSON.parse(text.slice(prefix.length)) || { description: '' }
  } catch {
    return { description: text }
  }
}

// Haftalık/aylık müşteri raporu için dönem verisini toplar — bilinçli olarak
// maliyet/tedarik/talep/fatura ve kişi adı (assigned_to vb.) hiç sorgulanmaz.
async function buildPeriodReportData(projectId, startDate, endDate, daily) {
  const { data: reportsData } = await supabase
    .from('daily_reports')
    .select('id, report_date, notes, weather, weather_note, weather_loss_day, created_by')
    .eq('project_id', projectId)
    .gte('report_date', startDate)
    .lte('report_date', endDate)
    .order('report_date')
  const periodReports = reportsData || []
  const reportIds = periodReports.map(r => r.id)
  const activeDays = new Set(periodReports.map(r => r.report_date)).size

  const { data: priorReportsData } = await supabase
    .from('daily_reports')
    .select('id')
    .eq('project_id', projectId)
    .lt('report_date', startDate)
  const priorReportIds = (priorReportsData || []).map(r => r.id)

  const empty = Promise.resolve({ data: [] })
  const [personnelRes, machineryRes, tasksRes, issuesRes, progressDailyRes, priorProgressRes, progressItemsRes, photosRes] =
    await Promise.all([
      reportIds.length ? supabase.from('personnel_log_entries').select('department, shift, count').in('report_id', reportIds) : empty,
      reportIds.length ? supabase.from('machinery_logs').select('machine_type, count').in('report_id', reportIds) : empty,
      reportIds.length ? supabase.from('daily_tasks').select('report_id, type, description').in('report_id', reportIds).order('order_index') : empty,
      reportIds.length ? supabase.from('daily_report_issues').select('report_id, topic, description').in('report_id', reportIds) : empty,
      reportIds.length ? supabase.from('progress_daily').select('task_id, qty_added').in('report_id', reportIds) : empty,
      priorReportIds.length ? supabase.from('progress_daily').select('task_id, qty_added').in('report_id', priorReportIds) : empty,
      supabase.from('project_tasks').select('id, task_name, category, unit, target_qty').eq('project_id', projectId).gt('target_qty', 0).order('planned_start'),
      supabase.from('daily_report_photos').select('storage_path, report_date').eq('project_id', projectId).gte('report_date', startDate).lte('report_date', endDate).order('report_date').limit(9),
    ])

  const personnel = {}
  ;(personnelRes.data || []).forEach(row => {
    const dep = norm(row.department)
    const key = ['idari', 'teknik'].some(k => dep.includes(k)) ? 'idari'
      : dep.includes('mekanik') ? 'mekanik'
      : dep.includes('elektrik') ? 'elektrik'
      : dep.includes('yevmiyeci') ? 'yevmiyeci'
      : 'diger'
    const shift = norm(row.shift)
    const role = ['mühendis', 'muhendis', 'tekniker'].some(k => shift.includes(k)) ? 'muhendis'
      : ['usta', 'teknisyen'].some(k => shift.includes(k)) ? 'usta'
      : 'isci'
    personnel[key] = personnel[key] || { muhendis: 0, usta: 0, isci: 0 }
    personnel[key][role] += Number(row.count || 0)
  })

  const equipmentMap = new Map()
  ;(machineryRes.data || []).forEach(row => {
    const key = row.machine_type || 'Diğer'
    equipmentMap.set(key, (equipmentMap.get(key) || 0) + Number(row.count || 0))
  })
  const equipment = Array.from(equipmentMap.entries())
    .filter(([, total]) => total > 0)
    .map(([type, total]) => ({ type, total }))

  const taskTexts = type => (tasksRes.data || []).filter(t => t.type === type).map(t => t.description).filter(Boolean).slice(0, 40)
  const completedTasks = taskTexts('tamamlandı')

  const priorTotals = new Map()
  ;(priorProgressRes.data || []).forEach(row => {
    priorTotals.set(row.task_id, (priorTotals.get(row.task_id) || 0) + Number(row.qty_added || 0))
  })
  const periodTotals = new Map()
  ;(progressDailyRes.data || []).forEach(row => {
    periodTotals.set(row.task_id, (periodTotals.get(row.task_id) || 0) + Number(row.qty_added || 0))
  })
  const progressItems = (progressItemsRes.data || [])
    .map(item => {
      const before = Number(priorTotals.get(item.id) || 0)
      const added = Number(periodTotals.get(item.id) || 0)
      const after = before + added
      const target = Number(item.target_qty || 0)
      const pct = target > 0 ? Math.round(Math.min(1, after / target) * 100) : 0
      return { name: item.task_name, category: item.category, unit: item.unit, target, before, added, after, pct }
    })
    .filter(item => item.added > 0 || item.before > 0)

  const reportDateById = new Map(periodReports.map(r => [r.id, r.report_date]))
  const notes = []
  periodReports.forEach(r => {
    const meta = decodeStoredMeta('__REPORT_NOTES_META__', r.notes)
    if (meta.isg_notes) notes.push({ date: r.report_date, type: 'İSG', text: meta.isg_notes })
    if (meta.incident_notes) notes.push({ date: r.report_date, type: 'Olağandışı Olay', text: meta.incident_notes })
    // Genel not iç yazışmadır: günlük raporda görünür, müşteriye giden haftalık/aylık özete girmez.
    if (daily && meta.description) notes.push({ date: r.report_date, type: 'Genel', text: meta.description })
    if (daily && r.weather_note) notes.push({ date: r.report_date, type: 'Hava', text: r.weather_note })
  })
  ;(issuesRes.data || []).forEach(issue => {
    if (!issue.description) return
    notes.push({ date: reportDateById.get(issue.report_id) || '', type: issue.topic || 'Not', text: issue.description })
  })
  notes.sort((a, b) => (a.date || '').localeCompare(b.date || ''))

  // Fotoğraf klasörü herkese açık değil; geçici imzalı adres gerekir.
  const photos = (await withSignedStorageUrls('saha-fotolari', photosRes.data || [])).map(p => p.signed_url).filter(Boolean)

  let day = null
  if (daily && periodReports.length) {
    const r = periodReports[0]
    const { data: names } = r.created_by ? await supabase.rpc('get_profile_names', { p_ids: [r.created_by] }) : { data: [] }
    day = { weather: r.weather || '', weatherLoss: !!r.weather_loss_day, preparedBy: names?.[0]?.full_name || '', plannedTasks: taskTexts('planlandı') }
  }

  return { reportCount: periodReports.length, activeDays, personnel, equipment, completedTasks, progressItems, notes, photos, day }
}

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// period: 'gun' (yalnızca PDF) | 'hafta' | 'ay', day: YYYY-MM-DD (dönemin içindeki herhangi bir gün), type: 'pdf' | 'excel'
export async function downloadPeriodReport(projectId, period, day, type) {
  const ref = new Date(`${day}T12:00:00`)
  const start = new Date(ref)
  const end = new Date(ref)
  if (period === 'hafta') {
    start.setDate(ref.getDate() - ((ref.getDay() + 6) % 7))
    end.setTime(start.getTime())
    end.setDate(start.getDate() + 6)
  } else if (period === 'ay') {
    start.setDate(1)
    end.setMonth(ref.getMonth() + 1, 0)
  }
  const [{ data: project }, data] = await Promise.all([
    supabase.from('projects').select('name, capacity_kwp, progress').eq('id', projectId).maybeSingle(),
    buildPeriodReportData(projectId, iso(start), iso(end), period === 'gun'),
  ])
  const meta = { name: project?.name || projectId, capacityKwp: project?.capacity_kwp, progress: project?.progress }
  const range = period === 'gun' ? start.toLocaleDateString('tr-TR') : `${start.toLocaleDateString('tr-TR')} – ${end.toLocaleDateString('tr-TR')}`
  const args = [meta, { gun: 'Günlük', hafta: 'Haftalık', ay: 'Aylık' }[period], range, data]
  if (type === 'pdf') await exportPeriodReportPdf(...args)
  else await exportPeriodReportExcel(...args)
}
