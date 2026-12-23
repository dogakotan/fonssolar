import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { withSignedStorageUrls } from '../../utils/storageUrls'
import { compareTaskCode } from '../../pages/dashboard/components/TabIsPlan'
import { downloadReportExcel, downloadReportPdf } from '../../utils/dailyReportExport'
import { downloadPeriodReport } from '../../utils/periodReport'

const num = n => Number(n || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 })
const cap = v => { const s = String(v || '').replaceAll('_', ' ').trim(); return s ? s[0].toLocaleUpperCase('tr-TR') + s.slice(1) : '' }
const DEPT = { idari: 'İdari', mekanik: 'Mekanik', elektrik: 'Elektrik', yevmiyeci: 'Yevmiyeci' }
const DOWNLOADS = [
  ['Bu günün raporu, PDF', (p, r) => downloadReportPdf(r.id, p, r.report_date)],
  ['Bu günün raporu, Excel', (p, r) => downloadReportExcel(r.id, p)],
  ['Bu haftanın özeti, PDF', (p, r) => downloadPeriodReport(p, 'hafta', r.report_date, 'pdf')],
  ['Bu haftanın özeti, Excel', (p, r) => downloadPeriodReport(p, 'hafta', r.report_date, 'excel')],
  ['Bu ayın özeti, PDF', (p, r) => downloadPeriodReport(p, 'ay', r.report_date, 'pdf')],
  ['Bu ayın özeti, Excel', (p, r) => downloadPeriodReport(p, 'ay', r.report_date, 'excel')],
]

// Notlar tek kolonda önekli JSON olarak durur; ekranda alanlarına ayrılır.
function readNotes(value) {
  const text = String(value || '')
  if (!text.startsWith('__REPORT_NOTES_META__')) return { description: text }
  try { return JSON.parse(text.slice('__REPORT_NOTES_META__'.length)) || {} } catch { return {} }
}

async function progressUntil(projectId, day) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('progress_daily').select('task_id, qty_added, daily_reports!inner(report_date, project_id)')
      .eq('daily_reports.project_id', projectId).lte('daily_reports.report_date', day).range(from, from + 999)
    if (error) return null
    rows.push(...(data || []))
    if (!data || data.length < 1000) return rows
  }
}

// Seçilen günün raporu: tek sayfada yapılan işler, WBS'e göre ilerleme, personel, makine, notlar, fotoğraflar.
export default function RaporGunu({ projectId, report, onEdit }) {
  const [detail, setDetail] = useState(null)
  const [tasks, setTasks] = useState([])
  const [cumulative, setCumulative] = useState(null)
  const [photos, setPhotos] = useState([])
  const [allTasks, setAllTasks] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      const [d, t, c] = await Promise.all([
        supabase.rpc('get_daily_report_detail', { p_report_id: report.id }),
        supabase.from('project_tasks').select('id, task_code, task_name, group_label, target_qty, unit').eq('project_id', projectId),
        progressUntil(projectId, report.report_date),
      ])
      if (!alive) return
      if (d.error || !d.data?.authorized) { setError('Rapor yüklenemedi.'); return }
      setDetail(d.data)
      setTasks(t.data || [])
      setCumulative(c)
      const signed = await withSignedStorageUrls('saha-fotolari', d.data.photos || [])
      if (alive) setPhotos(signed)
    })()
    return () => { alive = false }
  }, [projectId, report.id, report.report_date, report.updated_at])

  const groups = useMemo(() => {
    if (!detail) return []
    const today = new Map()
    ;(detail.progress || []).forEach(p => {
      const cur = today.get(p.task_id) || { qty: 0, notes: [], item: p.progress_items }
      cur.qty += Number(p.qty_added || 0)
      if (p.note) cur.notes.push(p.note)
      today.set(p.task_id, cur)
    })
    const sum = new Map()
    ;(cumulative || []).forEach(r => sum.set(r.task_id, (sum.get(r.task_id) || 0) + Number(r.qty_added || 0)))
    const map = new Map()
    tasks.filter(t => today.has(t.id) || (allTasks && Number(t.target_qty) > 0)).sort(compareTaskCode).forEach(t => {
      const day = today.get(t.id)
      const target = Number(t.target_qty || 0)
      const total = cumulative ? (sum.get(t.id) || 0) : Number(day?.item?.total_progress || 0)
      const key = t.group_label || 'Diğer işler'
      if (!map.has(key)) map.set(key, [])
      map.get(key).push({ ...t, day: day?.qty || 0, note: day?.notes.join(' · '), total, pct: target > 0 ? Math.round((total / target) * 100) : null })
    })
    return [...map]
  }, [detail, tasks, cumulative, allTasks])

  async function download(label, fn) {
    setBusy(label)
    try { await fn(projectId, report) } catch (e) { window.alert(`İndirilemedi. ${e.message}`) }
    setBusy('')
  }

  if (error) return <div role="alert" className="sd-error">{error}</div>
  if (!detail) return <div className="sd-box"><div className="sd-empty">Rapor yükleniyor…</div></div>

  const r = detail.report
  const notes = readNotes(r.notes)
  const done = (detail.tasks || []).filter(t => String(t.type).startsWith('tamam'))
  const planned = (detail.tasks || []).filter(t => String(t.type).startsWith('plan'))
  const people = {}
  ;(detail.personnel || []).forEach(p => { (people[p.department] ||= []).push(`${p.count} ${p.shift}`) })

  return (
    <div className="sd-stack">
      <div className="sd-bar" style={{ marginBottom: 0 }}>
        <div>
          <h3 className="sd-hello" style={{ margin: 0 }}>{new Date(`${r.report_date}T12:00:00`).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h3>
          <span className="sd-muted">{r.profiles?.full_name || 'Bilinmiyor'} hazırladı</span>
        </div>
        <div className="sd-right">
          {onEdit && <button type="button" className="sd-btn" onClick={onEdit}>Raporu düzenle</button>}
          <select className="sd-input auto" aria-label="İndir" value="" disabled={!!busy} onChange={e => { const d = DOWNLOADS[Number(e.target.value)]; if (d) download(...d) }}>
            <option value="">{busy ? 'Hazırlanıyor…' : 'İndir…'}</option>
            {DOWNLOADS.map(([label], i) => <option key={label} value={i}>{label}</option>)}
          </select>
        </div>
      </div>

      <div className="sd-box sd-pad">
        <dl className="sd-facts">
          <div><dt>Durum</dt><dd>{cap(r.general_status) || '-'}</dd></div>
          <div><dt>Hava</dt><dd>{cap(r.weather) || '-'}{r.weather_loss_day ? ', hava kayıplı gün' : ''}</dd></div>
          <div><dt>Personel</dt><dd>{r.worker_count || 0} kişi</dd></div>
          <div><dt>Makine</dt><dd>{(detail.machinery || []).reduce((s, m) => s + Number(m.count || 0), 0)} adet</dd></div>
        </dl>
      </div>

      <div className="rap-two">
        <TaskBox title="Bugün yapılanlar" rows={done} empty="Yapılan iş yazılmamış." />
        <TaskBox title="Yarın yapılacaklar" rows={planned} empty="Yarının işi yazılmamış." />
      </div>

      <div className="sd-box">
        <h3>İş planına göre ilerleme
          <label className="sd-muted" style={{ marginLeft: 'auto', fontWeight: 400, fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={allTasks} onChange={e => setAllTasks(e.target.checked)} /> Bütün işleri göster
          </label>
        </h3>
        {groups.length === 0 ? <div className="sd-empty" style={{ padding: 20 }}>Bu gün miktar girilmemiş.</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table className="sd-proj rap-prog">
              <thead><tr><th>İş</th><th className="num">Bugün</th><th className="num">Toplam / hedef</th><th>Tamamlanan</th></tr></thead>
              {groups.map(([name, rows]) => (
                <tbody key={name}>
                  <tr><th colSpan={4} scope="rowgroup" className="rap-group">{name}</th></tr>
                  {rows.map(t => (
                    <tr key={t.id}>
                      <td><span className="sd-muted">{t.task_code}</span> {t.task_name}{t.note && <div className="sd-muted" style={{ fontSize: 13 }}>{t.note}</div>}</td>
                      <td className="num">{t.day > 0 ? <strong>+{num(t.day)} {t.unit}</strong> : '-'}</td>
                      <td className="num">{num(t.total)} / {num(t.target_qty)} {t.unit}</td>
                      <td>{t.pct == null ? '-' : <span className="sd-prog" style={{ '--v': `${Math.min(100, t.pct)}%` }}><i />%{t.pct}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </div>

      <div className="rap-two">
        <div className="sd-box"><h3>Personel</h3>
          <div className="sd-pad" style={{ display: 'grid', gap: 8 }}>
            {Object.keys(people).length === 0 && <span className="sd-muted">Personel girilmemiş.</span>}
            {Object.entries(people).map(([dep, list]) => <div key={dep}><span className="sd-muted">{DEPT[dep] || cap(dep)}: </span>{list.join(', ')}</div>)}
          </div>
        </div>
        <div className="sd-box"><h3>Makine</h3>
          <div className="sd-pad" style={{ display: 'grid', gap: 8 }}>
            {(detail.machinery || []).length === 0 && <span className="sd-muted">Makine girilmemiş.</span>}
            {(detail.machinery || []).map(m => <div key={m.id || m.machine_type}>{m.count} {cap(m.machine_type)} <span className={`sd-tag ${m.status === 'arızalı' ? 'red' : ''}`}>{cap(m.status)}</span>{m.notes ? <span className="sd-muted"> {m.notes}</span> : null}</div>)}
          </div>
        </div>
      </div>

      {(notes.description || notes.isg_notes || notes.incident_notes) && (
        <div className="sd-box"><h3>Notlar</h3>
          <div className="sd-pad" style={{ display: 'grid', gap: 10 }}>
            {[['İSG', notes.isg_notes], ['Olay ve ziyaret', notes.incident_notes], ['Saha notu', notes.description]].filter(([, v]) => v).map(([k, v]) => <div key={k}><div className="sd-muted" style={{ fontSize: 13 }}>{k}</div><div style={{ whiteSpace: 'pre-wrap' }}>{v}</div></div>)}
          </div>
        </div>
      )}

      <div className="sd-box"><h3>Fotoğraflar <span className="sd-muted" style={{ fontWeight: 400 }}>{photos.length}</span></h3>
        {photos.length === 0 ? <div className="sd-empty" style={{ padding: 20 }}>Fotoğraf yüklenmemiş.</div> : (
          <div className="rap-photos sd-pad">
            {photos.map(p => <a key={p.id || p.storage_path} href={p.signed_url} target="_blank" rel="noreferrer"><img src={p.signed_url} alt={p.caption || 'Saha fotoğrafı'} loading="lazy" />{p.caption && <span>{p.caption}</span>}</a>)}
          </div>
        )}
      </div>
    </div>
  )
}

function TaskBox({ title, rows, empty }) {
  return (
    <div className="sd-box"><h3>{title}</h3>
      <div className="sd-pad">
        {rows.length === 0 ? <span className="sd-muted">{empty}</span> : <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>{rows.map((t, i) => <li key={t.id || i}>{t.description}</li>)}</ul>}
      </div>
    </div>
  )
}
