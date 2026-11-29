import { Day, I, Money, N, Range, Time, VISIT, clinicTitle, parts12, relDay, specIcon } from './lib.jsx'

// ═══ التذكرة: الشيء نفسه في «راجع وأكّد» و«تمّ الحجز» و«حجوزاتي» ═══
// mode: draft (لم يُثبَّت) | done (خُتم «محجوز») | mine (حالة حيّة من /me + إلغاء)
// «تعال حوالي» هنا وحدها — لا على بطاقات العيادات (قرار المستخدم).
const LIVE = ['waiting', 'arrived', 'waiting_return']

export default function Pass({ b, mode, today, tomorrow, foot = null }) {
  const cancelled = !!b.cancelled
  const strips = []
  if (mode === 'mine' && b.apologized && !cancelled) {
    strips.push(<div key="ap" className="ob-p-strip bad" role="status">{I.alert(16)}<span>الطبيب معتذر عن هذا اليوم — تواصل مع العيادة</span></div>)
  }
  // تغيّر وقت الطبيب لهذا اليوم بعد أن حجز (تعديل المسؤولة) — والوقت التقريبي أُزيح تلقائياً
  if (!cancelled && b.time_was && b.status === 'waiting' && !b.apologized) {
    strips.push(<div key="chg" className="ob-p-strip chg" role="status">{I.clock(16)}<span>تغيّر وقت الطبيب: صار يبدأ <b><Time v={b.start_time} /></b> بدل <Time v={b.time_was} /></span></div>)
  }
  // حجز اليوم: هل وصل الطبيب؟ (doctor_here من /me — null لغير اليوم)
  if (mode !== 'draft' && !cancelled && !b.apologized && b.doctor_here != null && LIVE.includes(b.status)) {
    strips.push(b.doctor_here
      ? <div key="here" className="ob-p-strip here" role="status"><span className="ob-here-dot" />الطبيب موجود في العيادة الآن</div>
      : <div key="away" className="ob-p-strip away" role="status">{I.clock(16)}الطبيب لم يصل بعد</div>)
  }

  let main
  if (!cancelled && b.status === 'in_service') {
    main = (
      <div className="ob-p-main num"><span className="k">رقمك</span><span className="v"><b><N>{b.arrival_number}</N></b></span><span className="ahead">أنت عند الطبيب الآن</span></div>
    )
  } else if (!cancelled && b.status === 'arrived' && b.arrival_number != null) {
    main = (
      <div className="ob-p-main num"><span className="k">رقمك في الدور</span><span className="v"><b><N>{b.arrival_number}</N></b></span>
        <span className="ahead">{b.ahead > 0 ? <>قبلك <N>{b.ahead}</N></> : 'أنت التالي'}</span></div>
    )
  } else if (!cancelled && b.status === 'waiting_return' && b.arrival_number != null) {
    main = (
      <div className="ob-p-main num"><span className="k">رقمك في الدور</span><span className="v"><b><N>{b.arrival_number}</N></b></span>
        <span className="ahead wait">خروج مؤقت — عد حين تُنادى</span></div>
    )
  } else if (b.eta) {
    const pt = parts12(b.eta), rel = relDay(b.day, today, tomorrow)
    main = (
      <div className="ob-p-main">
        <span className="k">تعال {rel ? `${rel} ` : ''}حوالي الساعة</span>
        <span className="v"><b><N>{pt.t}</N></b><span>{pt.long}</span></span>
        <span className="d"><Day day={b.day} /></span>
        <span className="approx">تأخذ رقمك عند وصولك إلى العيادة</span>
        {mode === 'done' && <span className="ob-stamp">{I.check(14)}محجوز</span>}
      </div>
    )
  } else {
    const rel = relDay(b.day, today, tomorrow)
    main = (
      <div className="ob-p-main">
        <span className="k">{rel ? `${rel} · ` : ''}الدوام</span>
        <span className="v"><b className="sm"><Range a={b.start_time} b={b.end_time} /></b></span>
        <span className="d"><Day day={b.day} /></span>
        <span className="approx">تأخذ رقمك عند وصولك إلى العيادة</span>
        {mode === 'done' && <span className="ob-stamp">{I.check(14)}محجوز</span>}
      </div>
    )
  }

  return (
    <article className="ob-pass-wrap">
      <div className={`ob-pass${cancelled ? ' is-cancelled' : ''}`}>
        <div className="ob-p-top">
          <div className="ob-p-band">
            <img className="ob-p-wm" src="/brand/logo-white.png" alt="" />
            <span className="bic">{specIcon(b.specialty)}</span>
            <span className="t"><b>{clinicTitle(b.specialty)}</b><small>د. {b.doctor_name}</small></span>
            <span className="vt">{cancelled ? 'أُلغي' : VISIT[b.visit_type] || 'زيارة'}</span>
          </div>
          {strips}
          {main}
        </div>
        <div className="ob-p-bot">
          <dl className="ob-p-grid">
            <div className="full"><dt>المريض</dt><dd>{b.full_name}</dd></div>
            <div><dt>نوع الزيارة</dt><dd>{VISIT[b.visit_type] || 'زيارة'} · <Money n={b.fee} /></dd></div>
            <div><dt>الدوام</dt><dd><Range a={b.start_time} b={b.end_time} /></dd></div>
          </dl>
          {foot}
        </div>
      </div>
    </article>
  )
}
