import { useState, useEffect, useMemo, useRef } from 'react'
import { HIDE_INVOICE_UI } from '../../../config/fieldMode'
import { unzipSync, strFromU8, strToU8 } from 'fflate'
import {
  exportGunlukRaporPdf,
  exportGunlukRaporExcel,
  exportPeriodReportPdf,
  exportPeriodReportExcel,
} from '../../../utils/exportUtils'
import TicketListesi from '../../../components/tickets/TicketListesi'
import ProjeTabSatinAlma from './ProjeTabSatinAlma'
import MoreTabsSelect from '../../../components/ui/MoreTabsSelect'
import ProjeTabFinans from './ProjeTabFinans'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import { useDashboardData } from '../../../hooks/useDashboardData'
import { UnauthorizedScopeNotice } from '../../../components/ui/DataStatusBanner'
import { useRealtimeRefresh } from '../../../hooks/useRealtimeRefresh'
import TabIsPlan from './TabIsPlan'
import ProjectOverviewDashboard from './ProjectOverviewDashboard'
import DailyReportList from '../../DailyReportList'
import RaporTakibiWBS from './RaporTakibiWBS'
import {
  fetchXlsxTemplate,
  setTemplateCell as setExcelTemplateCell,
  downloadXlsxZip,
  xlsxZipBlob,
  formatExcelDate,
} from '../../../utils/excelUtils'
import { exportProjectExcelBlob, downloadBlob } from '../../../utils/projectExcelBridge'

const PDF_SERVICE_ENDPOINT = import.meta.env.VITE_PDF_SERVICE_URL || '/generate-pdf'

// ── Periyot yardımcıları ──────────────────────────────────────────────────────
const PERIODS = [
  { key: 'gunluk', label: 'Günlük' },
  { key: 'haftalik', label: 'Haftalık' },
  { key: 'aylik',    label: 'Aylık'   },
]


// ── Halka (Donut) Grafik ──────────────────────────────────────────────────────
// ── Günlük İş Kartı (kompakt, load-more) ────────────────────────────────────
// ── Ekip Listesi ─────────────────────────────────────────────────────────────
const EKIP_ROLE_CFG = {
  admin:               { label: 'Admin',                 color: '#DC2626', bg: '#FEE2E2' },
  proje_koordinatoru:  { label: 'Proje Koordinatörü',    color: '#003B8E', bg: '#DBEAFE' },
  proje_kurulum_sefi:  { label: 'Proje Kurulum Şefi',    color: '#0369a1', bg: '#E0F2FE' },
  santiye_sefi:        { label: 'Şantiye Şefi',          color: '#0F6E56', bg: '#D1FAE5' },
  mekanik_sef:         { label: 'Mekanik Şef',           color: '#0891B2', bg: '#ECFEFF' },
  elektrik_sefi:       { label: 'Elektrik Şefi',         color: '#7C3AED', bg: '#EDE9FE' },
  isg_sorumlusu:       { label: 'İSG Sorumlusu',         color: '#D97706', bg: '#FEF3C7' },
  kalite_kontrol_sefi: { label: 'Kalite Kontrol Şefi',   color: '#B45309', bg: '#FEF9C3' },
  lojistik_tedarik:    { label: 'Lojistik & Tedarik',    color: '#9F1239', bg: '#FFE4E6' },
  enh_sorumlusu:       { label: 'ENH Sorumlusu',         color: '#0F766E', bg: '#CCFBF1' },
  operasyon_sorumlusu: { label: 'Operasyon Sorumlusu',   color: '#4F46E5', bg: '#EEF2FF' },
  evrak_takip:         { label: 'Evrak Takip Uzmanı',    color: '#6D28D9', bg: '#F5F3FF' },
  maliyet_kontrolcu:   { label: 'Maliyet Kontrolcü',     color: '#065F46', bg: '#ECFDF5' },
  muhasebe:             { label: 'Muhasebe',                color: '#6D28D9', bg: '#F5F3FF' },
  proje_yoneticisi:     { label: 'Proje Yöneticisi',        color: '#0F766E', bg: '#CCFBF1' },
  is_makinesi_operator: { label: 'İş Makinesi Op. Şefi',   color: '#EA580C', bg: '#FFEDD5' },
  proje_tasarim_sorumlusu: { label: 'Proje Tasarım Sorum.', color: '#0891B2', bg: '#CFFAFE' },
}
const AVATAR_RENKLER = ['#003B8E','#0F6E56','#7C3AED','#D97706','#0369a1','#059669','#DC2626','#0F766E','#6D28D9','#B45309']
function ekipAvatarRenk(name) { return AVATAR_RENKLER[(name?.charCodeAt(0) || 0) % AVATAR_RENKLER.length] }
function ekipInitials(name) { return name?.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase() || '?' }
function ekipRolCfg(k) { return EKIP_ROLE_CFG[k] || { label: k?.replace(/_/g, ' ') || 'Kullanıcı', color: '#64748B', bg: '#F1F5F9' } }

function EkipListesi({ projectId }) {
  const { isAdmin } = useAuth()
  const [members,     setMembers]     = useState([])
  const [allProfiles, setAllProfiles] = useState([])
  const [loading,     setLoading]     = useState(true)
  const [showModal,   setShowModal]   = useState(false)
  const [assigning,   setAssigning]   = useState(null)
  const [modalTab,    setModalTab]    = useState('assign')
  const [search,      setSearch]      = useState('')
  const [newForm,     setNewForm]     = useState({ full_name: '', role_key: '', email: '' })
  const [creating,    setCreating]    = useState(false)

  async function load() {
    setLoading(true)
    const { data } = await supabase
      .from('profiles')
      .select('id, full_name, email, role_key, project_id')
      .eq('project_id', projectId)
      .order('full_name')
    setMembers(data || [])
    setLoading(false)
  }

  // Ekip listesi yalnız proje değişince yüklenmelidir; render-başına oluşan load
  // referansını dependency yapmak tekrar sorgu döngüsü yaratır.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (projectId) load() }, [projectId])

  async function openModal() {
    const { data } = await supabase
      .from('profiles')
      .select('id, full_name, email, role_key, project_id')
      .order('full_name')
    setAllProfiles(data || [])
    setModalTab('assign')
    setSearch('')
    setNewForm({ full_name: '', role_key: '', email: '' })
    setShowModal(true)
  }

  async function assign(profileId) {
    setAssigning(profileId)
    await supabase.from('profiles').update({ project_id: projectId }).eq('id', profileId)
    setAssigning(null)
    setShowModal(false)
    load()
  }

  async function createAndAssign() {
    if (!newForm.full_name.trim() || !newForm.role_key) return
    setCreating(true)
    const { error } = await supabase.from('profiles').insert({
      id: crypto.randomUUID(),
      full_name: newForm.full_name.trim(),
      role_key: newForm.role_key,
      email: newForm.email.trim() || null,
      project_id: projectId,
    })
    if (!error) {
      setShowModal(false)
      setNewForm({ full_name: '', role_key: '', email: '' })
      load()
    }
    setCreating(false)
  }

  async function remove(profileId) {
    if (!confirm('Bu kişiyi projeden çıkarmak istediğinizden emin misiniz?')) return
    await supabase.from('profiles').update({ project_id: null }).eq('id', profileId)
    load()
  }

  const candidates = allProfiles.filter(p => p.project_id !== projectId)
  const filteredCandidates = search.trim()
    ? candidates.filter(p =>
        (p.full_name || '').toLowerCase().includes(search.toLowerCase()) ||
        (p.email || '').toLowerCase().includes(search.toLowerCase())
      )
    : candidates

  const inputStyle = { width: '100%', padding: '9px 12px', border: '1px solid var(--color-border)', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box' }

  return (
    <div className="card">
      {/* Başlık */}
      <div className="card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <h3 style={{ margin: 0 }}>Proje Ekibi</h3>
          <span style={{ background: '#EFF6FF', color: '#003B8E', fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999 }}>
            {members.length} kişi
          </span>
        </div>
        {isAdmin && (
          <button
            onClick={openModal}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 14px', background: '#003B8E', color: '#fff', border: 'none', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Ekip Üyesi Ekle
          </button>
        )}
      </div>

      {/* Liste */}
      {loading ? (
        <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--color-muted)', fontSize: 13 }}>Yükleniyor…</div>
      ) : members.length === 0 ? (
        <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--color-muted)', fontSize: 13 }}>
          Bu projeye henüz ekip üyesi atanmamış.
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table" style={{ minWidth: 480 }}>
            <thead>
              <tr>
                <th style={{ width: 48 }}></th>
                <th>Ad Soyad</th>
                <th>Rol</th>
                <th>E-posta</th>
                {isAdmin && <th style={{ width: 90 }}>İşlem</th>}
              </tr>
            </thead>
            <tbody>
              {members.map(m => {
                const cfg = ekipRolCfg(m.role_key)
                const clr = ekipAvatarRenk(m.full_name)
                return (
                  <tr key={m.id}>
                    <td style={{ padding: '8px 12px' }}>
                      <div style={{ width: 34, height: 34, borderRadius: '50%', background: clr, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12, flexShrink: 0 }}>
                        {ekipInitials(m.full_name)}
                      </div>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span style={{ fontWeight: 600, fontSize: 13, color: 'var(--color-text)' }}>{m.full_name || '—'}</span>
                    </td>
                    <td>
                      <span style={{ background: cfg.bg, color: cfg.color, padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', display: 'inline-block' }}>
                        {cfg.label}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--color-muted)', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {m.email || '—'}
                    </td>
                    {isAdmin && (
                      <td style={{ padding: '8px 12px', whiteSpace: 'nowrap' }}>
                        <button
                          onClick={() => remove(m.id)}
                          style={{ border: '1px solid #FCA5A5', borderRadius: 6, padding: '4px 12px', background: '#FFF5F5', color: '#DC2626', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                        >
                          Çıkar
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal */}
      {showModal && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '1rem' }}
          onClick={e => e.target === e.currentTarget && setShowModal(false)}
        >
          <div style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 480, maxHeight: '82vh', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 64px rgba(0,0,0,0.22)', overflow: 'hidden' }}>

            {/* Modal Başlık + Sekmeler */}
            <div style={{ padding: '1.25rem 1.5rem 0', borderBottom: '1px solid var(--color-border)', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.875rem' }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Ekip Üyesi Ekle</h3>
                <button
                  onClick={() => setShowModal(false)}
                  style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--color-muted)', fontSize: 18, lineHeight: 1, padding: '4px 8px', borderRadius: 6, fontFamily: 'inherit' }}
                >✕</button>
              </div>
              <div style={{ display: 'flex' }}>
                {[['assign', 'Mevcut Üye Ata'], ['new', 'Yeni Üye Oluştur']].map(([key, label]) => (
                  <button
                    key={key}
                    onClick={() => setModalTab(key)}
                    style={{
                      border: 'none', background: 'none', padding: '0.5rem 1rem',
                      fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
                      borderBottom: modalTab === key ? '2px solid #003B8E' : '2px solid transparent',
                      color: modalTab === key ? '#003B8E' : 'var(--color-muted)',
                    }}
                  >{label}</button>
                ))}
              </div>
            </div>

            {/* Modal Gövde */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '1rem 1.5rem' }}>
              {modalTab === 'assign' ? (
                <>
                  <input
                    type="text"
                    placeholder="İsim veya e-posta ara…"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    style={{ ...inputStyle, marginBottom: '0.75rem' }}
                  />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    {filteredCandidates.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-muted)', fontSize: 13 }}>
                        {search ? 'Arama sonucu bulunamadı.' : 'Eklenecek kullanıcı bulunamadı.'}
                      </div>
                    ) : filteredCandidates.map(p => {
                      const cfg = ekipRolCfg(p.role_key)
                      const clr = ekipAvatarRenk(p.full_name)
                      const isBusy = assigning === p.id
                      return (
                        <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.625rem', borderRadius: 8, border: '1px solid var(--color-border-md)', background: 'var(--color-bg)' }}>
                          <div style={{ width: 36, height: 36, borderRadius: '50%', background: clr, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12, flexShrink: 0 }}>
                            {ekipInitials(p.full_name)}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{p.full_name || '—'}</div>
                            {p.email && <div style={{ fontSize: 11, color: 'var(--color-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.email}</div>}
                            <div style={{ display: 'flex', gap: 4, marginTop: 2, flexWrap: 'wrap' }}>
                              {p.role_key && <span style={{ background: cfg.bg, color: cfg.color, padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 700 }}>{cfg.label}</span>}
                              {p.project_id && p.project_id !== projectId && <span style={{ background: '#FEF3C7', color: '#92400E', padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 700 }}>Başka projede</span>}
                            </div>
                          </div>
                          <button
                            onClick={() => assign(p.id)}
                            disabled={!!assigning}
                            style={{ padding: '5px 14px', background: isBusy ? '#94A3B8' : '#003B8E', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, fontWeight: 700, cursor: assigning ? 'not-allowed' : 'pointer', flexShrink: 0, fontFamily: 'inherit' }}
                          >
                            {isBusy ? '…' : 'Ekle'}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 5 }}>Ad Soyad <span style={{ color: '#DC2626' }}>*</span></label>
                    <input
                      type="text"
                      placeholder="Ahmet Yılmaz"
                      value={newForm.full_name}
                      onChange={e => setNewForm(f => ({ ...f, full_name: e.target.value }))}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 5 }}>Rol <span style={{ color: '#DC2626' }}>*</span></label>
                    <select
                      value={newForm.role_key}
                      onChange={e => setNewForm(f => ({ ...f, role_key: e.target.value }))}
                      style={{ ...inputStyle, background: '#fff', cursor: 'pointer' }}
                    >
                      <option value="">— Rol seçin —</option>
                      {Object.entries(EKIP_ROLE_CFG).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 5 }}>
                      E-posta <span style={{ fontWeight: 400, color: 'var(--color-muted)', fontSize: 11 }}>(opsiyonel)</span>
                    </label>
                    <input
                      type="email"
                      placeholder="ahmet@fonssolar.com"
                      value={newForm.email}
                      onChange={e => setNewForm(f => ({ ...f, email: e.target.value }))}
                      style={inputStyle}
                    />
                  </div>
                  <button
                    onClick={createAndAssign}
                    disabled={!newForm.full_name.trim() || !newForm.role_key || creating}
                    style={{
                      padding: '10px', color: '#fff', border: 'none', borderRadius: 8,
                      fontSize: 13, fontWeight: 700, fontFamily: 'inherit', marginTop: 4,
                      background: (!newForm.full_name.trim() || !newForm.role_key || creating) ? '#94A3B8' : '#003B8E',
                      cursor: (!newForm.full_name.trim() || !newForm.role_key || creating) ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {creating ? 'Oluşturuluyor…' : 'Üye Oluştur ve Ekle'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Stil sabitleri ─────────────────────────────────────────────────────────────
const tabBtn = {
  padding: '6px 14px', borderRadius: 7, border: '1px solid var(--color-border)',
  background: 'transparent', color: 'var(--color-text)', fontSize: 13, fontWeight: 500,
  cursor: 'pointer', fontFamily: 'inherit', transition: 'all 0.15s',
}
const tabBtnActive = {
  ...tabBtn, background: 'var(--color-primary)', color: '#fff',
  border: '1px solid var(--color-primary)', fontWeight: 600,
}
const periodNavBtn = {
  padding: '2px 8px', borderRadius: 6, border: '1px solid var(--color-border)',
  background: '#fff', color: 'var(--color-text)', fontSize: 12, fontWeight: 600,
  cursor: 'pointer', fontFamily: 'inherit', lineHeight: 1.4,
}
const periodSegment = {
  display: 'flex', gap: 4, padding: 3, border: '1px solid var(--color-border)',
  borderRadius: 999, background: '#fff',
}
const periodSegmentInCalendar = {
  ...periodSegment,
  marginBottom: 12,
  width: '100%',
  boxSizing: 'border-box',
  justifyContent: 'space-between',
}
const periodSegmentBtn = {
  padding: '5px 10px', borderRadius: 999, border: 'none', background: 'transparent',
  color: 'var(--color-muted)', fontSize: 11, fontWeight: 600, cursor: 'pointer',
  fontFamily: 'inherit', lineHeight: 1,
}
const periodSegmentActive = {
  ...periodSegmentBtn, background: 'var(--color-primary)', color: '#fff',
}
const calendarBtn = {
  width: 32, height: 32, borderRadius: 9, border: '1px solid var(--color-border)',
  background: '#fff', color: 'var(--color-muted)', display: 'inline-flex',
  alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
}
const calendarPopover = {
  position: 'absolute', top: 'calc(100% + 8px)', left: 0, zIndex: 500,
  width: 224, background: '#fff', border: '1px solid #D1D5DB', borderRadius: 12,
  boxShadow: '0 14px 34px rgba(15,23,42,.14)', padding: 12,
}
const calendarHeader = {
  display: 'grid', gridTemplateColumns: '28px 1fr 28px', alignItems: 'center',
  gap: 5, marginBottom: 10, color: '#0f172a', fontSize: 12, textTransform: 'capitalize',
}
const calendarNav = {
  border: 'none', background: '#fff', color: '#0f172a', fontSize: 17,
  lineHeight: 1, cursor: 'pointer', fontFamily: 'inherit',
}
const calendarWeekdays = {
  display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4,
  color: '#0f172a', fontSize: 10, fontWeight: 800, textAlign: 'center', marginBottom: 5,
}
const calendarGrid = { display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }
const calendarDay = {
  height: 24, border: 'none', borderRadius: 6, background: 'transparent',
  fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
}
const calendarDayActive = { background: '#2563EB', outline: '3px solid #0f172a', outlineOffset: -2 }
const calendarFooter = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingTop: 8 }
const calendarLink = { border: 'none', background: 'transparent', color: '#2563EB', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }
const backBtn = {
  padding: '6px 12px', borderRadius: 7, border: '1px solid var(--color-border)',
  background: 'transparent', color: 'var(--color-muted)', fontSize: 13,
  cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center',
  gap: '0.3rem', transition: 'all 0.15s',
}

function todayStr() {
  const d = new Date()
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function parseLocalDate(value) {
  const [year, month, day] = String(value || todayStr()).split('-').map(Number)
  return new Date(year, (month || 1) - 1, day || 1)
}

function toDateStr(date) {
  const yyyy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function addDays(date, amount) {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

function addMonths(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, Math.min(date.getDate(), 28))
}

function startOfWeek(date) {
  const day = date.getDay()
  return addDays(date, day === 0 ? -6 : 1 - day)
}

function endOfWeek(date) {
  return addDays(startOfWeek(date), 6)
}

function getPeriodLabel(dateStr, mode = 'gunluk') {
  const d = parseLocalDate(dateStr)
  if (mode === 'haftalik') {
    return `${startOfWeek(d).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' })} - ${endOfWeek(d).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' })}`
  }
  if (mode === 'aylik') {
    return d.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })
  }
  return d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric' })
}

function buildCalendarDays(monthDate) {
  const first = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1)
  const offset = (first.getDay() + 6) % 7
  const start = addDays(first, -offset)
  return Array.from({ length: 42 }, (_, index) => addDays(start, index))
}

function norm(value) {
  return String(value || '').toLocaleLowerCase('tr-TR')
}

function sumCount(rows, predicate) {
  return (rows || []).filter(predicate).reduce((sum, row) => sum + Number(row.count || 0), 0)
}

function dailyProgressStatus(pct) {
  if (pct >= 100) return 'Tamamlandı'
  if (pct > 0) return 'Devam ediyor'
  return ''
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
async function buildPeriodReportData(projectId, startDate, endDate) {
  const { data: reportsData } = await supabase
    .from('daily_reports')
    .select('id, report_date, notes')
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
      reportIds.length ? supabase.from('daily_tasks').select('report_id, description').in('report_id', reportIds).eq('type', 'tamamlandı').order('order_index') : empty,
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

  const completedTasks = (tasksRes.data || []).map(t => t.description).filter(Boolean).slice(0, 40)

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
  })
  ;(issuesRes.data || []).forEach(issue => {
    if (!issue.description) return
    notes.push({ date: reportDateById.get(issue.report_id) || '', type: issue.topic || 'Not', text: issue.description })
  })
  notes.sort((a, b) => (a.date || '').localeCompare(b.date || ''))

  const photos = (photosRes.data || []).map(p => p.storage_path)

  return { reportCount: periodReports.length, activeDays, personnel, equipment, completedTasks, progressItems, notes, photos }
}

// ── Ana Bileşen ───────────────────────────────────────────────────────────────
export default function ProjeDetay({ projectId, projectName, onBack, initialTab, onTabChange, initialReportId, onOpenedReport, initialChangeRequestId, onOpenedChangeRequest, openRequestId, onOpenedRequest, onSelectedRequestChange, openInvoiceId, onOpenedInvoice, onSelectedInvoiceChange, openTicketId, onOpenedTicket, onSelectedTicketChange }) {
  // Öncelik: açık deep-link (initialTab, ör. bildirimden gelme/URL) > projeye özel
  // localStorage'da kalıcı son seçim > "Genel Proje" — aksi halde başka bir menü
  // öğesine geçip aynı projeye geri dönüldüğünde (bileşen unmount/remount
  // olduğundan) her seferinde "Genel Proje"ye dönüyordu (bkz. TabFinans.jsx'teki
  // aynı desen; anahtar projectId'ye göre ayrıştırılıyor ki farklı bir proje
  // açmak yanlışlıkla başka projenin sekmesini miras almasın).
  const [reportView, setReportView] = useState('takip')
  const [openedReportId, setOpenedReportId] = useState(null)
  const [tab, setTab] = useState(() => {
    if (initialTab) return initialTab
    try { return window.localStorage.getItem(`proje-detay-active-tab-${projectId}`) || 'genel' } catch { return 'genel' }
  })
  useEffect(() => {
    try { window.localStorage.setItem(`proje-detay-active-tab-${projectId}`, tab) } catch {}
  }, [tab, projectId])
  // onTabChange'i ref'te tutuyoruz — Dashboard her render'da yeni bir inline
  // fonksiyon geçiyor, bunu doğrudan effect dependency'sine koymak effect'in
  // her render'da yeniden tetiklenmesine yol açardı.
  const onTabChangeRef = useRef(onTabChange)
  onTabChangeRef.current = onTabChange
  // Mount'ta URL zaten initialTab'i yansıtıyor — buna rağmen bu efekt her mount'ta
  // (React StrictMode'da dev'de iki kez) çalışıp onTabChange'i tetikliyordu, bu da
  // navigate()'in bare bir path'e (query string'siz) gitmesine, dolayısıyla
  // TicketListesi/ProjeTabSatinAlma/ProjeTabFinans'ın URL'e yazdığı ?talep=/?fatura=/
  // ?ticket= parametresinin sayfa yenilenir yenilenmez silinmesine yol açıyordu
  // (bkz. useUrlSyncedSelection'daki aynı kök neden — StrictMode). "Son işlenen tab"
  // ile karşılaştırmak hem mount'u hem StrictMode'un tekrar çağrısını filtreler,
  // yalnızca GERÇEK bir sekme değişiminde navigate tetiklenir.
  const lastActedTabRef = useRef(tab)
  useEffect(() => {
    if (tab === lastActedTabRef.current) return
    lastActedTabRef.current = tab
    onTabChangeRef.current?.(tab)
  }, [tab])
  // Bileşen aynı proje için mount kalırken (ör. bir bildirimden gelen deep-link
  // veya tarayıcı geri/ileri tuşu URL'deki alt-sekmeyi değiştirdiğinde) initialTab
  // prop'u değişebilir — useState initializer bunu yalnızca İLK mount'ta okur,
  // bu efekt sonraki değişiklikleri de yakalar.
  useEffect(() => {
    if (initialTab && initialTab !== tab) setTab(initialTab)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab])
  // Malzeme Listesi/Riskler artık ayrı bir üst-seviye sekme değil, Satın Alma'nın
  // alt-sekmeleri (07.09.2026'da kullanıcı isteğiyle taşındı — bkz. ProjeTabSatinAlma.jsx
  // içindeki TABS dizisi). Bu state ProjeTabSatinAlma'nın hangi alt-sekmede olduğunu
  // kontrol eder (aynı localStorage anahtarı — ProjeTabSatinAlma önceden bunu kendi
  // içinde tutuyordu, taşıma sırasında kullanıcının önceki tercihi kaybolmasın diye
  // aynı anahtar kullanılmaya devam ediyor) — Genel Proje'deki Riskler kartından
  // "Tümünü Gör" tıklanınca doğrudan Riskler alt-sekmesine düşsün diye de kullanılır.
  const [satinAlmaSubTab, setSatinAlmaSubTab] = useState(() => {
    try { return window.localStorage.getItem(`proje-satin-alma-active-subtab-${projectId}`) || 'talepler' } catch { return 'talepler' }
  })
  useEffect(() => {
    try { window.localStorage.setItem(`proje-satin-alma-active-subtab-${projectId}`, satinAlmaSubTab) } catch {}
  }, [satinAlmaSubTab, projectId])
  // Bir malzeme değişikliği bildiriminden gelindiğinde ("Malzeme Listesi" alt-sekmesi,
  // "Riskler" değil) — kullanıcı önceden Riskler'de kalmış olabilir.
  useEffect(() => {
    if (initialChangeRequestId) setSatinAlmaSubTab('malzeme')
  }, [initialChangeRequestId])
  const goToTab = tabKey => {
    if (tabKey === 'riskler') { setSatinAlmaSubTab('riskler'); setTab('satin-alma') }
    else setTab(tabKey)
  }
  const [project, setProject]        = useState(null)
  const [wps, setWPs]                = useState([])
  const [progressSummary, setProgressSummary] = useState(null)
  const [filterMode, setFilterMode]  = useState('gunluk')   // 'gunluk' | 'haftalik' | 'aylik'
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [projectExcelLoading, setProjectExcelLoading] = useState(false)
  const [filterDate, setFilterDate]  = useState(todayStr())
  const [showCalendar, setShowCalendar] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const today = parseLocalDate(todayStr())
    return new Date(today.getFullYear(), today.getMonth(), 1)
  })
  const exportRef = useRef(null)
  const calendarRef = useRef(null)
  const calendarDays = useMemo(() => buildCalendarDays(calendarMonth), [calendarMonth])

  useEffect(() => {
    function handleOut(e) {
      if (exportRef.current && !exportRef.current.contains(e.target)) setShowExportMenu(false)
      if (calendarRef.current && !calendarRef.current.contains(e.target)) setShowCalendar(false)
    }
    if (showExportMenu || showCalendar) document.addEventListener('mousedown', handleOut)
    return () => document.removeEventListener('mousedown', handleOut)
  }, [showExportMenu, showCalendar])

  function navPrev() {
    setFilterDate(prev => {
      const d = parseLocalDate(prev)
      const next = filterMode === 'aylik'
        ? addMonths(d, -1)
        : addDays(d, filterMode === 'haftalik' ? -7 : -1)
      setCalendarMonth(new Date(next.getFullYear(), next.getMonth(), 1))
      return toDateStr(next)
    })
  }

  function navNext() {
    setFilterDate(prev => {
      const d = parseLocalDate(prev)
      const next = filterMode === 'aylik'
        ? addMonths(d, 1)
        : addDays(d, filterMode === 'haftalik' ? 7 : 1)
      setCalendarMonth(new Date(next.getFullYear(), next.getMonth(), 1))
      return toDateStr(next)
    })
  }

  function handleFilter(mode) {
    setFilterMode(mode)
  }

  function selectCalendarDay(day) {
    setFilterDate(toDateStr(day))
    setCalendarMonth(new Date(day.getFullYear(), day.getMonth(), 1))
    setShowCalendar(false)
  }

  function jumpToday() {
    const today = parseLocalDate(todayStr())
    setFilterDate(toDateStr(today))
    setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1))
    setShowCalendar(false)
  }

  async function handleProjectExcelExport() {
    setProjectExcelLoading(true)
    try {
      const blob = await exportProjectExcelBlob(projectId)
      downloadBlob(blob, `${projectId}_detayli_proje_takip.xlsx`)
    } catch (error) {
      window.alert(`Proje Excel'i oluşturulamadı: ${error.message}`)
    } finally {
      setProjectExcelLoading(false)
    }
  }

  async function getProgressTotalsUntil(endDate, excludeReportId = null) {
    const reportsQuery = supabase
      .from('daily_reports')
      .select('id')
      .eq('project_id', projectId)
      .lte('report_date', endDate)

    const { data: reports } = await reportsQuery
    const reportIds = (reports || [])
      .map(row => row.id)
      .filter(id => id && id !== excludeReportId)

    if (!reportIds.length) return new Map()

    const { data: rows } = await supabase
      .from('progress_daily')
      .select('task_id, qty_added')
      .in('report_id', reportIds)

    const totals = new Map()
    ;(rows || []).forEach(row => {
      totals.set(row.task_id, (totals.get(row.task_id) || 0) + Number(row.qty_added || 0))
    })
    return totals
  }

  async function exportSelectedDailyReportExcel() {
    const selectedDay = filterDate
    const previousDay = toDateStr(addDays(parseLocalDate(selectedDay), -1))
    const templateBuffer = await fetchXlsxTemplate([
      '/excel/fons-solar-gunluk-rapor.xlsx',
      '/fons-solar-gunluk-rapor.xlsx',
      '/excel/fons-solar-gunluk-rapor-sablonu.xlsx',
      '/fons-solar-gunluk-rapor-sablonu.xlsx',
    ])
    const files = unzipSync(new Uint8Array(templateBuffer))

    const [
      projectRes,
      reportRes,
      progressItemsRes,
      purchasesRes,
      ticketsRes,
    ] = await Promise.all([
      supabase.from('projects').select('*').eq('id', projectId).maybeSingle(),
      supabase
        .from('daily_reports')
        .select('*')
        .eq('project_id', projectId)
        .eq('report_date', selectedDay)
        .maybeSingle(),
      supabase.from('project_tasks').select('id, task_code, task_name, category, unit, target_qty, notes').eq('project_id', projectId).gt('target_qty', 0).order('planned_start'),
      supabase
        .from('purchase_requests')
        .select('*')
        .eq('project_id', projectId)
        .gte('created_at', `${selectedDay}T00:00:00`)
        .lte('created_at', `${selectedDay}T23:59:59`)
        .order('created_at', { ascending: true })
        .limit(6),
      supabase
        .from('tickets')
        .select('*')
        .eq('project_id', projectId)
        .gte('created_at', `${selectedDay}T00:00:00`)
        .lte('created_at', `${selectedDay}T23:59:59`)
        .order('created_at', { ascending: true })
        .limit(6),
    ])

    const report = reportRes.data || null
    const reportId = report?.id || null
    const reportNotes = decodeStoredMeta('__REPORT_NOTES_META__', report?.notes)
    const [
      personnelRes,
      machineryRes,
      dailyTasksRes,
      progressDailyRes,
      materialUsageRes,
      issuesRes,
      creatorRes,
      previousTotals,
    ] = await Promise.all([
      reportId ? supabase.from('personnel_log_entries').select('*').eq('report_id', reportId) : Promise.resolve({ data: [] }),
      reportId ? supabase.from('machinery_logs').select('*').eq('report_id', reportId) : Promise.resolve({ data: [] }),
      reportId ? supabase.from('daily_tasks').select('*').eq('report_id', reportId).order('order_index') : Promise.resolve({ data: [] }),
      reportId ? supabase.from('progress_daily').select('*').eq('report_id', reportId) : Promise.resolve({ data: [] }),
      reportId ? supabase.from('daily_report_material_usage').select('*').eq('report_id', reportId) : Promise.resolve({ data: [] }),
      reportId ? supabase.from('daily_report_issues').select('*').eq('report_id', reportId) : Promise.resolve({ data: [] }),
      report?.created_by ? supabase.from('profiles').select('full_name, email').eq('id', report.created_by).maybeSingle() : Promise.resolve({ data: null }),
      getProgressTotalsUntil(previousDay, null),
    ])

    const projectData = projectRes.data || project || { id: projectId, name: projectName }
    const personnel = personnelRes.data || []
    const machinery = machineryRes.data || []
    const progressItems = progressItemsRes.data || []
    const progressDaily = progressDailyRes.data || []
    const progressByItem = new Map()
    progressDaily.forEach(row => {
      const current = progressByItem.get(row.task_id) || { ...row, qty_added: 0, notes: [] }
      current.qty_added += Number(row.qty_added || 0)
      if (row.note) current.notes.push(row.note)
      progressByItem.set(row.task_id, current)
    })
    const creatorName = creatorRes.data?.full_name || creatorRes.data?.email || ''

    let xml = strFromU8(files['xl/worksheets/sheet1.xml'])
    const put = (cell, value) => { xml = setExcelTemplateCell(xml, cell, value ?? '') }

    put('B5', projectData.name || projectName || projectId)
    put('E5', formatExcelDate(report?.report_date || selectedDay))
    put('H5', report?.id ? String(report.id).slice(0, 8).toUpperCase() : '')
    put('J5', report?.weather || '')
    put('L5', creatorName)

    const p = (departments, shifts) => sumCount(personnel, row => {
      const dep = norm(row.department)
      const shift = norm(row.shift)
      return departments.some(key => dep.includes(key)) && shifts.some(key => shift.includes(key))
    })
    const departments = [
      { keys: ['idari', 'teknik'], col: 'E' },
      { keys: ['mekanik'], col: 'F' },
      { keys: ['elektrik'], col: 'G' },
      { keys: ['yevmiyeci'], col: 'H' },
      { keys: ['diger', 'diğer'], col: 'I' },
    ]
    departments.forEach(({ keys, col }) => {
      put(`${col}9`, p(keys, ['mühendis', 'muhendis', 'tekniker']))
      put(`${col}10`, p(keys, ['usta', 'teknisyen']))
      put(`${col}11`, p(keys, ['işçi', 'isci', 'yardımcı', 'yardimci']))
    })

    const machineRows = {
      ekskavatör: 16,
      ekskavator: 16,
      'rok_delim': 17,
      'rok delim': 17,
      'kolon çakım': 18,
      'kolon cakim': 18,
      forklift: 19,
      vinç: 20,
      vinc: 20,
      jcb: 21,
      loader: 21,
      loder: 21,
      kamyon: 22,
      jeneratör: 23,
      jenerator: 23,
    }
    machinery.forEach(machine => {
      const type = norm(machine.machine_type).replaceAll('_', ' ')
      const match = Object.entries(machineRows).find(([key]) => type.includes(key))
      if (!match) return
      const row = match[1]
      put(`E${row}`, Number(machine.count || 0))
      put(`F${row}`, machine.status || '')
      put(`G${row}`, machine.usage_area || machine.notes || '')
      put(`J${row}`, machine.notes || '')
    })

    const doneTasks = (dailyTasksRes.data || []).filter(t => ['tamamlandı', 'tamamlandi', 'done'].includes(norm(t.type))).slice(0, 7)
    const plannedTasks = (dailyTasksRes.data || []).filter(t => ['planlandı', 'planlandi', 'planned'].includes(norm(t.type))).slice(0, 7)
    doneTasks.forEach((task, index) => put(`C${26 + index}`, task.description || ''))
    plannedTasks.forEach((task, index) => put(`C${35 + index}`, task.description || ''))

    progressItems.slice(0, 35).forEach((item, index) => {
      const row = 46 + index
      const daily = progressByItem.get(item.id)
      const previous = Number(previousTotals.get(item.id) || 0)
      const dailyQty = Number(daily?.qty_added || 0)
      const cumulative = previous + dailyQty
      const target = Number(item.target_qty || 0)
      const pct = target > 0 ? Math.min(1, cumulative / target) : 0
      put(`B${row}`, item.task_code || `K-${String(index + 1).padStart(2, '0')}`)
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

    const materialUsage = materialUsageRes.data || []
    materialUsage.slice(0, 7).forEach((material, index) => {
      const row = 86 + index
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

    ;(purchasesRes.data || []).slice(0, 6).forEach((purchase, index) => {
      const row = 95 + index
      put(`C${row}`, purchase.title || purchase.material_name || purchase.description || '')
      put(`E${row}`, purchase.quantity || '')
      put(`F${row}`, purchase.unit || '')
      put(`H${row}`, purchase.supplier || '')
      put(`J${row}`, purchase.status || '')
      put(`K${row}`, formatExcelDate(purchase.required_date || purchase.delivery_date || purchase.created_at))
    })

    const issueRows = [...(issuesRes.data || []), ...(ticketsRes.data || [])].slice(0, 6)
    issueRows.forEach((issue, index) => {
      const row = 103 + index
      const meta = decodeStoredMeta('__ISSUE_META__', issue.description)
      put(`C${row}`, issue.topic || issue.title || meta.description || issue.description || '')
      put(`E${row}`, issue.category || meta.category || issue.type || '')
      put(`F${row}`, issue.priority || issue.severity || '')
      put(`G${row}`, issue.assigned_to || issue.assignee || '')
      put(`I${row}`, issue.resolution_status || issue.status || '')
      put(`K${row}`, formatExcelDate(issue.closed_at || meta.closed_at || issue.resolved_at || ''))
      put(`L${row}`, issue.notes || meta.notes || meta.description || '')
    })

    put('C110', report?.isg_notes || reportNotes.isg_notes || '')
    put('C111', report?.incident_notes || reportNotes.incident_notes || '')
    put('C112', reportNotes.description || report?.notes || report?.weather_note || '')
    put('C114', creatorName)

    files['xl/worksheets/sheet1.xml'] = strToU8(xml)
    return {
      files,
      selectedDay,
      metadata: {
        projectName: projectData.name || projectName || projectId,
        reportNo: report?.id ? String(report.id).slice(0, 8).toUpperCase() : '',
        weather: report?.weather || '',
        creatorName,
      },
    }
  }

  async function exportSelectedDailyReportPDF() {
    const { files, selectedDay, metadata } = await exportSelectedDailyReportExcel()
    const { data: reportPhotos } = await supabase
      .from('daily_report_photos')
      .select('storage_path')
      .eq('project_id', projectId)
      .eq('report_date', selectedDay)
      .order('created_at', { ascending: true })

    const blob = xlsxZipBlob(files)
    const form = new FormData()
    form.append('excel', blob, `rapor-${selectedDay}.xlsx`)
    form.append('proje_id', projectId)
    form.append('tarih', selectedDay)
    form.append('proje_adi', metadata.projectName)
    form.append('rapor_no', metadata.reportNo)
    form.append('hava', metadata.weather)
    form.append('hazirlayan', metadata.creatorName)
    form.append('photo_paths', JSON.stringify((reportPhotos || []).map(photo => photo.storage_path).filter(Boolean)))
    const res = await fetch(PDF_SERVICE_ENDPOINT, { method: 'POST', body: form })
    if (!res.ok) throw new Error(`PDF servisi hatası: ${await res.text().catch(() => res.status)}`)
    const pdfBlob = await res.blob()
    const url = URL.createObjectURL(pdfBlob)
    const a = document.createElement('a')
    a.href = url
    a.download = `gunluk-rapor-${projectId}-${selectedDay}.pdf`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function handleExport(type, period = 'gunluk') {
    setShowExportMenu(false)

    if (type === 'python-pdf' && period === 'gunluk') {
      try {
        await exportSelectedDailyReportPDF()
      } catch (error) {
        alert(`PDF oluşturulamadı: ${error.message}\n\nPython PDF servisi başlatılamadı.`)
      }
      return
    }

    if (type === 'excel' && period === 'gunluk') {
      try {
        const { files, selectedDay } = await exportSelectedDailyReportExcel()
        downloadXlsxZip(files, `gunluk-rapor-${projectId}-${selectedDay}.xlsx`)
      } catch (error) {
        console.error('Günlük rapor Excel şablonu hatası:', error)
        alert(`Günlük rapor Excel oluşturulamadı: ${error.message}`)
      }
      return
    }

    const [{ data: dr }, { data: latestDr }] = await Promise.all([
      supabase
        .from('daily_reports')
        .select('id, weather')
        .eq('project_id', projectId)
        .eq('report_date', filterDate)
        .maybeSingle(),
      supabase
        .from('daily_reports')
        .select('id, weather')
        .eq('project_id', projectId)
        .order('report_date', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ])
    const reportRow = dr || latestDr

    let personelData = null
    let makineData   = {}
    let ilerlemeData = []
    let doneTasks    = []
    let plannedTasks = []

    if (reportRow) {
      const rid = reportRow.id
      const [persRes, machRes, taskRes, pdRes] = await Promise.all([
        supabase.from('personnel_log_entries').select('shift, department, count').eq('report_id', rid),
        supabase.from('machinery_logs').select('machine_type, count').eq('report_id', rid),
        supabase.from('daily_tasks').select('type, description').eq('report_id', rid).order('order_index'),
        supabase.from('progress_daily').select('qty_added, project_tasks(task_name, category, target_qty, unit, total_progress)').eq('report_id', rid),
      ])

      const SHIFT_KEY = { 'mühendis': 'muhendis', 'usta': 'usta', 'işçi': 'isci' }
      const MACH_KEY  = { 'vinç': 'vinc', 'traktör': 'traktor' }

      const p = {}
      ;(persRes.data || []).forEach(r => {
        const sk = SHIFT_KEY[r.shift] || r.shift
        p[`${r.department}_${sk}`] = r.count
      })
      if (Object.keys(p).length) personelData = p

      // Makine verileri ayrı nesneye
      ;(machRes.data || []).forEach(m => {
        makineData[MACH_KEY[m.machine_type] || m.machine_type] = m.count
      })

      const tasks = taskRes.data || []
      doneTasks    = tasks.filter(t => t.type === 'tamamlandı').map(t => t.description)
      plannedTasks = tasks.filter(t => t.type === 'planlandı').map(t => t.description)

      ilerlemeData = (pdRes.data || []).map(r => {
        const item = r.project_tasks || {}
        const pct  = item.target_qty > 0
          ? Math.round((item.total_progress || 0) / item.target_qty * 100)
          : 0
        return {
          work_item:        item.task_name,
          category:         item.category,
          quantity:         item.target_qty,
          unit:             item.unit,
          daily_progress:   r.qty_added,
          total_progress:   item.total_progress,
          progress_percent: pct,
        }
      })
    }

    const opts = {
      selectedDate: new Date(filterDate + 'T00:00:00'),
      projectName,
      doneTasks,
      plannedTasks,
      weather: reportRow?.weather || 'açık',
    }

    if (period !== 'gunluk') {
      const periodLabel = period === 'haftalik' ? 'Haftalık' : 'Aylık'
      const refDate = parseLocalDate(filterDate)
      const rangeStart = period === 'haftalik' ? startOfWeek(refDate) : new Date(refDate.getFullYear(), refDate.getMonth(), 1)
      const rangeEnd = period === 'haftalik' ? endOfWeek(refDate) : new Date(refDate.getFullYear(), refDate.getMonth() + 1, 0)
      const startStr = toDateStr(rangeStart)
      const endStr = toDateStr(rangeEnd)
      const periodRangeLabel = `${rangeStart.toLocaleDateString('tr-TR')} – ${rangeEnd.toLocaleDateString('tr-TR')}`

      const periodData = await buildPeriodReportData(projectId, startStr, endStr)
      const projMeta = { name: project?.name || projectName, capacityKwp: project?.capacity_kwp, progress: project?.progress }

      if (type === 'pdf') {
        await exportPeriodReportPdf(projMeta, periodLabel, periodRangeLabel, periodData)
      } else {
        await exportPeriodReportExcel(projMeta, periodLabel, periodRangeLabel, periodData)
      }
      return
    }

    if (type === 'pdf') {
      await exportGunlukRaporPdf(project, wps, ilerlemeData, personelData, opts)
    } else {
      await exportGunlukRaporExcel(project, wps, ilerlemeData, personelData, opts)
    }
  }

  const { data: detayData, loading: detayLoading, refetch } = useDashboardData(
    'get_proje_detay',
    { p_project_id: projectId },
    { enabled: !!projectId }
  )
  const authorized = detayData?.authorized ?? true
  useRealtimeRefresh(
    ['project_tasks'],
    refetch,
    { enabled: !!projectId, filter: { column: 'project_id', value: projectId } }
  )

  useEffect(() => {
    if (!projectId) return
    if (detayLoading) return
    if (!detayData || detayData.authorized === false) return

    setProject(detayData.project || null)
    setProgressSummary(detayData.progress_summary || null)
    const seen = new Set()
    const deduped = (detayData.work_packages || []).filter(w => {
      const key = (w.name || w.title || '').trim().toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    setWPs(deduped)
  }, [projectId, detayData, detayLoading])

  if (projectId && !detayLoading && !authorized) {
    return <UnauthorizedScopeNotice />
  }

  return (
    <div>
      {/* Eylem çubuğu — altındaki alt-sekme şeridiyle (Satın Alma'nın kendi alt-sekmeleri,
          Finans) tek bir bütün gibi görünmesi için boşluk sıkı tutulur. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'nowrap', overflowX: 'auto' }}>
        <button onClick={onBack} style={backBtn}>← Projelere Dön</button>
        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'nowrap' }}>
          <button onClick={() => setTab('genel')} style={tab === 'genel' ? tabBtnActive : tabBtn}>
            Genel Proje
          </button>
          <button onClick={() => setTab('gantt')} style={tab === 'gantt' ? tabBtnActive : tabBtn}>
            İş Planı
          </button>
          <button onClick={() => setTab('satin-alma')} style={tab === 'satin-alma' ? tabBtnActive : tabBtn}>
            Satın Alma
          </button>
          {/* Finans: proje_yoneticisi de görür ama salt-okunur (bkz. FaturaListesi/OnayKuyrugu
              içindeki isAdmin/isMuhasebe'den türetilen canAct/readonly). Sorunlar: tüm roller
              santiye_sefi ile aynı seviyede tam yetkili (bkz. TicketListesi'nin fetchTickets'ı). */}
          {!HIDE_INVOICE_UI && (
          <button onClick={() => setTab('finans')} style={tab === 'finans' ? tabBtnActive : tabBtn}>
            Finans
          </button>
          )}
          <button onClick={() => setTab('raporlar')} style={tab === 'raporlar' ? tabBtnActive : tabBtn}>
            Raporlar
          </button>
          {/* Sorunlar (ticket) ve Ekip nadir kullanılır; seçicinin etiketi içindekileri açıkça yazar.
              Sekme anahtarları (tickets, ekip) aynı, derin bağlantılar çalışır. */}
          <MoreTabsSelect
            label="Sorunlar / Ekip"
            tabs={[
              { key: 'tickets', label: 'Sorunlar' },
              { key: 'ekip', label: 'Ekip' },
            ]}
            active={tab}
            onSelect={setTab}
          />
        </div>

        {/* ── Sağ grup: Tarih Navigasyon + Dışa Aktar ── */}
        <div style={{ marginLeft: 'auto', display: ['genel', 'raporlar'].includes(tab) ? 'flex' : 'none', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
          <div ref={calendarRef} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'nowrap', justifyContent: 'flex-end' }}>
            <button onClick={() => setShowCalendar(v => !v)} style={calendarBtn} title="Takvim">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            </button>
            <button onClick={navPrev} style={periodNavBtn}>‹</button>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text)', minWidth: 122, textAlign: 'center', padding: '0 2px', whiteSpace: 'nowrap' }}>
              {getPeriodLabel(filterDate, filterMode)}
            </span>
            <button onClick={navNext} style={periodNavBtn}>›</button>

            {showCalendar && (
              <div style={calendarPopover}>
                <div style={periodSegmentInCalendar}>
                  {PERIODS.map(p => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => handleFilter(p.key)}
                      style={filterMode === p.key ? periodSegmentActive : periodSegmentBtn}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div style={calendarHeader}>
                  <button type="button" onClick={() => setCalendarMonth(addMonths(calendarMonth, -1))} style={calendarNav}>↑</button>
                  <strong>{calendarMonth.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' })}</strong>
                  <button type="button" onClick={() => setCalendarMonth(addMonths(calendarMonth, 1))} style={calendarNav}>↓</button>
                </div>
                <div style={calendarWeekdays}>
                  {['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pa'].map(day => <span key={day}>{day}</span>)}
                </div>
                <div style={calendarGrid}>
                  {calendarDays.map(day => {
                    const dayText = toDateStr(day)
                    const selected = dayText === filterDate
                    const inMonth = day.getMonth() === calendarMonth.getMonth()
                    return (
                      <button
                        key={dayText}
                        type="button"
                        onClick={() => selectCalendarDay(day)}
                        style={{
                          ...calendarDay,
                          ...(selected ? calendarDayActive : {}),
                          color: selected ? '#fff' : inMonth ? '#0f172a' : '#94a3b8',
                        }}
                      >
                        {day.getDate()}
                      </button>
                    )
                  })}
                </div>
                <div style={calendarFooter}>
                  <button type="button" onClick={() => setShowCalendar(false)} style={calendarLink}>Kapat</button>
                  <button type="button" onClick={jumpToday} style={calendarLink}>Bugün</button>
                </div>
              </div>
            )}
          </div>

          {/* Proje Exceli tüm sekmelerden aynı Dışa Aktar menüsünde erişilebilir. */}
            <div ref={exportRef} style={{ position: 'relative' }}>
              <button
                onClick={() => setShowExportMenu(v => !v)}
                disabled={projectExcelLoading}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '7px 14px',
                  background: '#fff',
                  color: projectExcelLoading ? '#9ca3af' : 'var(--color-text)',
                  border: '1px solid var(--color-border)',
                  borderRadius: 8,
                  fontSize: 13, fontWeight: 500,
                  cursor: projectExcelLoading ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                  transition: 'background 0.15s',
                  whiteSpace: 'nowrap',
                }}
                onMouseEnter={e => { if (!projectExcelLoading) e.currentTarget.style.background = '#f8fafc' }}
                onMouseLeave={e => { e.currentTarget.style.background = '#fff' }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7 10 12 15 17 10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                Dışa Aktar
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="6 9 12 15 18 9"/>
                </svg>
              </button>

              {showExportMenu && (
                <div style={{
                  position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 300,
                  background: '#fff', border: '1px solid var(--color-border)',
                  borderRadius: 10, boxShadow: '0 4px 24px rgba(0,0,0,.10)',
                  padding: '0.875rem', minWidth: 220,
                }}>
                  <button
                    type="button"
                    onClick={() => { setShowExportMenu(false); handleProjectExcelExport() }}
                    disabled={projectExcelLoading}
                    style={{ width: '100%', textAlign: 'left', padding: '9px 10px', marginBottom: 10, background: '#f0fdf4', color: '#15803d', border: '1px solid #86efac', borderRadius: 7, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
                  >
                    {projectExcelLoading ? 'Excel hazırlanıyor…' : 'Proje Excelini İndir'}
                  </button>
                  {!['tickets', 'satin-alma', 'finans', 'gantt', 'raporlar'].includes(tab) && <>
                  <div style={{ marginBottom: '0.625rem', padding: '6px 10px', background: '#FEF3C7', borderRadius: 6, fontSize: 11, color: '#92400E', fontWeight: 600 }}>
                    {getPeriodLabel(filterDate, filterMode)} raporu
                  </div>
                  <p style={{ fontSize: 11, fontWeight: 600, color: 'var(--color-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '0 0 0.5rem' }}>
                    Rapor Seçenekleri
                  </p>
                  <div style={{ display: 'grid', gap: '0.35rem', borderTop: '1px solid var(--color-border)', paddingTop: '0.75rem' }}>
                    {[
                      ['python-pdf', 'gunluk', 'Günlük PDF raporu'],
                      ['excel', 'gunluk', 'Günlük Excel raporu'],
                      ['pdf', 'haftalik', 'Haftalık PDF raporu'],
                      ['excel', 'haftalik', 'Haftalık Excel raporu'],
                      ['pdf', 'aylik', 'Aylık PDF raporu'],
                      ['excel', 'aylik', 'Aylık Excel raporu'],
                    ].filter(([, period]) => period === filterMode || ['gunluk'].includes(period)).map(([type, period, label]) => (
                      <button
                        key={`${period}-${type}`}
                        onClick={() => handleExport(type, period)}
                        style={{ width: '100%', textAlign: 'left', padding: '8px 10px', background: '#fff', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                        onMouseEnter={e => { e.currentTarget.style.background = '#f8fafc' }}
                        onMouseLeave={e => { e.currentTarget.style.background = '#fff' }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  </>}
                </div>
              )}
            </div>
        </div>
      </div>

      {tab === 'ekip' ? (
        <EkipListesi projectId={projectId} />
      ) : tab === 'tickets' ? (
        <TicketListesi
          projectId={projectId}
          filterDate={filterDate}
          openTicketId={openTicketId}
          onOpenedTicket={onOpenedTicket}
          onSelectedTicketChange={onSelectedTicketChange}
        />
      ) : tab === 'satin-alma' ? (
        <ProjeTabSatinAlma
          projectId={projectId}
          filterDate={filterDate}
          openRequestId={openRequestId}
          onOpenedRequest={onOpenedRequest}
          onSelectedRequestChange={onSelectedRequestChange}
          activeSubTab={satinAlmaSubTab}
          onSubTabChange={setSatinAlmaSubTab}
          openChangeRequestId={initialChangeRequestId}
          onOpenedChangeRequest={onOpenedChangeRequest}
          onGoTab={setTab}
        />
      ) : tab === 'finans' ? (
        <ProjeTabFinans
          projectId={projectId}
          filterDate={filterDate}
          openInvoiceId={openInvoiceId}
          onOpenedInvoice={onOpenedInvoice}
          onSelectedInvoiceChange={onSelectedInvoiceChange}
        />
      ) : tab === 'raporlar' ? (
        <>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <button type="button" className={reportView === 'takip' ? 'btn-primary' : 'btn-secondary'} onClick={() => setReportView('takip')}>Rapor Takibi (WBS)</button>
            <button type="button" className={reportView === 'liste' ? 'btn-primary' : 'btn-secondary'} onClick={() => setReportView('liste')}>Rapor Listesi</button>
          </div>
          {reportView === 'takip' && !initialReportId ? (
            <RaporTakibiWBS projectId={projectId} onOpenReport={id => { setOpenedReportId(id); setReportView('liste') }} />
          ) : (
            <DailyReportList
              projectId={projectId}
              title="Günlük Raporlar"
              showHeader={false}
              openReportId={initialReportId || openedReportId}
              onOpenedReport={() => { setOpenedReportId(null); onOpenedReport?.() }}
            />
          )}
        </>
      ) : tab === 'genel' ? (
        <ProjectOverviewDashboard
          project={project}
          projectId={projectId}
          tasks={wps}
          filterDate={filterDate}
          reportPeriod={filterMode === 'haftalik' ? 'weekly' : filterMode === 'aylik' ? 'monthly' : 'daily'}
          onGoTab={goToTab}
          progressSummary={progressSummary}
        />
      ) : (
        <TabIsPlan
          projectId={projectId}
          filterDate={filterDate}
          reportPeriod={filterMode === 'haftalik' ? 'weekly' : filterMode === 'aylik' ? 'monthly' : 'daily'}
        />
      )}
    </div>
  )
}
