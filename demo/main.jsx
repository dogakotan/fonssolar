import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '../src/index.css'
import '../src/App.css'
import './demo.css'
import { supabase } from '../src/lib/supabase'
import { AuthProvider } from '../src/context/AuthContext'
import AppRouter from '../src/router'
import { S, PEOPLE, installFetch, tokenFor, storage, subscribe, reset } from './backend'
import { SENARYOLAR } from './senaryo'

installFetch()
Object.getPrototypeOf(supabase.storage).from = () => storage
supabase.auth.signOut = async () => { window.demoToast('Demoda çıkış yok. Başka rolü yandaki listeden seçin.'); return { error: null } }

const ROLES = [
  ['santiye_sefi', 'Şantiye şefi'],
  ['proje_yoneticisi', 'Proje müdürü'],
  ['satin_alma_muhendisi', 'Satın alma mühendisi'],
  ['tasarim_muhendisi', 'Tasarım mühendisi'],
  ['admin', 'Yönetici'],
]
const labelOf = role => ROLES.find(r => r[0] === role)[1]

function Demo() {
  useSyncExternalStore(subscribe, () => S.version)
  const [view, setView] = useState({ role: null, path: '', n: 0 })
  const [tab, setTab] = useState(SENARYOLAR[0].key)
  const [seen, setSeen] = useState({})
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState('')

  async function show(role, path) {
    await supabase.auth.setSession(tokenFor(role))
    setView(v => ({ role, path, n: v.n + 1 }))
    setOpen(false)
  }
  useEffect(() => { show('santiye_sefi', '/dashboard/genel') }, [])
  useEffect(() => {
    let timer
    const on = e => { setToast(e.detail); clearTimeout(timer); timer = setTimeout(() => setToast(''), 8000) }
    window.addEventListener('demo-toast', on)
    return () => { window.removeEventListener('demo-toast', on); clearTimeout(timer) }
  }, [])

  const flow = SENARYOLAR.find(s => s.key === tab)
  const isDone = i => (flow.steps[i].look ? !!seen[`${tab}-${i}`] : flow.steps[i].done())
  // Sıradaki adım: kendisinden öncekiler bitmiş ilk adım.
  const now = flow.steps.findIndex((_, i) => !isDone(i))
  const step = flow.steps[now]

  const current = useRef(null)
  useEffect(() => { current.current?.scrollIntoView({ block: 'nearest' }) }, [now, tab, open])

  function go(i) {
    const s = flow.steps[i]
    if (s.look) setSeen(v => ({ ...v, [`${tab}-${i}`]: true }))
    show(s.role, s.go())
  }
  function auto(i) {
    const s = flow.steps[i]
    try { s.auto() } catch (e) { window.demoToast(e.message); return }
    show(s.role, s.go())
  }
  function restart() { reset(); setSeen({}); setTab(SENARYOLAR[0].key); show('santiye_sefi', '/dashboard/genel') }

  return (
    <>
      <div className="dm-stage">
        <div id="root">
          {view.role && (
            <MemoryRouter key={view.n} initialEntries={[view.path]}>
              <AuthProvider><AppRouter /></AuthProvider>
            </MemoryRouter>
          )}
        </div>
      </div>

      <aside className={`dm-panel${open ? ' open' : ''}`} aria-label="Demo adımları">
        <button type="button" className="dm-handle" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          <span><b>{view.role ? labelOf(view.role) : 'Demo'}</b><small>{step ? `Sıradaki: ${step.title}` : 'Bu akış tamamlandı'}</small></span>
          <span className="dm-more">{open ? 'Kapat' : 'Adımlar'}</span>
        </button>
        <div className="dm-scroll">
          <header className="dm-head">
            <h1>Fons Solar demosu</h1>
            <p>Gerçek ekranlar, örnek veri. Yazdıklarınız yalnızca bu sayfada kalır: başkasına gitmez, sayfa yenilenince silinir.</p>
          </header>

          <h2>Kim olarak bakıyorsunuz?</h2>
          <div className="dm-roles">
            {ROLES.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={view.role === key} onClick={() => show(key, '/dashboard/genel')}>
                <b>{label}</b>{view.role === key && <small>{PEOPLE[key].name}</small>}
              </button>
            ))}
          </div>

          <h2>Adım adım deneyin</h2>
          <div className="dm-tabs">
            {SENARYOLAR.map(s => <button key={s.key} type="button" aria-pressed={tab === s.key} onClick={() => setTab(s.key)}>{s.label}</button>)}
          </div>
          <p className="dm-intro">{flow.intro}</p>
          <ol className="dm-steps">
            {flow.steps.map((s, i) => (
              <li key={s.title} ref={i === now ? current : null} className={isDone(i) ? 'done' : i === now ? 'now' : ''} aria-current={i === now ? 'step' : undefined}>
                <span className="dm-no">{isDone(i) ? '✓' : i + 1}</span>
                <div>
                  <b>{s.title}</b>
                  {i === now && <small>{labelOf(s.role)} olarak</small>}
                  {i === now ? (
                    <>
                      <p>{s.how}</p>
                      <div className="dm-act">
                        <button type="button" className="main" onClick={() => go(i)}>Ekranı aç</button>
                        {!s.look && <button type="button" onClick={() => auto(i)}>Benim yerime yap</button>}
                      </div>
                    </>
                  ) : isDone(i) ? <button type="button" className="dm-link" onClick={() => go(i)}>Ekranı tekrar aç</button> : <small>{labelOf(s.role)}</small>}
                </div>
              </li>
            ))}
          </ol>
          {now === -1 && <p className="dm-end">Bu akış tamamlandı. Yukarıdan başka bir akış seçebilirsiniz.</p>}
          <button type="button" className="dm-link" onClick={restart}>Demoyu baştan başlat</button>
        </div>
      </aside>
      {toast && <div className="dm-toast" role="status">{toast}</div>}
    </>
  )
}

createRoot(document.getElementById('demo')).render(<Demo />)
