import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import SahaTalepModal from '../../../components/satin-alma/SahaTalepModal'
import TalepDetayModal from '../../../components/satin-alma/TalepDetayModal'
import { hideTestProjects } from '../../../utils/testProjects'

// Rol bazlı "Bugün yapılacaklar": kim neyi bekliyor, tek tıkla ilgili işe gider.
// Yalnızca okur (RLS'e tabidir); migration yok.
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const isWeekday = () => { const g = new Date().getDay(); return g !== 0 && g !== 6 }

const BTN = { padding: '12px 18px', border: 'none', borderRadius: 10, background: '#185FA5', color: '#fff', fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }

function Card({ title, hint, rows, empty, tone }) {
  const color = rows.length ? (tone || '#B45309') : '#16A34A'
  return (
    <section style={{ background: '#fff', border: '1px solid #E5E7EB', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontSize: 26, fontWeight: 800, color }}>{rows.length}</span>
        <div><div style={{ fontWeight: 700, fontSize: 15 }}>{title}</div><div style={{ fontSize: 12.5, color: '#64748B' }}>{hint}</div></div>
      </div>
      {rows.length === 0
        ? <div style={{ fontSize: 13, color: '#16A34A' }}>✓ {empty}</div>
        : rows.slice(0, 5).map(r => (
          <button key={r.key} type="button" onClick={r.onClick} style={{ textAlign: 'left', border: '1px solid #EEF2F7', background: '#F8FAFC', borderRadius: 8, padding: '8px 10px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13.5 }}>
            <b>{r.title}</b>{r.sub ? <span style={{ color: '#64748B' }}> · {r.sub}</span> : null}
          </button>
        ))}
      {rows.length > 5 && <div style={{ fontSize: 12.5, color: '#64748B' }}>+ {rows.length - 5} tane daha</div>}
    </section>
  )
}

export default function BugunYapilacaklar({ onNavigate, onOpenProjectTab, onNewReport, scopeProjectId }) {
  const [openId, setOpenId] = useState(null)
  const [showTalep, setShowTalep] = useState(false)
  const { role, user, isAdmin } = useAuth()
  const isField = role === 'santiye_sefi'
  const isManager = isAdmin || role === 'proje_yoneticisi'
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      let q = supabase.from('purchase_request_items')
        .select('id, item_no, name, quantity, unit, approval_status, unit_price, order_no, received_at, purchase_requests!inner(id, request_no, title, project_id, status, is_multi_item, requested_by, urgency)')
        .eq('purchase_requests.is_multi_item', true)
        .not('purchase_requests.status', 'in', '(iptal,reddedildi)')
      if (scopeProjectId) q = q.eq('purchase_requests.project_id', scopeProjectId)
      if (isField) q = q.eq('purchase_requests.requested_by', user?.id)
      let oq = supabase.from('purchase_requests').select('id, request_no, title, status, project_id').eq('is_multi_item', false).in('status', ['talep_olusturuldu', 'fiyat_girildi', 'onay_bekliyor', 'onaylandi'])
      if (scopeProjectId) oq = oq.eq('project_id', scopeProjectId)
      const [itemsRes, projRes, repRes, tkRes, oldRes] = await Promise.all([
        q,
        supabase.rpc('get_my_projects'),
        supabase.from('daily_reports').select('project_id').eq('report_date', todayIso()),
        isManager ? supabase.from('tickets').select('id, title, status, severity, project_id').in('status', ['gönderildi', 'açık', 'işlemde']).limit(50) : Promise.resolve({ data: [] }),
        isManager ? oq : Promise.resolve({ data: [] }),
      ])
      if (itemsRes.error) throw itemsRes.error
      setData({ items: itemsRes.data || [], projects: hideTestProjects(projRes.data || []), reportedIds: new Set((repRes.data || []).map(r => r.project_id)), tickets: tkRes.data || [], oldReqs: oldRes.data || [] })
    } catch (e) { setError(e.message || 'Yüklenemedi') }
  }, [scopeProjectId, isField, isManager, user?.id])

  useEffect(() => { load() }, [load])

  if (error) return <div role="alert" style={{ color: '#B91C1C', fontSize: 13, marginBottom: 12 }}>Yapılacaklar yüklenemedi: {error}</div>
  if (!data) return null

  const open = id => () => setOpenId(id)
  const label = it => `${it.purchase_requests.request_no || ''} · ${it.item_no}. ${it.name}`
  const approved = data.items.filter(i => ['onaylandi', 'revize_onaylandi'].includes(i.approval_status))
  const waitingDecision = data.items.filter(i => i.approval_status === 'bekliyor')
  const needsOrder = approved.filter(i => i.unit_price == null || !i.order_no)
  const waitingDelivery = approved.filter(i => !i.received_at)
  const mkRows = (list, sub) => list.map(i => ({ key: i.id, title: label(i), sub: sub?.(i), onClick: open(i.purchase_requests.id) }))
  const urgentSub = i => (i.purchase_requests.urgency === 'çok_acil' ? 'ÇOK ACİL' : i.purchase_requests.urgency === 'acil' ? 'Acil' : '')

  const missingReports = isWeekday() ? data.projects.filter(p => !data.reportedIds.has(p.id)) : []

  return (
    <div style={{ marginBottom: 18 }}>
      {isField && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <button type="button" onClick={onNewReport} style={BTN}>📝 Günlük rapor gir</button>
          <button type="button" onClick={() => setShowTalep(true)} style={BTN}>🛒 Malzeme talep et</button>
          <button type="button" onClick={() => onNavigate?.('tickets')} style={BTN}>⚠️ Sorun bildir</button>
        </div>
      )}
      <h2 style={{ margin: '0 0 10px', fontSize: 18 }}>Bugün yapılacaklar</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
        {isField && (
          <Card title="Bugünün raporu" hint="Günlük raporu girmek için" tone="#DC2626"
            rows={data.reportedIds.size === 0 && isWeekday() ? [{ key: 'r', title: 'Bugün rapor girilmedi', sub: 'Girmek için tıkla', onClick: () => onNavigate?.('rapor-listesi') }] : []}
            empty="Bugünün raporu girildi" />
        )}
        {isManager && (
          <Card title="Rapor gelmeyen projeler" hint="Bugün için günlük rapor yok" tone="#DC2626"
            rows={missingReports.map(p => ({ key: p.id, title: p.name, onClick: () => (onOpenProjectTab ? onOpenProjectTab(p.id, 'raporlar') : onNavigate?.('projeler')) }))} empty="Tüm projelerden rapor geldi" />
        )}
        {isManager && (
          <Card title="Karar bekleyen kalemler" hint="Onayla, revize et veya reddet" tone="#DC2626"
            rows={mkRows(waitingDecision, urgentSub)} empty="Karar bekleyen kalem yok" />
        )}
        {isManager && (
          <Card title="Bekleyen eski talepler" hint="Onay veya tedarik bekliyor (tek kalemli)"
            rows={data.oldReqs.map(r => ({ key: r.id, title: `${r.request_no || ''} ${r.title || ''}`.trim(), sub: r.status === 'onaylandi' ? 'tedarik bekliyor' : 'onay bekliyor', onClick: open(r.id) }))} empty="Bekleyen eski talep yok" />
        )}
        {isManager && (
          <Card title="Fiyat / sipariş no girilecek" hint="Onaylandı, satın alma bilgisi eksik"
            rows={mkRows(needsOrder, i => (i.unit_price == null ? 'fiyat yok' : 'sipariş no yok'))} empty="Eksik bilgi yok" />
        )}
        <Card title={isField ? 'Teslim aldığım kalemler' : 'Teslim bekleyen kalemler'} hint={isField ? 'Gelen malzemeyi "Teslim alındı" yap' : 'Onaylı, henüz sahaya ulaşmadı'}
          rows={mkRows(waitingDelivery, i => i.order_no || '')} empty="Bekleyen teslimat yok" />
        {isField && (
          <Card title="Kararı beklenen taleplerim" hint="Proje müdürü henüz karar vermedi"
            rows={mkRows(waitingDecision, urgentSub)} empty="Bekleyen talebin yok" />
        )}
        {isManager && (
          <Card title="Açık sorunlar" hint="Sahadan bildirilen sorunlar"
            rows={data.tickets.map(t => ({ key: t.id, title: t.title || 'Sorun', sub: t.severity || '', onClick: () => onNavigate?.('tickets', `?ticket=${t.id}`) }))} empty="Açık sorun yok" />
        )}
      </div>
      {openId && <TalepDetayModal talepId={openId} onClose={() => { setOpenId(null); load() }} />}
      {showTalep && <SahaTalepModal defaultProjectId={scopeProjectId} onClose={() => setShowTalep(false)} onSaved={() => { setShowTalep(false); load() }} />}
    </div>
  )
}
