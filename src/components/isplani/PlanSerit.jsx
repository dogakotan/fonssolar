import { useState } from 'react'
import { ZOOM_LEVELS } from '../../lib/isPlan/msProject'

const ICON = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  add: 'M12 5v14M5 12h14', summary: 'M4 5h16M4 5v4M20 5v4M8 13h12M8 18h12', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  indent: 'M4 5h16M11 10h9M11 15h9M4 20h16M4 10l3 2.5L4 15', outdent: 'M4 5h16M11 10h9M11 15h9M4 20h16M7 10l-3 2.5L7 15',
  link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 6 6l1-1',
  unlink: 'M16 14.4l3-3a4 4 0 0 0-6-6l-1 1M8 9.6l-3 3a4 4 0 0 0 6 6l1-1M4 4l16 16',
  info: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3', progress: 'M4 12l5 5L20 6', go: 'M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4',
  move: 'M3 12h18M17 8l4 4-4 4M3 6v12', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
}
function Cmd({ icon, label, hint, row, ...rest }) {
  return (
    <button type="button" className={`msp-cmd${row ? ' is-row' : ''}`} title={hint || label} {...rest}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON[icon]} /></svg>
      <span>{label}</span>
    </button>
  )
}
function Group({ title, children }) {
  return <div className="msp-group"><div className="msp-group-body">{children}</div><small>{title}</small></div>
}

// MS Project'teki "Görev" ve "Görünüm" şeridinin sahada kullanılan kısmı.
export default function PlanSerit({ canEdit, canProgress, canMoveProject, state, on }) {
  const { zoom, showCritical, showLate, selection, canUndo, canRedo, busy, full, firstStart } = state
  const [moveOpen, setMoveOpen] = useState(false)
  const [moveDate, setMoveDate] = useState('')
  const tasks = selection.filter(r => r.kind === 'task')
  const none = !selection.length || busy
  return (
    <div className="msp-ribbon" role="toolbar" aria-label="İş planı komutları">
      {canEdit && (
        <>
          <Group title="Geri al">
            <div className="msp-stack"><Cmd row icon="undo" label="Geri al" hint="Geri al (Ctrl+Z)" disabled={!canUndo || busy} onClick={on.undo} />
            <Cmd row icon="redo" label="Yinele" hint="Yinele (Ctrl+Y)" disabled={!canRedo || busy} onClick={on.redo} /></div>
          </Group>
          <Group title="Ekle">
            <Cmd icon="add" label="Görev" hint="Seçili görevin üstüne yeni görev ekle (Insert)" disabled={busy} onClick={on.addTask} />
            <Cmd icon="summary" label="Özet görev" hint="Seçili görevleri yeni bir özet görevin altında toplar" disabled={!tasks.length || busy} onClick={on.addSummary} />
          </Group>
          <Group title="Zamanlama">
            <div className="msp-stack"><Cmd row icon="outdent" label="Azalt" aria-label="Girintiyi azalt" hint="Girintiyi azalt (Alt+Shift+Sol)" disabled={none} onClick={on.outdent} />
            <Cmd row icon="indent" label="Artır" aria-label="Girintiyi artır" hint="Girintiyi artır (Alt+Shift+Sağ)" disabled={none} onClick={on.indent} /></div>
            <div className="msp-stack"><Cmd row icon="link" label="Bağla" aria-label="Görevleri bağla" hint="Seçili görevleri sırayla bağla (Ctrl+F2)" disabled={tasks.length < 2 || busy} onClick={on.link} />
            <Cmd row icon="unlink" label="Bağı kaldır" hint="Seçili görevlerin bağlarını kaldır (Ctrl+Shift+F2)" disabled={!tasks.length || busy} onClick={on.unlink} /></div>
          </Group>
        </>
      )}
      <Group title="Özellikler">
        <Cmd icon="info" label="Görev bilgileri" hint="Görev bilgileri (Shift+F2 ya da çift tık)" disabled={tasks.length !== 1} onClick={on.info} />
        {canProgress && <Cmd icon="progress" label="İlerleme gir" disabled={tasks.length !== 1 || busy} onClick={on.progress} />}
        {canEdit && <Cmd icon="trash" label="Görevi sil" hint="Seçili görevleri sil (Delete)" disabled={!tasks.length || busy} onClick={on.remove} />}
      </Group>
      <Group title="Görünüm">
        <label className="msp-field">Zaman ölçeği
          <select value={zoom} aria-label="Zaman ölçeği" onChange={e => on.zoom(e.target.value)}>
            {Object.entries(ZOOM_LEVELS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <div className="msp-checks">
          <label><input type="checkbox" checked={showCritical} onChange={e => on.critical(e.target.checked)} /> Kritik yol</label>
          <label><input type="checkbox" checked={showLate} onChange={e => on.late(e.target.checked)} /> Geciken görevler</label>
        </div>
        <div className="msp-checks">
          <button type="button" className="msp-text" onClick={on.expandAll}>Tümünü aç</button>
          <button type="button" className="msp-text" onClick={on.collapseAll}>Yalnız özetler</button>
        </div>
        <div className="msp-stack"><Cmd row icon="go" label="Göreve kaydır" hint="Seçili görevin çubuğunu, seçim yoksa bugünü göster" onClick={on.scrollTo} />
        <Cmd row icon="full" label={full ? 'Küçült' : 'Tam ekran'} onClick={on.full} /></div>
      </Group>
      {canEdit && canMoveProject && (
        <Group title="Proje">
          <div className="msp-pop-wrap">
            <Cmd icon="move" label="Projeyi taşı" hint="Bütün planı yeni başlangıç tarihine kaydırır" disabled={!firstStart || busy} onClick={() => { setMoveDate(firstStart); setMoveOpen(v => !v) }} />
            {moveOpen && (
              <form className="msp-pop" onSubmit={e => { e.preventDefault(); if (moveDate && moveDate !== firstStart) on.moveProject(moveDate); setMoveOpen(false) }}>
                <label>Yeni başlangıç tarihi<input type="date" value={moveDate} onChange={e => setMoveDate(e.target.value)} /></label>
                <p>Bütün görevler aynı gün sayısı kadar kayar, süreler ve bağlar değişmez.</p>
                <div><button type="submit" className="sd-btn small primary" disabled={!moveDate || moveDate === firstStart}>Planı taşı</button>
                  <button type="button" className="sd-btn small" onClick={() => setMoveOpen(false)}>Vazgeç</button></div>
              </form>
            )}
          </div>
        </Group>
      )}
    </div>
  )
}
