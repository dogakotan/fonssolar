import { useState, useEffect } from 'react'
import { getProjects } from '../../../api'
import { PROJECT_STATUS_META } from '../../../utils/projectStatus'

const TYPE_OPTIONS = [
  { value: 'tümü',                 label: 'Tüm Tipler' },
  { value: 'arazi_ges',            label: 'Arazi GES' },
  { value: 'endustriyel_cati_ges', label: 'Endüstriyel Çatı GES' },
  { value: 'evsel_ges',            label: 'Evsel GES' },
]

const TYPE_LABEL = {
  arazi_ges:            'Arazi GES',
  endustriyel_cati_ges: 'Endüstriyel Çatı',
  evsel_ges:            'Evsel GES',
}

function dateTr(iso) {
  if (!iso) return '—'
  const [y, m, d] = String(iso).split('T')[0].split('-')
  return y && m && d ? `${d}.${m}.${y}` : String(iso)
}

export default function TabProjeler({ onSelectProject }) {
  const [projects, setProjects] = useState([])
  const [loading, setLoading]   = useState(true)
  const [statusFilter, setStatusFilter] = useState('tümü')
  const [typeFilter,   setTypeFilter]   = useState('tümü')

  useEffect(() => {
    getProjects().then(({ data, error }) => {
      if (!error) setProjects(data || [])
      setLoading(false)
    })
  }, [])

  const filtered = projects
    .filter(p => statusFilter === 'tümü' || p.status === statusFilter)
    .filter(p => typeFilter   === 'tümü' || p.project_type === typeFilter)

  return (
    <>
      <div className="sd-bar">
        <span className="sd-muted">{loading ? 'Yükleniyor…' : `${filtered.length} proje`}</span>
        <div className="sd-right">
          <select className="sd-input auto" aria-label="Durum" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="tümü">Tüm Durumlar</option>
            <option value="aktif">Aktif</option>
            <option value="tamamlandı">Tamamlandı</option>
            <option value="beklemede">Beklemede</option>
            <option value="iptal edildi">İptal</option>
          </select>
          <select className="sd-input auto" aria-label="Proje tipi" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
            {TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>

      {!loading && (
        <div className="sd-box">
          {filtered.length === 0 ? (
            <div className="sd-empty">{projects.length === 0 ? 'Henüz proje yok.' : 'Süzgece uyan proje bulunamadı.'}</div>
          ) : (
            <table className="sd-proj">
              <thead>
                <tr>
                  <th>Proje</th>
                  <th className="sd-hide-m">Tür</th>
                  <th className="num sd-hide-m">Kapasite</th>
                  <th className="sd-hide-m">Hedef bitiş</th>
                  <th className="sd-hide-m">Durum</th>
                  <th>İlerleme</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(p => (
                  <tr key={p.id} data-click onClick={() => onSelectProject?.(p.id, p.name)}>
                    <td>
                      <button type="button" className="sd-link" onClick={e => { e.stopPropagation(); onSelectProject?.(p.id, p.name) }}>{p.name}</button>
                      {p.location && <div className="sd-muted" style={{ fontSize: 13, marginTop: 2 }}>{p.location}</div>}
                    </td>
                    <td className="sd-hide-m">{TYPE_LABEL[p.project_type] || '—'}</td>
                    <td className="num sd-hide-m" style={{ whiteSpace: 'nowrap' }}>{p.capacity_kwp ? `${Number(p.capacity_kwp).toLocaleString('tr-TR')} kWp` : '—'}</td>
                    <td className="sd-hide-m">{dateTr(p.target_date)}</td>
                    <td className="sd-hide-m">{(PROJECT_STATUS_META[p.status] || { label: 'Aktif' }).label}</td>
                    <td><div className="sd-prog"><i style={{ '--v': `${p.progress || 0}%` }} />%{p.progress || 0}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </>
  )
}
