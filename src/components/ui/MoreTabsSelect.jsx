// Az kullanılan sekmeleri sekme şeridinin sonunda tek bir "Diğer" seçicisinde toplar.
// Seçili sekme bu listedeyse seçici vurgulanır ve o sekmenin adını gösterir.
export default function MoreTabsSelect({ tabs = [], active, onSelect, label = 'Diğer' }) {
  if (!tabs.length) return null
  const isActive = tabs.some(t => t.key === active)
  return (
    <select
      aria-label={label}
      className={`more-tabs-select${isActive ? ' is-active' : ''}`}
      value={isActive ? active : ''}
      onChange={e => { if (e.target.value) onSelect(e.target.value) }}
    >
      <option value="">{label} ▾</option>
      {tabs.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
    </select>
  )
}
