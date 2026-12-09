import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { addDays, api, dayLabel, fmtTime, todayLocal } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { canSeeCashReport } from '../permissions.js'
import { FlowModeTag } from '../attendance-ui.jsx'
import RoomBadge from '../components/RoomBadge.jsx'
import RoomPicker from '../components/RoomPicker.jsx'
import CloseSweepDialog from '../components/CloseSweepDialog.jsx'
import { Modal } from '../components/inventory/shared.jsx'
import { useToast } from '../action-feedback.jsx'
import { DayBar, Chevron } from '../components/PeriodBar.jsx'
import { nowHHMM, roomOccupants } from '../room-occupancy.js'
import { generateLabel, generateSummary } from '../generate-summary.js'

// من يرى قسم «دكاترة اليوم» والاعتذارات — يطابق APOLOGY_VIEWERS في الخادم.
// الاستقبال غائبٌ عمداً: المعتذر لا وجود له عنده ذلك اليوم.
const APOLOGY_VIEWERS = ['clinic_admin', 'board', 'super_admin', 'manager']


// ═══ نافذة الاعتذار — من داخل النظام لا من المتصفّح ═══
//
// prompt() وconfirm() نوافذُ المتصفّح: أزرارها بالإنكليزية، وخطّها خطّ النظام،
// وتكتب اسم الموقع فوقها، ولا تعرف الثيم الداكن. ناشزةٌ عن كل شاشات النظام.
//
// وهي تجمع الخطوتين في نافذةٍ واحدة: السبب أولاً، فإن ردّ الخادم بوجود حجوزات
// عُرضت أسماء المرضى وهواتفهم **داخل النافذة نفسها** — لا نافذةٌ ثانية تُفقد
// السياق، ولا سلسلةُ confirm متتابعة.
function ApologyDialog({ doctor, date, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [bookings, setBookings] = useState(null)   // غير null ⇒ مرحلة التأكيد

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const submit = async (confirmIt) => {
    setBusy(true); setErr(null)
    try {
      await api.clinic.apologize({
        doctor_id: doctor.doctor_id, date,
        reason: reason.trim() || null,
        ...(confirmIt ? { confirm: true } : {}),
      })
      onDone()
    } catch (ex) {
      // حجوزاتٌ قائمة: نعرضها ونطلب تأكيداً صريحاً. ولا يُلغى ولا يُنقل شيءٌ
      // تلقائياً — من يتّصل بالمرضى بشرٌ يقرّر.
      if (ex.data?.code === 'HAS_BOOKINGS') { setBookings(ex.data.bookings); setErr(ex.message) }
      else setErr(ex.message)
    } finally { setBusy(false) }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="apology-title">
        <h3 id="apology-title">تعليم «معتذر» — {doctor.doctor_name}</h3>
        <p className="subtitle" style={{ marginTop: 4 }}>
          لن يظهر على شاشة الصالة ولا في قوائم الاستقبال، ولن يُقبل حجزٌ عليه في هذا اليوم.
        </p>

        {!bookings ? (
          <>
            <div className="field" style={{ marginTop: 12 }}>
              <label htmlFor="apology-reason">السبب (اختياري)</label>
              <input id="apology-reason" autoFocus value={reason} maxLength={200}
                placeholder="مثلاً: سفر، أو ظرف طارئ"
                onChange={(e) => setReason(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !busy) submit(false) }} />
            </div>
            {err && <p className="error" style={{ marginTop: 10 }}>{err}</p>}
            <div className="bf-actions" style={{ marginTop: 16 }}>
              <button type="button" className="ghost" disabled={busy} onClick={onClose}>إلغاء</button>
              <button type="button" disabled={busy} onClick={() => submit(false)}>
                {busy ? 'جارٍ…' : 'تعليم معتذر'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="error" style={{ marginTop: 12 }}>{err}</p>
            <p className="subtitle" style={{ marginTop: 10 }}>
              لن يُلغى أيُّ حجز ولن يُنقل تلقائياً — اتّصل بهم أولاً:
            </p>
            <ul className="apology-bookings">
              {bookings.map((b) => (
                <li key={b.id}>
                  <span>{b.full_name}</span>
                  {b.mobile
                    ? <a href={`tel:${b.mobile}`} dir="ltr">{b.mobile}</a>
                    : <span className="muted">بلا رقم</span>}
                </li>
              ))}
            </ul>
            <div className="bf-actions" style={{ marginTop: 16 }}>
              <button type="button" className="ghost" disabled={busy} onClick={onClose}>تراجع</button>
              <button type="button" className="danger" disabled={busy} onClick={() => submit(true)}>
                {busy ? 'جارٍ…' : `تأكيد رغم ${bookings.length} حجزاً`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

// ═══ يوم «إجراءات فقط» (2026-11-30) ═══
// «أحياناً بيجي الدكتور بس بيعمل إجراءات… ما بياخد أجار اليوم، مو شي دائم»: تعليمٌ لهذا اليوم وحده.
// أثره على الحساب وحده (قرار المستخدم): لا يومية ولا ساعات، والإجراءات وسعر المريض كما هما، والحجز كما هو.
// يومٌ مضى بسببٍ إلزاميّ — يغيّر حساباً قد يكون قُرئ.
const fmtNum = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })
function ProcDayDialog({ doctor, date, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const past = date < todayLocal()
  const pay = doctor.pay
  const offParts = pay?.dailyRate && pay?.hourlyRate ? 'يومية ولا ساعات' : pay?.dailyRate ? 'يومية' : 'ساعات'
  const save = async (e) => {
    e.preventDefault()
    if (past && !reason.trim()) { setErr('هذا يومٌ مضى — اكتبي السبب'); return }
    setBusy(true); setErr(null)
    try { await api.clinic.markProcedureDay({ doctor_id: doctor.doctor_id, date, reason: reason.trim() || null }); onDone() }
    catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  const { weekday, day, month } = dayLabel(date)
  return (
    <Modal title={`${doctor.doctor_name} — إجراءات فقط`} onClose={onClose} busy={busy}
      subtitle={`${weekday} ${day}/${month} وحده — جاي للإجراءات بس.`}>
      <form onSubmit={save} className="pdd-form">
        <ul className="pdd-effects">
          {/* ما يتغيّر له فعلاً من حسابه (pay من day-doctors): سطر المرضى لمن له سعرٌ على المريض وحده (2026-11-30) */}
          {pay?.dailyRate || pay?.hourlyRate
            ? <li className="is-off">ما بينحسبله {offParts} لهاليوم</li>
            : <li className="is-same">ما إله يومية ولا ساعات أصلاً، فالتعليم ما بيغيّر حسابه</li>}
          <li className="is-on">حصّته من الإجراءات بتضل متل ما هي</li>
          {pay?.patientRate && (
            <li className="is-on">{pay.patientScope === 'consultation' ? 'المعاينات اللي' : 'المرضى اللي'} بيشوفهم هاليوم بينحسبولو على
              السعر متل العادة ({fmtNum(pay.patientRate)} على المريض)</li>
          )}
          <li className="is-same">الحجز والدور والشاشة ما بيتغيّروا</li>
        </ul>
        <div className="field"><label htmlFor="pdd-reason">السبب {past ? '(مطلوب لأنّ اليوم مضى)' : '(اختياري)'}</label>
          <input id="pdd-reason" autoFocus value={reason} maxLength={200} placeholder="مثلاً: إجا لجلسات الحديد بس"
            onChange={(e) => setReason(e.target.value)} /></div>
        {err && <p className="error">{err}</p>}
        <div className="pdd-actions">
          <button type="button" className="ghost" onClick={onClose} disabled={busy}>رجوع</button>
          <button disabled={busy}>{busy ? '…' : 'تعليم «إجراءات فقط»'}</button>
        </div>
      </form>
    </Modal>
  )
}

// «مريضٌ واحد، مريضان، ٣ مرضى، ١١ مريضاً» — العدد في نافذة نقل الغرفة
const patientsAr = (n) => n === 1 ? 'مريضٌ واحد' : n === 2 ? 'مريضان'
  : n >= 3 && n <= 10 ? `${n} مرضى` : `${n} مريضاً`

// ═══ نافذة تأكيد عامّة — بديل confirm() ═══
function ConfirmDialog({ title, body, confirmLabel, onConfirm, onClose, busy, cancelLabel = 'لا، اتركه' }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h3 id="confirm-title">{title}</h3>
        <p className="subtitle" style={{ marginTop: 6 }}>{body}</p>
        <div className="bf-actions" style={{ marginTop: 16 }}>
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>{cancelLabel}</button>
          <button type="button" autoFocus disabled={busy} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}

// ═══ دكاترة اليوم — لمشرف العيادات (والمدير/المجلس اطّلاعاً) ═══
//
// تُبنى من **القوالب** لا من الجلسات: الدكتور يعتذر فجراً قبل التوليد، فلو بُنيت
// على الجلسات لما ظهر من لم تُولَّد جلسته — وهو بالضبط من نحتاج تعليمه.
//
// والاستقبال لا يراها إطلاقاً: المعتذر ببساطة غير موجود ذلك اليوم، لا سطرَ
// معلومةٍ ولا سبب. القرار قرار المشرف.
function DayDoctors({ date, generation, canEdit, onChanged, allRooms, onRoomChanged }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(null)
  const [apologizing, setApologizing] = useState(null)   // الدكتور قيد التعليم
  const [editing, setEditing] = useState(null)           // الدكتور قيد «تعديل اليوم»
  const [capFor, setCapFor] = useState(null)             // جلسةٌ يدوية يُعدَّل عددها (لا «تعديل اليوم» لها)
  const [procDayFor, setProcDayFor] = useState(null)     // الدكتور قيد تعليم «إجراءات فقط»
  const [askUndo, setAskUndo] = useState(null)           // {doctor, warning} بعد جلسةٍ يدوية
  const [exportTo, setExportTo] = useState('')           // مدى التصدير: فارغ = يومٌ واحد
  const [exporting, setExporting] = useState(null)
  const [roomAsk, setRoomAsk] = useState(null)           // {doctor, room, ...ردّ 409} قبل نقل غرفةٍ عاملة
  const [toastNode, showToast] = useToast()

  const load = () => api.clinic.dayDoctors(date).then(setData).catch((e) => setErr(e.message))
  useEffect(() => { setData(null); setErr(null); load() }, [date])
  // بعد التوليد: وإلا بقي السطر «لم تُولَّد بعد» وجلسته أمام العين في الجدول تحته
  useEffect(() => { if (generation) load() }, [generation])

  const afterApology = async () => {
    setApologizing(null); await load(); onChanged()
  }

  const undo = async (d) => {
    setBusy(d.doctor_id); setErr(null)
    try { await api.clinic.undoApology(d.doctor_id, date) }
    catch (ex) { setErr(ex.message) }
    setBusy(null); await load(); onChanged()
  }

  // التراجع عن «إجراءات فقط»: لا يحذف شيئاً (يُعلَّم في الخادم) فلا تأكيد قبله
  const undoProcDay = async (d) => {
    setBusy(d.doctor_id); setErr(null)
    try { await api.clinic.undoProcedureDay(d.doctor_id, date); showToast(`${d.doctor_name}: رجع يوماً عادياً بيوميته`, 'success', 3500) }
    catch (ex) { setErr(ex.message) }
    setBusy(null); await load()
  }

  // تبديلٌ استثنائي: جلسةٌ يدوية لدكتورٍ خارج دوره، بأوقات قالبه إن وُجدت
  const makeSession = async (d) => {
    setBusy(d.doctor_id); setErr(null)
    try {
      const r = await api.clinic.addSession({
        doctor_id: d.doctor_id, session_date: date,
        start_time: d.start_time || '09:00', end_time: d.end_time || '13:00',
      })
      // الاعتذار **يبقى** مانعاً — لا يُلغى ضمناً بإنشاء الجلسة، بل يُسأل عنه
      if (r.warning_code === 'DOCTOR_APOLOGIZED') {
        setBusy(null); await load()
        setAskUndo({ doctor: d, warning: r.warning })
        return
      }
    } catch (ex) { setErr(ex.message) }
    setBusy(null); await load(); onChanged()
  }

  // التصدير: دكتورٌ بعينه أو الكلّ. الخطأ يُعرض ولا يُستبدَل بالشاشة.
  const doExport = async (doctorId) => {
    setExporting(doctorId || 'all'); setErr(null)
    try { await api.clinic.exportExcel({ from: date, to: exportTo || date, doctorId }) }
    catch (ex) { setErr(ex.message) }
    finally { setExporting(null) }
  }

  // ═══ تغيير الغرفة: فوريّ، وتأكيدٌ إن كان الدكتور يستقبل الآن ═══
  // الخادم هو من يعرف «يستقبل الآن» (جلسة اليوم وفيها مرضى في الدور) فيردّ 409،
  // والنافذة تقول ما سيحدث: النداء والشاشة ينتقلان، والبطاقات المطبوعة لا.
  const changeRoom = async (d, room, confirmIt = false) => {
    setBusy(d.doctor_id)
    try {
      const r = await api.clinic.setDoctorRoom(d.doctor_id, room, confirmIt)
      setRoomAsk(null)
      showToast(r.room ? `${d.doctor_name} ← العيادة ${r.room}` : `${d.doctor_name} ← بلا غرفة`, 'success', 3500)
      await load(); onRoomChanged()
    } catch (ex) {
      if (ex.data?.code === 'ROOM_CHANGE_LIVE_SESSION') setRoomAsk({ doctor: d, room, ...ex.data })
      else { setRoomAsk(null); showToast(ex.message) }
    } finally { setBusy(null) }
  }

  // غرفة ← من فيها اليوم (عدا المعتذر)، ومعه «الآن» أو أوقات دوامه — تُحسب لحظة فتح القائمة
  const occupantsFor = (doctorId) =>
    roomOccupants(data.doctors, doctorId, { date, today: todayLocal(), now: nowHHMM() })

  const confirmUndo = async () => {
    const d = askUndo.doctor
    setBusy(d.doctor_id)
    try { await api.clinic.undoApology(d.doctor_id, date) }
    catch (ex) { setErr(ex.message) }
    setBusy(null); setAskUndo(null); await load(); onChanged()
  }

  if (err && !data) return <p className="error">{err}</p>
  if (!data) return null
  if (data.doctors.length === 0) return <div className="card cbx-dd"><p className="empty">لا دكاترة بالدوام في هذا اليوم حسب الجداول.</p></div>

  return (
    <div className="card cbx-dd">
      <div className="inline" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h3 style={{ marginTop: 0, marginBottom: 2 }}>دكاترة اليوم ({data.doctors.length})</h3>
          <p className="subtitle" style={{ margin: 0 }}>
            المتوقَّعون حسب جداول الدوام — حتى لو لم تُولَّد جلساتهم بعد.
          </p>
        </div>
        <div className="inline dd-export" style={{ alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {/* مدى اختياري: فارغ = يوم اللوحة وحده */}
          <label className="muted" style={{ whiteSpace: 'nowrap' }}>إلى تاريخ</label>
          <input type="date" value={exportTo} min={date}
            onChange={(e) => setExportTo(e.target.value)}
            title="اتركه فارغاً لتصدير هذا اليوم وحده" />
          <button type="button" className="ghost" style={{ padding: '4px 12px', fontSize: 12 }}
            disabled={exporting !== null} onClick={() => doExport(null)}>
            {exporting === 'all' ? 'جارٍ…' : '⬇ تصدير كل الدكاترة'}
          </button>
        </div>
      </div>
      {err && <p className="error">{err}</p>}
      <table className="rtable">
        <thead>
          <tr><th>الدكتور</th><th>الاختصاص</th><th>الوقت</th><th className="num">العدد</th><th>الغرفة</th><th>الحالة</th><th></th></tr>
        </thead>
        <tbody>
          {data.doctors.map((d) => (
            <tr key={d.doctor_id} className={d.off_week || d.apologized ? 'row-faded' : ''}>
              <td className="rt-title">{d.doctor_name}</td>
              <td data-label="الاختصاص">{d.specialty || '—'}</td>
              <td className="num" data-label="الوقت">
                {d.start_time ? <bdi dir="ltr">{d.start_time} – {d.end_time}</bdi> : <span className="muted">جلسة يدوية</span>}
                {d.day_override?.time_changed && (
                  <span className="dd-was" title={d.day_override.reason || ''}>بدل <bdi dir="ltr">{d.day_override.orig.start_time} – {d.day_override.orig.end_time}</bdi></span>
                )}
              </td>
              <td className="num dd-cap" data-label="العدد">
                <CapCell capacity={d.capacity} online={d.online_capacity}
                  used={d.session_id ? d.capacity_used : 0} onlineUsed={d.session_id ? d.online_used : 0} />
                {/* الجلسة اليدوية بلا جدول دوام لا «تعديل اليوم» لها — فعددها من هنا */}
                {canEdit && d.session_id && !d.start_time && (
                  <button type="button" className="link-btn capx-edit" onClick={() => setCapFor({
                    id: d.session_id, doctor_name: d.doctor_name, capacity: d.capacity, online_capacity: d.online_capacity,
                    capacity_used: d.capacity_used, online_used: d.online_used })}>تعديل العدد</button>
                )}
              </td>
              <td className="num" data-label="الغرفة">
                {canEdit
                  ? <RoomPicker room={d.room} rooms={allRooms} occupants={occupantsFor(d.doctor_id)}
                      disabled={busy === d.doctor_id} onPick={(room) => changeRoom(d, room)} />
                  : (d.room || '—')}
              </td>
              <td className="rt-badge">
                {d.apologized
                  ? <span className="badge bad" title={d.apology_reason || ''}>معتذر</span>
                  : d.off_week
                    ? <span className="badge" title="قالبه كل أسبوعين وهذا أسبوع عطلته">خارج دوره</span>
                    : d.session_id
                      ? <span className="badge good">جلسته جاهزة</span>
                      : <span className="badge warn">لم تُولَّد بعد</span>}
                {d.apologized && d.apology_reason && (
                  <span className="muted" style={{ marginInlineStart: 6 }}>{d.apology_reason}</span>
                )}
                {d.procedures_only && (
                  <span className="dd-po-wrap" title={d.procedures_only_by ? `علّمته ${d.procedures_only_by}` : ''}>
                    <span className="dd-po">إجراءات فقط — بلا يومية ولا ساعات</span>
                    {d.procedures_only_reason && <span className="muted dd-po-why">{d.procedures_only_reason}</span>}</span>
                )}
                {!d.apologized && d.day_override?.changed && (
                  <span className="dd-ov" title={`من جدول الدوام: ${d.day_override.orig.start_time} – ${d.day_override.orig.end_time} · ${capText(d.day_override.orig.capacity, d.day_override.orig.online_capacity)}${d.day_override.by ? ` — عدّلته ${d.day_override.by}` : ''}`}>
                    معدَّل لهذا اليوم{d.day_override.reason ? `: ${d.day_override.reason}` : ''}</span>
                )}
              </td>
              <td className="rt-actions">
                {/* التصدير متاحٌ لمن يراه (مشرف/مدير/مجلس) لا لمن يُعدّل وحده */}
                <button type="button" className="ghost"
                  style={{ padding: '3px 10px', fontSize: 11.5, marginInlineEnd: 6 }}
                  disabled={exporting !== null || d.apologized}
                  title={d.apologized ? 'المعتذر مستبعَد من التصدير' : 'تنزيل ملفّ إكسل لهذا الدكتور'}
                  onClick={() => doExport(d.doctor_id)}>
                  {exporting === d.doctor_id ? '…' : 'Excel'}
                </button>
                {canEdit && (d.apologized ? (
                  <button className="ghost" style={{ padding: '3px 10px', fontSize: 11.5 }}
                    disabled={busy === d.doctor_id} onClick={() => undo(d)}>تراجع</button>
                ) : (
                  <>
                    {d.start_time && !(d.off_week && !d.session_id) && date >= todayLocal() && (
                      <button className="ghost dd-edit-btn" disabled={busy === d.doctor_id}
                        onClick={() => setEditing(d)}>تعديل اليوم</button>
                    )}
                    {d.procedures_only ? (
                      <button className="ghost dd-po-btn" disabled={busy === d.doctor_id}
                        title="يرجع يوماً عادياً: يومية وساعات" onClick={() => undoProcDay(d)}>إلغاء «إجراءات فقط»</button>
                    ) : (
                      <>
                        <button className="ghost dd-po-btn" disabled={busy === d.doctor_id}
                          title="جاي للإجراءات بس — بلا يومية ولا ساعات لهاليوم" onClick={() => setProcDayFor(d)}>إجراءات فقط</button>
                        <button className="ghost" style={{ padding: '3px 10px', fontSize: 11.5 }}
                          disabled={busy === d.doctor_id} onClick={() => setApologizing(d)}>معتذر</button>
                      </>
                    )}
                    {d.off_week && !d.session_id && (
                      <button className="ghost" style={{ padding: '3px 10px', fontSize: 11.5, marginInlineStart: 6 }}
                        disabled={busy === d.doctor_id} onClick={() => makeSession(d)}>إنشاء جلسة</button>
                    )}
                  </>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {capFor && <CapacityDialog session={capFor} onClose={() => setCapFor(null)}
        onSaved={async () => { setCapFor(null); await load(); onChanged() }} />}
      {editing && (
        <DayEditDialog doctor={editing} date={date} onClose={() => setEditing(null)}
          onSaved={async (r) => {
            setEditing(null)
            showToast(r.shifted ? `حُفظ لهذا اليوم — زِيحت أوقات ${r.shifted} من المحجوزين، والاستقبال تبلّغهم من الدور`
              : r.override ? 'حُفظ لهذا اليوم' : 'رجع لجدول الدوام', 'success', 4500)
            await load(); onChanged()
          }} />
      )}
      {procDayFor && (
        <ProcDayDialog doctor={procDayFor} date={date} onClose={() => setProcDayFor(null)}
          onDone={async () => {
            const name = procDayFor.doctor_name
            setProcDayFor(null); showToast(`${name}: إجراءات فقط — بلا يومية ولا ساعات لهاليوم`, 'success', 3500); await load()
          }} />
      )}
      {apologizing && (
        <ApologyDialog doctor={apologizing} date={date}
          onClose={() => setApologizing(null)} onDone={afterApology} />
      )}
      {roomAsk && (
        <ConfirmDialog
          title={`نقل ${roomAsk.doctor.doctor_name} ${roomAsk.room ? `إلى العيادة ${roomAsk.room}` : 'إلى «بلا غرفة»'}`}
          body={`${roomAsk.doctor.doctor_name} يستقبل الآن${roomAsk.old_room ? ` في العيادة ${roomAsk.old_room}` : ''} وفي دوره ${patientsAr(roomAsk.active_count)} — `
            + `النداءات والشاشة ستتحوّل ${roomAsk.room ? `إلى العيادة ${roomAsk.room}` : 'إلى «بلا غرفة» (نداءٌ بلا وجهة)'} فوراً. `
            + `${roomAsk.old_room ? `البطاقات المطبوعة سابقاً عليها الرقم القديم (${roomAsk.old_room}). ` : ''}متابعة؟`}
          confirmLabel={roomAsk.room ? `نعم، انقله إلى العيادة ${roomAsk.room}` : 'نعم، بلا غرفة'}
          busy={busy === roomAsk.doctor.doctor_id}
          onConfirm={() => changeRoom(roomAsk.doctor, roomAsk.room, true)}
          onClose={() => setRoomAsk(null)} />
      )}
      {toastNode}
      {askUndo && (
        <ConfirmDialog
          title="الدكتور معلَّم معتذر لهذا اليوم"
          body={`${askUndo.warning} — هل تُلغي الاعتذار الآن ليُقبل الحجز على الجلسة الجديدة؟`}
          confirmLabel="نعم، ألغِ الاعتذار"
          busy={busy === askUndo.doctor.doctor_id}
          onConfirm={confirmUndo}
          onClose={() => { setAskUndo(null); onChanged() }} />
      )}
    </div>
  )
}

// ═══ حالةٌ واحدة لكلّ عيادة — كلمةٌ ولون (2026-11-18: كانت «مفتوحة» و«مغلقة» تظهران معاً) ═══
// الأولويّة: معتذر ⇐ ملغاة ⇐ أغلقها أحد ⇐ فيها مرضى لم ينتهوا ⇐ خدمت الكلّ ⇐ بعدُ بلا مرضى.
// «خلص الدور» ليست إغلاقاً: الاستقبال تستطيع إضافة حاضرٍ جديد، والإغلاق زرٌّ صريح.
function clinicState(s) {
  if (s.apologized) return { key: 'apology', label: 'معتذر', tone: 'bad' }
  if (s.status === 'cancelled') return { key: 'cancelled', label: 'ملغاة', tone: 'bad' }
  if (s.manual_closed_at) return { key: 'closed', label: 'مغلقة', tone: 'muted' }
  if (s.pending_count > 0) return { key: 'busy', label: 'شغّالة', tone: 'good' }
  if (s.done_count > 0) return { key: 'served', label: 'خلص الدور', tone: 'info' }
  return { key: 'open', label: 'مفتوحة', tone: 'info' }
}

// ═══ تبويب «العيادات» — ما تراه الاستقبال (وحده)، وأوّل تبويبٍ للمسؤولة والمدراء ═══
// جدولٌ مرتّب (قرار المستخدم): الدكتور بغرفته واختصاصه، الوقت، الحالة، «باقي» و«خلصوا» رقمين،
// و«فتح الدور» زرٌّ واضح، والإغلاق/إعادة الفتح بجانبه — الإغلاق بتأكيدٍ بسيط قبله، ومن له مرضى
// معلَّقون يذهب مباشرةً إلى نافذة الملخّص القائمة (CloseSweepDialog — كما هي بطلب المستخدم).
function ClinicsTab({ sessions, rooms, role, date, canCloseSession, onOpen, onChanged }) {
  const [busyId, setBusyId] = useState(null)
  const [err, setErr] = useState(null)
  const [ask, setAsk] = useState(null)       // جلسةٌ تنتظر «تسكّري؟»
  const [sweep, setSweep] = useState(null)   // { session, pending } — نافذة الإغلاق الكانس
  const close = async (s) => {
    setBusyId(s.id); setErr(null)
    try { await api.clinic.closeSession(s.id); setAsk(null); await onChanged() }
    catch (ex) {
      setAsk(null)
      if (ex.data && ex.data.code === 'CLOSE_PENDING' && ex.data.pending) setSweep({ session: s, pending: ex.data.pending })
      else setErr(ex.message)
    } finally { setBusyId(null) }
  }
  const reopen = async (s) => {
    setBusyId(s.id); setErr(null)
    try { await api.clinic.reopenSession(s.id); await onChanged() }
    catch (ex) { setErr(ex.message) } finally { setBusyId(null) }
  }
  // مرضى لم ينتهوا ⇒ الملخّص مباشرةً (هو نفسه سؤال)؛ وإلّا تأكيدٌ بسيط
  const askClose = (s) => (s.pending_count > 0 ? close(s) : setAsk(s))

  if (!sessions) return <div className="card"><p className="empty">جارٍ التحميل…</p></div>
  if (sessions.length === 0) return (
    <div className="card cbx-empty">
      <p className="empty">لا عيادات في هذا اليوم.</p>
      {role === 'clinic_admin' && <p className="muted">ولّدي جلسات اليوم من تبويب «توليد الجلسات».</p>}
    </div>
  )
  return (
    <div className="card cbx-card">
      {err && <p className="error">{err}</p>}
      <table className="rtable cbx-table">
        <thead>
          {/* «العدد» (السعة وحصّة الموقع) في «الدكاترة والاعتذارات» وحدها — طلب المستخدم 2026-11-29 */}
          <tr><th>الدكتور</th><th>الوقت</th><th>الحالة</th><th className="num">باقي</th><th className="num">خلصوا</th><th></th></tr>
        </thead>
        <tbody>
          {sessions.map((s) => {
            const st = clinicState(s)
            return (
              // السطر كلّه يفتح الدور كما كان قبل النفض (طلب المستخدم 2026-11-19) — الأزرار وحدها لا تفتحه
              <tr key={s.id} className={`cbx-row is-${st.key} clickable`}
                onClick={(e) => { if (!e.target.closest('button,a,input')) onOpen(s) }}>
                <td className="rt-title">
                  <div className="cbx-doc">
                    <span className="cbx-name">{s.doctor_name}{rooms && <RoomBadge room={rooms[s.doctor_id]} />}</span>
                    {s.specialty && <span className="cbx-spec">{s.specialty}</span>}
                  </div>
                </td>
                <td className="num" data-label="الوقت">
                  <bdi dir="ltr">{fmtTime(s.start_time)} – {fmtTime(s.end_time)}</bdi>
                  {s.flow_mode !== 'attendance' && <div className="cbx-mode"><FlowModeTag mode={s.flow_mode} /></div>}
                  {s.day_override && (
                    <div className="cbx-ov" title={`من جدول الدوام: ${s.day_override.orig.start_time} – ${s.day_override.orig.end_time} · ${capText(s.day_override.orig.capacity, s.day_override.orig.online_capacity)}`}>
                      {s.day_override.time_changed ? <>بدل <bdi dir="ltr">{s.day_override.orig.start_time}</bdi></> : 'معدَّل اليوم'}
                      {s.day_override.reason ? ` · ${s.day_override.reason}` : ''}</div>
                  )}
                </td>
                <td data-label="الحالة"><span className={`cbx-state is-${st.tone}`}>{st.label}</span></td>
                <td className="num cbx-n" data-label="باقي">{s.pending_count}</td>
                <td className="num cbx-n" data-label="خلصوا">{s.done_count}</td>
                <td className="rt-actions cbx-actions">
                  <button type="button" className="cbx-open" onClick={() => onOpen(s)}>فتح الدور</button>
                  {canCloseSession && !s.apologized && s.status !== 'cancelled' && (s.manual_closed_at ? (
                    <button type="button" className="ghost cbx-close" disabled={busyId === s.id} onClick={() => reopen(s)}>
                      {busyId === s.id ? '…' : 'إعادة فتح'}</button>
                  ) : (
                    <button type="button" className="ghost cbx-close" disabled={busyId === s.id} onClick={() => askClose(s)}>
                      {busyId === s.id ? '…' : 'إغلاق العيادة'}</button>
                  ))}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {ask && (
        <ConfirmDialog title={`تسكير عيادة ${ask.doctor_name}؟`}
          body={`ما رح يعود ينقبل حضور أو حجز على هالعيادة اليوم${date ? '' : ''}. فيكِ ترجّعي تفتحيها بعدين بـ«إعادة فتح».`}
          confirmLabel="إغلاق العيادة" cancelLabel="رجوع" busy={busyId === ask.id}
          onConfirm={() => close(ask)} onClose={() => setAsk(null)} />
      )}
      {sweep && (
        <CloseSweepDialog session={sweep.session} pending={sweep.pending}
          onClose={() => setSweep(null)}
          onDone={() => { setSweep(null); onChanged() }} />
      )}
    </div>
  )
}

// ═══ سعة اليوم وحصّة الموقع (فرع online-booking) ═══
// السطر في صفحة الدكتور يبقى للأيّام القادمة؛ هذا لليوم وحده. لا تنزلان عمّا حُجز (الخادم يقول ذلك).
function CapacityDialog({ session: s, onClose, onSaved }) {
  const [cap, setCap] = useState(s.capacity ?? '')
  const [online, setOnline] = useState(s.online_capacity ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null)
    try {
      await api.clinic.updateSessionCapacity(s.id, { capacity: cap === '' ? null : Number(cap), online_capacity: online === '' ? null : Number(online) })
      onSaved()
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  return (
    <Modal title={`عدد مرضى ${s.doctor_name} لهذا اليوم`} onClose={onClose} busy={busy}
      subtitle={`المحجوز الآن ${s.capacity_used}${s.online_used ? `، منهم ${s.online_used} من الموقع` : ''}. الحجز الفوري لا يُحسب.`}>
      <form onSubmit={save} className="cbx-cap-form">
        <div className="field"><label>السعة (أقصى عدد)</label>
          <input type="number" min="1" value={cap} onChange={(e) => setCap(e.target.value)} placeholder="بلا حدّ" autoFocus /></div>
        <div className="field"><label>منها حجوزات الموقع</label>
          <input type="number" min="0" value={online} onChange={(e) => setOnline(e.target.value)} placeholder="لا يظهر في الموقع" /></div>
        {err && <p className="error">{err}</p>}
        <div className="cbx-cap-actions">
          <button type="button" className="ghost" onClick={onClose} disabled={busy}>رجوع</button>
          <button disabled={busy}>{busy ? '…' : 'حفظ'}</button>
        </div>
      </form>
    </Modal>
  )
}

// ═══ تعديل هذا اليوم لطبيب: الوقت والسعة وحصّة الموقع (فرع online-booking، 2026-11-25) ═══
// «من الدكاترة والاعتذارات تقدر تعمل أي شي لهذا اليوم… وهي ما بتكون الحالة الأوفيشنال»:
// جدول الدوام في صفحة الدكتور لا يُمسّ. قبل التوليد يُحفظ لليوم، وبعده يُطبَّق على الجلسة،
// والمحجوزون يُزاحون بفرق البداية (الخادم) وتظهر للاستقبال قائمةٌ لإبلاغهم.
const hmToMin = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null }
const minToHm = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`
const shiftHm = (t, d) => { const n = hmToMin(t); return n == null ? t : minToHm(Math.max(0, Math.min(23 * 60 + 59, n + d))) }
// خانة «العدد» (طلب المستخدم 2026-11-27، ونُسّقت 2026-11-29): «0 من 20» تُقرأ عدّاداً فتُضيّع —
// فالرقم الكلّي أوّلاً وكبيراً، وتحته شريطٌ رفيع بما حُجز منه، ثمّ سطرٌ صغير بالمحجوز.
// وحصّة الموقع شارةٌ حين توجد وحدها (كانت «لا حجز من الموقع» تتكرّر في كلّ سطر بلا فائدة).
function CapCell({ capacity, online, used = 0, onlineUsed = 0 }) {
  const full = capacity != null && used >= capacity
  const pct = capacity ? Math.min(100, Math.round((used / capacity) * 100)) : 0
  return (
    <div className={`capx${full ? ' is-full' : ''}`}>
      {capacity != null
        ? <div className="capx-total"><b>{capacity}</b><span>مريض</span></div>
        : <div className="capx-free">بلا حدّ</div>}
      {capacity != null && <div className="capx-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>}
      <div className={`capx-meta${used > 0 ? '' : ' is-none'}`}>
        <span>{used > 0 ? (full ? 'اكتمل' : `محجوز ${used}`) : 'لا محجوزين بعد'}</span>
        {online > 0 && <span className="capx-web" title={`حصّة الموقع ${online}${onlineUsed ? `، حُجز منها ${onlineUsed}` : ''}`}>الموقع {online}</span>}
      </div>
    </div>
  )
}
const capText = (cap, onl) => `${cap != null ? `${cap} مريض` : 'بلا حدّ'}${onl ? `، منهم ${onl} من الموقع` : ''}`

function DayEditDialog({ doctor: d, date, onClose, onSaved }) {
  const ov = d.day_override
  const orig = ov?.orig || { start_time: d.start_time, end_time: d.end_time, capacity: d.capacity, online_capacity: d.online_capacity }
  const [start, setStart] = useState(d.start_time || '')
  const [end, setEnd] = useState(d.end_time || '')
  const [cap, setCap] = useState(d.capacity ?? '')
  const [online, setOnline] = useState(d.online_capacity ?? '')
  const [reason, setReason] = useState(ov?.reason || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const locked = !!d.session_started           // وصل الطبيب: الوقت مقفل والعدد يتغيّر
  const moved = start !== d.start_time || end !== d.end_time
  const delta = (hmToMin(start) ?? 0) - (hmToMin(d.start_time) ?? 0)
  const nudge = (m) => { setStart(shiftHm(start, m)); setEnd(shiftHm(end, m)) }

  const send = async (body) => {
    setBusy(true); setErr(null)
    try { onSaved(await api.clinic.setDayOverride(d.doctor_id, date, body)) }
    catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  const save = (e) => {
    e.preventDefault()
    send({ start_time: start, end_time: end, capacity: cap === '' ? null : Number(cap),
      online_capacity: online === '' ? null : Number(online), reason: reason.trim() || null })
  }
  const { weekday, day, month } = dayLabel(date)
  return (
    <Modal title={`${d.doctor_name} — ${weekday} ${day}/${month}`} onClose={onClose} busy={busy}
      subtitle="لهذا اليوم وحده — جدول الدوام في صفحة الدكتور يبقى كما هو، والأسبوع الجاي يرجع عادي.">
      <form onSubmit={save} className="dde-form">
        <div className="dde-sec">
          <div className="dde-sec-head"><b>الوقت</b>
            {!locked && (
              <span className="dde-nudges">
                <button type="button" className="ghost" onClick={() => nudge(-30)}>قدّم ½ ساعة</button>
                <button type="button" className="ghost" onClick={() => nudge(30)}>أخّر ½ ساعة</button>
                <button type="button" className="ghost" onClick={() => nudge(60)}>أخّر ساعة</button>
              </span>
            )}
          </div>
          <div className="dde-row">
            <div className="field"><label htmlFor="dde-start">من</label>
              <input id="dde-start" type="time" dir="ltr" value={start} disabled={locked} required onChange={(e) => setStart(e.target.value)} /></div>
            <div className="field"><label htmlFor="dde-end">إلى</label>
              <input id="dde-end" type="time" dir="ltr" value={end} disabled={locked} required onChange={(e) => setEnd(e.target.value)} /></div>
          </div>
          {locked && <p className="dde-note">وصل الطبيب وبدأ الدوام — الوقت لا يتغيّر الآن، والعدد يتغيّر.</p>}
          {!locked && moved && d.session_id && (
            <p className="dde-note is-info">
              {delta !== 0 ? `${delta > 0 ? 'تأخير' : 'تقديم'} ${fmtShift(Math.abs(delta))}: ` : ''}
              المحجوزون الذين لم يصلوا تُزاح أوقاتهم التقريبية بالفرق نفسه، وتظهر للاستقبال قائمتهم لإبلاغهم بواتساب.
              ولا يُحسب على الطبيب تأخير — يُقاس على الوقت الجديد.
            </p>
          )}
        </div>
        <div className="dde-sec">
          <div className="dde-sec-head"><b>العدد</b>
            {d.session_id && <span className="muted">المحجوز الآن {d.capacity_used}{d.online_used ? `، منهم ${d.online_used} من الموقع` : ''}</span>}
          </div>
          <div className="dde-row">
            <div className="field"><label htmlFor="dde-cap">السعة (أقصى عدد)</label>
              <input id="dde-cap" type="number" min="1" inputMode="numeric" value={cap} placeholder="بلا حدّ" onChange={(e) => setCap(e.target.value)} /></div>
            <div className="field"><label htmlFor="dde-onl">منها حجوزات الموقع</label>
              <input id="dde-onl" type="number" min="0" inputMode="numeric" value={online} placeholder="لا يظهر في الموقع" onChange={(e) => setOnline(e.target.value)} /></div>
          </div>
        </div>
        <div className="field"><label htmlFor="dde-reason">السبب (اختياري — يراه الاستقبال، لا المريض)</label>
          <input id="dde-reason" value={reason} maxLength={200} placeholder="مثلاً: عنده عملية" onChange={(e) => setReason(e.target.value)} /></div>
        <p className="dde-orig">من جدول الدوام: <bdi dir="ltr">{fmtTime(orig.start_time)} – {fmtTime(orig.end_time)}</bdi> · {capText(orig.capacity, orig.online_capacity)}</p>
        {err && <p className="error">{err}</p>}
        <div className="dde-actions">
          {ov && <button type="button" className="ghost dde-reset" disabled={busy} onClick={() => send({ reset: true })}>رجوع لجدول الدوام</button>}
          <span className="dde-grow" />
          <button type="button" className="ghost" onClick={onClose} disabled={busy}>رجوع</button>
          <button disabled={busy}>{busy ? '…' : 'حفظ لهذا اليوم'}</button>
        </div>
      </form>
    </Modal>
  )
}
// «ساعة»، «½ ساعة»، «ساعة و20 دقيقة»، «40 دقيقة»
function fmtShift(m) {
  const h = Math.floor(m / 60), r = m % 60
  if (!h) return `${r} دقيقة`
  const hs = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : `${h} ساعات`
  return r ? (r === 30 && h === 1 ? 'ساعة ونصف' : `${hs} و${r} دقيقة`) : hs
}

// ═══ تبويب «توليد الجلسات» — المسؤولة وحدها، بعيداً عن باقي الأزرار (طلب المستخدم 2026-11-18) ═══
function GenerateTab({ date, onGenerated }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [result, setResult] = useState(null)
  useEffect(() => { setResult(null); setErr(null) }, [date])
  const generate = async () => {
    setBusy(true); setErr(null); setResult(null)
    try {
      const r = await api.clinic.generateSessions(date)
      setResult({ text: generateSummary(date, r), created: (r.created || []).length })
      onGenerated()
    } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  return (
    <div className="card cbx-gen">
      <h3>توليد جلسات اليوم</h3>
      <p className="subtitle">يُنشئ جلسات اليوم المختار من جداول دوام الدكاترة. مَن تولّدت جلسته من قبل ما بيتكرّر، والمعتذر ما بتنعمل جلسته.</p>
      <button type="button" className="cbx-gen-btn" disabled={busy || !date} onClick={generate}>
        {busy ? 'جارٍ التوليد…' : generateLabel(date)}</button>
      {err && <p className="error">{err}</p>}
      {result && <p className={`cbx-gen-result${result.created ? ' is-good' : ''}`} role="status">{result.text}</p>}
    </div>
  )
}

export default function ClinicBoard() {
  const today = todayLocal()
  const [date, setDate] = useState(today)
  // أول يوم في الشريط المعروض — يتحرك أسبوعاً كاملاً بأزرار ‹ ›
  const [weekStart, setWeekStart] = useState(today)
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const [sessions, setSessions] = useState(null)
  const [err, setErr] = useState(null)
  const { clinicRole: role } = useRole()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [generation, setGeneration] = useState(0)   // يزيد مع كل توليد ناجح — لقائمة «دكاترة اليوم»
  // من يرى الصالة هو من يعرف أنّ الدكتور غادر — الاستقبال والمشرف معاً
  const canCloseSession = role === 'clinic_admin' || role === 'clinic_reception'
  // جرد الصندوق: شاشةٌ مستقلّة (الاستقبال والمشرفة والمدير) — تفتح على اليوم المختار هنا
  const canCashReport = canSeeCashReport(role)
  // التبويبات (2026-11-18): الاستقبال «العيادات» وحدها بلا شريط؛ المدراء + «الدكاترة والاعتذارات» اطّلاعاً؛
  // والمسؤولة + «توليد الجلسات»
  const tabs = [['clinics', 'العيادات'],
    ...(APOLOGY_VIEWERS.includes(role) ? [['doctors', 'الدكاترة والاعتذارات']] : []),
    ...(role === 'clinic_admin' ? [['generate', 'توليد الجلسات']] : [])]
  const tab = tabs.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'clinics'
  const setTab = (k) => setParams(k === 'clinics' ? {} : { tab: k }, { replace: true })

  // من شريط التاريخ: يومٌ خارج الأسبوع المعروض يحرّك شريط الأيام إليه
  const pickDay = (d) => { setDate(d); if (d < weekStart || d > addDays(weekStart, 6)) setWeekStart(d) }

  const load = () => api.clinic.sessions(date).then(setSessions).catch((e) => setErr(e.message))
  useEffect(() => { setSessions(null); load() }, [date])

  // رقم العيادة بجانب كل دكتور: ردّ الجلسات لا يحمل الغرفة، فنأخذها من قائمة الدكاترة
  // (المصدر نفسه doctors.room). فشلها لا يُفسد اللوحة — تغيب الشارة ولا تكذب «بلا عيادة».
  const [rooms, setRooms] = useState(null)   // doctor_id → room
  const loadRooms = () => api.clinic.doctors()
    .then((ds) => setRooms(Object.fromEntries(ds.map((d) => [d.id, d.room]))))
    .catch(() => setRooms(null))
  useEffect(() => { loadRooms() }, [])

  return (
    <>
      <div className="page-head">
        <div>
          <h2>اللوحة اليومية</h2>
          <p className="subtitle">عيادات اليوم المختار ودور كلّ دكتور — تنقّلي بالأيام للحجز المسبق</p>
        </div>
        <div className="board-head-actions" style={{ display: 'flex', gap: 10, alignItems: 'center', flexShrink: 0 }}>
          <DayBar day={date} onChange={pickDay} />
          {canCashReport && (
            <button type="button" className="ghost" style={{ whiteSpace: 'nowrap' }}
              onClick={() => navigate(`/clinic/cash-report${date < today ? `?date=${date}` : ''}`,
                { state: { from: 'board' } })}>جرد الصندوق</button>
          )}
        </div>
      </div>

      {/* شريط الأيام: الماضي للاطّلاع، القادم للحجز المسبق */}
      <div className="day-strip">
        <button className="day-nav" onClick={() => setWeekStart(addDays(weekStart, -7))} title="الأسبوع السابق" aria-label="الأسبوع السابق"><Chevron dir="right" /></button>
        <div className="day-strip-days">
          {days.map((d) => {
            const { weekday, day, month } = dayLabel(d)
            return (
              <button
                key={d}
                className={`day-chip ${d === date ? 'day-chip-on' : ''} ${d === today ? 'day-chip-today' : ''} ${d < today ? 'day-chip-past' : ''}`}
                onClick={() => setDate(d)}
              >
                <span className="day-chip-wd">{weekday}</span>
                <span className="day-chip-num">{day}/{month}</span>
                {d === today && <span className="day-chip-tag">اليوم</span>}
              </button>
            )
          })}
        </div>
        <button className="day-nav" onClick={() => setWeekStart(addDays(weekStart, 7))} title="الأسبوع التالي" aria-label="الأسبوع التالي"><Chevron dir="left" /></button>
        {date !== today && (
          <button className="ghost day-back" onClick={() => { setDate(today); setWeekStart(today) }}>ارجع لليوم</button>
        )}
      </div>

      {err && <p className="error">{err}</p>}

      {tabs.length > 1 && (
        <div className="pcx-tabs cbx-tabs" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k}
              className={`pcx-tab${tab === k ? ' is-on' : ''}`} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
      )}

      {tab === 'clinics' && (
        <ClinicsTab sessions={sessions} rooms={rooms} role={role} date={date} canCloseSession={canCloseSession}
          onOpen={(s) => navigate(`/clinic/session/${s.id}`)} onChanged={load} />
      )}
      {/* الاستقبال لا يرى هذا التبويب إطلاقاً — ولا الخادم يُجيبه عليه */}
      {tab === 'doctors' && (
        <DayDoctors date={date} generation={generation} canEdit={role === 'clinic_admin'} onChanged={load}
          allRooms={rooms ? Object.values(rooms) : []} onRoomChanged={loadRooms} />
      )}
      {tab === 'generate' && (
        <GenerateTab date={date} onGenerated={() => { load(); setGeneration((g) => g + 1) }} />
      )}
    </>
  )
}
