import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../../lib/supabase'
import { dayNumber, daysInclusive, deriveTaskStatusAt, effectiveFilterDate, formatDate, progressFor } from '../../../lib/isPlan'
import { useDashboardData } from '../../../hooks/useDashboardData'
import { useRealtimeRefresh } from '../../../hooks/useRealtimeRefresh'
import DataStatusBanner, { UnauthorizedScopeNotice } from '../../../components/ui/DataStatusBanner'
import { useAuth } from '../../../context/AuthContext'
import { canEditPlan } from '../../../config/roles'
import TabIsPlaniAylik from './TabIsPlaniAylik'
import TabIsPlaniSade from './TabIsPlaniSade'
import TabIsPlaniProje from './TabIsPlaniProje'

// Gantt grupları project_tasks.group_label kolonundan DOĞRUDAN gelir — bu
// kolon serbest metin (admin elle giriyor, ör. "KABUL", "ENH", "Mekanik
// Bölüm"), bu yüzden burada category'ye dayalı hiçbir switch/case veya
// keyword-matching YAPILMAZ (eskiden yapılıyordu, group_label config'te
// bulunamayınca category+task_name metninde 'og'/'devreye' gibi kelime
// arayan bir fallback'e düşüyordu — bu yüzden group_label='ENH' olan
// görevler "og" geçen metin yüzünden Elektriksel — OG'ye, group_label=
// 'KABUL' olan görevler "devreye_alma" category'si yüzünden Test & Devreye
// Alma'ya yanlış düşüyordu, 11.08.2026'da bulunup düzeltildi).
// CATEGORY_FALLBACK_GROUP yalnızca group_label boş olan görevler için
// kullanılır (DB'de bugün itibarıyla görevlerin çoğunda group_label NULL —
// bunlar için tek başvurulacak nokta task_category enum'ından sabit bir
// obje lookup'ı, group_label doluyken bu tabloya hiç bakılmaz).
const CATEGORY_FALLBACK_GROUP = {
  mobilizasyon: 'Şantiye Hazırlık',
  mekanik: 'Mekanik Montaj',
  kolon_montaji: 'Mekanik Montaj',
  kiris_montaji: 'Mekanik Montaj',
  asik_montaji: 'Mekanik Montaj',
  panel_montaji: 'Mekanik Montaj',
  elektrik_dc: 'Elektriksel — DC',
  elektrik_ac: 'Elektriksel — AC',
  elektrik_og: 'Elektriksel — OG',
  kosk_trafo: 'Elektriksel — OG',
  topraklama: 'Elektriksel — OG',
  enh: 'ENH',
  devreye_alma: 'Devreye Alma',
  evrak_sureci: 'Projelendirme & İzinler',
  satin_alma: 'Satın Alma',
}

// Bölüm başlıklarının görüntülenme sırası. group_label serbest metin
// olduğundan (aynı kategori için "Mekanik"/"Mekanik Bölüm", "Elektrik AC"/
// "Elektriksel — AC" gibi birden çok yazım DB'de bir arada duruyor) burada
// hepsi ayrı ayrı, kendi başlıkları altında listelenir — birbirine
// eşitlenmez (farklı group_label = farklı başlık, her zaman).
export const GROUP_ORDER = [
  'Projelendirme & İzinler',
  'Şantiye Hazırlık',
  'Mobilizasyon',
  'Şantiye Mobilizasyon',
  'Mekanik Montaj',
  'Mekanik',
  'Mekanik Bölüm',
  'Topraklama',
  'Elektriksel Bölüm',
  'Elektriksel — DC',
  'Elektrik DC',
  'Elektriksel — AC',
  'Elektrik AC',
  'Elektriksel — OG',
  'Elektrik OG',
  'ENH',
  'Satın Alma',
  'Devreye Alma',
  'KABUL',
]

// group_label içinde bu ayraç geçiyorsa çok seviyeli (Elektriksel Bölüm ›
// TR-1-3000 kVA › Inverter-3 › DC gibi) gerçek iç içe geçmiş bir Gantt dalı
// olarak render edilir — ayraç yoksa (eski tek seviyeli etiketler, ör.
// "Mekanik Bölüm") tek düğümlük bir dal gibi davranır, geriye dönük uyumlu.
const GROUP_PATH_DELIM = ' › '

function groupPath(task) {
  const label = (task.group_label || '').trim()
  if (!label) return [CATEGORY_FALLBACK_GROUP[task.category] || '_diger']
  return label.split(GROUP_PATH_DELIM).map(s => s.trim()).filter(Boolean)
}

// Bir grup düğümündeki (kendi + tüm alt dallardaki) görevleri toplar —
// üst seviye başlıkların (ör. "Elektriksel Bölüm") görev sayısı/ortalama
// ilerlemesi tüm alt dalları kapsasın diye.
export function collectNodeTasks(node) {
  return node.tasks.concat(...node.childList.map(collectNodeTasks))
}

// Görev kodlarını sayısal sırayla karşılaştırır (M1, M2, … M10; "M10" "M2"den
// sonra gelir). Kodsuz görevler sona düşer.
export function compareTaskCode(a, b) {
  const ac = (a?.task_code || '').trim()
  const bc = (b?.task_code || '').trim()
  if (!ac || !bc) return ac ? -1 : bc ? 1 : 0
  return ac.localeCompare(bc, 'tr', { numeric: true, sensitivity: 'base' })
}

// Düz task listesinden group_label'a göre çok seviyeli bir ağaç kurar.
// TabIsPlan'daki tek seviyeli grup mantığının (grouped/groupKeys) yerine
// geçer — bilinen (GROUP_ORDER'da olan) kök segmentler sabit sırada, diğerleri
// (ör. yeni bir group_label) en erken planned_start'a göre sıralanır; aynı
// mantık her seviyede (kardeşler arasında) tekrarlanır.
export function buildGroupTree(tasks) {
  const topMap = new Map()
  tasks.forEach(task => {
    const path = groupPath(task)
    let map = topMap
    let acc = []
    path.forEach((segment, i) => {
      acc = [...acc, segment]
      const key = acc.join(GROUP_PATH_DELIM)
      if (!map.has(key)) map.set(key, { key, label: segment, depth: i, tasks: [], children: new Map() })
      const node = map.get(key)
      if (i === path.length - 1) node.tasks.push(task)
      map = node.children
    })
  })

  function finalize(map) {
    return [...map.values()].map(node => {
      const childList = finalize(node.children)
      const withChildren = { ...node, tasks: [...node.tasks].sort(compareTaskCode), childList }
      // Grup başlığının kendi Başlangıç/Bitiş/Süre sütunları — tüm alt
      // dallardaki (kendi + iç içe geçmiş) görevlerin en erken planned_start /
      // en geç planned_end'i, harici planlama aracındaki gibi grup satırında
      // da tarih göstermek için (07.09.2026'da eklendi).
      let rangeStart = null
      let rangeEnd = null
      collectNodeTasks(withChildren).forEach(t => {
        if (t.planned_start && (!rangeStart || t.planned_start < rangeStart)) rangeStart = t.planned_start
        if (t.planned_end && (!rangeEnd || t.planned_end > rangeEnd)) rangeEnd = t.planned_end
      })
      const firstCode = [...collectNodeTasks(withChildren)].sort(compareTaskCode)[0]?.task_code?.trim() || ''
      return { ...withChildren, rangeStart, rangeEnd, firstCode }
    })
  }

  function earliestStart(node) {
    return node.rangeStart ? dayNumber(node.rangeStart) : Infinity
  }

  function sortLevel(arr, isTop) {
    arr.sort((a, b) => {
      if (a.label === '_diger') return 1
      if (b.label === '_diger') return -1
      // Kodlar sayısalsa (1.2, 2.1…) sıra koddan gelir: MS Project'teki WBS sırası.
      if (/^\d/.test(a.firstCode) && /^\d/.test(b.firstCode) && a.firstCode !== b.firstCode) {
        return compareTaskCode({ task_code: a.firstCode }, { task_code: b.firstCode })
      }
      if (isTop) {
        const ai = GROUP_ORDER.indexOf(a.label)
        const bi = GROUP_ORDER.indexOf(b.label)
        if (ai !== -1 && bi !== -1) return ai - bi
        if (ai !== -1) return -1
        if (bi !== -1) return 1
      }
      const diff = earliestStart(a) - earliestStart(b)
      if (diff) return diff
      return a.label.localeCompare(b.label, 'tr', { numeric: true, sensitivity: 'base' })
    })
    arr.forEach(node => sortLevel(node.childList, false))
    return arr
  }

  return sortLevel(finalize(topMap), true)
}

const GROUP_CONFIG = {
  'Projelendirme & İzinler': { tone: 'blue', bar: '#5b8def', label: 'PROJELENDİRME & İZİNLER' },
  'Şantiye Hazırlık': { tone: 'green', bar: '#42b883', label: 'ŞANTİYE HAZIRLIK' },
  'Mobilizasyon': { tone: 'green', bar: '#35a36f', label: 'MOBİLİZASYON' },
  'Şantiye Mobilizasyon': { tone: 'green', bar: '#2f9668', label: 'ŞANTİYE MOBİLİZASYON' },
  'Mekanik Montaj': { tone: 'purple', bar: '#a78bfa', label: 'MEKANİK MONTAJ' },
  'Mekanik': { tone: 'purple', bar: '#8b5cf6', label: 'MEKANİK' },
  'Mekanik Bölüm': { tone: 'purple', bar: '#7c4fe0', label: 'MEKANİK BÖLÜM' },
  'Topraklama': { tone: 'teal', bar: '#2f9e88', label: 'TOPRAKLAMA' },
  'Elektriksel — DC': { tone: 'amber', bar: '#f4b344', label: 'ELEKTRİKSEL — DC' },
  'Elektrik DC': { tone: 'amber', bar: '#dc8f22', label: 'ELEKTRİK DC' },
  'Elektriksel — AC': { tone: 'sky', bar: '#77aae6', label: 'ELEKTRİKSEL — AC' },
  'Elektrik AC': { tone: 'sky', bar: '#3f86d8', label: 'ELEKTRİK AC' },
  'Elektriksel — OG': { tone: 'teal', bar: '#4fbda7', label: 'ELEKTRİKSEL — OG' },
  'Elektrik OG': { tone: 'teal', bar: '#14927f', label: 'ELEKTRİK OG' },
  'ENH': { tone: 'blue', bar: '#2454b0', label: 'ENH' },
  'Satın Alma': { tone: 'slate', bar: '#64748b', label: 'SATIN ALMA' },
  'Devreye Alma': { tone: 'rose', bar: '#ea7d8c', label: 'DEVREYE ALMA' },
  'KABUL': { tone: 'rose', bar: '#d94f64', label: 'KABUL' },
  // Çok seviyeli (Elektriksel Bölüm › ... › Inverter-3 › DC gibi) dallarda
  // son segment tek başına burada aranır — TR-1-3000 kVA/Inverter-N gibi
  // bilinmeyenler _diger fallback'iyle kendi metnini gösterir, yeterli.
  'Elektriksel Bölüm': { tone: 'sky', bar: '#3f86d8', label: 'ELEKTRİKSEL BÖLÜM' },
  'DC': { tone: 'amber', bar: '#f4b344', label: 'DC' },
  'AC': { tone: 'sky', bar: '#77aae6', label: 'AC' },
  'OG': { tone: 'teal', bar: '#4fbda7', label: 'OG' },
  'Güvenlik': { tone: 'green', bar: '#2f9668', label: 'GÜVENLİK' },
  '_diger': { tone: 'slate', bar: '#94a3b8', label: 'DİĞER' },
}

// GROUP_CONFIG'te (yukarıdaki 18 bilinen değer) karşılığı olmayan bir
// group_label gelirse (ör. admin ileride yeni bir isim yazarsa) kırılmadan
// _diger'in rengiyle ama KENDİ gerçek metniyle gösterilir — "DİĞER" gibi
// yanıltıcı bir jenerik etiket YAZILMAZ, admin'in yazdığı metin korunur.
export function groupConfigFor(groupKey) {
  if (GROUP_CONFIG[groupKey]) return GROUP_CONFIG[groupKey]
  if (groupKey === '_diger') return GROUP_CONFIG._diger
  return { ...GROUP_CONFIG._diger, label: groupKey }
}

export function resolveGroup(task) {
  const label = (task.group_label || '').trim()
  if (label) return label
  return CATEGORY_FALLBACK_GROUP[task.category] || '_diger'
}

// Tarih yardımcıları lib/isPlan/dates.js'te (saat diliminden bağımsız); eski adlar içe aktaranlar için korunur.
export const fmtDate = formatDate
export const daysBetween = daysInclusive

export const GROUP_INDENT_PX = 20

// İş Planı üç görünüm (18.12.2026 sadeleştirme): Gantt Şeması (MS Project düzeni, varsayılan),
// Liste (sade liste, ilerleme girişi burada) ve Aylık Plan (yalnız proje içinde). Eski Gantt ve
// Detaylı tablo kaldırıldı; eski ?view=gantt|detay adresleri varsayılana düşer. Seçili görünüm
// adreste `?view=`, yoksa projeye özel localStorage'da tutulur.
const SECTIONS = [
  { key: 'proje', label: 'Gantt Şeması' },
  { key: 'sade', label: 'Liste' },
  { key: 'aylik', label: 'Aylık Plan', projectOnly: true },
]

function sectionAllowed(key, projectId) {
  const s = SECTIONS.find(x => x.key === key)
  return Boolean(s && (!s.projectOnly || projectId))
}

function readSection(projectId) {
  try {
    const stored = window.localStorage.getItem(`is-plani-gorunum2-${projectId}`)
    if (sectionAllowed(stored, projectId)) return stored
  } catch { /* yok say */ }
  // Telefonda tablo + çizelge sığmaz; şantiye şefi listeyle başlar.
  return typeof window !== 'undefined' && window.innerWidth < 760 ? 'sade' : 'proje'
}

export default function TabIsPlan({ projectId, filterDate, reportPeriod = 'daily', picker = null }) {
  const { role, projectId: homeProjectId } = useAuth()
  const [tasks, setTasks] = useState([])
  const [project, setProject] = useState(null)
  const [loading, setLoading] = useState(true)
  const [searchParams, setSearchParams] = useSearchParams()
  const [storedSection, setStoredSection] = useState(() => readSection(projectId))
  const urlView = searchParams.get('view')
  const section = sectionAllowed(urlView, projectId) ? urlView : storedSection

  // Ekranın referans günü (Karar İP-5): seçili filtre tarihi; günlükte o gün, haftalıkta haftanın pazarı,
  // aylıkta ayın son günü. Tarih yoksa bugün (Europe/Istanbul). Gecikme ve durum bu güne göre hesaplanır.
  const asOf = useMemo(() => effectiveFilterDate(filterDate, reportPeriod), [filterDate, reportPeriod])

  useEffect(() => { setStoredSection(readSection(projectId)) }, [projectId])
  useEffect(() => {
    try { window.localStorage.setItem(`is-plani-gorunum2-${projectId}`, section) } catch { /* yok say */ }
  }, [section, projectId])

  function setSection(next) {
    setStoredSection(next)
    setSearchParams(prev => {
      const params = new URLSearchParams(prev)
      params.set('view', next)
      return params
    }, { replace: true })
  }

  const { data: ganttData, loading: ganttLoading, refreshing, error, refetch } = useDashboardData(
    'get_project_gantt',
    { p_project_id: projectId, p_filter_date: asOf },
    { enabled: !!projectId }
  )
  const authorized = ganttData?.authorized ?? true
  useRealtimeRefresh(
    ['project_tasks', { table: 'progress_daily', filterColumn: null }, 'daily_reports', 'purchase_requests'],
    refetch,
    { enabled: !!projectId, filter: projectId ? { column: 'project_id', value: projectId } : undefined }
  )

  // Proje seçili değilken (menüdeki genel görünüm) RPC yerine ham sorgu — get_project_gantt tek proje ister.
  useEffect(() => {
    if (projectId) return
    let alive = true
    setLoading(true)
    supabase
      .from('project_tasks')
      .select('id, task_code, task_name, group_label, category, planned_start, planned_end, progress_pct, status')
      .order('planned_start', { ascending: true })
      .then(({ data: tasksData }) => {
        if (!alive) return
        setTasks((tasksData || []).map(task => ({
          ...task,
          status: deriveTaskStatusAt(task, Number(task.progress_pct || 0), asOf),
        })))
        setProject(null)
        setLoading(false)
      })
    return () => { alive = false }
  }, [projectId, asOf])

  useEffect(() => {
    if (!projectId) return
    if (ganttLoading) { setLoading(true); return }
    if (!ganttData || ganttData.authorized === false) { setLoading(false); return }
    const progressByDate = ganttData.task_progress || {}
    setProject(ganttData.project || null)
    setTasks((ganttData.tasks || []).map(task => {
      // İlerleme get_project_gantt'ın progress_daily geçmişinden hesapladığı yüzde; durum etiketi bunu ezmez.
      const pct = progressFor(task, progressByDate)
      return { ...task, progress_pct: pct, status: deriveTaskStatusAt(task, pct, asOf) }
    }))
    setLoading(false)
  }, [projectId, ganttData, ganttLoading, asOf])

  const canAddProgress = Boolean(projectId && ((role === 'santiye_sefi' && projectId === homeProjectId) || canEditPlan(role)))

  if (loading) {
    return <div className="card"><p className="isp-empty">Yükleniyor…</p></div>
  }
  if (projectId && !ganttLoading && !authorized) {
    return <UnauthorizedScopeNotice />
  }

  return (
    <div className="gantt-page">
      <DataStatusBanner error={error} refreshing={refreshing} onRetry={refetch} />
      <SectionToggle section={section} onChange={setSection} projectId={projectId} picker={picker} />
      {section === 'proje' && <TabIsPlaniProje tasks={tasks} project={project} projectId={projectId} asOf={asOf} onChanged={refetch} />}
      {section === 'sade' && (
        <TabIsPlaniSade tasks={tasks} project={project} asOf={asOf} canAddProgress={canAddProgress} onProgressSaved={refetch} />
      )}
      {section === 'aylik' && (
        <TabIsPlaniAylik projectId={projectId} project={project} tasks={tasks} asOf={asOf} dataVersion={ganttData} />
      )}
    </div>
  )
}

function SectionToggle({ section, onChange, projectId, picker }) {
  return (
    <div className="isp-views is-plani-sections">
      {picker}
      {SECTIONS.filter(s => !s.projectOnly || projectId).map(s => (
        <button key={s.key} type="button" aria-pressed={section === s.key} onClick={() => onChange(s.key)}>{s.label}</button>
      ))}
    </div>
  )
}
