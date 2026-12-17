// ═══ صفحة الزيارة — /clinic/session/:sessionId/visit/:id ═══
// كانت «تفاصيل الحجز» سطراً ينفتح تحت صفّ الطابور، ثمّ كبرت (بيانات، إجراءات ومواد،
// إحالتان، مبالغ، سجل) حتى صار يطول داخل الجدول ولا يُقرأ. الآن صفحةٌ ببطاقات:
//   المطلوب من المريض · بيانات المريض  |  الإجراءات · الإحالات  — والسجل مطويّاً تحتها.
// إعادة تنظيمٍ للعرض لا للمنطق: البيانات من مسار الطابور نفسه (/queue) فلا حقل جديد ولا
// صلاحية جديدة، والأقسام هي مكوّنات اللوحة القديمة كما هي.
import { Fragment, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useDialogs } from '../dialogs.jsx'
import { loadPrinter, printTicket, ticketFrom, ticketNotReady, MAX_COPIES } from '../ticket-print.js'
import { printViaHelper } from '../print-helper.js'
import { api, APPOINTMENT_STATUSES, BOOKING_TYPES, VISIT_TYPES, PROCEDURE_ONLY, feeSwapView, feeAlreadyPaid, diffText, PRIORITIES, fmtMoney, toLatinDigits, cleanMobile, mobileError } from '../api.js'
import MobileInput from '../components/MobileInput.jsx'
import { SameNameConfirm, blockedName, usePatientSearch, PatientDropdown } from '../components/PatientPicker.jsx'
import { isAttendanceSession, usePolling, fmtClock, turnLabel, fmtTimeOfDay } from '../attendance-ui.jsx'
import { useRole } from '../RoleContext.jsx'
import { ProcedureOnlyBadge, isProcedureOnly, endedWithoutProcedure, visitKindLockReason } from '../components/ProcedureOnly.jsx'
import { useToast } from '../action-feedback.jsx'
import { canEditAppointmentProcedures, canEditBooking, canEditReferral, canOperateQueue, canSeeVisitAudit, canTakePayment } from '../permissions.js'
import { WAITING_RETURN, serverOffsetOf, useStaffEvents } from '../waiting-return.jsx'
import { ReferralRow, ReferralTotals, useReferralOptions } from '../components/ReferralFields.jsx'
import { DISCOUNT_SCOPES, amountText, availableScopes, blankReferral, coverageFull, draftDiscount, draftFromReferral,
  referralPayload, referralReady } from '../referral.js'
import MaterialsEditor, { qtyValid, toPayload, fmtQty, materialsSummary, materialsValue } from '../components/MaterialsEditor.jsx'
import { useFeeMode } from '../fee-mode.js'
import ConsumablesCounter from '../components/ConsumablesCounter.jsx'
import QuantityStepper, { timesText } from '../components/QuantityStepper.jsx'
import { usualMats, usualCons, hasUsual } from '../usual-materials.js'
import RoomBadge from '../components/RoomBadge.jsx'
import Combobox from '../components/Combobox.jsx'
import BottomSheet from '../components/BottomSheet.jsx'
import VisitTimeline from '../components/VisitTimeline.jsx'
import { openNoShowWhatsApp, NoShowHistoryBadge } from '../components/NoShowWhatsApp.jsx'
import { MissingBadge, OnlineBadge, StatusCell, VisitActions, missingOf, priorityBadge, useVisitActions } from './SessionQueue.jsx'
import { campaignLabel } from '../campaign.js'

// ═══ اختيارٌ بأزرارٍ جنب بعض — للقوائم القصيرة (طلب المستخدم 2026-11-18: «أزرار جنب بعض») ═══
// كلّ الخيارات ظاهرة، وكبسةٌ واحدة تختار. options: [[value, label, disabled?]]
function Choice({ label, value, options, onChange, disabled, hint, badge }) {
  return (
    <div className="vf-field" role="radiogroup" aria-label={label}>
      <span className="vf-label">{label} {badge}</span>
      <div className="vf-seg">
        {options.map(([v, l, off]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} data-value={v}
            className={value === v ? 'is-on' : ''} disabled={disabled || off} onClick={() => onChange(v)}>{l}</button>
        ))}
      </div>
      {hint && <small className="hint">{hint}</small>}
    </div>
  )
}

// ═══ تغيير الحالة من شارتها في الرأس (2026-11-18 — خرجت من نموذج بيانات المريض) ═══
// الشارة نفسها زرّ ▾: قائمةٌ صغيرة بالحالات، و«ملغى»/«لم يحضر» بتأكيدٍ باسم المريض كما كان في النموذج.
// «بانتظار الحضور» ⇒ «حاضر» مسار حضورٍ كغيره (was_first_arrival ⇒ الطباعة التلقائية).
function StatusMenu({ appt, data, onChanged, onToast, onArrived }) {
  const dlg = useDialogs()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const choose = async (status) => {
    setOpen(false)
    if (status === appt.status) return
    const who = `${turnLabel(appt, isAttendanceSession(data))}${appt.full_name ? ` (${appt.full_name})` : ''}`
    const danger = ['cancelled', 'no_show'].includes(status)
    const ok = await dlg.confirm({
      title: status === 'cancelled' ? 'إلغاء الحجز' : status === 'no_show' ? 'تعليم «لم يحضر»' : 'تغيير الحالة',
      body: status === 'cancelled' ? `إلغاء حجز ${who}؟` : status === 'no_show' ? `تعليم «لم يحضر» لـ ${who}؟`
        : `تغيير حالة ${who} إلى «${APPOINTMENT_STATUSES[status]}»؟`,
      confirmLabel: status === 'cancelled' ? 'إلغاء الحجز' : status === 'no_show' ? 'لم يحضر' : 'تغيير',
      cancelLabel: 'تراجع', danger,
    })
    if (!ok) return
    setBusy(true)
    try {
      const r = await api.clinic.saveAppointmentDetails(appt.id, { status })
      onToast(r?.message || 'تغيّرت الحالة', 'success'); onChanged()
      // «لم يحضر» ⇒ نافذة رسالة واتساب (الزرّ فيها يفتح واتساب — لا فتح تلقائي)
      if (status === 'no_show') openNoShowWhatsApp(appt.id)
      if (r?.was_first_arrival && onArrived) onArrived({ ...appt, ...(r || {}) }, r)
    } catch (ex) { onToast(ex.message) } finally { setBusy(false) }
  }
  // «بانتظار العودة» لا يُختار من هنا (الطبيب وحده يُخرج مريضه)
  const options = Object.entries(APPOINTMENT_STATUSES).filter(([k]) => k !== WAITING_RETURN)
  return (
    <span className="vs-menu">
      {/* زرٌّ واضح (2026-11-18: الاستقبال تغيّر الحالة كثيراً — «انتهى، قيد الكشف، بانتظار»): الحالة الحالية
          بنقطتها ثمّ «تغيير ▾»، بإطارٍ وارتفاع لمسٍ كامل */}
      <button type="button" className={`vs-trigger is-${appt.status}`} aria-haspopup="menu" aria-expanded={open} disabled={busy}
        onClick={() => setOpen((v) => !v)}>
        <span className="vs-dot" aria-hidden="true" />
        <span className="vs-cur">{APPOINTMENT_STATUSES[appt.status] || appt.status}</span>
        <span className="vs-change">{busy ? '…' : 'تغيير'} <span aria-hidden="true">▾</span></span>
      </button>
      {open && (
        <>
          <span className="vs-backdrop" onClick={() => setOpen(false)} />
          <span className="vs-panel" role="menu">
            <span className="vs-title">تغيير الحالة إلى…</span>
            {options.map(([k, label]) => (
              <Fragment key={k}>
                {k === 'no_show' && <span className="vs-sep" />}
                <button type="button" role="menuitem" className={`vs-item is-${k}${k === appt.status ? ' is-on' : ''}`}
                  onClick={() => choose(k)}>
                  <span className="vs-dot" aria-hidden="true" />{label}{k === appt.status && <span className="vs-now">الحالية</span>}
                </button>
              </Fragment>
            ))}
          </span>
        </>
      )}
    </span>
  )
}

// ═══ رأس الصفحة — ثابتٌ مع التمرير ═══
// الرقم كبيراً (هو ما يُنادى به)، والاسم والحالة، والعيادة والدكتور، وأزرار الصفّ نفسها.
function VisitHeader({ appt, data, actions, onBack, onDone, onError, onChanged, onToast }) {
  const attendance = isAttendanceSession(data)
  const { clinicRole: role } = useRole()
  // من يعدّل الحجز يغيّر حالته (الشرط نفسه في بطاقة البيانات)
  const canStatus = canEditBooking(role) && appt.status !== 'postponed'
    && (role === 'clinic_admin' || data.session_day === data.server_today)
  // نمط الحضور: رقم الدور يُعطى عند الحضور — قبله «—» ورقم الحجز تحته صغيراً
  const num = attendance ? (appt.arrival_number ?? '—') : appt.queue_number
  return (
    <header className="card visit-head">
      <button className="ghost visit-back" onClick={onBack} aria-label="رجوع">→ رجوع</button>
      <div className="visit-num" title={attendance && appt.arrival_number == null ? 'لم يحضر بعد — لا رقم دور' : undefined}>
        <span className="visit-num-label">الدور</span>
        <span className="visit-num-main">{num}</span>
        {attendance && <span className="visit-num-ref">حجز {appt.queue_number}</span>}
      </div>
      <div className="visit-who">
        <h2>
          {appt.full_name}
          {canStatus
            ? <StatusMenu appt={appt} data={data} onChanged={onChanged} onToast={onToast} onArrived={actions.autoPrint} />
            : <StatusCell appt={appt} offset={serverOffsetOf(data)} />}
          {priorityBadge(appt.priority)}
          <NoShowHistoryBadge count={appt.prior_no_shows} />
          <OnlineBadge appt={appt} />
        </h2>
        <p className="visit-where">
          {data.doctor_name}{data.specialty ? ` · ${data.specialty}` : ''}
          <RoomBadge room={data.room} />
        </p>
      </div>
      <div className="visit-head-actions queue-row-actions">
        <VisitActions appt={appt} data={data} actions={actions} onDone={onDone} onError={onError} />
        {/* أُغلقت نافذة الرسالة بلا إرسال؟ الزرّ هنا يعيدها ما دام «لم يحضر» */}
        {appt.status === 'no_show' && appt.mobile && canOperateQueue(role) && (
          <button type="button" className="ghost nsw-open" onClick={() => openNoShowWhatsApp(appt.id)}>رسالة واتساب</button>
        )}
      </div>
    </header>
  )
}

// ═══ المطلوب من المريض — أهمّ رقمٍ للاستقبال ═══
// كلّه من الخادم (patient_total بعد خصم الإحالات) — لا حساب في الواجهة.
// للعرض وحده: لا شيء يُكتب في الخزينة.
function PaymentCard({ appt: raw, session, onToast }) {
  const appt = feeSwapView(raw), paidFee = feeAlreadyPaid(appt)
  const { clinicRole: role } = useRole()
  const live = (appt.procedures || []).filter((l) => !l.removed_at)
  const refs = appt.referrals || []
  const final = appt.patient_total ?? appt.total ?? appt.fee
  const dayOk = role === 'clinic_admin' || session.session_day === session.server_today
  // إعادة الطباعة بشرط لوحة التفاصيل القديمة نفسه
  const canReprint = canEditBooking(role) && appt.status !== 'postponed' && dayOk
  // نمط الحضور ولم يحضر بعد: لا رقم دور، فلا بطاقة — كانت تُطبع برقم الحجز فيصادم دور غيره
  const notReady = ticketNotReady(appt, session)
  const note = appt.status === 'cancelled' ? 'الحجز ملغى.'
    : appt.status === 'no_show' ? 'لم يحضر.'
    : appt.status === 'postponed' ? 'أُجّل — المبلغ على الحجز الجديد.' : null
  return (
    <section className="card visit-pay">
      <h3>المطلوب من المريض</h3>
      <table>
        <tbody>
          {isProcedureOnly(appt)
            ? <tr><td>رسم الكشف</td><td className="num"><span className="muted">{appt.fee_swap ? 'صارت من ضمن الإجراء' : 'بلا كشفية — إجراء فقط'}</span></td></tr>
            : appt.campaign_id
              // الحملة: الكشفية بعدها، والعادية مشطوبة، واسمها تحتها
              ? <tr><td>رسم الكشف ({VISIT_TYPES[appt.visit_type] || 'زيارة'})
                  <span className="visit-pay-sub cmp-tag">{campaignLabel(appt.campaign_name || '', appt.fee)}</span></td>
                <td className="num"><s className="muted">{fmtMoney(appt.campaign_fee_original)}</s> {Number(appt.fee) === 0 ? 'مجاناً' : fmtMoney(appt.fee)}</td></tr>
              : <tr><td>رسم الكشف ({VISIT_TYPES[appt.visit_type] || 'زيارة'})</td><td className="num">{fmtMoney(appt.fee)}</td></tr>}
          <tr>
            <td>الإجراءات {live.length > 0 && <span className="muted">({live.length})</span>}</td>
            <td className="num">{live.length ? fmtMoney(appt.procedures_total) : <span className="muted">لا إجراءات</span>}</td>
          </tr>
          {refs.map((r) => (
            <tr key={r.id} className="visit-pay-disc">
              <td>خصم إحالة — {r.source_name}<span className="visit-pay-sub">{DISCOUNT_SCOPES[r.discount_scope]}</span></td>
              <td className="num">−{fmtMoney(r.actual_discount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="visit-pay-final">
        <span>المبلغ النهائي</span>
        <strong>{fmtMoney(final)}</strong>
      </div>
      {paidFee > 0 && (
        <dl className="visit-pay-rest">
          <div><dt>دُفع عند الحضور (كشفية)</dt><dd>{fmtMoney(paidFee)}</dd></div>
          <div className="is-rest"><dt>{final >= paidFee ? 'يُدفع زيادة' : 'يُردّ للمريض'}</dt><dd>{fmtMoney(Math.abs(final - paidFee))}</dd></div>
        </dl>
      )}
      {refs.length > 0 && appt.referral_discount > 0 && (
        <p className="visit-pay-was">قبل الخصم <s>{fmtMoney(appt.total ?? appt.fee)}</s></p>
      )}
      {note && <p className="visit-empty">{note}</p>}
      {endedWithoutProcedure(appt) && <p className="visit-empty">انتهت الزيارة بلا إجراء ولا كشفية — لم يُقبض شيء.</p>}
      {canReprint && (notReady
        ? <p className="visit-empty visit-reprint-wait">{notReady}</p>
        : <ReprintButton appt={appt} session={session} onToast={onToast} />)}
    </section>
  )
}

// إعادة الطباعة تتجاهل الإعداد العام وأوّل الحضور (طلبٌ صريح)، لكنّها
// تحترم «هذا الجهاز يطبع»: جهازٌ بلا طابعة لا يُجدي ضغطُ الزرّ فيه.
// متاحةٌ دائماً — بطاقةٌ ضاعت، أو إجراءاتٌ أُضيفت بعد الحضور فصار المبلغ غير ما طُبع.
function ReprintButton({ appt, session, onToast }) {
  const dlg = useDialogs()
  const [reprinting, setReprinting] = useState(false)
  const reprint = async () => {
    const printer = loadPrinter()
    if (!printer.enabled) {
      onToast('هذا الجهاز غير معلَّمٍ للطباعة — فعّله من «إعداد الطابعة»')
      return
    }
    // كم نسخة؟ واحدة افتراضاً — الإعادة غالباً بطاقةٌ ضاعت من المريض
    const answer = await dlg.prompt({
      title: 'طباعة البطاقة',
      body: `كم نسخة؟ (من 1 إلى ${MAX_COPIES.toLocaleString('ar-SY-u-nu-latn')})`,
      defaultValue: '1', confirmLabel: 'طباعة', required: true,
    })
    if (answer == null) return
    const copies = Math.round(Number(toLatinDigits(answer)))
    if (!Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) {
      onToast(`عدد النسخ بين 1 و${MAX_COPIES.toLocaleString('ar-SY-u-nu-latn')}`)
      return
    }
    setReprinting(true)
    try {
      const r = await printViaHelper(ticketFrom(appt, session), printer.width,
        undefined, undefined, { copies })
      if (r.ok) return
      // ★ الاحتياط لإعادة الطباعة وحدها (طلبٌ صريح من الموظف): لو كان
      // الوسيط متوقّفاً تبقى طباعة المتصفّح طريقاً — بنافذةٍ وورقٍ أطول،
      // لكنّها أفضل من «لا شيء» حين يطلبها المريض.
      const fb = await printTicket(ticketFrom(appt, session), printer.width, undefined, { copies })
      onToast(fb.ok
        ? 'الوسيط غير متصل — طُبعت من المتصفّح (قد يزيد الورق)'
        : `تعذّرت الطباعة${fb.reason ? ` (${fb.reason})` : ''}`)
    } finally { setReprinting(false) }
  }
  return (
    <button className="ghost visit-reprint" disabled={reprinting} onClick={reprint}>
      {reprinting ? 'جارٍ الطباعة…' : '🖨 طباعة البطاقة'}
    </button>
  )
}

// ═══ بيانات المريض ═══
// قراءةً أولاً، و«تعديل» يفتح نموذج لوحة التفاصيل القديمة كما هو: صفُّ حقولٍ واحد
// بزرٍّ واحد يحفظ كلّ ما تغيّر في طلبٍ واحد ذرّيّ.
const GENDERS = { male: 'ذكر', female: 'أنثى' }
function PatientCard({ appt, session, onChanged, onToast, onArrived }) {
  const dlg = useDialogs()
  const { clinicRole: role } = useRole()
  const [busy, setBusy] = useState(false)
  const [editingForm, setEditingForm] = useState(false)

  const base = () => ({
    full_name: appt.full_name || '', mobile: appt.mobile || '',
    gender: appt.gender || '', birth_year: appt.birth_year || '',
    visit_type: appt.visit_type, priority: appt.priority || 'normal',
    // «الحالة» خرجت من نموذج البيانات (2026-11-18) — تُغيَّر من شارتها في رأس الصفحة (StatusMenu)
    // ملاحظة الحجز نفسها (عمود reason) — حقلٌ كغيره: يبدأ بقيمته ويدخل فحص التغيير
    reason: appt.reason || '',
  })
  const [form, setForm] = useState(base)
  useEffect(() => { setForm(base()) }, [appt.id, appt.full_name, appt.mobile,
    appt.gender, appt.birth_year, appt.visit_type, appt.priority, appt.reason]) // eslint-disable-line
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const dayOk = role === 'clinic_admin' || session.session_day === session.server_today
  const editable = canEditBooking(role) && appt.status !== 'postponed' && dayOk
  // الملغى: حالتُه وحدها تُغيَّر (طريق استعادته)، وبياناته مجمَّدة
  const fieldsFrozen = appt.status === 'cancelled'

  const dirty = () => {
    const b = base(), d = {}
    for (const k of Object.keys(b))
      if (String(form[k] ?? '') !== String(b[k] ?? '')) d[k] = form[k]
    return d
  }
  const changes = dirty()
  const hasChanges = Object.keys(changes).length > 0

  const save = async () => {
    const d = { ...changes }
    // الرقم: يُرسل ويُفحص إن تغيّر فعلاً — فتعديل جنس مريضٍ رقمه القديم غلط يمرّ
    if (d.mobile !== undefined) {
      if (cleanMobile(d.mobile) === cleanMobile(appt.mobile || '')) delete d.mobile
      else if (mobileError(d.mobile)) { onToast(mobileError(d.mobile)); return }
      else d.mobile = cleanMobile(d.mobile)
    }
    if (Object.keys(d).length === 0) return
    // التأكيد باسم المريض: الإلغاء و«لم يحضر» يُخرجانه من الطابور
    if (['cancelled', 'no_show'].includes(d.status)) {
      const who = `${turnLabel(appt, isAttendanceSession(session))}${appt.full_name ? ` (${appt.full_name})` : ''}`
      const what = d.status === 'cancelled' ? 'إلغاء حجز' : 'تعليم «لم يحضر» لـ'
      const ok = await dlg.confirm({
        title: d.status === 'cancelled' ? 'إلغاء الحجز' : 'تعليم «لم يحضر»',
        body: `${what} ${who}؟`,
        confirmLabel: d.status === 'cancelled' ? 'إلغاء الحجز' : 'لم يحضر',
        cancelLabel: 'تراجع', danger: true,
      })
      if (!ok) return
    }
    if (d.reason !== undefined) d.reason = d.reason.trim()
    setBusy(true)
    try {
      const r = await api.clinic.saveAppointmentDetails(appt.id, d)
      // «إجراء فقط» الحاضر لم يدفع شيئاً، فصار عليه الآن ما لا يذكره سند الحضور
      const feeNowDue = d.visit_type && isProcedureOnly(appt) && appt.status === 'arrived'
      onToast(feeNowDue ? 'صارت زيارة عادية — خذي الكشفية وأعيدي طباعة البطاقة' : r?.message || 'حُفظت التعديلات', 'success'); onChanged()
      setEditingForm(false)
      // «بانتظار الحضور» ⇒ «حاضر» من هذه اللوحة مسارُ حضورٍ كغيره.
      // was_first_arrival من الخادم يمنع الطباعة الثانية عند التبديل ذهاباً وإياباً.
      if (r?.was_first_arrival && onArrived) onArrived({ ...appt, ...(r || {}) }, r)
    } catch (ex) { onToast(ex.message) } finally { setBusy(false) }
  }

  // «عادية» ↔ «إجراء فقط» تُغلق بعد القبض أو الدخول أو الإجراء — معاينة ↔ مراجعة كما كانتا
  const kindLock = visitKindLockReason(appt)
  const crossesKind = (type) => (type === PROCEDURE_ONLY) !== isProcedureOnly(appt)
  const missing = missingOf(appt)
  const age = appt.birth_year ? Number(String(session.server_today).slice(0, 4)) - Number(appt.birth_year) : null
  const facts = [
    ['الاسم الثلاثي', appt.full_name],
    ['العمر', age != null && age >= 0 ? <>{age} سنة <span className="muted">({appt.birth_year})</span></> : null],
    ['الجنس', GENDERS[appt.gender]],
    ['الموبايل', appt.mobile ? <span dir="ltr">{appt.mobile}</span> : null],
    ['نوع الزيارة', <>{isProcedureOnly(appt) ? <ProcedureOnlyBadge appt={appt} /> : (VISIT_TYPES[appt.visit_type] || appt.visit_type)}
      {appt.followup_override_by && (
        <span className="badge warn sm" style={{ marginInlineStart: 6 }} title={appt.followup_override_reason || ''}>تجاوز</span>
      )}</>],
    ['الأولوية', PRIORITIES[appt.priority] || 'عادي'],
  ]
  const info = [
    // نمط الحضور: رقم الحجز والوقت التقريبي المُعطى عنده (رقم الدور في الرأس)
    ...(isAttendanceSession(session) ? [
      ['رقم الحجز', String(appt.queue_number), null],
      ['الوقت التقريبي', fmtTimeOfDay(appt.estimated_time), 'ltr'],
    ] : []),
    // رمز الوصول هنا دائماً: حين تُعطَّل بطاقة الحجز لا يُعرض الرمز في أي مكان آخر،
    // والمريض قد يطلبه لاحقاً لمتابعة دوره من «دوري».
    ['رمز الوصول', appt.access_code, 'ltr'],
    // رمز البطاقة يظهر حين تكون البطاقة مفعَّلة فقط — وإلّا فهو سطرٌ بلا معنى
    ...(session.show_booking_ticket && appt.ticket_code ? [['رمز البطاقة', appt.ticket_code, 'ltr']] : []),
    ['طريقة الحجز', appt.booking_type === 'online' && appt.online_mobile
      ? <>{BOOKING_TYPES.online} <span className="muted">من الرقم <bdi dir="ltr">{appt.online_mobile}</bdi></span></>
      : (BOOKING_TYPES[appt.booking_type] || appt.booking_type), null],
    ['وقت الحجز', appt.booked_at ? fmtClock(appt.booked_at) : '—', 'ltr'],
    ['وقت الحضور', appt.arrived_at ? fmtClock(appt.arrived_at) : '—', 'ltr'],
  ]

  return (
    <section className="card visit-patient">
      <h3 className="visit-card-head">
        بيانات المريض <MissingBadge appt={appt} />
        {editable && !editingForm && (
          <button className="ghost visit-card-btn" onClick={() => { setForm(base()); setEditingForm(true) }}>تعديل</button>
        )}
      </h3>

      {/* ★ التعديل شباكٌ مركّز (2026-11-18: «ما حبيته… بيطوّل ومش مركّز»): نافذةٌ بعمودين على اللابتوب،
          وورقةٌ من تحت على الموبايل (BottomSheet)؛ الخانة الناقصة بإطارٍ برتقاليّ، والحفظ ثابتٌ تحت */}
      {editingForm && (
        <BottomSheet title="تعديل بيانات المريض" subtitle={appt.full_name}
          onClose={() => { if (!busy) { setForm(base()); setEditingForm(false) } }}
          footer={(
            <div className="pe-foot">
              <button disabled={busy || !hasChanges} onClick={save}>{busy ? 'يُحفظ…' : 'حفظ التعديلات'}</button>
              <button className="ghost" disabled={busy} onClick={() => { setForm(base()); setEditingForm(false) }}>إلغاء</button>
              {!hasChanges && <span className="pe-hint">ما في تعديل بعد</span>}
            </div>
          )}>
          <div className="pe-grid">
            <label className="pe-field">
              <span>الاسم الثلاثي</span>
              <input value={form.full_name} onChange={set('full_name')} disabled={fieldsFrozen} autoFocus />
            </label>
            <label className={`pe-field${!form.mobile ? ' is-missing' : ''}`}>
              <span>الموبايل</span>
              <MobileInput value={form.mobile} onChange={(v) => setForm((f) => ({ ...f, mobile: v }))} disabled={fieldsFrozen} />
            </label>
            <label className={`pe-field${!form.birth_year ? ' is-missing' : ''}`}>
              <span>سنة الميلاد {!form.birth_year && <em>ناقصة</em>}</span>
              <input value={form.birth_year} onChange={set('birth_year')} dir="ltr" inputMode="numeric" placeholder="مثلاً 1985" disabled={fieldsFrozen} />
            </label>
            <div className={`pe-field${!form.gender ? ' is-missing' : ''}`}>
              <Choice label="الجنس" badge={!form.gender && <em>ناقص</em>} value={form.gender} disabled={fieldsFrozen}
                options={[['male', 'ذكر'], ['female', 'أنثى']]} onChange={(v) => setForm((f) => ({ ...f, gender: v }))} />
            </div>
            <div className="pe-field">
              <Choice label="نوع الزيارة" value={form.visit_type} disabled={fieldsFrozen}
                options={Object.entries(VISIT_TYPES).map(([k, v]) => [k, k === PROCEDURE_ONLY ? 'إجراء فقط' : v, !!kindLock && crossesKind(k)])}
                hint={kindLock ? `${kindLock} — لا تغيير بين «عادية» و«إجراء فقط»` : null}
                onChange={(v) => setForm((f) => ({ ...f, visit_type: v }))} />
            </div>
            <div className="pe-field">
              <span className="vf-label">الأولوية</span>
              <Combobox id="pe-priority" value={form.priority}
                options={[['normal', 'عادي'], ['urgent', 'إسعافي'], ['elderly', 'كبير بالعمر'], ['infant', 'رضيع']].map(([value, label]) => ({ value, label }))}
                onChange={(v) => setForm((f) => ({ ...f, priority: v }))} />
            </div>
            <label className="pe-field pe-wide">
              <span>ملاحظة الحجز (اختيارية)</span>
              <input value={form.reason} onChange={set('reason')} disabled={fieldsFrozen} placeholder="مثلاً: يحتاج كرسي" />
            </label>
          </div>
        </BottomSheet>
      )}
      {(
        <>
          <dl className="appt-details-grid visit-facts">
            {facts.map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{v || <span className="muted">—</span>}</dd></div>
            ))}
            <div className="visit-facts-wide">
              <dt>ملاحظة الحجز</dt>
              <dd>{appt.reason || <span className="muted">لا ملاحظة</span>}</dd>
            </div>
          </dl>
          {/* البيانات الناقصة: سطرٌ يقول ما ينقص وزرٌّ يفتح النموذج عليه */}
          {missing.length > 0 && editable && !fieldsFrozen && (
            <p className="visit-empty">
              ينقص: {missing.map((f) => f.label).join('، ')}{' '}
              <button className="link-btn" onClick={() => { setForm(base()); setEditingForm(true) }}>أكمل البيانات</button>
            </p>
          )}
        </>
      )}

      <div className="ad-info visit-info">
        {info.map(([k, v, d]) => (
          <span key={k}><b>{k}</b> <span dir={d || undefined}>{v || '—'}</span></span>
        ))}
      </div>

      {!editable && (
        <p className="ad-readonly">
          {appt.status === 'postponed' ? 'الحجز مؤجَّل — عدّل الحجز الجديد.'
            : !canEditBooking(role) ? 'للاطّلاع فقط.'
            : 'التعديل في يوم الجلسة فقط — راجِع مشرف العيادات.'}
        </p>
      )}

      {/* «تغيير المريض» أُزيل بطلب المستخدم (2026-11-18: «ما بديها فكرة تغيير المريض أصلاً») */}
    </section>
  )
}

// ═══ السجل — مطويٌّ افتراضياً، ويُحمَّل حين يُفتح ═══
// المشرفة والمدير: الخط الزمني الكامل (من سجّل وعلّم حاضراً وأضاف…) بالصيغة نفسها التي
// في لوحة الجرد. والاستقبال سجلّ التعديلات كما كان — لا يراقب الموظفون بعضهم.
function HistoryCard({ appt, session, onToast }) {
  const { clinicRole: role } = useRole()
  const full = canSeeVisitAudit(role)
  const [open, setOpen] = useState(false)
  return (
    <section className="card visit-history">
      <h3 className="visit-card-head">
        <button className="visit-fold" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="visit-fold-icon" aria-hidden="true">{open ? '▾' : '◂'}</span>
          {full ? ' سجل الزيارة الكامل' : ' سجل التعديلات'}
        </button>
      </h3>
      {!open ? (
        <p className="visit-empty">
          {full ? 'قصة الزيارة: من فعل ماذا ومتى، من الحجز إلى الخروج — اضغط العنوان لعرضها.'
            : 'من غيّر ماذا ومتى على هذه الزيارة — اضغط العنوان لعرضه.'}
        </p>
      ) : full
        // المفتاح: كل تغيّرٍ في الزيارة (بثٌّ أو حفظ) يُعيد تحميل القصة وهي مفتوحة
        ? <VisitTimeline key={timelineKey(appt)} appointmentId={appt.id} sessionDay={session.session_day} />
        : <BookingHistory appt={appt} session={session} onToast={onToast} />}
    </section>
  )
}
const timelineKey = (a) => [a.status, a.priority, a.reason, (a.procedures || []).length,
  (a.procedures || []).filter((p) => p.removed_at).length, (a.referrals || []).length].join('|')

export default function VisitPage() {
  const { sessionId, id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [data, setData] = useState(null)
  const [loadErr, setLoadErr] = useState(null)
  const [toast, showToast] = useToast()
  const toastFor = (msg, kind) => showToast(msg, kind, kind === 'success' ? 3500 : 6000)

  // البيانات من مسار الطابور نفسه — الحقول التي كانت تقرؤها اللوحة القديمة بلا زيادة
  const load = () => api.clinic.queue(sessionId).then((d) => { setData(d); setLoadErr(null) })
    .catch((e) => {
      if (data) showToast(`تعذّر تحديث الزيارة — يُعاد المحاولة تلقائياً (${e.message})`)
      else setLoadErr(e.message)
    })
  useEffect(() => { load() }, [sessionId, id]) // eslint-disable-line
  // فوريّ: حالةٌ أو إجراءٌ أو إحالةٌ من جهازٍ آخر — والدوريّ في نمط الحضور شبكة أمان كالطابور
  const attendance = isAttendanceSession(data)
  usePolling(load, attendance)
  useStaffEvents(sessionId, load)

  const actions = useVisitActions({ data, load, showToast })
  // الرجوع إلى حيث جاء (الطابور بموضعه) — ومن رابطٍ مباشر إلى طابور جلسته
  const back = () => (location.state?.from ? navigate(-1) : navigate(`/clinic/session/${sessionId}`))

  if (!data) return loadErr ? (
    <div className="load-failed">
      <p className="error">{loadErr}</p>
      <button className="ghost" onClick={load}>إعادة المحاولة</button>
    </div>
  ) : <p className="empty">جارٍ التحميل…</p>

  const appt = data.appointments.find((a) => String(a.id) === String(id))
  if (!appt) return (
    <div className="card visit-missing">
      <h3>الزيارة غير موجودة في هذه الجلسة</h3>
      <p className="visit-empty">ربما الرابط قديم، أو نُقل الحجز.</p>
      <button className="ghost" onClick={back}>→ رجوع إلى الدور</button>
    </div>
  )

  const liveCount = (appt.procedures || []).filter((l) => !l.removed_at).length
  return (
    <div className="visit-page">
      <VisitHeader appt={appt} data={data} actions={actions} onBack={back} onChanged={load} onToast={toastFor}
        onDone={(msg) => { toastFor(msg, 'success'); load() }} onError={(msg) => { toastFor(msg); load() }} />
      {toast}
      {actions.dialogs}

      <div className="visit-grid">
        <div className="visit-col">
          <PaymentCard appt={appt} session={data} onToast={toastFor} />
          <PatientCard appt={appt} session={data} onChanged={load} onToast={toastFor} onArrived={actions.autoPrint} />
        </div>
        <div className="visit-col">
          <section className="card visit-procs">
            <h3>الإجراءات {liveCount > 0 && <span className="muted">({liveCount})</span>}</h3>
            <AppointmentProcedures appt={appt} session={data} onChanged={load} onToast={toastFor} />
          </section>
          <section className="card visit-refs">
            <h3>الإحالات {(appt.referrals || []).length > 0 && <span className="muted">({appt.referrals.length})</span>}</h3>
            <ReferralSection appt={appt} session={data} onChanged={load} onToast={toastFor} />
          </section>
        </div>
      </div>

      <HistoryCard appt={appt} session={data} onToast={toastFor} />
    </div>
  )
}

// ═══ إحالات الزيارة — عند الحجز أو الحضور، وتُعدَّل قبل نهاية يوم الجلسة ═══
// حتى سطرين بلا تداخل: كل سطر الجهة · النوع والقيمة · النطاق · خصمه الفعليّ · تعديل · حذف،
// و«+ إحالة» يختفي حين تكتمل التغطية. الاستقبال في يوم الجلسة، والمشرف أي وقت (الخادم هو
// الحارس). كل حفظٍ يُعيد الخادمُ به الحساب — والطابور يُحدَّث من ردّه لا من حساب الواجهة.
function ReferralSection({ appt, session, onChanged, onToast }) {
  const { clinicRole: role } = useRole()
  const dlg = useDialogs()
  const list = appt.referrals || []
  const [editing, setEditing] = useState(null)   // مسوّدة: جديدة (بلا id) أو تعديل إحالةٍ قائمة
  const [busy, setBusy] = useState(false)
  const { options, err: optionsErr } = useReferralOptions(!!editing)

  const dayOk = role === 'clinic_admin' || session.session_day === session.server_today
  const canEdit = canEditReferral(role) && dayOk && !['cancelled', 'postponed'].includes(appt.status)
  const liveLines = (appt.procedures || []).filter((l) => !l.removed_at)
  const amounts = { fee: appt.fee, lines: liveLines.map((l) => ({ id: l.id, price: l.price })) }
  const original = Number(appt.fee || 0) + liveLines.reduce((s, l) => s + Number(l.price || 0), 0)
  // البطاقة طُبعت قبل التعديل؟ فمبلغها قديم — نقولها صراحةً بدل أن يدفع المريض الأصل
  const printedNote = appt.first_arrived_at ? ' — البطاقة طُبعت قبلها: أعِد طباعتها بالمبلغ الجديد' : ''

  const others = editing ? list.filter((r) => r.id !== editing.id) : list
  const scopes = availableScopes(others.map((r) => r.discount_scope))
  const draft = editing ? draftDiscount(editing, amounts) : null
  // الملخّص الحيّ أثناء التعديل: الإحالات الأخرى بخصمها الفعليّ + المسوّدة بحسابها
  const shownDiscount = editing
    ? others.reduce((s, r) => s + r.actual_discount, 0) + draft.total
    : appt.referral_discount

  const save = async () => {
    setBusy(true)
    try {
      if (editing.id) await api.clinic.updateReferral(appt.id, editing.id, referralPayload(editing))
      else await api.clinic.addReferral(appt.id, referralPayload(editing))
      onToast(`${editing.id ? 'عُدّلت الإحالة' : 'سُجّلت الإحالة'}${printedNote}`, 'success')
      setEditing(null); onChanged()
    } catch (ex) { onToast(ex.message) } finally { setBusy(false) }
  }
  const remove = async (r) => {
    const ok = await dlg.confirm({ title: 'حذف الإحالة',
      body: `حذف إحالة «${r.source_name}» (${DISCOUNT_SCOPES[r.discount_scope]}) عن ${appt.full_name || 'هذا الحجز'}؟`,
      confirmLabel: 'حذف', cancelLabel: 'تراجع', danger: true })
    if (!ok) return
    setBusy(true)
    try { await api.clinic.removeReferral(appt.id, r.id); onToast(`حُذفت الإحالة${printedNote}`, 'success'); onChanged() }
    catch (ex) { onToast(ex.message) } finally { setBusy(false) }
  }

  if (!list.length && !editing && !canEdit) return <p className="visit-empty">لا إحالة على هذه الزيارة.</p>
  const canAdd = canEdit && !editing && !coverageFull(list.map((r) => r.discount_scope))
  return (
    <div className="ad-referral">
      {!list.length && !editing && (
        <p className="visit-empty">لا إحالة على هذه الزيارة — سجّلها إن جاء المريض بورقة إحالة.</p>
      )}
      {list.map((r) => (editing?.id === r.id ? null : (
        <div key={r.id} className="ad-ref-line">
          <span>
            {r.source_name} · {amountText(r)} · {DISCOUNT_SCOPES[r.discount_scope]}
            {r.referral_doc_number && <> · الورقة <span dir="auto">{r.referral_doc_number}</span></>}
            {' · '}خصمها <strong>{fmtMoney(r.actual_discount)}</strong>
            {r.waiting_for_procedures && <span className="ref-waiting"> — ما في إجراءات بعد، رح يتفعّل أوّل ما ينضاف إجراء</span>}
            {r.referral_note && <span className="muted"> — {r.referral_note}</span>}
          </span>
          {canEdit && !editing && (
            <span className="ad-ref-actions">
              <button className="link-btn" disabled={busy} onClick={() => setEditing(draftFromReferral(r))}>تعديل</button>
              <button className="link-btn" disabled={busy} onClick={() => remove(r)}>حذف</button>
            </span>
          )}
        </div>
      )))}
      {editing && (
        <div className="ad-ref-edit">
          <ReferralRow value={editing} onChange={setEditing} scopes={scopes} options={options} optionsErr={optionsErr}
            keep={editing.id ? (() => { const r = list.find((x) => x.id === editing.id); return { id: r.referral_source_id, name: r.source_name } })() : null}
            discount={draft} disabled={busy} />
          <div className="ad-actions">
            <button disabled={busy || !referralReady(editing)} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ الإحالة'}</button>
            <button className="ghost" disabled={busy} onClick={() => setEditing(null)}>إلغاء</button>
          </div>
        </div>
      )}
      {canAdd && (
        <button className="ghost ref-add" onClick={() => setEditing(blankReferral(availableScopes(list.map((r) => r.discount_scope))[0]))}>
          + إحالة</button>
      )}
      {(list.length > 0 || editing) && <ReferralTotals original={original} discount={shownDiscount} />}
    </div>
  )
}

// ═══ تغيير المريض — اختير الخطأ عند الحجز ═══
// يُربط هذا الحجز وحده بمريضٍ آخر؛ سجلّ المريض الحالي لا يُمَسّ. بسببٍ إلزامي.
// البحث كالحجز (2026-11-14): قائمةٌ منسدلة وهي تكتب، أسماءٌ فقط، والكبس على الاسم يربطه
// (patient_id). و«مريض جديد» باسمٍ مطابقٍ لمسجَّل ممنوع (الخادم 409 NAME_EXISTS)، وباسمٍ مشابه يُسأل عنه أولاً.
function SwapPatient({ appt, onToast, onDone, onCancel }) {
  const [search, setSearch] = useState('')
  const finder = usePatientSearch()
  const [newPt, setNewPt] = useState({ full_name: '', mobile: '' })
  const [sameName, setSameName] = useState(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const reasonOk = reason.trim().length >= 3
  const onSearch = (v) => { setSearch(v); finder.byName(v) }
  const choose = (p) => { if (!reasonOk) { onToast('اكتب سبب التغيير أولاً'); return } link({ patient_id: p.id }) }

  const link = async (body) => {
    setBusy(true)
    try { await api.clinic.changePatient(appt.id, { ...body, reason: reason.trim() })
      onToast('تغيّر المريض', 'success'); onDone() }
    catch (ex) {
      if (ex.data?.code === 'SAME_NAME_EXISTS') setSameName({ matches: [...(ex.data.matches || []), ...(ex.data.similar || [])] })
      else if (blockedName(ex)) setSameName({ matches: blockedName(ex), blocked: true, message: ex.data.code === 'NAME_EXISTS' ? null : ex.message })
      else onToast(ex.message)
    } finally { setBusy(false) }
  }
  const linkNew = (extra = {}) => {
    if (mobileError(newPt.mobile)) { onToast(mobileError(newPt.mobile)); return }
    link({ full_name: newPt.full_name, mobile: cleanMobile(newPt.mobile), ...extra })
  }

  return (
    <div className="ad-swap">
      <div className="ad-swap-row">
        <input placeholder="سبب التغيير (إلزامي)…" value={reason} onChange={(e) => setReason(e.target.value)} />
        <input placeholder="اكتب اسم المريض الصحيح…" value={search}
          onChange={(e) => onSearch(e.target.value)} {...finder.inputProps(choose)} />
        <button className="ghost" onClick={onCancel}>إغلاق</button>
      </div>
      <PatientDropdown search={finder} onPick={choose} disabled={busy || !reasonOk}
        note={reasonOk ? null : 'اكتب سبب التغيير أولاً، ثمّ اختر الاسم'} />
      {finder.noMatch && <p className="ad-readonly">لا أحد بهذا الاسم — أنشئ مريضاً جديداً:</p>}
      <div className="ad-swap-row">
        <input placeholder="اسم مريض جديد (ثلاثي)" value={newPt.full_name}
          onChange={(e) => { setSameName(null); setNewPt((f) => ({ ...f, full_name: e.target.value })) }} />
        <MobileInput placeholder="موبايله (اختياري)" value={newPt.mobile}
          onChange={(v) => setNewPt((f) => ({ ...f, mobile: v }))} />
        <button className="ghost" disabled={busy || !reasonOk || !newPt.full_name.trim()}
          onClick={() => linkNew()}>مريض جديد</button>
      </div>
      <SameNameConfirm key={sameName ? 'open' : 'closed'} matches={sameName?.matches} blocked={sameName?.blocked} message={sameName?.message}
        disabled={busy || !reasonOk}
        onPick={(c) => { setSameName(null); link({ patient_id: c.id }) }}
        onConfirm={(year) => { setSameName(null); linkNew({ confirm_new_patient: true, birth_year: year }) }} />
    </div>
  )
}

// ═══ سجلّ تعديلات الحجز — يُفتح بالضغط لا تلقائياً ═══
const EDIT_FIELD_LABELS = {
  status: 'الحالة', patient_id: 'المريض', visit_type: 'نوع الزيارة', fee: 'الأجر', referral: 'الإحالة',
  priority: 'الأولوية', slot_time: 'الخانة الزمنية',
  'patient.full_name': 'اسم المريض', 'patient.mobile': 'الموبايل',
  'patient.gender': 'الجنس', 'patient.birth_year': 'سنة الميلاد',
  reason: 'ملاحظة الحجز',
}
const EDIT_VALUE_LABELS = {
  ...APPOINTMENT_STATUSES, ...VISIT_TYPES,
  normal: 'عادي', urgent: 'إسعافي', elderly: 'كبير بالعمر', infant: 'رضيع',
  male: 'ذكر', female: 'أنثى',
}
const editValue = (v) => (v == null || v === '' ? '—' : (EDIT_VALUE_LABELS[v] || v))

function BookingHistory({ appt, session, onToast }) {
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let alive = true
    api.clinic.appointmentHistory(appt.id)
      .then((r) => { if (alive) setRows(r) })
      .catch((e) => { if (alive) { setRows([]); onToast(e.message) } })
    return () => { alive = false }
  }, [appt.id]) // eslint-disable-line

  if (!rows) return <p className="ad-readonly">جارٍ التحميل…</p>
  if (rows.length === 0) return <p className="ad-readonly">لا تعديلات على هذا الحجز.</p>
  return (
    <table className="ad-history">
      <tbody>
        {rows.map((h) => (
          <tr key={h.id}>
            <td>{EDIT_FIELD_LABELS[h.field] || h.field}</td>
            <td><span className="muted">{editValue(h.old_value)}</span> ← <strong>{editValue(h.new_value)}</strong></td>
            <td className="muted">
              {h.changed_by_name || '—'} <span dir="ltr">{whenAt(h.changed_at, session.session_day)}</span>
              {h.reason && <em> — {h.reason}</em>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}


// وقت الإضافة/الإزالة: الساعة وحدها إن كانت في يوم الجلسة، وإلا بالتاريخ (تصحيحٌ متأخّر)
const whenAt = (ts, sessionDay) => {
  const day = new Date(ts).toLocaleDateString('en-CA')
  return day === sessionDay ? fmtClock(ts) : `${day} ${fmtClock(ts)}`
}

// ═══ إجراءات الحجز وموادّها ═══
// تُضاف بعد دخول المريض فقط (قيد الكشف أو انتهى). السعر من الكتالوج ولا يُعدَّل هنا.
// الاستقبال في يوم الجلسة وحده، ومسؤول العيادات أي وقت — والخادم هو الحارس، والإخفاء هنا
// يقول السبب بدل زرٍّ يُرفض. الإزالة بسبب إلزامي، والمُزال يبقى ظاهراً مشطوباً بأثره.
//
// ★ المواد: الممرّضة تُملي ما استُعمل، والاستقبال يختاره من الكتالوج كاملاً بكمّيته.
//   إجراءٌ بلا مواد (إيكو) طبيعيّ تماماً. ولا سعر مادة ولا تقسيم هنا — الخادم يحسبهما
//   لحظة الحفظ ولا يرسلهما للاستقبال أصلاً.
// ★ الرصيد لا يمنع الحفظ أبداً: إن أخذ الحفظُ مادةً إلى السالب يُرجع الخادم stock_warnings،
//   فيبقى التحذير ظاهراً حتى يُغلق (لا toast يفوت). المشرفة تُدعى لتسجيل شراء أو جرد،
//   والاستقبال — ولا صلاحية له على المخزون — يُدعى لإبلاغها.

// «رصيد «جبس» الحالي ٣ علبة — هذا الاستهلاك سيأخذه للسالب. …»
function stockWarningText(w, isSupervisor) {
  const bal = <bdi dir="ltr">{fmtQty(w.balance)}</bdi>
  const act = isSupervisor ? 'سجّلي شراء أو تسوية جرد.' : 'أبلغي مشرفة العيادات لتسجّل شراءً أو تسوية جرد.'
  return w.balance < 0
    ? <>رصيد «{w.name}» الحالي {bal} {w.unit} (سالب أصلاً) — هذا الاستهلاك يزيده نقصاً. {act}</>
    : <>رصيد «{w.name}» الحالي {bal} {w.unit} — هذا الاستهلاك سيأخذه للسالب. {act}</>
}

function StockWarnings({ items, isSupervisor, onClose }) {
  return (
    <div className="warn-box stock-warn" role="alert">
      <ul>
        {items.map((w) => <li key={w.material_id}>{stockWarningText(w, isSupervisor)}</li>)}
      </ul>
      <button type="button" className="ghost" onClick={onClose}>حسناً</button>
    </div>
  )
}

// ═══ رفض الإضافة: يبقى ظاهراً حتى تُغيَّر المحاولة (لا toast يفوت) ═══
// «بلا قاعدة» أهمّها: الخادم يرفض إجراءً لدكتورٍ بلا قاعدة حصص، والمشرفة تُدعى لتسجيلها من بروفايله.
function AddError({ err, doctorId, isSupervisor, onClose }) {
  return (
    <div className="warn-box proc-add-error" role="alert">
      <p>{err.message}</p>
      {err.code === 'DOCTOR_NO_SHARE_RULE' && isSupervisor && doctorId && (
        <Link to={`/clinic/doctors/${doctorId}`}>سجّلي قاعدة الدكتور من بروفايله ←</Link>
      )}
      {err.code === 'PROCEDURE_NO_SPLIT' && isSupervisor && (
        <Link to="/clinic/procedures">حدّدي حصّة الدكتور من صفحة الإجراءات ←</Link>
      )}
      <button type="button" className="ghost" onClick={onClose}>حسناً</button>
    </div>
  )
}

// ═══ ملخّص توزيع آخر إضافة — للمشرفة وحدها (الخادم لا يرسل التقسيم لغيرها) ═══
// المستهلكات بندٌ للقراءة من قيمة نوع الإجراء؛ تعديلها الاستثنائي من «المراجعة» بسبب.
// الإصدار 3: الأجرة تُقسم والمواد فوقها — «على المريض» = الأجرة + المواد + المستهلكات
function SplitSummary({ s, onClose }) {
  const counted = Number(s.materials_cost) - Number(s.consumables_cost || 0)
  const v3 = s.fee_snapshot != null
  return (
    <div className="split-summary" role="status">
      <strong>«{s.name}» — التوزيع</strong>
      <dl>
        {v3 && <div><dt>على المريض</dt><dd>{fmtMoney(s.price_snapshot)}</dd></div>}
        <div><dt>{v3 ? 'الأجرة' : 'السعر'}</dt><dd>{fmtMoney(v3 ? s.fee_snapshot : s.price)}</dd></div>
        <div><dt>المواد</dt><dd>{fmtMoney(counted)}</dd></div>
        <div><dt>المستهلكات</dt><dd>{fmtMoney(s.consumables_cost || 0)}</dd></div>
        <div><dt>الدكتور</dt><dd>{fmtMoney(s.doctor_share)}</dd></div>
        <div><dt>الشفاء</dt><dd>{fmtMoney(s.shifa_share)}</dd></div>
      </dl>
      {(s.warnings || []).length > 0 && <p className="share-warn">⚠ {s.warnings.join(' · ')}</p>}
      <button type="button" className="ghost" onClick={onClose}>إغلاق</button>
    </div>
  )
}

// «دافع 150 كشفية، خذي 50»
const swapText = (r) => `دافع ${fmtMoney(r.fee_swapped.paid)} كشفية، ${diffText(Number(r.price_snapshot) - r.fee_swapped.paid)}`

function AppointmentProcedures({ appt, session, onChanged, onToast }) {
  const { clinicRole: role, user } = useRole()
  const { since: feeMode } = useFeeMode()
  const [catalog, setCatalog] = useState(null)
  const [matCatalog, setMatCatalog] = useState(null)
  const [pick, setPick] = useState('')
  const [newMats, setNewMats] = useState([])
  const [newCons, setNewCons] = useState(0)        // عدّاد المستهلكات للإضافة (بعد القلبة)
  const [newQty, setNewQty] = useState(1)          // العدد للإضافة (بعد القلبة) — «× 4»
  const [usualAuto, setUsualAuto] = useState(false) // المعبّأ ما زال المعتاد كما هو ⇒ يتبع العدد
  const [qtyEdit, setQtyEdit] = useState(null)     // { id, qty } — تصحيح عدد سطرٍ غير مقبوض
  const [editCons, setEditCons] = useState(0)      // وللسطر الجاري تعديله
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(null)   // id السطر الجاري إزالته
  const [reason, setReason] = useState('')
  const [editing, setEditing] = useState(null)     // id السطر الجاري تعديل موادّه
  const [editMats, setEditMats] = useState([])
  const [stockWarns, setStockWarns] = useState([])   // من ردّ آخر حفظ — يبقى حتى «حسناً»
  const [addErr, setAddErr] = useState(null)          // {message, code} — رفض الإضافة، يبقى حتى «حسناً»
  const [split, setSplit] = useState(null)            // ملخّص توزيع آخر حفظ (للمشرفة)
  const isSupervisor = role === 'clinic_admin'
  const lines = appt.procedures || []
  // «حاضر» أيضاً: الدفع المسبق قبل دخوله (المريض أمام الاستقبال يدفع الآن). و«بانتظار العودة»
  // دخل على الطبيب ثمّ خرج مؤقتاً — والقطرة نفسها إجراءٌ يُضاف وهو في الصالة
  const entered = ['arrived', 'in_service', WAITING_RETURN, 'done'].includes(appt.status)
  // ★ وقبل الحضور (2026-11-28): «بس يكبس حضر، إذا في إجراء يطالع قيمته» — يُضاف والمريض بانتظار الحضور،
  //   ويُقبض ويُطبع مع الكشفية بوصلٍ واحد عند «حضر». وإن لم يحضر (أو أُلغي/أُجّل) يُزال تلقائياً.
  const beforeArrival = appt.status === 'waiting'
  const dayOk = role === 'clinic_admin' || session.session_day === session.server_today
  const canEdit = canEditAppointmentProcedures(role) && (entered || beforeArrival) && dayOk
  // الإزالة: المشرفة كلّ سطر؛ الاستقبال ما أضافته هي في يوم الجلسة (ولو مدفوعاً — تصحيح غلطها)
  const canRemove = (l) => role === 'clinic_admin'
    || (role === 'clinic_reception' && dayOk && String(l.added_by) === String(user?.id))
  const [paying, setPaying] = useState(null)
  const markPaid = async (line) => {
    setPaying(line.id)
    try {
      const r = await api.clinic.markProcedurePaid(appt.id, line.id)
      onToast(`تمت محاسبة «${line.name}»${r.fee_swapped ? ` — ${swapText(r)}` : ''}`, 'success'); onChanged()
    } catch (ex) { onToast(ex.message) }
    finally { setPaying(null) }
  }

  useEffect(() => {
    if (!canEdit || catalog) return
    // ═══ الترشيح باختصاص **دكتور الحجز** ═══
    // الاستقبال يضيف لمريض دكتورٍ بعينه، فالقائمة قائمتُه. والخادم يرشّح
    // ويمنع أيضاً — الواجهة تُخفي وحدها لا تحرس.
    // والمشرف يرى الكلّ: قد يضيف خارج الاختصاص لحالةٍ استثنائية، ويُعلَّم السطر.
    const forDoctor = role === 'clinic_admin' ? null : session.doctor_id
    api.clinic.procedures(forDoctor).then((r) => setCatalog(r.filter((p) => p.is_active)))
      .catch((e) => onToast(e.message))
    // كتالوج المواد كاملاً، المفعَّل المعدود وحده (المعطَّلة والاستهلاكية تختفيان من البحث —
    // الخادم يرشّحهما للاستقبال، والمشرفة تتسلّم الكتالوج كلّه بنوعه)
    api.clinic.materials().then((r) => setMatCatalog(r.filter((m) => m.is_active !== false && m.material_kind !== 'consumable')))
      .catch((e) => onToast(e.message))
  }, [canEdit])

  const activeIds = new Set(lines.filter((l) => !l.removed_at).map((l) => String(l.procedure_id)))
  const choices = (catalog || []).filter((p) => !activeIds.has(String(p.id)))
  const chosen = choices.find((p) => String(p.id) === pick)
  // بعد القلبة: المريض يدفع الأجرة + المستهلكات + المواد بسعر بيعها — تُعرض قبل الحفظ
  const chosenCons = chosen && feeMode ? newCons : 0
  const newMatsValue = chosen && feeMode ? materialsValue(newMats, matCatalog) : 0
  const chosenQty = chosen && feeMode ? newQty : 1
  const chosenFee = chosen ? Number(chosen.price) * chosenQty : 0
  const chosenTotal = chosen ? chosenFee + chosenCons + newMatsValue : 0

  const add = async () => {
    if (!chosen || !qtyValid(newMats)) return
    setBusy(true); setAddErr(null)
    try {
      const r = await api.clinic.addAppointmentProcedure(appt.id, chosen.id, toPayload(newMats), feeMode ? newCons : 0, chosenQty)
      setStockWarns(r.stock_warnings || [])
      setSplit(r.doctor_share !== undefined ? { ...r, name: chosen.name, price: chosen.price } : null)
      const withMats = newMats.length ? ` + ${newMats.length} ${newMats.length === 1 ? 'مادة' : 'مواد'}` : ''
      const label = `«${chosen.name}${chosenQty > 1 ? ` (${timesText(chosenQty)})` : ''}»`
      onToast(r.fee_swapped?.paid ? `أُضيف ${label} بدل الكشفية — ${swapText(r)}`
        : beforeArrival ? `أُضيف ${label} — ${fmtMoney(r.price_snapshot)}، يُطبع ويُقبض مع الكشفية عند «حضر»`
        : r.fee_snapshot != null
        ? `أُضيف ${label} — على المريض ${fmtMoney(r.price_snapshot)}`
        : `أُضيف «${chosen.name}» — ${fmtMoney(chosen.price)}${withMats}`, 'success')
      setPick(''); setNewMats([]); setNewCons(0); setNewQty(1); setUsualAuto(false); onChanged()
    } catch (ex) { setAddErr({ message: ex.message, code: ex.data?.code }) }
    finally { setBusy(false) }
  }
  const remove = async (line) => {
    if (!reason.trim()) return
    setBusy(true)
    try {
      const r = await api.clinic.removeAppointmentProcedure(appt.id, line.id, reason.trim())
      onToast(`أُزيل «${line.name}»${r.fee_restored ? ` — رجعت الكشفية ${fmtMoney(r.fee_restored.fee)}` : ''}`, 'success'); setRemoving(null); setReason(''); onChanged()
    } catch (ex) { onToast(ex.message) }
    finally { setBusy(false) }
  }
  // تصحيح العدد قبل القبض (الدكتور كتب 4 والمريض عمل 3) — الخادم يعيد الأجرة والحصّتين من لقطة السطر
  const saveQty = async (line) => {
    if (!qtyEdit) return
    setBusy(true)
    try {
      const r = await api.clinic.setLineQuantity(appt.id, line.id, qtyEdit.qty)
      onToast(r.unchanged ? 'العدد كما هو' : `«${line.name.replace(/ × \d+$/, '')}» صار × ${qtyEdit.qty} — على المريض ${fmtMoney(r.price_snapshot)}`, 'success')
      setQtyEdit(null); onChanged()
    } catch (ex) { onToast(ex.message) }
    finally { setBusy(false) }
  }
  const startEdit = (line) => {
    setRemoving(null); setEditing(line.id)
    setEditMats((line.materials || []).map((m) => ({ ...m, qty: fmtQty(m.qty) })))
    setEditCons(Number(line.consumables || 0))
  }
  const saveEdit = async (line) => {
    if (!qtyValid(editMats)) return
    setBusy(true)
    try {
      // سطر «أجرة + مواد»: العدّاد يُرسَل معه (الاستقبال تقدّره كالمواد)
      const r = await api.clinic.setLineMaterials(appt.id, line.id, { materials: toPayload(editMats),
        ...(line.fee != null ? { consumables: editCons } : {}) })
      setStockWarns(r.stock_warnings || [])
      if (r.doctor_share !== undefined && !r.unchanged) setSplit({ ...r, name: line.name, price: line.price })
      // الإصدار 3: المواد على المريض — تغيُّرها يغيّر ما يدفعه. مقبوضٌ ⇒ اقبضي الفرق أو رُدّيه
      const pc = r.price_change
      if (pc && pc.paid) {
        const diff = Math.round((pc.new - pc.old) * 100) / 100
        onToast(`حُدّثت مواد «${line.name}» — المجموع صار ${fmtMoney(pc.new)} (كان ${fmtMoney(pc.old)}): `
          + (diff > 0 ? `اقبضي ${fmtMoney(diff)} من المريض` : `رُدّي ${fmtMoney(-diff)} للمريض`), 'warning', 10000)
      } else onToast(r.unchanged ? 'لا تغيير في المواد' : `حُدّثت مواد «${line.name}»${pc ? ` — المجموع ${fmtMoney(pc.new)}` : ''}`, 'success')
      setEditing(null); onChanged()
    } catch (ex) {
      // لم يُحفظ شيء: الكمّيات ترجع لآخر قيمةٍ محفوظة، والرسالة تقول ذلك
      setEditMats((line.materials || []).map((m) => ({ ...m, qty: fmtQty(m.qty) })))
      onToast(`${ex.message} — لم تُحفظ المواد، ورجعت الكمّيات لآخر قيمةٍ محفوظة`)
    }
    finally { setBusy(false) }
  }

  return (
    <div className="appt-procs">
      {stockWarns.length > 0 && (
        <StockWarnings items={stockWarns} isSupervisor={role === 'clinic_admin'} onClose={() => setStockWarns([])} />
      )}
      {split && <SplitSummary s={split} onClose={() => setSplit(null)} />}
      {lines.length === 0 ? (
        <p className="visit-empty">{!canEdit ? 'لا إجراءات على هذه الزيارة.'
          : beforeArrival ? 'لا إجراءات بعد — إن طلب المريض إجراءً أضيفيه الآن قبل «حضر»، فيُطبع مع الكشفية بوصلٍ واحد.'
          : 'لا إجراءات بعد — اختر الإجراء من القائمة وأضفه.'}</p>
      ) : (
        <table className="appt-procs-table rtable">
          <tbody>
            {lines.map((l) => (
              <Fragment key={l.id}>
                <tr className={l.removed_at ? 'proc-removed' : undefined}>
                  <td className="rt-title">
                    {l.name}
                    {/* أُضيف خارج اختصاص دكتوره بقرار المشرف — العلامة تُبقي الأثر */}
                    {l.off_specialty && (
                      <span className="badge warn" style={{ marginInlineStart: 5, fontSize: 10.5 }}
                        title="أُضيف خارج اختصاص الدكتور بقرار مشرف العيادات">خارج الاختصاص</span>
                    )}
                  </td>
                  <td className="num rt-badge">
                    {fmtMoney(l.price)}
                    {/* الإصدار 3: السعر = الأجرة + المواد — التفصيل تحت المبلغ */}
                    {l.fee != null && !l.removed_at && Number(l.price) !== Number(l.fee) && (
                      <small className="proc-fee-break">أجرة {Number(l.quantity) > 1 ? `${fmtMoney(Number(l.fee) / Number(l.quantity))} × ${timesText(l.quantity)}` : fmtMoney(l.fee)}
                        {Number(l.price) - Number(l.fee) - Number(l.consumables || 0) > 0 && <> + مواد {fmtMoney(Number(l.price) - Number(l.fee) - Number(l.consumables || 0))}</>}
                        {Number(l.consumables) > 0 && <> + مستهلكات {fmtMoney(l.consumables)}</>}</small>
                    )}
                    {/* الدفع: إجراء الطبيب «بانتظار المحاسبة» حتى يُقبض */}
                    {!l.removed_at && (l.paid_at
                      ? <span className="pay-badge is-paid" title={`قبضه ${l.paid_by_name || '—'}`}>مدفوع ✓</span>
                      : beforeArrival ? <span className="pay-badge is-pending-arrival">يُقبض عند «حضر»</span>
                      : <span className="pay-badge is-unpaid">بانتظار المحاسبة</span>)}
                  </td>
                  <td className="appt-procs-meta rt-full">
                    أضافه {l.added_by_name || '—'}{l.added_source === 'doctor' && ' (الطبيب)'} <span dir="ltr">{whenAt(l.added_at, session.session_day)}</span>
                    {l.removed_at && (
                      <span className="proc-removed-why">
                        أزاله {l.removed_by_name || '—'} <span dir="ltr">{whenAt(l.removed_at, session.session_day)}</span> — {l.removed_reason}
                      </span>
                    )}
                  </td>
                  <td className="rt-actions">
                    {!l.removed_at && !l.paid_at && !beforeArrival && canTakePayment(role) && removing !== l.id && (
                      <button className="pay-btn" disabled={paying === l.id} onClick={() => markPaid(l)}>تمت المحاسبة</button>
                    )}
                    {!l.removed_at && (canEdit || canRemove(l)) && removing !== l.id && editing !== l.id && (
                      <span className="proc-line-actions">
                        {canEdit && <button className="ghost" style={{ padding: '2px 10px', fontSize: 11.5 }}
                          onClick={() => startEdit(l)}>المواد</button>}
                        {/* العدد: قبل القبض وحده، وعلى «أجرة + مواد» (بعد القبض: إزالةٌ بسبب ثمّ إضافة) */}
                        {canEdit && l.fee != null && !l.paid_at && <button className="ghost" style={{ padding: '2px 10px', fontSize: 11.5 }}
                          onClick={() => { setEditing(null); setRemoving(null); setQtyEdit({ id: l.id, qty: Number(l.quantity) || 1 }) }}>كم مرّة؟</button>}
                        {canRemove(l) && <button className="ghost" style={{ padding: '2px 10px', fontSize: 11.5 }}
                          onClick={() => { setEditing(null); setRemoving(l.id); setReason('') }}>إزالة</button>}
                      </span>
                    )}
                    {removing === l.id && (
                      <span className="proc-remove-form">
                        <input value={reason} autoFocus placeholder="سبب الإزالة (إلزامي)" aria-label="سبب الإزالة"
                          onChange={(e) => setReason(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') remove(l) }} />
                        <button style={{ padding: '3px 10px', fontSize: 11.5 }} disabled={busy || !reason.trim()}
                          onClick={() => remove(l)}>تأكيد الإزالة</button>
                        <button className="ghost" style={{ padding: '3px 10px', fontSize: 11.5 }}
                          onClick={() => setRemoving(null)}>إلغاء</button>
                      </span>
                    )}
                  </td>
                </tr>
                {qtyEdit?.id === l.id && !l.removed_at && (
                  <tr className="proc-mats-row rt-sub">
                    <td colSpan={4}>
                      <QuantityStepper value={qtyEdit.qty} unitPrice={Number(l.fee) / (Number(l.quantity) || 1)}
                        onChange={(qty) => setQtyEdit({ id: l.id, qty })} disabled={busy} />
                      <div className="mat-actions">
                        <button disabled={busy} onClick={() => saveQty(l)}>حفظ</button>
                        <button className="ghost" disabled={busy} onClick={() => setQtyEdit(null)}>إلغاء</button>
                      </div>
                    </td>
                  </tr>
                )}
                {/* مواد السطر: بالاسم والكمّية — أو محرّرها إن فُتح */}
                {!l.removed_at && (editing === l.id ? (
                  <tr className="proc-mats-row rt-sub">
                    <td colSpan={4}>
                      <MaterialsEditor withPrice={!!feeMode} catalog={matCatalog} value={editMats} onChange={setEditMats} disabled={busy} saved={l.materials} />
                      {l.fee != null && <ConsumablesCounter value={editCons} onChange={setEditCons} disabled={busy} />}
                      <div className="mat-actions">
                        <button disabled={busy || !qtyValid(editMats)} onClick={() => saveEdit(l)}>حفظ المواد</button>
                        <button className="ghost" disabled={busy} onClick={() => setEditing(null)}>إلغاء</button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr className="proc-mats-row rt-sub">
                    <td colSpan={4} className="proc-mats-text">
                      {(l.materials || []).length
                        ? <>المواد: {materialsSummary(l.materials)}</>
                        : <span className="muted">بلا مواد</span>}
                      {l.fee != null && Number(l.consumables) > 0 && <> · مستهلكات {fmtMoney(l.consumables)}</>}
                    </td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      {canEditAppointmentProcedures(role) && (
        canEdit ? (
          <div className="proc-add-box">
            {/* منسدلةٌ مع بحث بثيم النظام (2026-11-18)، وبجانب كلّ إجراءٍ أجرته — والمواد تحته فوراً */}
            <div className="proc-add">
              <Combobox id="visit-proc-pick" value={pick}
                placeholder={catalog === null ? 'جارٍ التحميل…' : choices.length ? 'اختاري إجراءً… (اكتبي للبحث)' : 'لا إجراءات متاحة'}
                emptyText="لا إجراءات متاحة"
                options={choices.map((p) => ({ value: String(p.id), label: p.name, meta: fmtMoney(p.price) }))}
                onChange={(v) => {
                  // ★ المعتاد (2026-11-23): الإجراء يأتي بموادّه ومستهلكاته المعتادة، وتعدّلها قبل «إضافة»
                  const p = choices.find((c) => String(c.id) === v)
                  setPick(v); setAddErr(null); setNewQty(1)
                  setNewMats(usualMats(p)); setNewCons(feeMode ? usualCons(p) : 0); setUsualAuto(hasUsual(p))
                }} />
            </div>
            {/* المستهلكات المقدّرة لنوع الإجراء — للمشرفة وحدها (الخادم لا يرسلها للاستقبال): قراءةٌ فقط */}
            {chosen && isSupervisor && !feeMode && Number(chosen.consumables_cost) > 0 && (
              <p className="proc-add-consumables">
                المستهلكات المقدّرة لـ«{chosen.name}»: <strong>{fmtMoney(chosen.consumables_cost)}</strong> — تُطرح لصندوق العيادات
                مع المواد قبل حصّة الدكتور. (تعديلها على سطرٍ بعينه من «المراجعة»، بسبب.)
              </p>
            )}
            {addErr && <AddError err={addErr} doctorId={session.doctor_id} isSupervisor={isSupervisor} onClose={() => setAddErr(null)} />}
            {/* المواد بعد اختيار الإجراء: اختيارية — إجراءٌ بلا مواد يُضاف كما هو. ثمّ المبلغ و«إضافة» */}
            {chosen && (
              <div className="proc-add-mats">
                <div className="proc-add-head"><strong>{chosen.name}{chosenQty > 1 && ` (${timesText(chosenQty)})`}</strong><span>{fmtMoney(chosenFee)}</span></div>
                {/* العدد: الإجراء نفسه بالقعدة أكثر من مرّة (بعد القلبة) */}
                {feeMode && <QuantityStepper value={newQty} unitPrice={Number(chosen.price)} disabled={busy}
                  onChange={(q) => { setNewQty(q); if (usualAuto) { setNewMats(usualMats(chosen, q)); setNewCons(usualCons(chosen, q)) } }} />}
                {hasUsual(chosen) && <p className="usual-hint">{usualAuto ? 'المعتاد لهذا الإجراء — زيدي أو نقّصي أو احذفي حسب الحالة.' : 'عُدّل المعتاد لهذا المريض.'}</p>}
                <MaterialsEditor withPrice={!!feeMode} catalog={matCatalog} value={newMats} disabled={busy}
                  onChange={(m) => { setNewMats(m); setUsualAuto(false) }}
                  comboHint="أضيفي مادة: اكتبي اسمها للبحث، أو اكبسي لعرضها كلّها…" />
                {feeMode && <ConsumablesCounter value={newCons} onChange={(c) => { setNewCons(c); setUsualAuto(false) }} disabled={busy} />}
                <div className="proc-add-foot">
                  <span>على المريض <strong>{fmtMoney(feeMode ? chosenTotal : chosen.price)}</strong>
                    {feeMode && (chosenCons > 0 || newMatsValue > 0) && (
                      <small> — أجرة {fmtMoney(chosenFee)}{chosenCons > 0 && ` + مستهلكات ${fmtMoney(chosenCons)}`}{newMatsValue > 0 && ` + مواد ${fmtMoney(newMatsValue)}`}</small>
                    )}</span>
                  <button disabled={busy || !qtyValid(newMats)} onClick={add}>إضافة الإجراء</button>
                  {chosen.replaces_fee && !isProcedureOnly(appt) && (
                    <p className="proc-swap-note">بدل الكشفية — {beforeArrival ? 'تنلغى الكشفية ويدفع سعر الإجراء وحده'
                      : `دافع ${fmtMoney(appt.patient_fee ?? appt.fee)} كشفية، ${diffText(chosenTotal - Number(appt.patient_fee ?? appt.fee))}`}</p>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <p className="appt-procs-hint">
            {!entered && !beforeArrival ? 'لا تُضاف إجراءات لحجزٍ ملغى أو لم يحضر أو مؤجَّل.'
              : 'انتهى يوم هذه الجلسة — الإضافة والإزالة وتعديل المواد الآن لمسؤول العيادات.'}
          </p>
        )
      )}
    </div>
  )
}
