// ═══ عارض المرفقات داخل الصفحة (2026-12-04) ═══
// «ما بدي كل ملف ينط يفتحلي إياه بتاب تاني» (المستخدم): الورقة تكبر فوق الصفحة نفسها،
// الأسهم تنقّل بين أوراق الطلب، Esc يسكّر. الصور: تكبير بالكبسة ولفّ؛ PDF: عارض المتصفح بإطار.
// الملفات تُجلب بالتوكن (المرفقات خلف المصادقة) وتُحفظ blob بالذاكرة طول الجلسة.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getToken } from '../api.js'

// ذاكرة مشتركة بين الصور المصغّرة والعارض: كل مرفق يُجلب مرّة
const cache = new Map()
// a: مرفق طلب (id) أو أيّ ملف إله file_url (وثائق العيلة — family-documents)
export function attachmentBlob(a) {
  const id = a && typeof a === 'object' ? (a.file_url || `/api/attachments/${a.id}/file`) : `/api/attachments/${a}/file`
  if (!cache.has(id)) {
    cache.set(id, fetch(id, { headers: { Authorization: `Bearer ${getToken()}` } })
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'تعذّر فتح المرفق')
        const blob = await res.blob()
        return { url: URL.createObjectURL(blob), type: blob.type || '' }
      })
      .catch((e) => { cache.delete(id); throw e }))
  }
  return cache.get(id)
}
export const kindOf = (a) => {
  const t = `${a.mime_type || ''} ${a.original_name || ''}`.toLowerCase()
  if (/image\/|\.(jpe?g|png|webp|gif|heic|bmp)\b/.test(t)) return 'image'
  if (/pdf/.test(t)) return 'pdf'
  return 'other'
}

const ZOOMS = [1, 2, 3]

function ImageStage({ src, rot, zoom, onToggleZoom }) {
  const stage = useRef(null)
  const [box, setBox] = useState(null)   // { w, h } مساحة العرض
  const [nat, setNat] = useState(null)   // { w, h } أبعاد الصورة
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // الحجم يُحسب هنا لا بـ CSS: بعد اللفّ 90° يتبادل العرض والارتفاع
  let size = null
  if (box && nat) {
    const side = rot % 180 !== 0
    const rw = side ? nat.h : nat.w, rh = side ? nat.w : nat.h
    const k = Math.min((box.w - 32) / rw, (box.h - 32) / rh, 1) * zoom
    size = { iw: nat.w * k, ih: nat.h * k, bw: rw * k, bh: rh * k }
  }
  return (
    <div ref={stage} className={`av-stage${zoom > 1 ? ' zoomed' : ''}`}>
      <div className="av-imgbox" style={size ? { width: size.bw, height: size.bh } : undefined}>
        <img src={src} alt="" draggable={false} onClick={onToggleZoom}
          onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={size ? { width: size.iw, height: size.ih, transform: `rotate(${rot}deg)` } : { visibility: 'hidden' }} />
      </div>
    </div>
  )
}

// onDelete (اختياري): زر «مسح» للموظفة ما دام الطلب ينعدّل — يفتح نافذة السبب فوق العارض
export default function AttachmentViewer({ items, index: start = 0, onClose, onDelete }) {
  const [i, setI] = useState(start)
  const [file, setFile] = useState(null)   // { url, type } | { error }
  const [rot, setRot] = useState(0)
  const [zoom, setZoom] = useState(1)
  const paused = useRef(false)   // نافذة السبب مفتوحة فوق العارض ⇒ أزرار الكيبورد إلها
  const a = items[i]
  const kind = a ? kindOf(a) : 'other'

  useEffect(() => {
    let alive = true
    setFile(null); setRot(0); setZoom(1)
    attachmentBlob(a).then((f) => alive && setFile(f)).catch((e) => alive && setFile({ error: e.message }))
    // الورقة التالية جاهزة قبل ما تنطلب
    if (items[i + 1]) attachmentBlob(items[i + 1]).catch(() => {})
    return () => { alive = false }
  }, [a?.file_url || a?.id]) // eslint-disable-line

  const go = useCallback((d) => setI((x) => Math.min(items.length - 1, Math.max(0, x + d))), [items.length])
  useEffect(() => {
    const onKey = (e) => {
      if (paused.current) return
      if (e.key === 'Escape') onClose()
      // الصفحة من اليمين لليسار: التالية على اليسار
      else if (e.key === 'ArrowLeft') go(1)
      else if (e.key === 'ArrowRight') go(-1)
      else if (kind === 'image' && (e.key === '+' || e.key === '=')) setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])
      else if (kind === 'image' && e.key === '-') setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [go, onClose, kind])

  if (!a) return null
  return (
    <div className="av-backdrop" role="dialog" aria-modal="true" aria-label={a.original_name}
         onMouseDown={(e) => { if (e.target === e.currentTarget || e.target.classList.contains('av-stage') || e.target.classList.contains('av-body')) onClose() }}>
      <div className="av-top">
        <div className="av-title">
          <b>{a.title || a.original_name}</b>
          {items.length > 1 && <span>ورقة {i + 1} من {items.length}</span>}
        </div>
        <div className="av-tools">
          {kind === 'image' && (
            <>
              <button type="button" onClick={() => setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])} disabled={zoom === 1} title="صغّر" aria-label="صغّر">−</button>
              <button type="button" onClick={() => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])} disabled={zoom === ZOOMS.at(-1)} title="كبّر" aria-label="كبّر">+</button>
              <button type="button" onClick={() => setRot((r) => (r + 90) % 360)} title="لفّ الصورة" aria-label="لفّ الصورة">⟳</button>
            </>
          )}
          {file?.url && <a className="av-dl" href={file.url} download={a.original_name}>تحميل</a>}
          {onDelete && (
            <button type="button" className="av-del" title={a.file_url ? 'حذف الوثيقة من ملف العائلة' : 'مسح هالورقة من الطلب'}
              onClick={async () => { paused.current = true; try { await onDelete(a) } finally { paused.current = false } }}>🗑 مسح</button>
          )}
          <button type="button" className="av-close" onClick={onClose} title="سكّر (Esc)" aria-label="سكّر">×</button>
        </div>
      </div>

      <div className="av-body">
        {!file && <div className="av-msg">جارٍ الفتح…</div>}
        {file?.error && <div className="av-msg">{file.error}</div>}
        {file?.url && kind === 'image' && (
          <ImageStage key={a.id} src={file.url} rot={rot} zoom={zoom} onToggleZoom={() => setZoom((z) => (z === 1 ? 2 : 1))} />
        )}
        {/* الورقة كاملة بلا سكرول (view=Fit) وبلا عمود المصغّرات (navpanes=0) — التكبير من أدوات العارض */}
        {file?.url && kind === 'pdf' && <iframe key={a.id} className="av-pdf" src={`${file.url}#view=Fit&navpanes=0`} title={a.original_name} />}
        {file?.url && kind === 'other' && (
          <div className="av-msg">ما فيني اعرض هالنوع من الملفات هون. <a href={file.url} download={a.original_name}>حمّليه</a> وافتحيه.</div>
        )}
        {i > 0 && <button type="button" className="av-nav prev" onClick={() => go(-1)} aria-label="الورقة السابقة">›</button>}
        {i < items.length - 1 && <button type="button" className="av-nav next" onClick={() => go(1)} aria-label="الورقة التالية">‹</button>}
      </div>

      {items.length > 1 && (
        <div className="av-strip">
          {items.map((x, k) => (
            <button key={x.id} type="button" className={`av-chip${k === i ? ' on' : ''}`} onClick={() => setI(k)}>
              <Thumb a={x} small />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// صورة مصغّرة لمرفق: الصور تُجلب، والـ PDF أيقونة
export function Thumb({ a, small }) {
  const kind = kindOf(a)
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (kind !== 'image') return
    let alive = true
    attachmentBlob(a).then((f) => alive && setUrl(f.url)).catch(() => {})
    return () => { alive = false }
  }, [a.file_url || a.id, kind])
  if (kind === 'image') return url ? <img className="av-thumb" src={url} alt="" /> : <span className="av-thumb ph" />
  const ext = kind === 'pdf' ? 'PDF' : ((a.original_name || '').split('.').pop() || 'ملف').slice(0, 4).toUpperCase()
  return <span className={`av-thumb doc${small ? ' small' : ''}`}>{ext}</span>
}
