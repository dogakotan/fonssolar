import { useState } from 'react'

// Tarayıcının kendi dosya düğmesi tarayıcı dilinde ("Choose Files") ve farklı biçimde çıkar; bunun yerine ortak görünüm.
export default function DosyaSec({ label, multiple = false, accept, onFiles }) {
  const [names, setNames] = useState([])
  function pick(event) {
    const files = Array.from(event.target.files || [])
    setNames(files.map(f => f.name))
    onFiles(files)
  }
  return (
    <label className="sd-field">{label}
      <span className="sd-input sd-file">
        <input type="file" multiple={multiple} accept={accept} onChange={pick} />
        <b>Dosya seç</b>
        <span>{names.length === 0 ? 'Seçilmedi' : names.length === 1 ? names[0] : `${names.length} dosya seçildi`}</span>
      </span>
    </label>
  )
}
