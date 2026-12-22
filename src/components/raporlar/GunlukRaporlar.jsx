import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh'
import RaporGunu from './RaporGunu'

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const parse = s => new Date(`${s}T12:00:00`)
const isWeekday = s => ![0, 6].includes(parse(s).getDay())

// Pazartesi başlayan ay takvimi (boş hücreler null).
function monthCells(month) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1, 12)
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  return [...Array((first.getDay() + 6) % 7).fill(null), ...Array.from({ length: count }, (_, i) => iso(new Date(month.getFullYear(), month.getMonth(), i + 1, 12)))]
}

// Günlük raporlar: solda ay takvimi (hangi gün rapor geldi, hangi gün gelmedi), sağda seçilen günün raporu.
export default function GunlukRaporlar({ projectId, openReportId, onOpenedReport, onNewReport, onEditReport }) {
  const { user } = useAuth()
  const today = iso(new Date())
  const [reports, setReports] = useState(null)
  const [error, setError] = useState('')
  const [day, setDay] = useState(today)
  const [month, setMonth] = useState(() => parse(today))

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc('get_daily_reports_list', { p_project_id: projectId, p_start_date: null, p_end_date: null, p_page: 0, p_page_size: 1000 })
    if (e || !data?.authorized) { setError('Raporlar yüklenemedi. Sayfayı yenileyip tekrar deneyin.'); setReports(r => r || []); return }
    setError('')
    setReports(data.reports || [])
  }, [projectId])
  useEffect(() => { setReports(null); load() }, [load])
  useRealtimeRefresh(['daily_reports'], load, { name: 'raporlar-', filter: { column: 'project_id', value: projectId } })

  const byDate = useMemo(() => new Map((reports || []).map(r => [r.report_date, r])), [reports])
  const firstDay = useMemo(() => [...byDate.keys()].sort()[0] || today, [byDate, today])

  // İlk açılışta bugünün raporu yoksa son gelen rapor gösterilir; bildirimden gelen rapor her zaman önceliklidir.
  const chosen = useRef(false)
  useEffect(() => {
    if (!reports) return
    const target = openReportId ? reports.find(r => r.id === openReportId)?.report_date : (!chosen.current && !byDate.has(today) && !onNewReport ? [...byDate.keys()].sort().pop() : null)
    chosen.current = true
    if (target) { setDay(target); setMonth(parse(target)) }
    if (openReportId) onOpenedReport?.()
  }, [reports, openReportId, onOpenedReport, byDate, today, onNewReport])

  const report = byDate.get(day)
  const cells = monthCells(month)
  const missing = cells.filter(d => d && d >= firstDay && d < today && isWeekday(d) && !byDate.has(d)).length
  const shiftMonth = n => setMonth(m => new Date(m.getFullYear(), m.getMonth() + n, 1, 12))

  return (
    <div className="rap">
      {error && <div role="alert" className="sd-error" style={{ gridColumn: '1 / -1' }}>{error}</div>}
      <aside className="sd-box rap-cal">
        <div className="rap-cal-head">
          <button type="button" className="sd-btn small" aria-label="Önceki ay" onClick={() => shiftMonth(-1)}>‹</button>
          <strong>{month.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}</strong>
          <button type="button" className="sd-btn small" aria-label="Sonraki ay" onClick={() => shiftMonth(1)}>›</button>
        </div>
        <div className="rap-grid">
          {['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'].map(d => <span key={d} className="rap-dow">{d}</span>)}
          {cells.map((d, i) => {
            if (!d) return <span key={`b${i}`} />
            const has = byDate.has(d)
            const miss = !has && d >= firstDay && d < today && isWeekday(d)
            return (
              <button key={d} type="button" disabled={d > today} aria-pressed={d === day} className={`rap-day${has ? ' has' : miss ? ' miss' : ''}${d === today ? ' today' : ''}`}
                aria-label={`${parse(d).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' })}, ${has ? 'rapor var' : 'rapor yok'}`} onClick={() => setDay(d)}>{Number(d.slice(8))}</button>
            )
          })}
        </div>
        <p className="rap-legend"><i className="has" /> Rapor geldi <i className="miss" /> Gelmedi</p>
        {reports !== null && <p className="rap-sum">{missing ? `Bu ay ${missing} iş gününün raporu eksik.` : 'Bu ay eksik rapor yok.'}</p>}
      </aside>

      <section style={{ minWidth: 0 }}>
        {reports === null ? <div className="sd-box"><div className="sd-empty">Yükleniyor…</div></div>
          : report ? <RaporGunu key={report.id} projectId={projectId} report={report} onEdit={onEditReport && report.created_by === user?.id ? () => onEditReport(report.id) : null} />
            : (
              <div className="sd-box"><div className="sd-empty">
                <p style={{ margin: '0 0 14px' }}>{parse(day).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })} için rapor girilmemiş.</p>
                {onNewReport && <button type="button" className="sd-btn primary" onClick={() => onNewReport(day)}>Günlük rapor gir</button>}
              </div></div>
            )}
      </section>
    </div>
  )
}
