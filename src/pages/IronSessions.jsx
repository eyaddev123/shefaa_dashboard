import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, fmtDateTime, todayLocal } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { useToast } from '../action-feedback.jsx'
import { useDialogs } from '../dialogs.jsx'
import { canCancelIron, canCollectIron, canSeeIronSplit, canWriteIronSettings } from '../permissions.js'
import IronSessionDialog, { printIronReceipt } from '../components/IronSessionDialog.jsx'
import MaterialsEditor, { materialsSummary, qtyValid, toPayload } from '../components/MaterialsEditor.jsx'
import { Modal, fmtQty } from '../components/inventory/shared.jsx'
import Combobox from '../components/Combobox.jsx'
import { loadPrinter } from '../ticket-print.js'
import { usePeriod, PeriodPicker, useLoad } from './ClinicFunds.jsx'
import { fundOf, previewShareEdit } from '../iron-shares.js'
import { ReferralRow, useReferralOptions } from '../components/ReferralFields.jsx'
import { blankReferral, draftFromIronReferral, ironDraftDiscount, ironReferralPayload, referralReady, amountText } from '../referral.js'

// ═══ خدمات العيادة (كانت «جلسات الحديد») ═══
// ★ منذ 2026-11-19: حديد، رذاذ، تحاليل… كلّها خدماتٌ من كتالوجٍ تكتبه المشرفة (clinic-services.js في الخادم):
//   لكلّ خدمة سعرٌ أو سعران، وحصّة ممرضة ودكتور (مبلغ أو نسبة)، وسقف الشفاء. وفي رأس الصفحة زرٌّ لكلّ خدمة.
// خدمةٌ مباشرة تُقبض لحظة تسجيلها: بلا دور ولا عيادة ولا حجز. ثلاثة تبويبات:
//   السجلّ      الجلسات لفترة — للاستقبال بلا توزيع (لا يصله من الخادم أصلاً)، وللمشرفة والاطّلاع معه
//   المستحقات   الممرضات والدكاترة، وما ذهب للشفاء وللصندوق
//   الإعدادات   الأسعار والحصص وسقف الشفاء وقائمة الممرضات — تكتبها المشرفة وحدها
// الحساب كلّه في الخادم (iron-sessions.js)، وكلّ جلسةٍ لقطتها: تغيير سعرٍ لا يمسّ القديم.
// الإحالة على السطر: «المبلغ» هو المقبوض (السعر − الخصم) والسعر تحته، وزرّ «إحالة» يضيف أو يعدّل أو يحذف —
// للاستقبال يوم الجلسة وحده وللمشرفة أيّ وقت (والخادم يحرس الاثنين).

const fmtNum = (n) => Number(n || 0).toLocaleString('ar-SY-u-nu-latn', { maximumFractionDigits: 2 })
function Money({ value }) {
  return <>{fmtNum(value)}<span className="cash-unit">ل.س</span></>
}
const sessionsText = (n) => `${fmtNum(n)} ${n === 1 ? 'جلسة' : 'جلسات'}`
/** نوع الجلسة بالكلام: «حديد · مع دواء» — والخدمة بسعرٍ واحد باسمها وحده */
const kindText = (r) => `${r.service || 'حديد'}${r.serviceDual === false ? '' : ` · ${r.withDrug ? 'مع دواء' : 'بلا دواء'}`}`

// ═══════ تعديل حصّة جلسة: بسبب، وبلا مساس بالإعدادات ═══════
// المعاينة تحسب بأرقام الجلسة نفسها قبل الحفظ، والخادم يعيد الحساب ويقرّر
function EditSharesDialog({ row, onClose, onSaved }) {
  const [doctor, setDoctor] = useState(String(row.split.doctor))
  const [nurse, setNurse] = useState(String(row.split.nurse))
  // سقف الشفاء لهذه الجلسة (2026-11-30): المشرفة ترفعه لجلسةٍ سُجّلت على السقف القديم، والفرق من الفاضل
  const [cap, setCap] = useState(String(row.shifaCap ?? ''))
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const pv = previewShareEdit(row, doctor, nurse, row.shifaCap === null || row.shifaCap === undefined ? undefined : cap)
  const a = pv.after
  const reasonErr = tried && !reason.trim() ? 'اكتبي سبب التعديل: يبقى في أثر الجلسة' : null
  const unchanged = tried && a && !a.negative && !pv.changed
  const save = async (e) => {
    e.preventDefault()
    setTried(true)
    if (sending.current || !reason.trim() || !a || a.negative || !pv.changed) return
    sending.current = true
    setBusy(true); setErr(null)
    try {
      await api.clinic.setIronShares(row.id, { ...(row.doctorId ? { doctor_share: doctor } : {}), nurse_share: nurse,
        ...(row.shifaCap === null || row.shifaCap === undefined ? {} : { shifa_cap: cap }), reason })
      onSaved()
    } catch (ex) { setErr(ex.message); setBusy(false) } finally { sending.current = false }
  }
  const share = (id, label, now, value, onChange, bad) => (
    <div className="iron-ed-row">
      <span className="iron-ed-label">{label}</span>
      <span className="iron-ed-now"><small>الحالية</small><strong><Money value={now} /></strong></span>
      <div className="field">
        <label htmlFor={id}>الجديدة</label>
        <input id={id} inputMode="decimal" value={value} aria-invalid={bad || undefined} onChange={(e) => onChange(e.target.value)} />
        {bad && <small className="iron-err" role="alert">مبلغٌ غير صالح</small>}
      </div>
    </div>
  )
  return (
    <Modal title={`تعديل حصص جلسة ${row.patient}`} subtitle="لهذه الجلسة وحدها — حصّة الشفاء حتى السقف، والباقي للصندوق" onClose={onClose} busy={busy} sheet>
      <form onSubmit={save} className="iron-form" noValidate>
        <div className="iron-ed-rows">
          {row.doctorId && share('iron-ed-doctor', 'حصّة الدكتور', row.split.doctor, doctor, setDoctor, pv.bad.doctor)}
          {share('iron-ed-nurse', 'حصّة الممرضة', row.split.nurse, nurse, setNurse, pv.bad.nurse)}
          {row.shifaCap !== null && row.shifaCap !== undefined && share('iron-ed-cap', 'سقف الشفاء', row.shifaCap, cap, setCap, pv.bad.cap)}
        </div>
        <div className="iron-effect" aria-live="polite">
          {!a ? <p className="iron-effect-line">صحّحي المبلغ لتظهر النتيجة.</p>
            : a.negative ? <p className="share-warn" role="alert">⚠ مجموع الحصّتين أكبر من {row.feeMode ? `أجرة الخدمة (${fmtNum(row.basePrice)})` : `سعر الجلسة (${fmtNum(row.price)})`} — لا يُحفظ.</p> : (
            <>
              <table className="iron-effect-table">
                <thead><tr><th /><th className="num">الآن</th><th className="num">بعد التعديل</th></tr></thead>
                <tbody>
                  <tr><td>حصّة الشفاء</td><td className="num">{fmtNum(row.split.shifa)}</td><td className="num">{fmtNum(a.shifa)}</td></tr>
                  <tr><td>{row.feeMode ? 'المواد والمستهلكات' : 'المواد'}</td><td className="num">{fmtNum(row.split.materials)}</td><td className="num">{fmtNum(a.materials)}</td></tr>
                  <tr><td>الفاضل</td><td className="num">{fmtNum(row.split.surplus)}</td><td className="num">{fmtNum(a.surplus)}</td></tr>
                  <tr className="iron-effect-fund"><td>لصندوق العيادات</td><td className="num">{fmtNum(fundOf(row.split))}</td><td className="num">{fmtNum(fundOf(a))}</td></tr>
                </tbody>
              </table>
              <p className="iron-effect-line">
                {pv.fundDelta === 0 ? 'الصندوق لا يتغيّر.'
                  : <>{pv.fundDelta > 0 ? 'الصندوق يزيد' : 'الصندوق ينقص'} <strong className="iron-fund-delta">{fmtNum(Math.abs(pv.fundDelta))} ل.س</strong> — حركةٌ بيوم التعديل.</>}
              </p>
              {a.overPrice && <p className="share-warn" role="alert">⚠ المواد تتجاوز ما يبقى بعد الحصص: تُسقَّف والشفاء صفر.</p>}
            </>
          )}
        </div>
        <div className="field">
          <label htmlFor="iron-ed-reason">سبب التعديل <span className="iron-required">(إلزامي)</span></label>
          <input id="iron-ed-reason" value={reason} maxLength={300} aria-invalid={!!reasonErr || undefined} onChange={(e) => setReason(e.target.value)} />
          {reasonErr && <small className="iron-err" role="alert">{reasonErr}</small>}
        </div>
        {unchanged && <p className="iron-err" role="alert">لم تتغيّر أيّ حصّة — لا شيء يُحفظ.</p>}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="inline iron-actions">
          <button type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ التعديل'}</button>
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>رجوع</button>
        </div>
      </form>
    </Modal>
  )
}

// ═══════ إحالة جلسة قائمة: إضافة · تعديل · حذف ═══════
// ورقةٌ واحدة بلا نطاق. التوزيع لا يتغيّر: الخصم وحده، والمقبوض يُقرأ بعده — والفرق على الجهة.
const REF_ACTION = { add: 'أُضيفت', edit: 'عُدّلت', remove: 'حُذفت' }
function ReferralDialog({ row, onClose, onSaved }) {
  const dialogs = useDialogs()
  const existing = row.referral
  const [draft, setDraft] = useState(() => (existing ? draftFromIronReferral(existing) : blankReferral()))
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const { options, err: optErr } = useReferralOptions(true)
  const discount = ironDraftDiscount(draft, row.price)
  const keep = existing && !existing.source_active ? { id: existing.referral_source_id, name: existing.source } : null
  const ready = referralReady(draft)
  const run = async (fn, done) => {
    if (sending.current) return
    sending.current = true
    setBusy(true); setErr(null)
    try { const out = await fn(); onSaved(done(out)) } catch (ex) { setErr(ex.message); setBusy(false) } finally { sending.current = false }
  }
  const save = (e) => {
    e.preventDefault()
    setTried(true)
    if (!ready) return
    run(() => api.clinic.setIronReferral(row.id, { ...ironReferralPayload(draft), reason: reason.trim() || null }),
      (out) => (out.changed === false ? 'لم يتغيّر شيء في الإحالة' : `${existing ? 'عُدّلت' : 'أُضيفت'} الإحالة — المقبوض ${fmtNum(out.paid)} ل.س`))
  }
  const remove = async () => {
    const ok = await dialogs.confirm({
      title: `حذف إحالة ${row.patient}`,
      body: `تُحذف إحالة «${existing.source}» ويصير المطلوب من المريض ${fmtNum(row.price)} ل.س — والفرق لم يعد على الجهة. يبقى الحذف في أثر الجلسة.`,
      confirmLabel: 'حذف الإحالة', cancelLabel: 'رجوع', danger: true,
    })
    if (ok) run(() => api.clinic.removeIronReferral(row.id, reason.trim()), () => 'حُذفت الإحالة')
  }
  return (
    <Modal title={`${existing ? 'تعديل إحالة' : 'إحالة على'} جلسة ${row.patient}`} subtitle={`${kindText(row)} — السعر ${fmtNum(row.price)} ل.س`} onClose={onClose} busy={busy} wide sheet>
      <form onSubmit={save} className="iron-form" noValidate>
        <div className="ref-box open iron-ref">
          <ReferralRow value={draft} onChange={setDraft} scopes={null} idPrefix="iron-ref" combo options={options} optionsErr={optErr}
            keep={keep} discount={{ total: discount }} disabled={busy} />
          <p className="ref-due" aria-live="polite">
            السعر {fmtNum(row.price)} ← خصم الإحالة {fmtNum(discount)} ← المطلوب من المريض <strong>{fmtNum(Math.max(0, row.price - discount))}</strong>
          </p>
          <small className="hint">توزيع الجلسة (الممرضة والدكتور والشفاء والصندوق) لا يتغيّر — الخصم وحده على الجهة.</small>
        </div>
        {tried && !ready && <p className="iron-err" role="alert">{!draft.referral_source_id ? 'اختاري الجهة المحيلة' : 'قيمة الخصم رقمٌ أكبر من صفر (النسبة حتى 100%)'}</p>}
        <div className="field">
          <label htmlFor="iron-ref-reason">السبب <span className="opt">(اختياري — يبقى في أثر الجلسة)</span></label>
          <input id="iron-ref-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
        </div>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="inline iron-actions">
          <button type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : existing ? 'حفظ التعديل' : 'إضافة الإحالة'}</button>
          {existing && <button type="button" className="ghost iron-cancel-btn" disabled={busy} onClick={remove}>حذف الإحالة</button>}
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>رجوع</button>
        </div>
      </form>
    </Modal>
  )
}

// ═══════ السجلّ: سطرٌ لكلّ جلسة، والضغط يفتح ورقتها (2026-11-14) ═══════
// أسئلة من يفتح السجلّ بترتيبها: كم جلسة اليوم وكم قبضنا (وللمشرفة: أين ذهب المال) ⇐ الجلسات واحدةً واحدة
// (من، أيّ نوع، من الطاقم، كم) ⇐ جلسةٌ بعينها: كلّ ما فيها وما جرى عليها، وما يُفعل بها (تعديل، إحالة، إيصال، إلغاء).
function EditChanges({ e }) {
  return (
    <>
      {e.old_doctor !== e.new_doctor && <>الدكتور <bdi>{fmtNum(e.old_doctor)}</bdi> ← <bdi>{fmtNum(e.new_doctor)}</bdi> </>}
      {e.old_nurse !== e.new_nurse && <>الممرضة <bdi>{fmtNum(e.old_nurse)}</bdi> ← <bdi>{fmtNum(e.new_nurse)}</bdi> </>}
      {/* الشفاء (2026-11-30): يتغيّر برفع السقف وحده أو بتعديل حصّة — يظهر حين تغيّر فعلاً */}
      {e.old_shifa !== null && e.old_shifa !== undefined && e.old_shifa !== e.new_shifa && <>الشفاء <bdi>{fmtNum(e.old_shifa)}</bdi> ← <bdi>{fmtNum(e.new_shifa)}</bdi> </>}
    </>
  )
}
const drugText = (v) => (v ? 'مع دواء' : 'بلا دواء')
const isToday = (r) => r.date === todayLocal()
// ★ (2026-11-22) الإصداران اللذان يقبل الخادم تعديلهما (EDITABLE_VERSIONS): 2 السقف، و3 «أجرة + مواد».
//   كانت الواجهة تقبل 2 وحده، فكلّ جلسة بعد قلبة 19/11 بدت «مجمّدة» عند المشرفة: لا «تعديل الجلسة»
//   ولا «تعديل الحصص»، وتحت التوزيع «جلسة قبل نظام السقف». الاستقبال لا يصلها الإصدار (بلا توزيع).
const EDITABLE_VERSIONS = [2, 3]
const editableVersion = (r) => r.version === undefined || EDITABLE_VERSIONS.includes(r.version)

/** شارات الجلسة على سطرها وفي ورقتها */
function SessionBadges({ r }) {
  const edited = (r.changeLog?.length || 0) + (r.edits?.length || 0)
  return (
    <>
      {r.cancelled && <span className="badge bad sm">ملغاة</span>}
      {edited > 0 && <span className="badge blue sm iron-edited-badge">معدَّلة</span>}
      {r.referral && <span className="badge blue sm iron-ref-badge">إحالة</span>}
      {r.overPrice && <span className="badge bad sm iron-over-badge">المواد فوق السعر</span>}
      {r.lowMaterialsConfirmed && <span className="badge sm iron-low-badge">مع دواء بمواد قليلة — مؤكَّدة</span>}
    </>
  )
}

function SessionRow({ r, multiDay, onOpen, onPrint }) {
  return (
    <li className={`ir-row${r.cancelled ? ' is-cancelled' : ''}`}>
      <button type="button" className="ir-row-main" onClick={onOpen} aria-label={`جلسة ${r.service || 'حديد'} ${r.patient} — تفاصيل`}>
        <span className="ir-when" dir="ltr">{multiDay && <small>{r.date.slice(5)}</small>}{r.time}</span>
        <span className="ir-who">
          <strong className="ir-patient">{r.patient}</strong>
          <span className="ir-meta">
            <span className={`ir-type${r.withDrug ? ' is-drug' : ''}`}>{kindText(r)}</span>
            <span>{r.nurse}</span>
            {r.doctor && <span>{r.doctor}</span>}
          </span>
          {r.materials.length > 0 && <span className="ir-mats">{materialsSummary(r.materials)}</span>}
          <span className="ir-badges"><SessionBadges r={r} /></span>
        </span>
        <span className="ir-amount">
          <strong>{fmtNum(r.paid ?? r.price)}</strong>
          {r.referral && <small>من {fmtNum(r.price)}</small>}
        </span>
        <span className="ir-chev" aria-hidden="true">‹</span>
      </button>
      {onPrint && !r.cancelled && <button type="button" className="ghost ir-print" onClick={onPrint} title="طباعة الإيصال" aria-label={`طباعة إيصال ${r.patient}`}>🖨</button>}
    </li>
  )
}

/** سجلّ ما جرى على الجلسة بالترتيب: التسجيل ⇐ التعديلات (الجلسة والحصص والإحالة) ⇐ الإلغاء */
function SessionTimeline({ r }) {
  const events = [
    ...(r.changeLog || []).map((e) => ({ at: e.at, kind: 'edit', e })),
    ...(r.edits || []).filter((e) => e.stage === 'review').map((e) => ({ at: e.at, kind: 'share', e })),
    ...(r.referralLog || []).map((e) => ({ at: e.at, kind: 'ref', e })),
  ].sort((a, b) => String(a.at).localeCompare(String(b.at)))
  const registerShare = (r.edits || []).find((e) => e.stage === 'register')
  return (
    <ol className="ir-timeline">
      <li><span className="ir-tl-dot" /><div>
        <strong>سُجّلت وقُبضت</strong> <span className="muted">— {r.by} — <bdi dir="ltr">{r.date} {r.time}</bdi></span>
        {registerShare && <p className="ir-tl-sub">بحصّةٍ معدَّلة عند التسجيل: <EditChanges e={registerShare} />— {registerShare.reason}</p>}
      </div></li>
      {events.map((x, i) => (
        <li key={i}><span className={`ir-tl-dot is-${x.kind}`} /><div>
          {x.kind === 'edit' && <>
            <strong>عُدّلت الجلسة</strong> <span className="muted">— {x.e.by} — {fmtDateTime(x.e.at)}</span>
            <ul className="iron-chg">
              {x.e.changes.map((c, k) => (
                <li key={k}><span className="iron-chg-k">{c.label}</span>
                  {c.old === null ? <span className="iron-chg-add">أُضيف: {c.new}</span>
                    : c.new === null ? <span className="iron-chg-del">حُذف ({c.old})</span>
                    : <><del>{c.old}</del><span aria-hidden="true">←</span><ins>{c.new}</ins></>}</li>
              ))}
            </ul>
            <p className="ir-tl-sub">السبب: {x.e.reason}</p>
          </>}
          {x.kind === 'share' && <>
            <strong>عُدّلت الحصّة</strong> <span className="muted">— {x.e.by} — {fmtDateTime(x.e.at)}</span>
            <p className="ir-tl-sub"><EditChanges e={x.e} />— السبب: {x.e.reason}</p>
          </>}
          {x.kind === 'ref' && <>
            <strong>الإحالة {REF_ACTION[x.e.action]}</strong> <span className="muted">— {x.e.by} — {fmtDateTime(x.e.at)}</span>
            <p className="ir-tl-sub">{x.e.old && <><bdi>{x.e.old}</bdi>{x.e.new && ' ← '}</>}{x.e.new && <bdi>{x.e.new}</bdi>}{x.e.reason && <> — السبب: {x.e.reason}</>}</p>
          </>}
        </div></li>
      ))}
      {r.cancelled && (
        <li><span className="ir-tl-dot is-cancel" /><div>
          <strong>أُلغيت</strong> <span className="muted">— {r.cancelled.by} — {fmtDateTime(r.cancelled.at)}</span>
          <p className="ir-tl-sub">السبب: {r.cancelled.reason}</p>
        </div></li>
      )}
    </ol>
  )
}

// ═══════ ورقة الجلسة: لكلّ من يرى السجلّ — والأرقام الداخلية (الكلفة والتوزيع) لمن يراها وحده ═══════
// كلّ رقمٍ من لقطة الجلسة لا من أسعار المخزون الحالية. المواد منذ 2026-11-14 بسعر البيع (ما دخل الصندوق)،
// وكلفتها بسعر الشراء لحظة الصرف، والفرق ربحها؛ والأقدم بسعر الشراء (ربحها صفر) أو بسعر البيع القديم.
function SessionSheet({ r, split, actions, onClose }) {
  const s = r.split
  const mats = r.materials.map((m) => {
    if (!split) return m
    const cost = m.costBasis === 'sale' ? (m.unitCost === null ? null : Math.round(m.qty * m.unitCost)) : m.costBasis === 'purchase' ? m.deduct : null
    return { ...m, fundIn: m.deduct, costTotal: cost, profit: cost === null ? null : m.deduct - cost }
  })
  const sum = (k) => mats.reduce((t, m) => t + (m[k] ?? 0), 0)
  const oldBasis = split && r.materials.some((m) => m.costBasis !== 'sale')
  return (
    <Modal title={r.patient} subtitle={`جلسة ${r.service || 'حديد'} — ${r.date} الساعة ${r.time}`} onClose={onClose} wide sheet>
      <div className="ir-sheet">
        <div className="ir-sheet-badges"><SessionBadges r={r} /></div>
        <div className="ir-facts">
          <div className="ir-fact is-money">
            <span>{r.referral ? 'دفعه المريض' : 'المبلغ المقبوض'}</span>
            <strong><Money value={r.paid ?? r.price} /></strong>
            {r.referral && <small>من {fmtNum(r.price)} — خصم {fmtNum(r.discount)} على {r.referral.source}{r.referral.referral_doc_number && <> (ورقة <bdi>{r.referral.referral_doc_number}</bdi>)</>}</small>}
            {r.extrasTotal > 0 && (r.feeMode
              ? <small>الأجرة {fmtNum(r.basePrice)} + مواد {fmtNum(r.extrasTotal - r.consumables)}{r.consumables > 0 && ` + مستهلكات ${fmtNum(r.consumables)}`}</small>
              : <small>السعر {fmtNum(r.basePrice)} + مواد زيادة {fmtNum(r.extrasTotal)} ({r.extras.map((x) => `${x.name} ×${fmtNum(x.qty)}`).join('، ')})</small>)}
          </div>
          <div className="ir-fact"><span>الخدمة</span><strong>{r.service || 'حديد'}</strong></div>
          {r.serviceDual !== false && <div className="ir-fact"><span>النوع</span><strong>{drugText(r.withDrug)}</strong></div>}
          <div className="ir-fact"><span>الممرضة</span><strong>{r.nurse}</strong></div>
          <div className="ir-fact"><span>الدكتور</span><strong>{r.doctor || 'بلا دكتور'}</strong></div>
          <div className="ir-fact"><span>القابضة</span><strong>{r.by}</strong></div>
        </div>

        <section className="ir-block" aria-label="المواد">
          <h4>المواد</h4>
          {mats.length === 0 ? <p className="empty">لا مواد في هذه الجلسة.</p> : !split ? (
            <ul className="ir-mat-list">{mats.map((m) => <li key={m.material_id}><span>{m.name}</span><b>{fmtNum(m.qty)} {m.unit}</b></li>)}</ul>
          ) : (
            <>
              <table className="ir-mat-table">
                <thead><tr><th>المادة</th><th className="num">الكمية</th><th className="num">للصندوق</th><th className="num">الكلفة</th><th className="num">الربح</th></tr></thead>
                <tbody>
                  {mats.map((m) => (
                    <tr key={m.material_id}>
                      <td>{m.name}{m.costBasis === 'sale' && m.unitCost === null && <> <span className="badge warn sm" title="لم يكن لها سعر شراء لحظة الصرف">بلا سعر شراء</span></>}</td>
                      <td className="num">{fmtNum(m.qty)} <small>{m.unit}</small></td>
                      <td className="num">{fmtNum(m.fundIn)}</td>
                      <td className="num">{m.costTotal === null ? '—' : fmtNum(m.costTotal)}</td>
                      <td className="num">{m.profit === null ? '—' : fmtNum(m.profit)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={2}>المجموع</td><td className="num">{fmtNum(sum('fundIn'))}</td><td className="num">{fmtNum(sum('costTotal'))}</td><td className="num">{fmtNum(sum('profit'))}</td></tr></tfoot>
              </table>
              <p className="earn-note">
                المواد بسعر البيع كالإجراءات: «للصندوق» ثمن بيعها، و«الكلفة» بسعر الشراء لحظة الصرف، والفرق ربحٌ للصندوق.
                {oldBasis && ' هذه الجلسة أقدم: موادّها طُرحت بسعر الشراء (أو بسعر البيع قبله) كما حُسبت يومها.'}
              </p>
            </>
          )}
        </section>

        {split && s && (
          <section className="ir-block" aria-label="التوزيع">
            <h4>أين ذهب المبلغ</h4>
            <div className="ir-dist">
              {[['المواد', s.materials, 'للصندوق'], ['الدكتور', s.doctor], ['الممرضة', s.nurse], ['الشفاء', s.shifa], ['الفاضل', s.surplus, 'للصندوق']].map(([k, v, note]) => (
                <div key={k} className="ir-dist-cell"><span>{k}{note && <small> {note}</small>}</span><strong>{fmtNum(v)}</strong></div>
              ))}
            </div>
            <p className="earn-note">يدخل صندوق العيادات <bdi>{fmtNum(fundOf(s))}</bdi> ل.س (المواد والفاضل).{r.shifaCap !== null && <> سقف الشفاء لهذه الجلسة <bdi>{fmtNum(r.shifaCap)}</bdi>.</>}
              {r.overPrice && ' المواد فوق ما بقي بعد الحصص: سُقّفت والشفاء صفر.'}{!editableVersion(r) && ' جلسة قبل نظام السقف: أرقامها مجمّدة.'}</p>
          </section>
        )}

        <section className="ir-block" aria-label="ما جرى على الجلسة">
          <h4>ما جرى على الجلسة</h4>
          <SessionTimeline r={r} />
        </section>

        <div className="ir-actions">
          {actions.edit && <button type="button" className="ir-act-edit" onClick={actions.edit}>تعديل الجلسة</button>}
          {actions.refer && <button type="button" className="ghost" onClick={actions.refer}>{r.referral ? 'الإحالة' : '+ إحالة'}</button>}
          {actions.print && <button type="button" className="ghost" onClick={actions.print}>🖨 إيصال</button>}
          {actions.shares && <button type="button" className="ghost" onClick={actions.shares}>تعديل الحصص</button>}
          <span className="ir-actions-gap" />
          {actions.cancel && <button type="button" className="ghost danger ir-act-cancel" onClick={actions.cancel}>إلغاء الجلسة</button>}
          <button type="button" className="ghost" onClick={onClose}>إغلاق</button>
        </div>
        {actions.lockedNote && <p className="earn-note">{actions.lockedNote}</p>}
      </div>
    </Modal>
  )
}

function LogTab({ split, canPrint, canCancel, reload, showToast }) {
  const p = usePeriod('today')
  const dialogs = useDialogs()
  const [bump, setBump] = useState(0)
  const [openId, setOpenId] = useState(null)       // الورقة من السطر الحيّ: تتحدّث بعد كلّ حفظ
  const [mode, setMode] = useState(null)           // null | 'edit' | 'shares' | 'refer' — نافذةٌ واحدة فوق الورقة
  const [data, err] = useLoad(() => api.clinic.ironSessions(p.query), p.key, reload + bump)
  const [svc, setSvc] = useState(null)              // تصفية السجلّ بخدمة — على الأسطر المحمّلة
  const r = openId && data?.rows.find((x) => x.id === openId)
  const byService = data?.totals.byService || []
  const shown = !data ? [] : svc && byService.some((g) => g.id === svc) ? data.rows.filter((x) => x.serviceId === svc) : data.rows
  const refresh = () => setBump((n) => n + 1)
  // الاستقبال يوم الجلسة وحده، والمشرفة أيّ وقت (canCancel = المشرفة) — والخادم يحرس الاثنين
  const inTime = (x) => canCancel || isToday(x)
  const editable = (x) => !x.cancelled && canPrint && inTime(x) && editableVersion(x)
  const print = async (x) => {
    const out = await printIronReceipt(x, 1)
    if (!out.ok) showToast(`تعذّرت الطباعة${out.reason ? ` (${out.reason})` : ''}`)
  }
  const cancel = async (x) => {
    const reason = await dialogs.prompt({
      title: `إلغاء جلسة ${x.patient}`,
      body: `تُعكس حركات الصندوق${x.materials.length > 0 ? ' وترجع كلّ المواد للمخزون بكمّياتها' : ''}، وتنزل المستحقات وحصّة الشفاء. الإلغاء لا رجعة عنه، والجلسة تبقى في السجلّ معلَّمة.`,
      placeholder: 'سبب الإلغاء', confirmLabel: 'إلغاء الجلسة', cancelLabel: 'رجوع', required: true, danger: true,
    })
    if (reason == null) return
    try {
      await api.clinic.cancelIronSession(x.id, reason)
      showToast('أُلغيت الجلسة وعُكست حركاتها', 'success', 3500)
      refresh()
    } catch (ex) { showToast(ex.message) }
  }
  const edited = (out) => {
    setMode(null); refresh()
    const diff = out.paid - ((r?.paid ?? r?.price) || 0)
    const money = diff > 0 ? ` — اقبضي ${fmtNum(diff)} ل.س إضافية` : diff < 0 ? ` — رُدّي للمريض ${fmtNum(-diff)} ل.س` : ''
    const warns = (out.stock_warnings || []).map((w) => `رصيد «${w.name}» صار ${fmtQty(w.after)} ${w.unit}.`)
    showToast(`عُدّلت الجلسة${money}${warns.length ? ` — ⚠ ${warns.join(' ')}` : ''}`, warns.length || diff !== 0 ? 'warning' : 'success', diff !== 0 ? 9000 : 4000)
  }
  const t = data?.totals
  return (
    <div className="card earn-card ir-log">
      <PeriodPicker p={p} data={data} formal />
      {err ? <p className="error">{err}</p> : !data ? <p className="empty">جارٍ التحميل…</p>
        : data.rows.length === 0 ? <p className="empty">لا جلسات في هذه الفترة.</p> : (
        <>
          <div className="ir-strip">
            <div className="ir-stat"><span>الجلسات</span><strong>{fmtNum(t.count)}</strong>
              {/* خدمةٌ واحدة في الفترة: «مع دواء» كما كان · أكثر: عدد كلّ خدمة (والتصفية تحتها) */}
              <small>{byService.length > 1 ? `${fmtNum(byService.length)} خدمات — ${byService.slice(0, 2).map((g) => `${g.name} ${fmtNum(g.count)}`).join(' · ')}${byService.length > 2 ? '…' : ''}`
                : t.withDrug > 0 ? `منها ${fmtNum(t.withDrug)} مع دواء` : byService[0] && !data.rows.some((x) => x.serviceDual !== false) ? byService[0].name : 'كلّها بلا دواء'}
                {t.cancelled > 0 && ` · ملغاة ${fmtNum(t.cancelled)}`}</small></div>
            <div className="ir-stat is-hero"><span>المقبوض</span><strong><Money value={t.paid ?? t.price} /></strong>
              {t.discount > 0 && <small>بعد خصم إحالات {fmtNum(t.discount)} على الجهات</small>}</div>
            {split && t.split && <>
              <div className="ir-stat"><span>للشفاء</span><strong>{fmtNum(t.split.shifa)}</strong></div>
              <div className="ir-stat"><span>للصندوق</span><strong>{fmtNum(fundOf(t.split))}</strong><small>المواد والفاضل</small></div>
              <div className="ir-stat"><span>للطاقم</span><strong>{fmtNum(t.split.nurse + t.split.doctor)}</strong>
                <small>ممرضات {fmtNum(t.split.nurse)}{t.split.doctor > 0 && ` · دكاترة ${fmtNum(t.split.doctor)}`}</small></div>
            </>}
          </div>
          {byService.length > 1 && (
            <div className="field ir-svc-filter">
              <label htmlFor="ir-svc-filter">الخدمة</label>
              <Combobox id="ir-svc-filter" value={svc || ''} onChange={(v) => setSvc(v || null)}
                options={[{ value: '', label: 'كل الخدمات', meta: `${fmtNum(t.count)} ${t.count === 1 ? 'جلسة' : 'جلسات'}` },
                  ...byService.map((g) => ({ value: g.id, label: g.name, meta: `${fmtNum(g.count)} · ${fmtNum(g.paid)} ل.س` }))]} />
            </div>
          )}
          {t.overPrice > 0 && <p className="ir-alert">جلسات موادّها فوق السعر: {fmtNum(t.overPrice)} — الشفاء فيها صفر. افتحي الجلسة لمراجعتها.</p>}
          <ul className="ir-list">
            {shown.map((x) => (
              <SessionRow key={x.id} r={x} multiDay={data.from !== data.to} onOpen={() => { setOpenId(x.id); setMode(null) }}
                onPrint={canPrint ? () => print(x) : null} />
            ))}
          </ul>
          <p className="earn-note">اضغطي على الجلسة لرؤية تفاصيلها وما جرى عليها، ولتعديلها{canCancel ? '' : ' (يوم الجلسة)'} أو طباعة إيصالها.</p>
        </>
      )}
      {r && mode === null && (
        <SessionSheet r={r} split={split} onClose={() => setOpenId(null)} actions={{
          edit: editable(r) ? () => setMode('edit') : null,
          refer: !r.cancelled && canPrint && inTime(r) ? () => setMode('refer') : null,
          print: canPrint && !r.cancelled ? () => print(r) : null,
          shares: canCancel && !r.cancelled && r.version !== undefined && editableVersion(r) ? () => setMode('shares') : null,
          cancel: canCancel && !r.cancelled ? () => { setOpenId(null); cancel(r) } : null,
          lockedNote: !r.cancelled && canPrint && !inTime(r) ? 'جلسة يومٍ سابق: يعدّلها ويضيف إحالتها مشرفة العيادات.' : null,
        }} />
      )}
      {r && mode === 'edit' && <IronSessionDialog session={r} onClose={() => setMode(null)} onSaved={edited} />}
      {r && mode === 'refer' && <ReferralDialog row={r} onClose={() => setMode(null)}
        onSaved={(msg) => { setMode(null); showToast(msg, 'success', 3500); refresh() }} />}
      {r && mode === 'shares' && <EditSharesDialog row={r} onClose={() => setMode(null)}
        onSaved={() => { setMode(null); showToast('عُدّلت الحصّة وأُعيد الحساب', 'success', 3500); refresh() }} />}
    </div>
  )
}

// ═══════ المستحقات ═══════
function DuesTable({ title, rows, empty, note }) {
  const [open, setOpen] = useState(null)
  return (
    <div className="card earn-card">
      <div className="earn-head"><h3>{title}</h3></div>
      {rows.length === 0 ? <p className="empty">{empty}</p> : (
        <table className="rtable earn-table">
          <thead><tr><th>الاسم</th><th>الجلسات</th><th>المستحق</th><th /></tr></thead>
          <tbody>
            {rows.map((g) => (
              <FragmentRows key={g.id} g={g} open={open === g.id} onToggle={() => setOpen(open === g.id ? null : g.id)} />
            ))}
          </tbody>
          <tfoot>
            <tr className="earn-total">
              <td className="rt-title">الإجمالي</td>
              <td className="num" data-label="الجلسات">{fmtNum(rows.reduce((t, g) => t + g.count, 0))}</td>
              <td className="num earn-doc" data-label="المستحق">{fmtNum(rows.reduce((t, g) => t + g.share, 0))}</td>
              <td className="rt-actions" />
            </tr>
          </tfoot>
        </table>
      )}
      {note && <p className="earn-note">{note}</p>}
    </div>
  )
}

function FragmentRows({ g, open, onToggle }) {
  return (
    <>
      <tr>
        <td className="rt-title">{g.name}</td>
        <td className="num" data-label="الجلسات">{fmtNum(g.count)}</td>
        <td className="num earn-doc" data-label="المستحق">{fmtNum(g.share)}</td>
        <td className="rt-actions"><button type="button" className="ghost" aria-expanded={open} onClick={onToggle}>{open ? 'طيّ' : 'التفصيل'}</button></td>
      </tr>
      {open && g.lines.map((l) => (
        <tr key={l.id} className="iron-line">
          <td className="rt-title">{l.patient}</td>
          <td data-label="التاريخ"><bdi dir="ltr">{l.date} {l.time}</bdi> — {kindText(l)}</td>
          <td className="num" data-label="الحصّة">{fmtNum(l.share)}</td>
          <td className="rt-actions" />
        </tr>
      ))}
    </>
  )
}

function DuesTab() {
  const p = usePeriod('month')
  const [data, err] = useLoad(() => api.clinic.ironDues(p.query), p.key)
  const t = data?.totals.split
  return (
    <>
      <div className="card earn-card">
        <div className="earn-head"><h3>توزيع الفترة</h3></div>
        <PeriodPicker p={p} data={data} />
        {err ? <p className="error">{err}</p> : !data ? <p className="empty">جارٍ التحميل…</p>
          : data.totals.count === 0 ? <p className="empty">لا جلسات في هذه الفترة.</p> : (
          <div className="tiles earn-tiles">
            <div className="tile"><div className="label">المقبوض ({sessionsText(data.totals.count)})</div><div className="value"><Money value={data.totals.paid ?? data.totals.price} /></div>
              {data.totals.discount > 0 && <div className="hint">والسعر الكامل {fmtNum(data.totals.price)} — الفرق على الجهات المحيلة</div>}</div>
            <div className="tile earn-hero"><div className="label">مستحقات الممرضات</div><div className="value"><Money value={t.nurse} /></div></div>
            <div className="tile"><div className="label">مستحقات الدكاترة</div><div className="value"><Money value={t.doctor} /></div></div>
            <div className="tile"><div className="label">إيرادات الشفاء</div><div className="value"><Money value={t.shifa} /></div></div>
            <div className="tile"><div className="label">لصندوق العيادات</div><div className="value"><Money value={t.materials + t.surplus} /></div>
              <div className="hint">المواد {fmtNum(t.materials)} والفاضل {fmtNum(t.surplus)}</div></div>
          </div>
        )}
      </div>
      {data && data.totals.count > 0 && (
        <>
          <DuesTable title="مستحقات الممرضات" rows={data.nurses} empty="لا مستحقات." />
          <DuesTable title="مستحقات الدكاترة من خدمات العيادة" rows={data.doctors} empty="لا جلسات بدكتور في هذه الفترة."
            note={<>تظهر أيضاً مميَّزةً في <Link to="/clinic/payroll">الرواتب والأجور</Link> مع حصصهم من الإجراءات.</>} />
        </>
      )}
    </>
  )
}

// ═══════ الإعدادات: كتالوج الخدمات + الممرضات ═══════
// قائمة الخدمات بجانب نموذج المختارة منها (حاسوب الاستقبال أوّلاً، وعلى الجوال تحتها). كلّ خدمة: الاسم، سعرٌ واحد
// أو سعران، حصّتا الممرضة والدكتور مبلغاً أو نسبة (لفوق لأقرب 50)، وسقف الشفاء. وتحتها معاينة توزيعها بلا مواد.
// المشمول بسعر الخدمة (جولة 2): [{material_id, name, unit, qty}] لكلّ نوع، و charge_extras: ما فوقه على المريض
const BLANK_SERVICE = { name: '', dual_price: false, price: '', price_with_drug: '', nurse_kind: 'fixed', nurse_value: '',
  doctor_kind: 'fixed', doctor_value: '0', shifa_cap: '', charge_extras: true, inc_without: [], inc_with: [] }
const incForm = (list) => (list || []).map((m) => ({ material_id: m.material_id, name: m.name, unit: m.unit, qty: String(m.qty) }))
const formOf = (x) => ({
  name: x.name, dual_price: x.dual_price, price: String(x.price), price_with_drug: x.price_with_drug === null ? '' : String(x.price_with_drug),
  nurse_kind: x.nurse.kind, nurse_value: String(x.nurse.value), doctor_kind: x.doctor.kind, doctor_value: String(x.doctor.value),
  shifa_cap: String(x.shifa_cap), charge_extras: !!x.charge_extras,
  inc_without: incForm(x.included?.without), inc_with: incForm(x.included?.with),
})
const payloadOf = (f) => ({
  name: f.name, dual_price: f.dual_price, price: f.price, ...(f.dual_price ? { price_with_drug: f.price_with_drug } : {}),
  nurse: { kind: f.nurse_kind, value: f.nurse_value }, doctor: { kind: f.doctor_kind, value: f.doctor_value }, shifa_cap: f.shifa_cap,
  charge_extras: f.charge_extras,
  included: { without: toPayload(f.inc_without), ...(f.dual_price ? { with: toPayload(f.inc_with) } : {}) },
})
const includedSummary = (list) => (list?.length ? list.map((m) => `${m.name} ×${fmtNum(m.qty)}`).join('، ') : 'لا شيء')
const shareText = (sh) => (sh.kind === 'percent' ? `${fmtNum(sh.value)}%` : fmtNum(sh.value))
const priceText = (x) => (x.dual_price ? `${fmtNum(x.price)} / ${fmtNum(x.price_with_drug)}` : fmtNum(x.price))
const HISTORY_LABELS = { created: 'أُضيفت', name: 'الاسم', dual_price: 'سعران', price: 'السعر (بلا دواء)', price_with_drug: 'السعر مع دواء',
  nurse: 'حصّة الممرضة', doctor: 'حصّة الدكتور', shifa_cap: 'سقف حصّة الشفاء', is_active: 'فعّالة',
  charge_extras: 'الزيادة على المريض', included: 'المشمول', included_with: 'المشمول مع دواء' }
const historyValue = (field, v) => (v === null ? '—' : ['dual_price', 'is_active', 'charge_extras'].includes(field) ? (v === 'true' ? 'نعم' : 'لا') : v)
const scenarioText = (x, s) => [x.dual_price ? (s.with_drug ? 'مع دواء' : 'بلا دواء') : 'الأجرة', x.doctor.value > 0 ? (s.with_doctor ? '+ دكتور' : '— بلا دكتور') : null].filter(Boolean).join(' ')

/** مبلغ أو نسبة: حقل القيمة وبجانبه المفتاح — والقيمة بمعرّفها القديم (iron-nurse_share…) */
function ShareField({ id, label, kind, value, disabled, onKind, onValue, hint }) {
  return (
    <div className="field svc-share">
      <label htmlFor={id}>{label}</label>
      <div className="svc-share-row">
        <input id={id} value={value} inputMode="decimal" disabled={disabled} onChange={(e) => onValue(e.target.value)} />
        <div className="svc-kind" role="radiogroup" aria-label={`${label}: مبلغ أو نسبة`}>
          {[['fixed', 'ل.س'], ['percent', '%']].map(([k, t]) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} disabled={disabled}
              className={kind === k ? 'is-on' : ''} onClick={() => onKind(k)}>{t}</button>
          ))}
        </div>
      </div>
      {hint && <small className="hint">{hint}</small>}
    </div>
  )
}

function ServiceForm({ service, canWrite, onSaved, showToast, onClose, onApplyCap, feeMode = false }) {
  const isNew = !service
  const [f, setF] = useState(() => (isNew ? BLANK_SERVICE : formOf(service)))
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setF(isNew ? BLANK_SERVICE : formOf(service)); setErr(null) }, [service?.id, isNew])
  // كتالوج المواد للمشمول: المخزون للمشرفة، وقائمة العيادة لغيرها (المدير يطالع والحقول معطّلة)
  const [catalog, setCatalog] = useState(null)
  useEffect(() => {
    api.inventory.materials().then((d) => d.materials).catch(() => api.clinic.materials())
      .then((r) => setCatalog(r.filter((m) => m.is_active !== false && m.material_kind !== 'consumable'))).catch(() => setCatalog([]))
  }, [])
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }))
  const base = isNew ? BLANK_SERVICE : formOf(service)
  const dirty = Object.keys(f).some((k) => JSON.stringify(f[k]) !== JSON.stringify(base[k]))
  const incBad = !qtyValid(f.inc_without) || (f.dual_price && !qtyValid(f.inc_with))
  const save = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true); setErr(null)
    try {
      const body = payloadOf(feeMode ? { ...f, dual_price: false } : f)
      const out = isNew ? await api.clinic.addClinicService(body) : await api.clinic.updateClinicService(service.id, body)
      showToast(isNew ? `أُضيفت خدمة «${f.name.trim()}» — تظهر للاستقبال فوراً` : 'حُفظت الخدمة — تسري على الجلسات القادمة وحدها', 'success', 3500)
      // تغيّر السقف ⇒ تسأل الصفحة: تطبيقه على الجلسات السابقة؟ (2026-11-30)
      await onSaved(isNew ? out.id : service.id, { capChanged: !isNew && f.shifa_cap !== base.shifa_cap })
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  const toggle = async () => {
    setBusy(true); setErr(null)
    try {
      await api.clinic.updateClinicService(service.id, { is_active: !service.is_active })
      showToast(service.is_active ? `أُوقفت «${service.name}» — لا تظهر للاستقبال، وجلساتها القديمة باقية` : `فُعّلت «${service.name}»`, 'success', 3500)
      await onSaved(service.id)
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  const off = !canWrite || busy
  return (
    <form onSubmit={save} className="svc-form">
      <div className="field">
        <label htmlFor="iron-svc-name">اسم الخدمة</label>
        <input id="iron-svc-name" value={f.name} disabled={off} placeholder="مثال: رذاذ، تحليل سكر، إبرة عضل" onChange={(e) => set('name')(e.target.value)} />
      </div>
      {!feeMode && <div className="field">
        <span className="svc-label">السعر</span>
        <div className="svc-kind svc-dual" role="radiogroup" aria-label="سعر واحد أو سعران">
          {[[false, 'سعر واحد'], [true, 'سعران: بلا دواء / مع دواء']].map(([v, t]) => (
            <button key={t} type="button" role="radio" aria-checked={f.dual_price === v} disabled={off}
              className={f.dual_price === v ? 'is-on' : ''} onClick={() => set('dual_price')(v)}>{t}</button>
          ))}
        </div>
      </div>}
      <div className="iron-settings-grid">
        <div className="field">
          <label htmlFor="iron-price_without_drug">{feeMode ? 'أجرة الإيد' : f.dual_price ? 'سعر الجلسة بلا دواء' : 'سعر الجلسة'}</label>
          <input id="iron-price_without_drug" value={f.price} inputMode="decimal" disabled={off} onChange={(e) => set('price')(e.target.value)} />
        </div>
        {!feeMode && f.dual_price && <div className="field">
          <label htmlFor="iron-price_with_drug">سعر الجلسة مع دواء</label>
          <input id="iron-price_with_drug" value={f.price_with_drug} inputMode="decimal" disabled={off} onChange={(e) => set('price_with_drug')(e.target.value)} />
        </div>}
        <ShareField id="iron-nurse_share" label="حصّة الممرضة" kind={f.nurse_kind} value={f.nurse_value} disabled={off}
          onKind={set('nurse_kind')} onValue={set('nurse_value')} hint={f.nurse_kind === 'percent' ? `نسبةٌ من ${feeMode ? 'الأجرة' : 'سعر الجلسة'}، لفوق لأقرب 50` : null} />
        <ShareField id="iron-doctor_share" label="حصّة الدكتور" kind={f.doctor_kind} value={f.doctor_value} disabled={off}
          onKind={set('doctor_kind')} onValue={set('doctor_value')}
          hint={Number(f.doctor_value) === 0 ? 'صفر: خدمة بلا دكتور — لا يُسأل عنه عند التسجيل' : 'إن سُجّلت بدكتور'} />
        <div className="field">
          <label htmlFor="iron-shifa_share">سقف حصّة الشفاء</label>
          <input id="iron-shifa_share" value={f.shifa_cap} inputMode="decimal" disabled={off} onChange={(e) => set('shifa_cap')(e.target.value)} />
          <small className="hint">{feeMode ? 'ما يزيد من الأجرة بعد الحصص يذهب لصندوق العيادات' : 'ما يزيد بعد الحصص والمواد يذهب لصندوق العيادات'}</small>
        </div>
      </div>
      {feeMode && <p className="hint svc-fee-hint">الحصص والشفاء من الأجرة وحدها، والمواد (والدواء منها) والمستهلكات تُضاف فوقها على المريض.</p>}
      <fieldset className="svc-included">
        <legend>{feeMode ? 'المواد المعتادة' : 'المواد المشمولة بالسعر'}</legend>
        <p className="hint">{feeMode ? 'ما يُصرف عادةً في الجلسة: يُعبّأ وحده عند التسجيل، والاستقبال تزيد أو تنقص أو تشيل. كلّ مادة على المريض بسعر بيعها — لا أثر لهذه القائمة بالسعر.'
          : 'ما يُصرف عادةً في الجلسة. عند التسجيل تُعبّأ وحدها، والاستقبال تزيد أو تنقص.'}</p>
        {!feeMode && <label className="svc-extras-toggle">
          <input type="checkbox" checked={f.charge_extras} disabled={off} onChange={(e) => set('charge_extras')(e.target.checked)} />
          ما يُصرف فوق المشمول يُضاف على المريض بسعر البيع
        </label>}
        {!feeMode && !f.charge_extras && <small className="hint warn-hint">متوقّف: كلّ المواد تُطرح من سعر الجلسة كما كان، والمريض يدفع السعر وحده.</small>}
        {[['inc_without', f.dual_price && !feeMode ? 'بلا دواء' : null], ...(f.dual_price && !feeMode ? [['inc_with', 'مع دواء']] : [])].map(([k, title]) => (
          <div key={k} className="svc-inc-group">
            {title && <h5>{title}</h5>}
            <MaterialsEditor catalog={catalog} value={f[k]} onChange={set(k)} disabled={off} comboHint={feeMode ? 'أضيفي مادة معتادة…' : 'أضيفي مادة مشمولة…'} />
            {f[k].length === 0 && <small className="hint">{feeMode ? 'لا مواد معتادة — الاستقبال تضيف ما يُصرف.' : f.charge_extras ? 'لا شيء مشمول — كلّ مادة تُضاف على المريض.' : 'لا شيء مشمول.'}</small>}
          </div>
        ))}
        {incBad && <small className="iron-err" role="alert">صحّحي الكمّية المعلَّمة: رقمٌ أكبر من صفر</small>}
      </fieldset>
      {err && <p className="error" role="alert">{err}</p>}
      {canWrite && <button type="submit" disabled={!dirty || busy || incBad}>{busy ? 'جارٍ الحفظ…' : isNew ? 'إضافة الخدمة' : 'حفظ'}</button>}
      {canWrite && !isNew && <button type="button" className="ghost svc-toggle" disabled={busy} onClick={toggle}>{service.is_active ? 'إيقاف الخدمة' : 'تفعيل الخدمة'}</button>}
      {canWrite && !isNew && onApplyCap && <button type="button" className="ghost svc-toggle" disabled={busy || dirty} title={dirty ? 'احفظي التعديل أوّلاً' : undefined}
        onClick={onApplyCap}>تطبيق السقف على جلسات سابقة…</button>}
      {onClose && <button type="button" className="ghost svc-toggle" disabled={busy} onClick={onClose}>{canWrite ? 'رجوع' : 'إغلاق'}</button>}
    </form>
  )
}

/** معاينة توزيع الخدمة بلا مواد — داخل نافذتها */
// ═══════ تطبيق سقف الخدمة على جلساتها السابقة (طلب المستخدم 2026-11-30) ═══════
// «رفعت السقف لـ1000 آخر الشهر، والجلسات مسجّلة على 750» ⇒ فترةٌ (افتراضاً من أوّل الشهر لليوم) ومعاينة
// الأرقام قبل وبعد من الخادم نفسه، ثمّ سببٌ واحد لكلّ الجلسات. الحصص لا تتغيّر — الفرق بين الشفاء والفاضل وحده.
// asked: فُتحت بعد حفظ سقفٍ جديد (السؤال) — لا من الزرّ اليدوي
function ApplyCapDialog({ service, asked = false, onClose, onDone }) {
  const today = todayLocal()
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`)
  const [to, setTo] = useState(today)
  const [pv, setPv] = useState(null)
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    setPv(null); setErr(null)
    if (!from || !to || to < from) return undefined
    api.clinic.applyServiceCap(service.id, { from, to, preview: true })
      .then((d) => { if (live) setPv(d) }).catch((ex) => { if (live) setErr(ex.message) })
    return () => { live = false }
  }, [service.id, from, to])
  const reasonErr = tried && !reason.trim() ? 'اكتبي السبب: يبقى في أثر كلّ جلسة' : null
  const apply = async (e) => {
    e.preventDefault()
    setTried(true)
    if (busy || !pv || pv.count === 0 || !reason.trim()) return
    setBusy(true); setErr(null)
    try {
      const out = await api.clinic.applyServiceCap(service.id, { from, to, reason })
      onDone(out)
    } catch (ex) { setErr(ex.message); setBusy(false) }
  }
  const delta = pv ? pv.shifaAfter - pv.shifaBefore : 0
  const countText = (n) => (n === 1 ? 'جلسة واحدة' : sessionsText(n))
  return (
    <Modal title={`تطبيق سقف ${fmtNum(service.shifa_cap)} على جلسات «${service.name}» السابقة`}
      subtitle="الحصص لا تتغيّر — أرباح الشفاء حتى السقف الجديد، والباقي للصندوق" onClose={onClose} busy={busy} sheet>
      <form onSubmit={apply} className="iron-form cap-apply" noValidate>
        <div className="inline cap-range">
          <div className="field"><label htmlFor="cap-from">من</label>
            <input id="cap-from" type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="field"><label htmlFor="cap-to">إلى</label>
            <input id="cap-to" type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} /></div>
        </div>
        <div className="iron-effect" aria-live="polite">
          {to < from ? <p className="iron-err" role="alert">نهاية الفترة قبل بدايتها.</p>
            : !pv ? !err && <p className="iron-effect-line">جارٍ الحساب…</p>
            : pv.count === 0 ? <p className="iron-effect-line">كلّ جلسات «{pv.service}» في هذه الفترة على سقف {fmtNum(pv.cap)} — لا شيء يُطبَّق.</p> : (
            <>
              <p className="iron-effect-line"><strong>{countText(pv.count)}</strong> بسقفٍ غير {fmtNum(pv.cap)}:</p>
              <table className="iron-effect-table">
                <thead><tr><th /><th className="num">الآن</th><th className="num">بعد التطبيق</th></tr></thead>
                <tbody>
                  <tr><td>أرباح الشفاء</td><td className="num">{fmtNum(pv.shifaBefore)}</td><td className="num">{fmtNum(pv.shifaAfter)}</td></tr>
                  <tr className="iron-effect-fund"><td>الفاضل لصندوق العيادات</td><td className="num">{fmtNum(pv.surplusBefore)}</td><td className="num">{fmtNum(pv.surplusAfter)}</td></tr>
                </tbody>
              </table>
              {delta !== 0 && <p className="iron-effect-line">
                {delta > 0 ? 'الصندوق ينقص' : 'الصندوق يزيد'} <strong className="iron-fund-delta">{fmtNum(Math.abs(delta))} ل.س</strong> — حركةٌ بيوم التطبيق، وكلّ جلسةٍ سطرٌ في أثرها.</p>}
            </>
          )}
        </div>
        {pv && pv.count > 0 && (
          <div className="field">
            <label htmlFor="cap-reason">السبب <span className="iron-required">(إلزامي)</span></label>
            <input id="cap-reason" value={reason} maxLength={300} placeholder="مثال: رفع حصّة الشفاء من بداية الشهر"
              aria-invalid={!!reasonErr || undefined} onChange={(e) => setReason(e.target.value)} />
            {reasonErr && <small className="iron-err" role="alert">{reasonErr}</small>}
          </div>
        )}
        {err && <p className="error" role="alert">{err}</p>}
        <div className="inline iron-actions">
          {pv && pv.count > 0 && <button type="submit" disabled={busy}>{busy ? 'جارٍ التطبيق…' : `تطبيق على ${countText(pv.count)}`}</button>}
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>{!(pv && pv.count > 0) ? 'إغلاق' : asked ? 'لا، الجلسات القادمة وحدها' : 'رجوع'}</button>
        </div>
      </form>
    </Modal>
  )
}

function ServicePreview({ svc }) {
  return (
    <div className="svc-preview">
      <h4>معاينة التوزيع بلا مواد</h4>
      <p className="earn-note">المواد المضافة تُنقص الباقي: تأخذ الشفاء منه حتى سقفها، والزيادة للصندوق.</p>
      <table className="rtable earn-table">
        <thead><tr><th>الحالة</th><th>السعر</th><th>الممرضة</th><th>الدكتور</th><th>الشفاء</th><th>الزيادة للصندوق</th></tr></thead>
        <tbody>
          {svc.preview.map((s) => (
            <tr key={scenarioText(svc, s)} className={s.negative ? 'earn-neg' : undefined}>
              <td className="rt-title">{scenarioText(svc, s)}</td>
              <td className="num" data-label="السعر">{fmtNum(s.price)}</td>
              <td className="num" data-label="الممرضة">{fmtNum(s.nurse)}</td>
              <td className="num" data-label="الدكتور">{fmtNum(s.doctor)}</td>
              <td className="num" data-label="الشفاء">{fmtNum(s.shifa)}</td>
              <td className={`num${s.negative ? ' neg' : ''}`} data-label="الفاضل">
                {s.negative ? 'الحصص فوق السعر ⚠' : fmtNum(s.surplus)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {svc.preview.some((s) => s.negative) && (
        <p className="share-warn" role="alert">⚠ الحالة المعلَّمة تُرفض عند التسجيل حتى تُحدَّث الأرقام: مجموع الحصّتين أكبر من سعر الجلسة.</p>
      )}
    </div>
  )
}

/** بطاقة خدمة في الكتالوج: الضغط يفتح نافذة تعديلها */
function ServiceCard({ x, onOpen, feeMode = false }) {
  const rows = feeMode ? [
    ['الأجرة', <bdi>{fmtNum(x.price)}</bdi>],
    ['الممرضة', <bdi>{shareText(x.nurse)}</bdi>],
    ['الدكتور', x.doctor.value > 0 ? <bdi>{shareText(x.doctor)}</bdi> : 'بلا دكتور'],
    ['سقف الشفاء', <bdi>{fmtNum(x.shifa_cap)}</bdi>],
    ['المواد المعتادة', includedSummary(x.included?.without)],
  ] : [
    ['السعر', x.dual_price ? <><bdi>{fmtNum(x.price)}</bdi> بلا دواء · <bdi>{fmtNum(x.price_with_drug)}</bdi> مع دواء</> : <bdi>{fmtNum(x.price)}</bdi>],
    ['الممرضة', <bdi>{shareText(x.nurse)}</bdi>],
    ['الدكتور', x.doctor.value > 0 ? <bdi>{shareText(x.doctor)}</bdi> : 'بلا دكتور'],
    ['سقف الشفاء', <bdi>{fmtNum(x.shifa_cap)}</bdi>],
    ['المشمول بالسعر', x.charge_extras ? (x.dual_price
      ? <><span>بلا دواء: {includedSummary(x.included?.without)}</span><span>مع دواء: {includedSummary(x.included?.with)}</span></>
      : includedSummary(x.included?.without))
      : 'الزيادة على المريض متوقّفة'],
  ]
  return (
    <button type="button" className={`svc-cardx${x.is_active ? '' : ' is-off'}`} onClick={onOpen} aria-label={`${x.name} — تعديل`}>
      <span className="svc-cardx-head"><strong>{x.name}</strong>{!x.is_active && <span className="badge sm">موقوفة</span>}</span>
      <dl>{rows.map(([k, v]) => <div key={k} className={k === 'المشمول بالسعر' || k === 'المواد المعتادة' ? 'svc-inc-row' : undefined}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </button>
  )
}

function SettingsTab({ canWrite, showToast }) {
  const dialogs = useDialogs()
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [open, setOpen] = useState(null)     // null · 'new' · معرّف الخدمة المفتوحة في نافذتها
  const [newNurse, setNewNurse] = useState('')
  const [capFor, setCapFor] = useState(null)  // {id, asked} — خدمةٌ نافذةُ «تطبيق السقف على جلسات سابقة» مفتوحةٌ لها

  const load = () => api.clinic.clinicServices().then(setData).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])

  if (err && !data) return <p className="error">{err}</p>
  if (!data) return <p className="empty">جارٍ التحميل…</p>

  const svc = open && open !== 'new' ? data.services.find((x) => x.id === open) : null
  const capSvc = capFor ? data.services.find((x) => String(x.id) === String(capFor.id)) : null
  const addNurse = async (e) => {
    e.preventDefault()
    if (!newNurse.trim()) return
    try { await api.clinic.addNurse({ name: newNurse }); setNewNurse(''); await load() }
    catch (ex) { showToast(ex.message) }
  }
  const renameNurse = async (n) => {
    const name = await dialogs.prompt({ title: 'تعديل اسم الممرضة', defaultValue: n.name, confirmLabel: 'حفظ', required: true })
    if (name == null || name.trim() === n.name) return
    try { await api.clinic.updateNurse(n.id, { name }); await load() } catch (ex) { showToast(ex.message) }
  }
  const toggleNurse = async (n) => {
    try { await api.clinic.updateNurse(n.id, { is_active: !n.is_active }); await load() } catch (ex) { showToast(ex.message) }
  }

  return (
    <>
      <div className="card earn-card svc-card">
        <div className="earn-head"><h3>الخدمات</h3>
          {canWrite && <button type="button" onClick={() => setOpen('new')}>+ خدمة جديدة</button>}</div>
        {data.services.length === 0 ? <p className="empty">لا خدمات بعد.</p> : (
          <div className="svc-cards">
            {data.services.map((x) => <ServiceCard key={x.id} x={x} feeMode={!!data.fee_mode} onOpen={() => setOpen(x.id)} />)}
          </div>
        )}
        <p className="earn-note">اضغطي على الخدمة لتعديل سعرها وحصصها أو إيقافها — التعديل يسري على الجلسات القادمة وحدها.</p>
      </div>

      {open && (open === 'new' || svc) && (
        <Modal title={open === 'new' ? 'خدمة جديدة' : `${canWrite ? 'تعديل' : ''} ${svc.name}`.trim()}
          subtitle={open === 'new' ? 'تظهر للاستقبال فور إضافتها' : svc.is_active ? 'تسري التعديلات على الجلسات القادمة وحدها' : 'موقوفة — لا تظهر للاستقبال'}
          onClose={() => setOpen(null)} wide sheet>
          <ServiceForm key={open} service={svc} canWrite={canWrite} showToast={showToast} feeMode={!!data.fee_mode}
            onClose={() => setOpen(null)} onApplyCap={svc ? () => { setOpen(null); setCapFor({ id: svc.id, asked: false }) } : null}
            onSaved={async (id, info) => { setOpen(null); await load(); if (info?.capChanged) setCapFor({ id, asked: true }) }} />
          {svc && <ServicePreview svc={svc} />}
        </Modal>
      )}

      {capSvc && <ApplyCapDialog service={capSvc} asked={capFor.asked} onClose={() => setCapFor(null)}
        onDone={async (out) => {
          setCapFor(null)
          showToast(`طُبّق سقف ${fmtNum(out.cap)} على ${out.count === 1 ? 'جلسة واحدة' : sessionsText(out.count)} — أرباح الشفاء ${fmtNum(out.shifaBefore)} ← ${fmtNum(out.shifaAfter)}`, 'success', 5000)
          await load()
        }} />}

      <div className="card earn-card">
        <div className="earn-head"><h3>الممرضات</h3></div>
        {canWrite && (
          <form className="inline iron-nurse-add" onSubmit={addNurse}>
            <div className="field"><label htmlFor="iron-new-nurse">اسم ممرضة جديدة</label>
              <input id="iron-new-nurse" value={newNurse} onChange={(e) => setNewNurse(e.target.value)} /></div>
            <button type="submit" disabled={!newNurse.trim()}>إضافة</button>
          </form>
        )}
        {data.nurses.length === 0 ? <p className="empty">لا ممرضات بعد — أضيفي أولاً، فالتسجيل يحتاج ممرضة.</p> : (
          <ul className="iron-nurses">
            {data.nurses.map((n) => (
              <li key={n.id}>
                <span className={n.is_active ? '' : 'muted'}>{n.name}</span>
                {!n.is_active && <span className="badge sm">موقوفة</span>}
                {canWrite && (
                  <span className="iron-nurse-actions">
                    <button type="button" className="ghost" onClick={() => renameNurse(n)}>تعديل</button>
                    <button type="button" className="ghost" onClick={() => toggleNurse(n)}>{n.is_active ? 'إيقاف' : 'تفعيل'}</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {data.history.length > 0 && (
        <details className="card earn-card iron-history">
          <summary>سجلّ تعديل الخدمات</summary>
          <ul>
            {data.history.map((h) => (
              <li key={h.id}>
                <strong>{h.service}</strong> — {h.field === 'created' ? 'أُضيفت' : <>{HISTORY_LABELS[h.field]}: <bdi>{historyValue(h.field, h.old_value)}</bdi> ← <bdi>{historyValue(h.field, h.new_value)}</bdi></>}
                <span className="muted"> — {h.by_name} — {fmtDateTime(h.changed_at)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

const ALL_TABS = [['log', 'السجلّ'], ['dues', 'المستحقات'], ['settings', 'الإعدادات']]

export default function IronSessions() {
  const { clinicRole: role } = useRole()
  const split = canSeeIronSplit(role)
  const tabs = split ? ALL_TABS : []
  const [params, setParams] = useSearchParams()
  const tab = tabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'log'
  const [toast, showToast] = useToast()
  const [adding, setAdding] = useState(false)      // false | {serviceId}
  const [reload, setReload] = useState(0)

  // النافذة أُغلقت: الجلسة ظاهرة في سجلّ اليوم أيّاً كان التبويب أو الفترة، والرسالة تحمل ما كانت تقوله شاشة
  // النجاح من تحذيرات. الجلسة سُجّلت قبل هذا كلّه: فشل الطباعة رسالةٌ لا تراجع.
  const sessionSaved = async (s) => {
    setAdding(false); setReload((n) => n + 1); setParams({}, { replace: true })
    const notes = [
      ...(s.overPrice ? ['المواد فوق ما بقي بعد الحصص: سُقّفت والشفاء صفر — الجلسة معلَّمة في السجلّ.'] : []),
      ...(s.stock_warnings || []).map((w) => `رصيد «${w.name}» صار ${fmtQty(w.after)} ${w.unit} — أبلغي مشرفة العيادات.`),
    ]
    const say = (extra = []) => {
      const all = [...notes, ...extra]
      const head = `سُجّلت جلسة ${s.patient} وقُبض ${fmtNum(s.paid ?? s.price)} ل.س${s.discount > 0 ? ` (بعد خصم إحالة ${fmtNum(s.discount)})` : ''}`
      if (all.length === 0) showToast(head, 'success', 4000)
      else showToast(`${head} — ⚠ ${all.join(' ')}`, 'warning', 15000)
    }
    say()
    const printer = loadPrinter()
    if (!printer.enabled) return
    const r = await printIronReceipt(s, printer.copies)
    if (!r.ok) say([`تعذّرت طباعة الإيصال${r.reason ? ` (${r.reason})` : ''} — اطبعيه من السجلّ.`])
  }

  return (
    <>
      {toast}
      <div className="page-head svc-head">
        <div>
          <h2>خدمات العيادة</h2>
          <p className="subtitle">حديد، رذاذ، تحاليل… تُسجَّل وتُقبض فوراً — بلا دور ولا عيادة ولا حجز.</p>
        </div>
        {canCollectIron(role) && <button type="button" onClick={() => setAdding({ serviceId: null })}>+ إضافة جلسة</button>}
      </div>
      {tabs.length > 0 && (
        <div className="inline proc-tabs inv-tabs svc-tabs" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k}
              className={tab === k ? '' : 'ghost'} onClick={() => setParams(k === 'log' ? {} : { tab: k })}>{label}</button>
          ))}
        </div>
      )}
      {tab === 'log' && <LogTab split={split} canPrint={canCollectIron(role)} canCancel={canCancelIron(role)} reload={reload} showToast={showToast} />}
      {tab === 'dues' && <DuesTab />}
      {tab === 'settings' && <SettingsTab canWrite={canWriteIronSettings(role)} showToast={showToast} />}
      {adding && <IronSessionDialog initialServiceId={adding.serviceId} onClose={() => setAdding(false)} onSaved={sessionSaved} />}
    </>
  )
}
