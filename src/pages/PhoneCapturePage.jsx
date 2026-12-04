// ═══ صفحة الموبايل: /m/<رمز> — كاميرا لأوراق طلبٍ واحد (2026-12-04) ═══
// تُفتح من QR على لابتوب الموظفة، بلا تسجيل دخول: الرمز وحده المفتاح وعمره دقائق.
// «صوّري ورقة» يفتح كاميرا الموبايل الخلفية مباشرة (capture)، والصورة تُصغَّر هنا (≤2000px)
// قبل الرفع: صورة الموبايل 4–8MB والشبكة ضعيفة — الورقة تبقى مقروءة بأقلّ من نصف ميغا.
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'

const MAX_SIDE = 2000

async function shrink(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif)/.test(file.type) && !/\.(jpe?g|png|heic|heif|webp)$/i.test(file.name)) return file
  try {
    const url = URL.createObjectURL(file)
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url })
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
    URL.revokeObjectURL(url)
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85))
    return blob && blob.size < file.size ? new File([blob], 'ورقة.jpg', { type: 'image/jpeg' }) : file
  } catch { return file }
}

export default function PhoneCapturePage() {
  const { token } = useParams()
  const [info, setInfo] = useState(null)
  const [dead, setDead] = useState(null)
  const [shots, setShots] = useState([])   // { key, url, id?, state: 'up'|'ok'|'err', err? }
  const cam = useRef(null)
  const gal = useRef(null)

  useEffect(() => {
    fetch(`/api/capture/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (!r.ok) { setDead(d.error || 'الرابط غير صحيح'); return }
        setInfo(d)
        setShots(d.files.map((f) => ({ key: `s${f.id}`, id: f.id, state: 'ok', url: null })))
      })
      .catch(() => setDead('ما في اتصال بالإنترنت — جرّبي كمان مرة'))
  }, [token])

  const send = async (file) => {
    const key = `${Date.now()}-${Math.random()}`
    const url = URL.createObjectURL(file)
    setShots((s) => [...s, { key, url, state: 'up' }])
    const set = (patch) => setShots((s) => s.map((x) => (x.key === key ? { ...x, ...patch } : x)))
    try {
      const small = await shrink(file)
      const form = new FormData()
      form.append('file', small, small.name || file.name)
      const r = await fetch(`/api/capture/${encodeURIComponent(token)}/files`, { method: 'POST', body: form })
      const d = await r.json().catch(() => ({}))
      if (r.status === 410) { setDead(d.error); return }
      if (!r.ok) { set({ state: 'err', err: d.error || 'ما انبعتت' }); return }
      set({ state: 'ok', id: d.id })
    } catch { set({ state: 'err', err: 'ما انبعتت — الشبكة' }) }
  }
  const pick = (e) => {
    const list = Array.from(e.target.files || [])
    e.target.value = ''
    list.forEach(send)
  }
  const remove = async (x) => {
    if (x.id) {
      const r = await fetch(`/api/capture/${encodeURIComponent(token)}/files/${x.id}`, { method: 'DELETE' })
      if (r.status === 410) { setDead((await r.json().catch(() => ({}))).error); return }
    }
    setShots((s) => s.filter((y) => y.key !== x.key))
  }

  const ok = shots.filter((x) => x.state === 'ok').length
  const busy = shots.some((x) => x.state === 'up')
  return (
    <div className="mc-page" dir="rtl">
      <header className="mc-head">
        <div className="mc-brand">جمعية الشفاء الخيرية</div>
        <h1>تصوير أوراق الطلب</h1>
        {info && <p className="mc-label">{info.label}{info.head_name && !/^\s*\[/.test(info.head_name) ? ` · ${info.head_name}` : ''}</p>}
      </header>

      {dead ? (
        <div className="mc-dead">{dead}</div>
      ) : !info ? (
        <div className="mc-wait">جارٍ الفتح…</div>
      ) : (
        <>
          <button type="button" className="mc-shoot" onClick={() => cam.current?.click()}>
            <span aria-hidden="true">📷</span> صوّري ورقة
          </button>
          <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
          <button type="button" className="mc-gallery" onClick={() => gal.current?.click()}>من صور الموبايل أو PDF</button>
          <input ref={gal} type="file" accept="image/*,application/pdf" multiple hidden onChange={pick} />

          <p className="mc-status" aria-live="polite">
            {busy ? 'عم تنبعت…' : ok ? `وصل ${ok} ${ok === 1 ? 'صورة' : ok <= 10 ? 'صور' : 'صورة'} للابتوب ✓` : 'صوّري كل ورقة لحالها، والصور بتطلع على اللابتوب.'}
          </p>
          <div className="mc-grid">
            {shots.map((x, i) => (
              <div key={x.key} className={`mc-shot ${x.state}`}>
                {x.url ? <img src={x.url} alt={`صورة ${i + 1}`} /> : <span className="mc-ph">{i + 1}</span>}
                {x.state === 'up' && <span className="mc-badge">…</span>}
                {x.state === 'ok' && <span className="mc-badge ok">✓</span>}
                {x.state === 'err' && <span className="mc-badge err" title={x.err}>!</span>}
                {x.state !== 'up' && <button type="button" className="mc-del" aria-label="امسحي" onClick={() => remove(x)}>×</button>}
              </div>
            ))}
          </div>
          {shots.some((x) => x.state === 'err') && <p className="mc-err">في صور ما انبعتت — امسحيها وصوّريها كمان مرة.</p>}
          <p className="mc-foot">لما تخلصي ارجعي للابتوب واضغطي «خلصت».</p>
        </>
      )}
    </div>
  )
}
