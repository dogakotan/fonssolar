import { useState, useEffect } from 'react'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../context/AuthContext'
import { getProjects } from '../../../api'
import { getAuthRedirectUrl } from '../../../lib/authRedirect'

const SIRKET_GENELI = ['admin', 'proje_yoneticisi', 'satin_alma_muhendisi', 'tasarim_muhendisi', 'muhasebe']

const PROJE_BAZLI = [
  'santiye_sefi',
]

// Dropdown'da gösterilecek benzersiz proje bazlı roller
const PROJE_BAZLI_SECENEK = [
  'santiye_sefi',
]

const ROL_ETIKET = {
  admin:                       'Yönetici',
  muhasebe:                    'Muhasebe',
  proje_yoneticisi:            'Proje Müdürü',
  satin_alma_muhendisi:        'Satın Alma Mühendisi',
  tasarim_muhendisi:           'Tasarım Mühendisi',
  santiye_sefi:                'Şantiye Şefi',
  muhendis:                    'Mühendis',
  koordinator:                 'Koordinatör',
  mekanik_sef:                 'Mekanik Şef',
  elektrik_sefi:               'Elektrik Şefi',
  enh_sorumlusu:               'ENH Sorumlusu',
  evrak_takip:                 'Evrak Takip Uzmanı',
  evrak_takip_uzmani:          'Evrak Takip Uzmanı',
  is_makinesi_operatoru:       'İş Makinesi Operatörü',
  is_makinesi_operator_sefi:   'İş Makinesi Op. Şefi',
  isg_sorumlusu:               'İSG Sorumlusu',
  kalite_kontrol_sefi:         'Kalite Kontrol Şefi',
  lojistik_tedarik_sorumlusu:  'Lojistik & Tedarik',
  maliyet_kontrolcu:           'Maliyet Kontrolcü',
  operasyon_sorumlusu:         'Operasyon Sorumlusu',
  proje_koordinatoru:          'Proje Koordinatörü',
  proje_tasarim_sorumlusu:     'Proje Tasarım Sor.',
}

const ROL_RENK = {
  admin:                       { bg: '#FEE2E2', color: '#991B1B' },
  muhasebe:                    { bg: '#FEF3C7', color: '#92400E' },
  proje_yoneticisi:            { bg: '#FCE7F3', color: '#9D174D' },
  satin_alma_muhendisi:        { bg: '#E0F2FE', color: '#075985' },
  tasarim_muhendisi:           { bg: '#EDE9FE', color: '#5B21B6' },
  santiye_sefi:                { bg: '#D1FAE5', color: '#065F46' },
  muhendis:                    { bg: '#EFF6FF', color: '#185FA5' },
  koordinator:                 { bg: '#F5F3FF', color: '#5B21B6' },
  mekanik_sef:                 { bg: '#FFF7ED', color: '#C2410C' },
  elektrik_sefi:               { bg: '#FEF9C3', color: '#854D0E' },
  enh_sorumlusu:               { bg: '#ECFDF5', color: '#047857' },
  evrak_takip:                 { bg: '#F0FDF4', color: '#166534' },
  evrak_takip_uzmani:          { bg: '#F0FDF4', color: '#166534' },
  is_makinesi_operatoru:       { bg: '#FFF7ED', color: '#9A3412' },
  is_makinesi_operator_sefi:   { bg: '#FFF7ED', color: '#9A3412' },
  isg_sorumlusu:               { bg: '#FEF2F2', color: '#B91C1C' },
  kalite_kontrol_sefi:         { bg: '#EEF2FF', color: '#3730A3' },
  lojistik_tedarik_sorumlusu:  { bg: '#F0F9FF', color: '#075985' },
  maliyet_kontrolcu:           { bg: '#FAFAF9', color: '#44403C' },
  operasyon_sorumlusu:         { bg: '#F8FAFC', color: '#1C1917' },
  proje_koordinatoru:          { bg: '#FDF2F8', color: '#9D174D' },
  proje_tasarim_sorumlusu:     { bg: '#F5F3FF', color: '#6D28D9' },
}

function getRenk(role_key)    { return ROL_RENK[role_key] || { bg: '#F3F4F6', color: '#374151' } }
function getRolEtiket(role_key) { return ROL_ETIKET[role_key] || (role_key || '—').replace(/_/g, ' ') }

async function callEdgeFn(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    let msg = error.message || 'Sunucu hatası'
    if (error.context) {
      try {
        const errBody = await error.context.json()
        console.error('Edge function hata detayı:', name, errBody)
        if (errBody?.error) msg = errBody.error
        else if (errBody?.message) msg = errBody.message
      } catch {}
    }
    console.error('Edge function hatası:', name, error.status, msg)
    throw new Error(msg)
  }
  if (data?.error) throw new Error(data.error)
  return data
}

async function callManageFn(action, userId, payload = {}) {
  return callEdgeFn('manage-user', { action, userId, ...payload })
}

const INP = {
  width: '100%', border: '1px solid #E5E7EB', borderRadius: 8, padding: '9px 12px',
  fontSize: 14, color: '#111827', fontFamily: 'inherit', boxSizing: 'border-box', outline: 'none',
}
const LBL = { fontSize: 12, fontWeight: 500, color: '#6B7280', display: 'block', marginBottom: 4 }

function PasswordEye({ hidden }) {
  return hidden ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>
    </svg>
  )
}

function KullaniciModal({ user: editUser, projects, onClose, onSaved, onCreated, isAdmin }) {
  const isNew   = !editUser
  const isPBazli = (rk) => PROJE_BAZLI.includes(rk)
  // proje_yoneticisi yeni kullanıcı oluşturabilir ama 'admin' rolünde biri
  // oluşturamaz (yetki yükseltme koruması — create-user edge function'ı da
  // aynı kontrolü sunucu tarafında yapıyor, bu yalnızca UI seviyesi).
  const companyRoles = isAdmin ? SIRKET_GENELI : SIRKET_GENELI.filter(r => r !== 'admin')
  const initialScope = isPBazli(editUser?.role_key) ? 'project' : 'company'

  const [form, setForm] = useState({
    full_name:  editUser?.full_name  || '',
    email:      editUser?.email      || '',
    job_title:  editUser?.job_title  || '',
    role_key:   editUser?.role_key   || companyRoles[0],
    project_id: editUser?.project_id || '',
  })
  const [scope, setScope] = useState(initialScope)
  const [saving, setSaving] = useState(false)
  const [err,    setErr]    = useState('')

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  const handleRolChange = (v) => {
    set('role_key', v)
    if (!isPBazli(v)) set('project_id', '')
  }

  const handleScopeChange = (nextScope) => {
    setScope(nextScope)
    setForm(current => ({
      ...current,
      role_key: nextScope === 'company' ? companyRoles[0] : PROJE_BAZLI_SECENEK[0],
      project_id: '',
    }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!form.full_name.trim() || !form.email.trim()) return
    if (scope === 'project' && !form.project_id) { setErr('Proje bazlı kullanıcı için proje seçimi zorunludur.'); return }
    setSaving(true)
    setErr('')
    try {
      const projId = isPBazli(form.role_key) ? (form.project_id || null) : null

      if (isNew) {
        const payload = {
          email:      form.email.trim(),
          full_name:  form.full_name.trim(),
          role_key:   form.role_key,
          project_id: projId,
        }
        const created = await callEdgeFn('create-user', payload)
        if (isAdmin && form.job_title.trim()) {
          const { error: titleError } = await supabase.from('profiles').update({ job_title: form.job_title.trim() }).eq('id', created.user.id)
          if (titleError) console.error('Unvan kaydedilemedi:', titleError.message)
        }
        onCreated({ ...created.user, setup_token: created.setup_token })
      } else {
        // Bu ekranda e-posta/şifre değiştirilmediği için Edge Function'a gerek yok.
        // Proje ve rol doğrudan profiles tablosundaki kullanıcı profiline kaydedilir.
        const { error: profileError } = await supabase.from('profiles').update({
          full_name:  form.full_name.trim(),
          role_key:   form.role_key,
          project_id: projId,
          job_title:  form.job_title.trim() || null,
        }).eq('id', editUser.id)
        if (profileError) throw new Error(profileError.message)
      }
      onSaved()
      onClose()
    } catch (err) {
      setErr(err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 480, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #E5E7EB', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: '#111827' }}>
            {isNew ? 'Yeni Kullanıcı Ekle' : 'Kullanıcıyı Düzenle'}
          </h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 22, color: '#9CA3AF', cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label style={LBL}>Ad Soyad *</label>
            <input style={INP} value={form.full_name} onChange={e => set('full_name', e.target.value)} placeholder="Örn: Ahmet Yılmaz" required />
          </div>

          <div>
            <label style={LBL}>E-posta *</label>
            <input
              type="email"
              style={{ ...INP, background: isNew ? '#fff' : '#F9FAFB', color: isNew ? '#111827' : '#6B7280' }}
              value={form.email}
              onChange={e => set('email', e.target.value)}
              placeholder="kullanici@fonssolar.com"
              disabled={!isNew}
              required
            />
          </div>

          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend style={LBL}>Kullanıcı kapsamı</legend>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {[
                { value: 'company', title: 'Şirket geneli', description: 'Rolüne atanmış sayfalarda şirket kapsamıyla çalışır.' },
                { value: 'project', title: 'Proje bazlı', description: 'Yalnızca seçilen projede çalışır.' },
              ].map(option => (
                <label key={option.value} style={{ border: `1px solid ${scope === option.value ? '#185FA5' : '#E5E7EB'}`, borderRadius: 10, padding: 12, cursor: 'pointer', background: scope === option.value ? '#EFF6FF' : '#fff' }}>
                  <input type="radio" name="user-scope" value={option.value} checked={scope === option.value} onChange={() => handleScopeChange(option.value)} style={{ marginRight: 7 }} />
                  <strong style={{ fontSize: 13, color: '#111827' }}>{option.title}</strong>
                  <span style={{ display: 'block', marginTop: 5, fontSize: 11, lineHeight: 1.4, color: '#6B7280' }}>{option.description}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div>
            <label style={LBL}>Rol</label>
            <select style={INP} value={form.role_key} onChange={e => handleRolChange(e.target.value)}>
              {(scope === 'company' ? companyRoles : PROJE_BAZLI_SECENEK).map(r => <option key={r} value={r}>{ROL_ETIKET[r] || r}</option>)}
            </select>
          </div>

          {isAdmin && (
            <label style={{ ...LBL, marginBottom: 0 }}>Unvan (isteğe bağlı)
              <input style={{ ...INP, marginTop: 4 }} maxLength={60} value={form.job_title} onChange={e => set('job_title', e.target.value)} placeholder={ROL_ETIKET[form.role_key]} />
              <span style={{ display: 'block', marginTop: 3, fontSize: 12, fontWeight: 400 }}>Adının altında görünür, yetkisini değiştirmez.</span>
            </label>
          )}

          {isPBazli(form.role_key) && (
            <div>
              <label style={LBL}>Proje</label>
              <select style={INP} value={form.project_id} onChange={e => set('project_id', e.target.value)}>
                <option value="">— Proje seçin —</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 3 }}>
                Kullanıcı yalnızca seçilen projenin verilerini görür.
              </p>
            </div>
          )}

          {isNew && (
            <p style={{ fontSize: 13, color: '#6B7280', margin: 0, lineHeight: 1.5 }}>
              Şifre yazmanız gerekmez. Hesap açılınca çıkan bağlantıyı kişiye gönderin, şifresini kendisi belirler.
            </p>
          )}

          {err && <p style={{ color: '#EF4444', fontSize: 13, margin: 0 }}>{err}</p>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
            <button type="button" onClick={onClose}
              style={{ background: 'none', border: '1px solid #E5E7EB', borderRadius: 8, padding: '9px 20px', fontSize: 14, color: '#374151', cursor: 'pointer', fontFamily: 'inherit' }}>
              İptal
            </button>
            <button type="submit" disabled={saving}
              style={{ background: '#185FA5', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 22px', fontSize: 14, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', opacity: saving ? 0.7 : 1 }}>
              {saving ? 'Oluşturuluyor…' : isNew ? 'Kullanıcıyı Oluştur' : 'Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// Tek kullanımlık şifre belirleme bağlantısı: yeni hesapta hazır gelir, var olan kullanıcıda düğmeyle üretilir.
function SifreBaglantisiModal({ user: target, onClose }) {
  const [token, setToken] = useState(target.setup_token || '')
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [err, setErr] = useState('')
  const link = token ? `${getAuthRedirectUrl('/hesap-olustur')}#token_hash=${token}` : ''
  const message = `Merhaba ${target.full_name || ''}, Fons Solar hesabınız hazır.\nŞifrenizi buradan belirleyin: ${link}\nSonra ${target.email} adresinizle giriş yapın: ${getAuthRedirectUrl('/login')}`

  async function create() {
    setLoading(true); setErr(''); setCopied(false)
    try {
      const data = await callManageFn('password-link', target.id)
      setToken(data.setup_token)
    } catch (e) { setErr(e.message || 'Bağlantı üretilemedi.') }
    setLoading(false)
  }
  async function copy() {
    try { await navigator.clipboard.writeText(message); setCopied(true); setErr('') }
    catch { setErr('Kopyalanamadı. Metni seçip elle kopyalayın.') }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label="Giriş bağlantısı" style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 460, padding: 24 }}>
        <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 600, color: '#111827' }}>{target.setup_token ? 'Hesap açıldı' : 'Giriş bağlantısı'}</h3>
        <p style={{ color: '#4B5563', fontSize: 14, lineHeight: 1.6, margin: '0 0 14px' }}>
          <strong>{target.full_name || target.email}</strong> bu bağlantıyla şifresini kendisi belirler. Bağlantı tek kullanımlıktır ve 1 saat geçerlidir. Yalnızca bu kişiye gönderin. Yeni bağlantı üretince eskisi geçersiz olur.
        </p>
        {link && <textarea className="sd-input" aria-label="Gönderilecek mesaj" readOnly rows={6} value={message} onFocus={e => e.target.select()} style={{ width: '100%', boxSizing: 'border-box', resize: 'none', marginBottom: 12 }} />}
        {err && <div role="alert" className="sd-error">{err}</div>}
        <div className="sd-actions" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="sd-btn" onClick={onClose}>Kapat</button>
          {link
            ? <button type="button" className="sd-btn primary" onClick={copy}>{copied ? 'Kopyalandı' : 'Mesajı kopyala'}</button>
            : <button type="button" className="sd-btn primary" disabled={loading} onClick={create}>{loading ? 'Hazırlanıyor…' : 'Bağlantı oluştur'}</button>}
        </div>
      </div>
    </div>
  )
}

function SifreSifirlaModal({ user: targetUser, onClose }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const [saved, setSaved] = useState(false)
  const [loading, setLoading] = useState(false)
  const [err,     setErr]     = useState('')

  async function handleReset() {
    setLoading(true)
    setErr('')
    try {
      if (password.length < 8) throw new Error('Şifre en az 8 karakter olmalıdır.')
      if (password !== confirmation) throw new Error('Şifreler eşleşmiyor.')
      await callManageFn('set-password', targetUser.id, { password, targetEmail: targetUser.email })
      setSaved(true)
    } catch (err) {
      setErr(err.message || 'Bir hata oluştu.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 400, padding: 32 }}>
        {saved ? (
          <div style={{ textAlign: 'center' }}>
            <p style={{ color: '#065F46', fontWeight: 600, marginBottom: 6, fontSize: 16 }}>Şifre Güncellendi</p>
            <p style={{ color: '#6B7280', fontSize: 13, lineHeight: 1.6, marginBottom: 20 }}>
              Kullanıcı yeni geçici şifresiyle giriş yapabilir.
            </p>
            <button onClick={onClose}
              style={{ background: '#185FA5', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 22px', fontSize: 14, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit' }}>
              Tamam
            </button>
          </div>
        ) : (
          <>
            <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 600, color: '#111827' }}>Yeni Geçici Şifre</h3>
            <p style={{ color: '#6B7280', fontSize: 14, lineHeight: 1.6, marginBottom: 20 }}>
              <strong>{targetUser.full_name || targetUser.email}</strong> kullanıcısı için e-posta göndermeden yeni şifre belirleyin.
            </p>
            <p style={{ margin: '0 0 12px', padding: 10, borderRadius: 8, background: '#FEF3C7', color: '#92400E', fontSize: 12 }}>
              Şifresi değiştirilecek hesap: <strong>{targetUser.email}</strong>
            </p>
            <div style={{ position: 'relative', marginBottom: 10 }}>
              <input type={showPassword ? 'text' : 'password'} style={{ ...INP, paddingRight: 44 }} value={password} onChange={e => setPassword(e.target.value)} placeholder="Yeni şifre (en az 8 karakter)" minLength={8} autoComplete="new-password" />
              <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', border: 0, background: 'transparent', cursor: 'pointer', color: '#64748B' }}><PasswordEye hidden={!showPassword} /></button>
            </div>
            <div style={{ position: 'relative', marginBottom: 12 }}>
              <input type={showConfirmation ? 'text' : 'password'} style={{ ...INP, paddingRight: 44 }} value={confirmation} onChange={e => setConfirmation(e.target.value)} placeholder="Yeni şifre tekrar" minLength={8} autoComplete="new-password" />
              <button type="button" onClick={() => setShowConfirmation(value => !value)} aria-label={showConfirmation ? 'Şifreyi gizle' : 'Şifreyi göster'} style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', border: 0, background: 'transparent', cursor: 'pointer', color: '#64748B' }}><PasswordEye hidden={!showConfirmation} /></button>
            </div>
            {err && <p style={{ color: '#EF4444', fontSize: 13, marginBottom: 12 }}>{err}</p>}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={onClose}
                style={{ background: 'none', border: '1px solid #E5E7EB', borderRadius: 8, padding: '9px 20px', fontSize: 14, color: '#374151', cursor: 'pointer', fontFamily: 'inherit' }}>
                İptal
              </button>
              <button onClick={handleReset} disabled={loading}
                style={{ background: '#185FA5', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 22px', fontSize: 14, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', opacity: loading ? 0.7 : 1 }}>
                {loading ? 'Kaydediliyor…' : 'Şifreyi Güncelle'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function SilModal({ user: targetUser, onClose, onDeleted }) {
  const [loading, setLoading] = useState(false)
  const [err,     setErr]     = useState('')

  async function handleDelete() {
    setLoading(true)
    setErr('')
    try {
      await callManageFn('delete', targetUser.id)
      onDeleted()
      onClose()
    } catch (err) {
      setErr(err.message || 'Silme işlemi başarısız.')
      setLoading(false)
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 400, padding: 32 }}>
        <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 600, color: '#111827' }}>Kullanıcıyı Sil</h3>
        <p style={{ color: '#6B7280', fontSize: 14, lineHeight: 1.6, marginBottom: 6 }}>
          <strong>{targetUser.full_name || targetUser.email}</strong> kullanıcısı kalıcı olarak silinecek.
        </p>
        <p style={{ color: '#EF4444', fontSize: 13, marginBottom: 20 }}>Bu işlem geri alınamaz.</p>
        {err && <p style={{ color: '#EF4444', fontSize: 13, marginBottom: 12 }}>{err}</p>}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button onClick={onClose}
            style={{ background: 'none', border: '1px solid #E5E7EB', borderRadius: 8, padding: '9px 20px', fontSize: 14, color: '#374151', cursor: 'pointer', fontFamily: 'inherit' }}>
            İptal
          </button>
          <button onClick={handleDelete} disabled={loading}
            style={{ background: '#EF4444', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 22px', fontSize: 14, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', opacity: loading ? 0.7 : 1 }}>
            {loading ? 'Siliniyor…' : 'Evet, Sil'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function TabKullanicilar() {
  const { user: me, isAdmin, role } = useAuth()
  // proje_yoneticisi yalnızca yeni kullanıcı OLUŞTURABİLİR (create-user edge
  // function'ı da bunu izin veriyor, admin rolü atamasını hâlâ admin'e
  // kilitliyor) — Düzenle/Şifre/Sil hâlâ isAdmin-only (blast radius yüksek).
  const canCreate = isAdmin || role === 'proje_yoneticisi'
  const [users,       setUsers]       = useState([])
  const [projects,    setProjects]    = useState([])
  const [loading,     setLoading]     = useState(true)
  const [search,      setSearch]      = useState('')
  const [rolFilter,   setRolFilter]   = useState('hepsi')
  const [projeFilter, setProjeFilter] = useState('hepsi')
  const [modal,       setModal]       = useState(null)
  const [editUser,    setEditUser]    = useState(null)
  const [resetUser,   setResetUser]   = useState(null)
  const [silUser,     setSilUser]     = useState(null)
  const [linkUser,    setLinkUser]    = useState(null)

  async function fetchData() {
    setLoading(true)
    // getProjects() cross_project rollerde (proje_yoneticisi gibi) projects
    // tablosunun eksik RLS kapsamını get_my_projects() ile tamamlıyor — raw
    // .from('projects') burada admin dışı roller için eksik liste dönerdi.
    const [{ data: u }, { data: p }] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, role_key, project_id, job_title, created_at').order('full_name'),
      getProjects({ includeTest: true }),
    ])
    setUsers(u || [])
    setProjects((p || []).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))))
    setLoading(false)
  }

  useEffect(() => { fetchData() }, [])

  const projMap = Object.fromEntries(projects.map(p => [p.id, p.name]))

  const filtered = users.filter(u => {
    const matchRol    = rolFilter   === 'hepsi' || u.role_key   === rolFilter
    const matchProje  = projeFilter === 'hepsi' || u.project_id === projeFilter
    const term        = search.toLowerCase()
    const matchSearch = !term ||
      (u.full_name || '').toLowerCase().includes(term) ||
      (u.email     || '').toLowerCase().includes(term)
    return matchRol && matchProje && matchSearch
  })

  const KPI = [
    { label: 'Toplam Kullanıcı', value: users.length },
    { label: 'Yönetici',         value: users.filter(u => u.role_key === 'admin').length },
    { label: 'Şirket Geneli',    value: users.filter(u => SIRKET_GENELI.includes(u.role_key)).length },
    { label: 'Proje Bazlı',      value: users.filter(u => PROJE_BAZLI.includes(u.role_key)).length },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* KPI Kartları */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14 }}>
        {KPI.map(k => (
          <div key={k.label} style={{ background: '#fff', border: '1px solid #E5E7EB', borderRadius: 12, padding: '14px 20px' }}>
            <p style={{ fontSize: 13, color: '#64748B', margin: '0 0 4px' }}>{k.label}</p>
            <p style={{ fontSize: 22, fontWeight: 600, color: '#0F172A', margin: 0 }}>{k.value}</p>
          </div>
        ))}
      </div>

      {/* Liste Kartı */}
      <div style={{ background: '#fff', border: '1px solid #E5E7EB', borderRadius: 12, overflow: 'hidden' }}>

        {/* Toolbar */}
        <div className="sd-bar" style={{ margin: 0, padding: '14px 20px', borderBottom: '1px solid #E5E7EB' }}>
          <input
            type="search"
            placeholder="Ad veya e-posta ara…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="sd-input"
            style={{ flex: '1 1 200px', width: 'auto' }}
          />
          <select
            value={rolFilter}
            onChange={e => setRolFilter(e.target.value)}
            className="sd-input auto"
          >
            <option value="hepsi">Tüm Roller</option>
            <optgroup label="Şirket Geneli">
              {SIRKET_GENELI.map(r => <option key={r} value={r}>{ROL_ETIKET[r] || r}</option>)}
            </optgroup>
            <optgroup label="Proje Bazlı">
              {PROJE_BAZLI_SECENEK.map(r => <option key={r} value={r}>{ROL_ETIKET[r] || r}</option>)}
            </optgroup>
          </select>
          <select
            value={projeFilter}
            onChange={e => setProjeFilter(e.target.value)}
            className="sd-input auto"
          >
            <option value="hepsi">Tüm Projeler</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {canCreate && (
            <button
              onClick={() => { setEditUser(null); setModal('kullanici') }}
              className="sd-btn primary"
            >
              + Kullanıcı Ekle
            </button>
          )}
        </div>

        {/* Liste */}
        {loading ? (
          <div style={{ padding: 60, textAlign: 'center', color: '#6B7280', fontSize: 14 }}>Yükleniyor…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 60, textAlign: 'center', color: '#9CA3AF', fontSize: 14 }}>Kullanıcı bulunamadı.</div>
        ) : filtered.map(u => {
          const renk   = getRenk(u.role_key)
          const isMe   = u.id === me?.id
          const projAdi = u.project_id ? projMap[u.project_id] : null

          return (
            <div key={u.id} className="kul-satir">
              {/* Avatar + İsim + Mail */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <div style={{
                  width: 36, height: 36, borderRadius: '50%',
                  background: renk.bg, color: renk.color,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 13, fontWeight: 700, flexShrink: 0,
                }}>
                  {(u.full_name || u.email || '?')[0].toUpperCase()}
                </div>
                <div style={{ minWidth: 0 }}>
                  <p style={{ margin: 0, fontSize: 14, fontWeight: 500, color: '#111827', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {u.full_name || '—'}
                    {isMe && <span style={{ marginLeft: 6, fontSize: 11, color: '#185FA5', fontWeight: 500 }}>Hesabınız</span>}
                  </p>
                  <p style={{ margin: 0, fontSize: 12, color: '#9CA3AF', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {u.email || '—'}
                  </p>
                </div>
              </div>

              {/* Rol + Proje Rozetleri */}
              <div className="kul-rol">
                <span style={{ color: '#64748B', fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap' }}>
                  {u.job_title || getRolEtiket(u.role_key)}
                </span>
                {u.job_title && u.job_title !== getRolEtiket(u.role_key) && (
                  <span style={{ color: '#94A3B8', fontSize: 12 }}>· Yetki: {getRolEtiket(u.role_key)}</span>
                )}
                {projAdi && (
                  <span style={{ color: '#94A3B8', fontSize: 12, whiteSpace: 'nowrap' }}>
                    · {projAdi}
                  </span>
                )}
                {PROJE_BAZLI.includes(u.role_key) && !projAdi && (
                  <span style={{ color: '#94A3B8', fontSize: 12, whiteSpace: 'nowrap' }}>
                    Proje Atanmadı
                  </span>
                )}
              </div>

              {/* İşlem Butonları — yalnızca admin; diğer roller (proje_yoneticisi dahil) salt-okunur görür */}
              {isAdmin && (
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  <button onClick={() => { setEditUser(u); setModal('kullanici') }} type="button" className="sd-btn small">
                    Düzenle
                  </button>
                  {!isMe && <button onClick={() => setLinkUser(u)} type="button" className="sd-btn small">Giriş bağlantısı</button>}
                  <button onClick={() => setResetUser(u)} type="button" className="sd-btn small">
                    Şifre
                  </button>
                  {!isMe && (
                    <button onClick={() => setSilUser(u)} type="button" className="sd-btn small danger">
                      Sil
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}

        <div style={{ padding: '10px 20px', borderTop: '1px solid #E5E7EB', fontSize: 12, color: '#9CA3AF' }}>
          {filtered.length} kullanıcı gösteriliyor{filtered.length !== users.length ? ` (toplam ${users.length})` : ''}
        </div>
      </div>

      {modal === 'kullanici' && (
        <KullaniciModal
          user={editUser}
          projects={projects}
          isAdmin={isAdmin}
          onClose={() => { setModal(null); setEditUser(null) }}
          onSaved={fetchData}
          onCreated={setLinkUser}
        />
      )}
      {resetUser && <SifreSifirlaModal user={resetUser} onClose={() => setResetUser(null)} />}
      {linkUser  && <SifreBaglantisiModal user={linkUser} onClose={() => setLinkUser(null)} />}
      {silUser   && <SilModal user={silUser} onClose={() => setSilUser(null)} onDeleted={fetchData} />}
    </div>
  )
}
