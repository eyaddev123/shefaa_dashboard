import { useState } from 'react'
import { api, ARCHIVE_TONES, fmtDate, statusLabel } from '../../api.js'

// ═══ نتيجة طلب الأرشيف ═══ من نصّ القرار نفسه (الخادم: archive-result.js)، و«غير واضح» بتحدّده الموظفة

/** زرّا «موافقة / عدم الموافقة» لغير الواضح — بصفحة الطلب وبسطر القائمة (compact) */
export function ArchiveButtons({ id, value, onSaved, compact }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = async (e, result) => {
    e.preventDefault(); e.stopPropagation()       // بالقائمة السطر كله رابط
    setBusy(true); setErr(null)
    try { await api.setArchiveResult(id, result); await onSaved(result) } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  return (
    <span className={`ar-btns${compact ? ' sm' : ''}`}>
      <button type="button" className="ar-yes" aria-pressed={value === 'approved'} disabled={busy} onClick={(e) => set(e, 'approved')}>موافقة</button>
      <button type="button" className="ar-no" aria-pressed={value === 'refused'} disabled={busy} onClick={(e) => set(e, 'refused')}>عدم الموافقة</button>
      {value && <button type="button" className="link-btn" disabled={busy} onClick={(e) => set(e, null)}>إلغاء التحديد</button>}
      {err && <small className="error">{err}</small>}
    </span>
  )
}

export function ArchiveSet({ r, canSet, onSaved }) {
  return (
    <div className="ar-set">
      {r.archive_result && <small>حدّدها {r.archive_result_by_name || '—'} · {fmtDate(r.archive_result_at)}</small>}
      {canSet && <>
        {!r.archive_result && <p>ما نتيجة هذا الطلب حسب النص؟</p>}
        <ArchiveButtons id={r.id} value={r.archive_result} onSaved={onSaved} />
      </>}
    </div>
  )
}

export default function ArchiveResult({ r, canSet, onSaved }) {
  return (
    <>
      <span className={`badge ${ARCHIVE_TONES[r.status_key]}`}>{statusLabel(r)}</span>
      {r.decision_text?.trim() ? <p className="ar-text">{r.decision_text.trim()}</p> : <p className="rx-hint">لا يوجد نصّ قرار في الأرشيف.</p>}
      {(r.status_key === 'archive_unclear' || r.archive_result) && <ArchiveSet r={r} canSet={canSet} onSaved={onSaved} />}
    </>
  )
}
