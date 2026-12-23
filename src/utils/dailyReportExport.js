// Tek bir günlük raporun Excel ve PDF çıktısı (Excel şablonu doldurulur; PDF, PDF servisine gönderilir).
import { unzipSync, strFromU8, strToU8 } from 'fflate'
import { supabase } from '../lib/supabase'
import { fetchXlsxTemplate, setTemplateCell as setExcelTemplateCell, xlsxZipBlob, downloadXlsxZip, formatExcelDate } from './excelUtils'
import { downloadBlob } from './projectExcelBridge'
import { downloadPeriodReport } from './periodReport'

// Ayrı PDF servisi yalnızca adresi tanımlıysa kullanılır; yayındaki sitede yoktur, PDF tarayıcıda üretilir.
const PDF_SERVICE_ENDPOINT = import.meta.env.VITE_PDF_SERVICE_URL

function todayStr() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function norm(value) {
  return String(value || '').toLocaleLowerCase('tr-TR')
}

// Kayıttaki 'gayk_delici' gibi değerin ekranda okunan hâli.
function displayLabel(value) {
  const text = String(value || '').replaceAll('_', ' ').trim()
  return text ? text.charAt(0).toLocaleUpperCase('tr-TR') + text.slice(1) : '—'
}

function sumCount(rows, predicate) {
  return (rows || []).filter(predicate).reduce((sum, row) => sum + Number(row.count || 0), 0)
}

function dailyProgressStatus(pct) {
  if (pct >= 100) return 'Tamamlandı'
  if (pct > 0) return 'Devam ediyor'
  return ''
}

function aggregateProgressRows(rows) {
  const grouped = new Map()
  ;(rows || []).forEach(row => {
    if (!row.task_id) return
    const current = grouped.get(row.task_id) || { ...row, qty_added: 0, notes: [] }
    current.qty_added += Number(row.qty_added || 0)
    if (row.note) current.notes.push(row.note)
    grouped.set(row.task_id, current)
  })
  return grouped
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

function parseLocalDate(value) {
  const [year, month, day] = String(value || todayStr()).split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

function toDateStr(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function addDays(date, amount) {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

async function buildReportExcelById(reportId, exportProjectId) {
  const templateBuffer = await fetchXlsxTemplate([
    '/excel/fons-solar-gunluk-rapor.xlsx',
    '/fons-solar-gunluk-rapor.xlsx',
    '/excel/fons-solar-gunluk-rapor-sablonu.xlsx',
    '/fons-solar-gunluk-rapor-sablonu.xlsx',
  ])
  const files = unzipSync(new Uint8Array(templateBuffer))

  const { data: report } = await supabase.from('daily_reports').select('*').eq('id', reportId).maybeSingle()
  if (!report) throw new Error('Rapor bulunamadı')

  const selectedDay = report.report_date
  const previousDay = toDateStr(addDays(parseLocalDate(selectedDay), -1))

  const [
    projectRes,
    progressItemsRes,
    purchasesRes,
    ticketsRes,
    personnelRes,
    machineryRes,
    dailyTasksRes,
    progressDailyRes,
    materialUsageRes,
    issuesRes,
    creatorRes,
  ] = await Promise.all([
    supabase.from('projects').select('*').eq('id', exportProjectId).maybeSingle(),
    supabase.from('project_tasks').select('id, task_code, task_name, category, unit, target_qty, notes').eq('project_id', exportProjectId).gt('target_qty', 0).order('planned_start'),
    supabase.from('purchase_requests').select('*').eq('project_id', exportProjectId)
      .gte('created_at', `${selectedDay}T00:00:00`)
      .lte('created_at', `${selectedDay}T23:59:59`)
      .order('created_at', { ascending: true }).limit(6),
    supabase.from('tickets').select('*').eq('project_id', exportProjectId)
      .gte('created_at', `${selectedDay}T00:00:00`)
      .lte('created_at', `${selectedDay}T23:59:59`)
      .order('created_at', { ascending: true }).limit(6),
    supabase.from('personnel_log_entries').select('*').eq('report_id', reportId),
    supabase.from('machinery_logs').select('*').eq('report_id', reportId),
    supabase.from('daily_tasks').select('*').eq('report_id', reportId).order('order_index'),
    supabase.from('progress_daily').select('*').eq('report_id', reportId),
    supabase.from('daily_report_material_usage').select('*').eq('report_id', reportId),
    supabase.from('daily_report_issues').select('*').eq('report_id', reportId),
    report.created_by
      ? supabase.from('profiles').select('full_name, email').eq('id', report.created_by).maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const { data: prevReports } = await supabase
    .from('daily_reports').select('id').eq('project_id', exportProjectId).lte('report_date', previousDay)
  const prevIds = (prevReports || []).map(r => r.id).filter(Boolean)
  const previousTotals = new Map()
  if (prevIds.length) {
    const { data: prevRows } = await supabase.from('progress_daily').select('task_id, qty_added').in('report_id', prevIds)
    ;(prevRows || []).forEach(row => {
      previousTotals.set(row.task_id, (previousTotals.get(row.task_id) || 0) + Number(row.qty_added || 0))
    })
  }

  const projectData = projectRes.data || {}
  const personnel = personnelRes.data || []
  const machinery = machineryRes.data || []
  const progressItems = progressItemsRes.data || []
  const progressByItem = aggregateProgressRows(progressDailyRes.data || [])
  const creatorName = creatorRes.data?.full_name || creatorRes.data?.email || ''
  const reportNotes = decodeStoredMeta('__REPORT_NOTES_META__', report.notes)

  let xml = strFromU8(files['xl/worksheets/sheet1.xml'])
  const put = (cell, value) => { xml = setExcelTemplateCell(xml, cell, value ?? '') }

  put('B5', projectData.name || exportProjectId)
  put('E5', formatExcelDate(report.report_date))
  put('H5', String(report.id).slice(0, 8).toUpperCase())
  put('J5', [
    displayLabel(report.weather),
    `Genel: ${displayLabel(report.general_status)}`,
    report.weather_loss_day ? 'Hava Kayıplı Gün' : '',
  ].filter(Boolean).join(' · '))
  put('L5', creatorName)

  const p = (departments, shifts) => sumCount(personnel, row => {
    const dep = norm(row.department)
    const shift = norm(row.shift)
    return departments.some(key => dep.includes(key)) && shifts.some(key => shift.includes(key))
  })
  const deptCols = [
    { keys: ['idari', 'teknik'], col: 'E' },
    { keys: ['mekanik'], col: 'F' },
    { keys: ['elektrik'], col: 'G' },
    { keys: ['yevmiyeci'], col: 'H' },
    { keys: ['diger', 'diğer'], col: 'I' },
  ]
  deptCols.forEach(({ keys, col }) => {
    put(`${col}9`, p(keys, ['mühendis', 'muhendis', 'tekniker']))
    put(`${col}10`, p(keys, ['usta', 'teknisyen']))
    put(`${col}11`, p(keys, ['işçi', 'isci', 'yardımcı', 'yardimci']))
  })

  // Makine/ekipman adları artık serbest metindir. Şablondaki sekiz satıra,
  // kullanıcı hangi adı girdiyse onu yaz; bilinmeyen ekipmanları atlama.
  machinery.filter(machine => Number(machine.count || 0) > 0).slice(0, 8).forEach((machine, index) => {
    const row = 16 + index
    put(`C${row}`, displayLabel(machine.machine_type))
    put(`E${row}`, Number(machine.count || 0))
    put(`F${row}`, displayLabel(machine.status))
    put(`G${row}`, machine.usage_area || machine.notes || '')
    put(`J${row}`, machine.notes || '')
  })

  const doneTasks = (dailyTasksRes.data || []).filter(t => ['tamamlandı', 'tamamlandi', 'done'].includes(norm(t.type))).slice(0, 7)
  const plannedTasks = (dailyTasksRes.data || []).filter(t => ['planlandı', 'planlandi', 'planned'].includes(norm(t.type))).slice(0, 7)
  doneTasks.forEach((task, idx) => put(`C${26 + idx}`, task.description || ''))
  plannedTasks.forEach((task, idx) => put(`C${35 + idx}`, task.description || ''))

  progressItems.slice(0, 35).forEach((item, idx) => {
    const row = 46 + idx
    const daily = progressByItem.get(item.id)
    const previous = Number(previousTotals.get(item.id) || 0)
    const dailyQty = Number(daily?.qty_added || 0)
    const cumulative = previous + dailyQty
    const target = Number(item.target_qty || 0)
    const pct = target > 0 ? Math.min(1, cumulative / target) : 0
    put(`B${row}`, item.task_code || `K-${String(idx + 1).padStart(2, '0')}`)
    put(`C${row}`, item.task_name || '')
    put(`D${row}`, item.unit || '')
    put(`E${row}`, target || '')
    put(`F${row}`, previous || '')
    put(`G${row}`, dailyQty || '')
    put(`H${row}`, cumulative || '')
    put(`I${row}`, pct)
    put(`J${row}`, dailyProgressStatus(Math.round(pct * 100)))
    put(`K${row}`, daily?.notes?.join(' · ') || daily?.note || item.notes || '')
  })

  ;(materialUsageRes.data || []).slice(0, 7).forEach((material, idx) => {
    const row = 86 + idx
    const meta = decodeStoredMeta('__MATERIAL_META__', material.description)
    put(`C${row}`, material.material_name || '')
    put(`D${row}`, meta.supplier || '')
    put(`E${row}`, Number(material.quantity_used || 0) || '')
    put(`F${row}`, material.unit || '')
    put(`G${row}`, meta.waybill_no || '')
    put(`H${row}`, formatExcelDate(meta.delivery_date || ''))
    put(`I${row}`, meta.storage_location || '')
    put(`K${row}`, meta.description || material.reason || '')
  })

  ;(purchasesRes.data || []).slice(0, 6).forEach((purchase, idx) => {
    const row = 95 + idx
    put(`C${row}`, purchase.title || purchase.material_name || purchase.description || '')
    put(`E${row}`, purchase.quantity || '')
    put(`F${row}`, purchase.unit || '')
    put(`H${row}`, purchase.supplier || '')
    put(`J${row}`, purchase.status || '')
    put(`K${row}`, formatExcelDate(purchase.required_date || purchase.delivery_date || purchase.created_at))
  })

  const issueRows = [...(issuesRes.data || []), ...(ticketsRes.data || [])].slice(0, 6)
  issueRows.forEach((issue, idx) => {
    const row = 103 + idx
    const meta = decodeStoredMeta('__ISSUE_META__', issue.description)
    put(`C${row}`, issue.topic || issue.title || meta.description || issue.description || '')
    put(`E${row}`, issue.category || meta.category || issue.type || '')
    put(`F${row}`, issue.priority || issue.severity || '')
    put(`G${row}`, issue.assigned_to || issue.assignee || '')
    put(`I${row}`, issue.resolution_status || issue.status || '')
    put(`K${row}`, formatExcelDate(issue.closed_at || meta.closed_at || issue.resolved_at || ''))
    put(`L${row}`, issue.notes || meta.notes || meta.description || '')
  })

  put('C110', report.isg_notes || reportNotes.isg_notes || '')
  put('C111', report.incident_notes || reportNotes.incident_notes || '')
  put('C112', [
    report.weather_loss_day ? 'HAVA KAYIPLI GÜN' : '',
    reportNotes.description || report.notes || report.weather_note || '',
  ].filter(Boolean).join(' — '))
  put('C114', creatorName)

  files['xl/worksheets/sheet1.xml'] = strToU8(xml)
  return {
    files,
    reportDate: selectedDay,
    metadata: {
      projectName: projectData.name || exportProjectId,
      reportNo: String(report.id).slice(0, 8).toUpperCase(),
      weather: report.weather || '',
      creatorName,
    },
  }
}

export async function downloadReportExcel(reportId, projectId) {
  const { files, reportDate } = await buildReportExcelById(reportId, projectId)
  downloadXlsxZip(files, `gunluk-rapor-${projectId}-${reportDate}.xlsx`)
}

export async function downloadReportPdf(reportId, projectId, reportDay) {
  if (!PDF_SERVICE_ENDPOINT) return downloadPeriodReport(projectId, 'gun', reportDay, 'pdf')
  const { files, reportDate, metadata } = await buildReportExcelById(reportId, projectId)
  const { data: photos } = await supabase.from('daily_report_photos').select('storage_path')
    .eq('project_id', projectId).eq('report_date', reportDate).order('created_at', { ascending: true })
  const form = new FormData()
  form.append('excel', xlsxZipBlob(files), `rapor-${reportDate}.xlsx`)
  form.append('proje_id', projectId)
  form.append('tarih', reportDate)
  form.append('proje_adi', metadata.projectName)
  form.append('rapor_no', metadata.reportNo)
  form.append('hava', metadata.weather)
  form.append('hazirlayan', metadata.creatorName)
  form.append('photo_paths', JSON.stringify((photos || []).map(p => p.storage_path).filter(Boolean)))
  const res = await fetch(PDF_SERVICE_ENDPOINT, { method: 'POST', body: form })
  if (!res.ok) throw new Error('PDF servisi şu an yanıt vermiyor. Excel olarak indirebilirsiniz.')
  downloadBlob(await res.blob(), `gunluk-rapor-${projectId}-${reportDate}.pdf`)
}
