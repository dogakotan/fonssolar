import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { useRealtimeRefresh } from '../../../hooks/useRealtimeRefresh'
import { UnauthorizedScopeNotice } from '../../../components/ui/DataStatusBanner'
import { PROJECT_STATUS_META } from '../../../utils/projectStatus'
import { requestStage, isOpenRequest } from '../../../lib/satinAlma/stage'
import { isOpenTicket, openDays, ticketNo, ticketTitle } from '../../../utils/ticketStatus'
import { isClosed, isTaskLate } from '../../../lib/isPlan/delay'
import { addDays, diffDays, toKey, todayKey } from '../../../lib/isPlan/dates'

const TYPE = { arazi_ges: 'Arazi GES', cati_ges: 'Çatı GES', depolamali_ges: 'Depolamalı GES' }
const CATEGORY = {
  mobilizasyon: 'Mobilizasyon', mekanik: 'Mekanik', elektrik_dc: 'Elektrik DC', elektrik_ac: 'Elektrik AC', elektrik_og: 'Elektrik OG',
  topraklama: 'Topraklama', enh: 'ENH', devreye_alma: 'Devreye alma', evrak_sureci: 'Evrak süreci', satin_alma: 'Satın alma',
  kolon_montaji: 'Kolon montajı', kiris_montaji: 'Kiriş montajı', asik_montaji: 'Aşık montajı', panel_montaji: 'Panel montajı', kosk_trafo: 'Köşk trafo',
}
const cap = v => { const s = String(v || '').replaceAll('_', ' '); return s ? s[0].toLocaleUpperCase('tr-TR') + s.slice(1) : '' }
const date = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '-')
const short = d => new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })
const num = (v, unit) => (v == null || v === '' ? '-' : `${Number(v).toLocaleString('tr-TR')} ${unit}`)

// Plana göre bugün olması gereken yüzde: her görevin süresinin ne kadarı geçtiği, görev ortalaması.
function plannedPct(tasks, day) {
  const dated = tasks.filter(t => t.planned_start && t.planned_end && t.status !== 'iptal')
  if (!dated.length) return null
  const sum = dated.reduce((s, t) => {
    const start = toKey(t.planned_start)
    const span = Math.max(1, diffDays(toKey(t.planned_end), start) + 1)
    return s + Math.min(1, Math.max(0, (diffDays(day, start) + 1) / span))
  }, 0)
  return Math.round((sum / dated.length) * 100)
}

// Proje özeti: ne durumdayız, ne gecikti, bu hafta ne var, kim neyi bekliyor. Ayrıntı sekmelerde.
export default function ProjeOzet({ projectId, onGoTab }) {
  const [data, setData] = useState(null)
  const [tickets, setTickets] = useState([])
  const [requests, setRequests] = useState([])
  const [error, setError] = useState('')
  const today = todayKey()

  const load = useCallback(async () => {
    const [p, t, r] = await Promise.all([
      supabase.rpc('get_project_by_date', { p_project_id: projectId, p_date: todayKey() }),
      supabase.rpc('get_tickets_list', { p_project_id: projectId }),
      supabase.rpc('get_purchase_requests_list', { p_project_id: projectId, p_filter_date: null, p_only_pending: false }),
    ])
    if (p.error) { setError('Proje yüklenemedi. Sayfayı yenileyip tekrar deneyin.'); return }
    setError('')
    setData(p.data)
    setTickets(Array.isArray(t.data) ? t.data : [])
    setRequests(r.data?.requests || [])
  }, [projectId])
  useEffect(() => { load() }, [load])
  useRealtimeRefresh(['daily_reports', 'project_tasks', 'tickets', 'purchase_requests'], load, { name: 'ozet-', filter: { column: 'project_id', value: projectId } })

  const tasks = useMemo(() => data?.tasks || [], [data])
  if (error) return <div role="alert" className="sd-error">{error}</div>
  if (!data) return <div className="sd-box"><div className="sd-empty">Yükleniyor…</div></div>
  if (data.authorized === false) return <UnauthorizedScopeNotice />

  const p = data.project || {}
  const report = data.report
  // Tek kaynak projects.progress: Genel Bakış ve Projeler listesiyle aynı sayı.
  const actual = Math.round(Number(p.progress ?? data.overall_pct ?? 0))
  const planned = plannedPct(tasks, today)
  const gap = planned == null ? null : actual - planned
  const left = p.target_date ? diffDays(toKey(p.target_date), today) : null
  const late = tasks.filter(t => isTaskLate(t, today)).sort((a, b) => String(a.planned_end).localeCompare(String(b.planned_end)))
  const weekEnd = addDays(today, 7)
  const week = tasks.filter(t => !isClosed(t) && !isTaskLate(t, today) && t.planned_start && toKey(t.planned_start) <= weekEnd && toKey(t.planned_end) >= today)
    .sort((a, b) => String(a.planned_end).localeCompare(String(b.planned_end)))
  const openRequests = requests.filter(isOpenRequest)
  const openTickets = tickets.filter(isOpenTicket)
  const weights = data.category_weights || []

  return (
    <div className="sd-stack">
      <section className="sd-box sd-pad oz-top">
        <div>
          <div className="oz-big">%{actual} <span>tamamlandı</span></div>
          <div className="oz-bar" style={{ '--v': `${Math.min(100, actual)}%`, '--p': `${planned ?? 0}%` }} role="img" aria-label={`Gerçekleşen yüzde ${actual}${planned == null ? '' : `, plan yüzde ${planned}`}`}><i />{planned != null && <b />}</div>
          <p style={{ margin: '10px 0 0' }} className={gap != null && gap < -3 ? 'oz-bad' : 'sd-muted'}>
            {gap == null ? 'İş planında tarih yok.' : gap >= 0 ? `Plana göre bugün %${planned} olmalıydı, plan tutuyor.` : `Plana göre bugün %${planned} olmalıydı, ${-gap} puan geride.`}
          </p>
        </div>
        <dl className="sd-facts">
          <div><dt>Bitiş tarihi</dt><dd>{date(p.target_date)}</dd>{left != null && <span className={left < 0 ? 'oz-bad' : 'sd-muted'}>{left < 0 ? `${-left} gün geçti` : `${left} gün kaldı`}</span>}</div>
          <div><dt>Son günlük rapor</dt><dd>{report ? date(report.report_date) : 'Henüz yok'}</dd>{report && <span className="sd-muted">{report.worker_count || 0} kişi sahada</span>}</div>
        </dl>
      </section>

      <div className="rap-two oz-two">
        <ListBox title="Geciken işler" count={late.length} tab="gantt" onGoTab={onGoTab} empty="Geciken iş yok."
          rows={late.slice(0, 5).map(t => ({ id: t.id, title: t.task_name, sub: `${diffDays(today, toKey(t.planned_end))} gün gecikti, %${Math.round(Number(t.progress_pct || 0))}`, bad: true }))} />
        <ListBox title="Önümüzdeki 7 gün" count={week.length} tab="gantt" onGoTab={onGoTab} empty="Bu hafta planlı iş yok."
          rows={week.slice(0, 5).map(t => ({ id: t.id, title: t.task_name, sub: `${short(t.planned_start)} - ${short(t.planned_end)}, %${Math.round(Number(t.progress_pct || 0))}` }))} />
        <ListBox title="Süren satın almalar" count={openRequests.length} tab="satin-alma" param="talep" onGoTab={onGoTab} empty="Süren talep yok."
          rows={openRequests.slice(0, 5).map(r => { const s = requestStage(r); return { id: r.id, title: r.title, sub: `${s.who}: ${s.text}`, open: true } })} />
        <ListBox title="Açık sorunlar" count={openTickets.length} tab="tickets" param="ticket" onGoTab={onGoTab} empty="Açık sorun yok."
          rows={openTickets.slice(0, 5).map(t => ({ id: t.id, title: ticketTitle(t), sub: [ticketNo(t), t.assignee_name ? `Sorumlu: ${t.assignee_name}` : 'Sorumlu atanmadı', `${openDays(t)} gündür açık`].filter(Boolean).join(' · '), open: true }))} />
      </div>

      {weights.length > 0 && (
        <section className="sd-box">
          <h3>İş gruplarına göre ilerleme</h3>
          <div className="sd-pad" style={{ display: 'grid', gap: 12 }}>
            {weights.map(w => {
              const pct = Math.round(Number(w.avg_progress || 0))
              return <div key={w.category} className="oz-cat"><span>{CATEGORY[w.category] || cap(w.category)}</span><span className="sd-prog" style={{ '--v': `${Math.min(100, pct)}%` }}><i />%{pct}</span></div>
            })}
          </div>
        </section>
      )}

      <details className="sd-box oz-info">
        <summary>Proje bilgileri</summary>
        <dl className="sd-facts sd-pad">
          <div><dt>Durum</dt><dd>{PROJECT_STATUS_META[p.status]?.label || cap(p.status) || '-'}</dd></div>
          <div><dt>Tür</dt><dd>{TYPE[p.project_type] || cap(p.project_type) || '-'}</dd></div>
          <div><dt>Yer</dt><dd>{p.location || '-'}</dd></div>
          <div><dt>Başlangıç</dt><dd>{date(p.start_date)}</dd></div>
          <div><dt>DC güç</dt><dd>{num(p.capacity_kwp, 'kWp')}</dd></div>
          <div><dt>AC güç</dt><dd>{num(p.capacity_kwe, 'kWe')}</dd></div>
          <div><dt>Panel</dt><dd>{num(p.panel_count, 'adet')}</dd></div>
          <div><dt>İnverter</dt><dd>{num(p.inverter_count, 'adet')}</dd></div>
          {Number(p.storage_kwh) > 0 && <div><dt>Depolama</dt><dd>{num(p.storage_kwh, 'kWh')}</dd></div>}
          <div><dt>Hava kaybı</dt><dd>{Number(data.weather_lost_days || 0)} gün</dd></div>
        </dl>
      </details>
    </div>
  )
}

function ListBox({ title, count, rows, empty, tab, param, onGoTab }) {
  return (
    <section className="sd-box">
      <h3>{title} <span className="sd-muted" style={{ fontWeight: 400 }}>{count}</span>
        {count > 0 && <button type="button" className="sd-link" style={{ marginLeft: 'auto', fontSize: 13.5 }} onClick={() => onGoTab(tab)}>Hepsini aç</button>}
      </h3>
      {rows.length === 0 && <div className="sd-pad sd-muted">{empty}</div>}
      {rows.map(r => {
        const body = <><div className="oz-t">{r.title}</div><div className={r.bad ? 'oz-bad' : 'sd-muted'} style={{ fontSize: 13, marginTop: 2 }}>{r.sub}</div></>
        return r.open
          ? <button key={r.id} type="button" className="oz-row" onClick={() => onGoTab(tab, `?${param}=${r.id}`)}>{body}</button>
          : <div key={r.id} className="oz-row">{body}</div>
      })}
    </section>
  )
}
