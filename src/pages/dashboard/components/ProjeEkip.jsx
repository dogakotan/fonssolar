import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import { ROLE_LABEL } from '../../../config/roles'

// Projeye bağlı kişiler. Kişi eklemek/çıkarmak yöneticide; hesap açmak Yönetim > Kullanıcılar'da.
export default function ProjeEkip({ projectId }) {
  const { isAdmin } = useAuth()
  const [people, setPeople] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('profiles').select('id, full_name, email, role_key, project_id, job_title').order('full_name')
    if (e) setError('Ekip yüklenemedi.')
    setPeople(data || [])
  }, [])
  useEffect(() => { load() }, [load])

  async function setProject(id, value) {
    const { error: e } = await supabase.from('profiles').update({ project_id: value }).eq('id', id)
    if (e) setError('Değişiklik kaydedilemedi.')
    load()
  }
  const members = (people || []).filter(p => p.project_id === projectId)
  const others = (people || []).filter(p => p.project_id !== projectId)
  return (
    <div>
      {error && <div role="alert" className="sd-error">{error}</div>}
      <div className="sd-box">
        <h3>Proje ekibi
          {isAdmin && (
            <select className="sd-input auto" style={{ marginLeft: 'auto', fontWeight: 400 }} aria-label="Ekibe kişi ekle" value="" onChange={e => e.target.value && setProject(e.target.value, projectId)}>
              <option value="">Kişi ekle…</option>
              {others.map(p => <option key={p.id} value={p.id}>{p.full_name || p.email} ({p.job_title || ROLE_LABEL[p.role_key] || p.role_key})</option>)}
            </select>
          )}
        </h3>
        {people !== null && members.length === 0 && <div className="sd-empty">Bu projeye bağlı kişi yok.</div>}
        {members.map(p => (
          <div key={p.id} className="sd-line" style={{ gridTemplateColumns: '1fr auto', alignItems: 'center' }}>
            <div><strong style={{ fontWeight: 600 }}>{p.full_name || p.email}</strong><div className="sd-muted" style={{ fontSize: 13 }}>{p.job_title || ROLE_LABEL[p.role_key] || p.role_key}{p.email ? ` · ${p.email}` : ''}</div></div>
            {isAdmin && <button type="button" className="sd-btn small danger" onClick={() => window.confirm(`${p.full_name || p.email} bu projeden çıkarılsın mı?`) && setProject(p.id, null)}>Çıkar</button>}
          </div>
        ))}
      </div>
    </div>
  )
}
