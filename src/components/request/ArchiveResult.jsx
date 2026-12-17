import { useState } from 'react'
import { api, ARCHIVE_TONES, fmtDate, fmtMoney, paidUnknown, statusLabel } from '../../api.js'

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

export const decisionsCount = ({ decisions: { length: n } }) => (n === 1 ? 'قرار واحد' : n === 2 ? 'قراران' : n <= 10 ? `${n} قرارات` : `${n} قراراً`)

const RESULT = { approved: ['good', 'موافقة'], refused: ['bad', 'عدم الموافقة'], mixed: ['warn', 'موافقة ورفض'], stopped: ['bad', 'إيقاف'], note: ['', 'ملاحظة'] }

/** قرارات المجلس على طلب الأرشيف: كل قرار بسطر — تاريخه، نتيجته، ونصّه. الأحدث أوّلاً */
export function ArchiveDecisions({ r }) {
  if (!r.decisions?.length) return null
  return (
    <ul className="ar-list">
      {[...r.decisions].reverse().map((d, i) => (
        <li key={i}>
          <span className="ar-when">{d.date ? fmtDate(d.date) : 'بلا تاريخ'}</span>
          <span className={`ar-res ${RESULT[d.result][0]}`}>{RESULT[d.result][1]}</span>
          {d.text !== RESULT[d.result][1] && <span className="ar-what">{d.text}</span>}
        </li>
      ))}
    </ul>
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

/** مجموع المصروف للعيلة — وطلبات الأرشيف ما إلها مبالغ مسجّلة، فما منكتب «0» */
export function PaidTotal({ total, requests }) {
  const unknown = requests.some(paidUnknown)
  if (!(Number(total) > 0) && unknown) return <span>مبالغ طلبات الأرشيف غير مسجّلة في النظام</span>
  return <span>كل اللي انصرف لهالعيلة <b>{fmtMoney(total)}</b>{unknown && ' · عدا طلبات الأرشيف (غير مسجّلة)'}</span>
}

export default function ArchiveResult({ r, canSet, onSaved }) {
  return (
    <>
      <span className={`badge ${ARCHIVE_TONES[r.status_key]}`}>{statusLabel(r)}</span>
      {r.decisions?.length ? <ArchiveDecisions r={r} /> : <p className="rx-hint">لا يوجد نصّ قرار في الأرشيف.</p>}
      {(r.status_key === 'archive_unclear' || r.archive_result) && <ArchiveSet r={r} canSet={canSet} onSaved={onSaved} />}
    </>
  )
}
