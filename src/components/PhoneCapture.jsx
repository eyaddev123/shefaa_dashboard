// ═══ «صوّري بالموبايل» — نافذة QR على اللابتوب (2026-12-04) ═══
// الأوراق ورقية بيد صاحب الطلب والموظفة على اللابتوب: بدل تصوير ونقل، QR ⇒ موبايل الموظفة
// يفتح صفحة كاميرا مربوطة بهالطلب ⇒ الصور تطلع هون لحالها (سؤالٌ كلّ ثانيتين).
// session: جلسة قائمة (طلبٌ جديد صوّرت له قبل) تُجدَّد برمزٍ جديد؛ وإلا تُفتح جلسة.
// draftId: مسودة طلب (request-drafts) — الخادم بيرجّع جلسة المسودة نفسها برمز جديد.
import { useEffect, useRef, useState } from 'react'
import qrcode from 'qrcode-generator'
import { api } from '../api.js'

function QrSvg({ text }) {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  // createSvgTag يرسم مربعات سوداء على أبيض — الأبيض شرطٌ لقراءة الكاميرا حتى بالثيم الداكن
  return <div className="pc-qr" data-url={text} dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 6, margin: 3, scalable: true }) }} />
}

const left = (iso) => Math.max(0, Math.round((new Date(iso) - Date.now()) / 60000))

// docTarget: وثيقة عيلة { doc_type, doc_other, person_id } — كل صورة بتصير وثيقة بنوعها (family-documents)
export default function PhoneCapture({ requestId, draftId, familyId, docTarget, session, onSession, onChange, onClose, title }) {
  const [link, setLink] = useState(null)       // { id, path, expires_at }
  const [files, setFiles] = useState([])
  const [thumbs, setThumbs] = useState({})     // id ⇒ objectURL
  const [err, setErr] = useState(null)
  const [, tick] = useState(0)
  const thumbsRef = useRef({})
  const sigRef = useRef(null)

  // فتح الجلسة أو تجديد رمزها — طلبٌ واحد للنافذة: كل تجديد بيقتل الرمز اللي قبله، فطلبين
  // ورا بعض (StrictMode بيركّب الأثر مرتين) كانوا يعرضوا QR لرمز ميّت على جلسة المسودة
  const startRef = useRef(null)
  useEffect(() => {
    let alive = true
    if (!startRef.current) {
      startRef.current = session?.id ? api.captureRenew(session.id)
        : api.captureStart(requestId ? { request_id: requestId } : draftId ? { draft_id: draftId } : { family_id: familyId, ...(docTarget || {}) })
    }
    startRef.current.then((s) => { if (alive) { setLink(s); onSession?.(s) } }).catch((e) => alive && setErr(e.message))
    return () => { alive = false }
  }, []) // eslint-disable-line

  // شو وصل؟ كلّ ثانيتين
  useEffect(() => {
    if (!link) return
    let alive = true
    const poll = async () => {
      try {
        const st = await api.captureStatus(link.id)
        if (!alive) return
        setFiles(st.files)
        // نبلّغ الصفحة حين يتغيّر شي فقط — لا إعادة تحميل كلّ ثانيتين
        const sig = st.files.map((f) => f.id).join(',')
        if (sig !== sigRef.current) { sigRef.current = sig; onChange?.(st.files) }
        for (const f of st.files) {
          if (thumbsRef.current[f.id] || !/^image\//.test(f.mime_type || '')) continue
          thumbsRef.current[f.id] = 'loading'
          api.captureFileUrl(link.id, f.id).then((u) => {
            thumbsRef.current[f.id] = u
            if (alive) setThumbs((t) => ({ ...t, [f.id]: u }))
          }).catch(() => { delete thumbsRef.current[f.id] })
        }
      } catch { /* شبكة متقطّعة — المحاولة التالية بعد ثانيتين */ }
    }
    poll()
    const t = setInterval(poll, 2000)
    const m = setInterval(() => tick((x) => x + 1), 30000)
    return () => { alive = false; clearInterval(t); clearInterval(m) }
  }, [link?.id]) // eslint-disable-line

  useEffect(() => () => {
    for (const u of Object.values(thumbsRef.current)) if (u && u !== 'loading') URL.revokeObjectURL(u)
  }, [])

  const remove = async (fid) => {
    try {
      await api.captureDelete(link.id, fid)
      const next = files.filter((f) => f.id !== fid)
      setFiles(next); sigRef.current = next.map((f) => f.id).join(','); onChange?.(next)
    } catch (e) { setErr(e.message) }
  }
  const done = async () => {
    if (link) await api.captureClose(link.id).catch(() => {})
    onClose?.(files)
  }

  const url = link ? `${window.location.origin}${link.path}` : ''
  const mins = link ? left(link.expires_at) : 0
  return (
    <div className="modal-backdrop modal-sheet" onMouseDown={(e) => { if (e.target === e.currentTarget) done() }}>
      <div className="modal-card pc-modal" role="dialog" aria-modal="true" aria-labelledby="pc-h">
        <h3 id="pc-h">{title || 'صوّري الأوراق بالموبايل'}</h3>
        <div className="pc-body">
          <div className="pc-left">
            {link ? <QrSvg text={url} /> : <div className="pc-qr pc-qr-ph">{err ? '—' : 'جارٍ التحضير…'}</div>}
            {/^(localhost|127\.|\[?::1)/.test(window.location.hostname) && (
              <p className="fm-warn">الموقع مفتوح بعنوان «{window.location.host}» — الموبايل ما بيوصلّه. افتحي الموقع بعنوان الشبكة (متل 192.168…) وجرّبي.</p>
            )}
            <ol className="pc-steps">
              <li>افتحي كاميرا الموبايل ووجّهيها على المربّع.</li>
              <li>اضغطي الرابط اللي بيطلع، وبعدين <b>«صوّري ورقة»</b>.</li>
              <li>كل صورة بتطلع هون لحالها.</li>
            </ol>
            {link && <p className="pc-exp">{mins > 0 ? `الرمز شغّال ${mins} دقيقة` : 'انتهى الرمز — سكّري وافتحي من جديد'}</p>}
          </div>
          <div className="pc-right">
            <div className="pc-count">
              {files.length ? <>وصل <b>{files.length}</b> {files.length === 1 ? 'صورة' : files.length <= 10 ? 'صور' : 'صورة'} ✓</> : 'لسا ما وصل شي…'}
            </div>
            <div className="pc-grid">
              {files.map((f, i) => (
                <div key={f.id} className="pc-thumb">
                  {thumbs[f.id] ? <img src={thumbs[f.id]} alt={f.original_name} />
                    : <span className="pc-ph">{/pdf/.test(f.mime_type || '') ? 'PDF' : '…'}</span>}
                  <span className="pc-no">{i + 1}</span>
                  <button type="button" className="pc-del" title="امسحي هالصورة" aria-label="امسحي هالصورة" onClick={() => remove(f.id)}>×</button>
                </div>
              ))}
              {files.length === 0 && <div className="pc-empty">الصور بتطلع هون</div>}
            </div>
          </div>
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={done}>خلصت</button>
        </div>
      </div>
    </div>
  )
}
