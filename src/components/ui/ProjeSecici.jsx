import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { hideTestProjects } from '../../utils/testProjects'

const KEY = 'secili-proje'

// Proje bazlı sayfalarda (İş Planı, Günlük Raporlar) seçili proje. Tek projeli kullanıcıda seçici çizilmez;
// çok projelide son seçim hatırlanır. children: (projectId, seçici) => içerik.
export default function ProjeSecici({ fixedProjectId, children }) {
  const [projects, setProjects] = useState(null)
  const [selected, setSelected] = useState(() => { try { return window.localStorage.getItem(KEY) || '' } catch { return '' } })
  useEffect(() => {
    if (fixedProjectId) return
    supabase.rpc('get_my_projects').then(({ data }) => setProjects(hideTestProjects(Array.isArray(data) ? data : [])))
  }, [fixedProjectId])

  if (fixedProjectId) return children(fixedProjectId)
  if (projects === null) return <div className="sd-empty">Yükleniyor…</div>
  if (!projects.length) return <div className="sd-box"><div className="sd-empty">Erişebildiğiniz proje yok.</div></div>
  const current = projects.find(p => p.id === selected) || projects[0]
  function pick(id) {
    setSelected(id)
    try { window.localStorage.setItem(KEY, id) } catch { /* gizli pencerede saklanmaz */ }
  }
  const picker = projects.length > 1 ? (
    <label className="proje-secim">Proje
      <select className="sd-input auto" value={current.id} onChange={e => pick(e.target.value)}>
        {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  ) : null
  // İçerik seçiciyi kendi satırına koymak isterse ikinci parametreyi alır.
  if (children.length > 1) return children(current.id, picker)
  return <>{picker && <div className="sd-bar">{picker}</div>}{children(current.id)}</>
}
