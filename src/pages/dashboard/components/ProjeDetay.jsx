import { useEffect, useRef, useState } from 'react'
import { HIDE_INVOICE_UI } from '../../../config/fieldMode'
import { exportProjectExcelBlob, downloadBlob } from '../../../utils/projectExcelBridge'
import TicketListesi from '../../../components/tickets/TicketListesi'
import GunlukRaporlar from '../../../components/raporlar/GunlukRaporlar'
import ProjeTabSatinAlma from './ProjeTabSatinAlma'
import ProjeTabFinans from './ProjeTabFinans'
import ProjeEkip from './ProjeEkip'
import ProjeOzet from './ProjeOzet'
import TabIsPlan from './TabIsPlan'

const TABS = [
  ['genel', 'Özet'], ['gantt', 'İş Planı'], ['satin-alma', 'Satın Alma'],
  ...(HIDE_INVOICE_UI ? [] : [['finans', 'Finans']]),
  ['raporlar', 'Günlük Raporlar'], ['tickets', 'Sorunlar'], ['ekip', 'Ekip'],
]
// Kaldırılan sekmelerin eski adresleri (bildirim, yer imi) en yakın sekmeye düşer.
const OLD_TABS = { 'malzeme-listesi': 'satin-alma', riskler: 'satin-alma', 'is-plani': 'gantt', sorunlar: 'tickets' }
const validTab = key => { const k = OLD_TABS[key] || key; return TABS.some(([t]) => t === k) ? k : 'genel' }

// Proje içi sayfa: üstte sekmeler, altta seçilen sekme. Sekme adresten gelir, adres yoksa projede son bakılan sekme açılır.
export default function ProjeDetay({ projectId, onBack, initialTab, onTabChange, initialReportId, onOpenedReport, openRequestId, onOpenedRequest, onSelectedRequestChange, openInvoiceId, onOpenedInvoice, onSelectedInvoiceChange, openTicketId, onOpenedTicket, onSelectedTicketChange }) {
  const [tab, setTab] = useState(() => {
    if (initialTab) return validTab(initialTab)
    try { return validTab(window.localStorage.getItem(`proje-detay-active-tab-${projectId}`)) } catch { return 'genel' }
  })
  const [exporting, setExporting] = useState(false)
  const tabsRef = useRef(null)
  // Telefonda sekme şeridi kayar; açık sekme şeridin dışında ya da yarım kalmasın.
  useEffect(() => {
    const strip = tabsRef.current
    const active = strip?.querySelector('[aria-selected="true"]')
    if (active) strip.scrollLeft = active.offsetLeft - (strip.clientWidth - active.offsetWidth) / 2
  }, [tab])
  useEffect(() => { try { window.localStorage.setItem(`proje-detay-active-tab-${projectId}`, tab) } catch { /* yok say */ } }, [tab, projectId])
  useEffect(() => { if (initialTab) setTab(validTab(initialTab)) }, [initialTab])

  // Adres yalnızca tıklamada güncellenir (efektte değil): açılışta ?talep= / ?ticket= parametresi silinmesin diye.
  function go(next, query = '') {
    setTab(next)
    onTabChange?.(next, query)
  }

  async function downloadExcel() {
    setExporting(true)
    try { downloadBlob(await exportProjectExcelBlob(projectId), `${projectId}_detayli_proje_takip.xlsx`) } catch (e) { window.alert(`Proje Excel'i oluşturulamadı: ${e.message}`) }
    setExporting(false)
  }

  return (
    <div>
      <div ref={tabsRef} className="prj-tabs" role="tablist" aria-label="Proje sekmeleri">
        {TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => go(key)}>{label}</button>)}
        <div className="prj-end">
          <button type="button" className="sd-btn small" disabled={exporting} onClick={downloadExcel} style={{ border: '1px solid #CBD5E1' }}>{exporting ? 'Hazırlanıyor…' : 'Proje Excel’i indir'}</button>
          <button type="button" className="sd-btn small" onClick={onBack} style={{ border: '1px solid #CBD5E1' }}>Tüm projeler</button>
        </div>
      </div>
      {tab === 'genel' && <ProjeOzet projectId={projectId} onGoTab={go} />}
      {tab === 'gantt' && <TabIsPlan projectId={projectId} />}
      {tab === 'satin-alma' && <ProjeTabSatinAlma projectId={projectId} openRequestId={openRequestId} onOpenedRequest={onOpenedRequest} onSelectedRequestChange={onSelectedRequestChange} />}
      {tab === 'finans' && <ProjeTabFinans projectId={projectId} openInvoiceId={openInvoiceId} onOpenedInvoice={onOpenedInvoice} onSelectedInvoiceChange={onSelectedInvoiceChange} />}
      {tab === 'raporlar' && <GunlukRaporlar projectId={projectId} openReportId={initialReportId} onOpenedReport={onOpenedReport} />}
      {tab === 'tickets' && <TicketListesi projectId={projectId} openTicketId={openTicketId} onOpenedTicket={onOpenedTicket} onSelectedTicketChange={onSelectedTicketChange} />}
      {tab === 'ekip' && <ProjeEkip projectId={projectId} />}
    </div>
  )
}
