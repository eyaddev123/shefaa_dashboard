import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, fmtDay } from '../api.js'
import { matchesAr } from '../arabic-search.js'
import { fmtClock, clockTitle } from '../components/Punctuality.jsx'
import { accountLines, partsOf, salaryPatientsOf, workedDays, procOnlyOfNote } from '../pay-parts.js'
import { useToast } from '../action-feedback.jsx'
import { PeriodBar, usePeriodParams, periodSearch } from '../components/PeriodBar.jsx'
import { Modal } from '../components/inventory/shared.jsx'

// ═══ حسابات الدكاترة — لشهر أو يوم أو فترة ═══
// صفحة «تقارير الدكاترة» وتبويب «حسابات الدكاترة» في صندوق العيادات يعرضان هذا نفسه.
// الحساب كلّه في الخادم (buildDoctorAccounts) — هنا عرضٌ وحده:
//   ملخّص الفترة ← بحث وترتيب ← بطاقة لكلّ دكتور فيه نشاط ← من لا نشاط له في سطرٍ أخير.
// «صافي الربح» = ما دخل الشفاء من كشوف الدكتور وإجراءاته − راتبه (كان اسمه «الفرق»).
// الفترة في الرابط (?month= · ?day= · ?from=&to=)؛ البحث والترتيب في الصفحة وحدها.

// المبالغ بالليرة الكاملة (الأسعار بالمئات — الكسر ضجيج)، والنسب بمنزلةٍ عشرية واحدة
const fmtNum = (n) => Number(n || 0).toLocaleString('ar-SY-u-nu-latn', { maximumFractionDigits: 0 })
const fmtOne = (h) => Number(h || 0).toLocaleString('ar-SY-u-nu-latn', { maximumFractionDigits: 1 })
// «+١٦٬٠٠٠» و«−٦٠٬٠٠٠» — الإشارة نصّاً: toLocaleString يسبق السالب بعلامة اتجاه تُرسم شرطةً ثانية
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtNum(Math.abs(n))}`
// «يوم واحد» · «يومان» · «٥ أيام» · «١١ يوماً» — ولا «·» بجانب رقمٍ هنديّ (يُقرأ صفراً)
const daysText = (n) => (n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : `${fmtNum(n)} ${n >= 3 && n <= 10 ? 'أيام' : 'يوماً'}`)
// ساعات العمل من الدقائق: «١١:٣٦ ساعة» (ساعة:دقيقة)، والتلميح بالكلمات
const hoursText = (m) => `${fmtClock(m)} ساعة`
const countText = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : `${fmtNum(n)} ${n >= 3 && n <= 10 ? few : many}`)
const procText = (n) => (n ? countText(n, 'إجراء واحد', 'إجراءان', 'إجراءات', 'إجراءً') : 'بلا إجراءات')
// «5–7/12» لحملةٍ بشهرٍ واحد، و«28/11–3/12» لما تعبر شهراً
const campRange = (from, to) => {
  const [, m1, d1] = String(from).split('-').map(Number), [, m2, d2] = String(to).split('-').map(Number)
  return from === to ? `${d1}/${m1}` : m1 === m2 ? `${d1}–${d2}/${m1}` : `${d1}/${m1}–${d2}/${m2}`
}
const initial = (name) => String(name || '').replace(/^د\.\s*/, '').trim().charAt(0) || '؟'

const SORTS = [
  ['profit', 'الأعلى ربحاً', (a, b) => (b.diff ?? -Infinity) - (a.diff ?? -Infinity)],
  ['patients', 'الأكثر مرضى', (a, b) => b.patients - a.patients],
  ['late', 'الأكثر تأخيراً', (a, b) => (b.p?.lateRate ?? -1) - (a.p?.lateRate ?? -1) || (b.p?.late ?? 0) - (a.p?.late ?? 0)],
  ['hours', 'الأكثر حضوراً', (a, b) => workedDays(b.attendance) - workedDays(a.attendance) || b.attendance.minutes - a.attendance.minutes],
  ['name', 'أبجدياً', (a, b) => a.doctor.localeCompare(b.doctor, 'ar')],
]
const hasActivity = (d) => d.patients > 0 || d.procedures > 0 || workedDays(d.attendance) > 0 || d.shifa > 0 || d.ironCount > 0
  || (d.p && (d.p.scheduled > 0 || d.p.apologized > 0))
const pct = (x) => `${Math.round(x * 100).toLocaleString('ar-SY-u-nu-latn')}%`
const minText = (m) => {
  const h = Math.floor(m / 60), r = m % 60
  return h ? `${fmtNum(h)} س${r ? ` ${fmtNum(r)} د` : ''}` : `${fmtNum(r)} د`
}
const dayCount = (n) => (n === 1 ? 'يوم' : n === 2 ? 'يومين' : `${fmtNum(n)} ${n <= 10 ? 'أيام' : 'يوماً'}`)

// ═══ الالتزام بالدوام في البطاقة: بالوقت مقابل التأخير، والغياب والاعتذار ═══
// «بمواعيد خاصة»: لا نسبة ولا تأخير — يأتي على مواعيده التي يعطيها لمرضاه.
function PunctStrip({ p }) {
  if (!p) return null
  const extra = (
    <>
      {p.absent > 0 && <span className="dr-pchip is-absent">غاب {dayCount(p.absent)}</span>}
      {p.apologized > 0 && <span className="dr-pchip is-apology">اعتذر {dayCount(p.apologized)}</span>}
    </>
  )
  if (p.appointmentsBased) return (
    <div className="dr-punct is-appt">
      <div className="dr-punct-head"><span>الالتزام بالدوام</span><strong>بمواعيد خاصة</strong></div>
      <p className="dr-punct-sub">يأتي على المواعيد التي يعطيها لمرضاه — لا يُحسب عليه تأخير.</p>
      {(p.absent > 0 || p.apologized > 0) && <div className="dr-punct-chips">{extra}</div>}
    </div>
  )
  if (!p.actual) return (
    <div className="dr-punct">
      <div className="dr-punct-head"><span>الالتزام بالدوام</span><strong className="muted">—</strong></div>
      <p className="dr-punct-sub">{p.estimated ? `لم يُكبس «وصل الطبيب» في أيامه (${dayCount(p.estimated)} بأوّل نداء)` : 'لا حضور مسجَّل في الفترة'}</p>
      {(p.absent > 0 || p.apologized > 0) && <div className="dr-punct-chips">{extra}</div>}
    </div>
  )
  const onW = (p.onTime / p.actual) * 100
  return (
    <div className="dr-punct">
      <div className="dr-punct-head">
        <span>الالتزام بالدوام</span>
        <strong className={p.lateRate > 0.5 ? 'is-bad' : p.lateRate > 0 ? 'is-warn' : 'is-good'}>
          {p.late ? `يتأخّر ${pct(p.lateRate)}` : 'دائماً بالوقت'}</strong>
      </div>
      <div className="dr-punct-bar" role="img" aria-label={`بالوقت ${pct(1 - p.lateRate)}، تأخير ${pct(p.lateRate)}`}>
        {p.onTime > 0 && <span className="on" style={{ width: `${onW}%` }} />}
        {p.late > 0 && <span className="late" style={{ width: `${100 - onW}%` }} />}
      </div>
      {/* بلا «0»: الصفر الهنديّ بجانب كلمة يُقرأ نقطة — فالجملة تُبنى على ما وقع */}
      <p className="dr-punct-sub">
        {p.late
          ? <>تأخّر في <b>{dayCount(p.late)}</b> من {fmtNum(p.actual)} — متوسّط التأخير <b>{minText(p.avgLate)}</b></>
          : <>بالوقت في كلّ أيامه (<b>{dayCount(p.onTime)}</b>)</>}
      </p>
      {(p.absent > 0 || p.apologized > 0) && <div className="dr-punct-chips">{extra}</div>}
    </div>
  )
}

const SearchIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></svg>
)

// تحميلٌ مرتبطٌ بمفتاحه: ردّ فترةٍ سابقة لا يُعرض تحت الفترة الجديدة
function useAccounts(query) {
  const key = JSON.stringify(query)
  const [loaded, setLoaded] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    let live = true
    setErr(null)
    Promise.all([api.clinic.doctorAccounts(query), api.clinic.doctorsPunctuality(query).catch(() => null)])
      .then(([d, p]) => { if (live) setLoaded({ key, d: { ...d, punct: p?.doctors || null, grace: p?.grace } }) })
      .catch((e) => { if (live) setErr(e.message) })
    return () => { live = false }
  }, [key])
  return [loaded && loaded.key === key ? loaded.d : null, err]
}

function Summary({ data, active }) {
  const t = data.totals
  const ps = active.map((d) => d.p).filter((p) => p && !p.appointmentsBased)
  const sum = (k) => ps.reduce((n, p) => n + (p[k] || 0), 0)
  const onTime = sum('onTime'), late = sum('late'), actual = onTime + late
  const absent = active.reduce((n, d) => n + (d.p?.absent || 0), 0)
  const apologized = active.reduce((n, d) => n + (d.p?.apologized || 0), 0)
  const appt = active.filter((d) => d.p?.appointmentsBased).length
  const days = active.reduce((s, d) => s + workedDays(d.attendance), 0)
  const procOnly = active.reduce((s, d) => s + (d.attendance.procOnlyDays || 0), 0)
  const campDays = active.reduce((s, d) => s + (d.attendance.campaignDays || 0), 0)
  const minutes = active.reduce((s, d) => s + d.attendance.minutes, 0)
  const present = active.filter((d) => workedDays(d.attendance) > 0).length
  // «الدخل» كامل (طلب المستخدم 2026-12-14): الكشوفات + الإجراءات بما دفعه المريض + خدمات العيادة بسعرها،
  // و«وين راحت المصاري؟» يفصّل ما راح منه — والباقي صافي الربح (buildIncome بالخادم)
  const inc = data.income
  const net = inc ? inc.net : t.diff + (data.iron?.shifa || 0)
  const campaigns = (data.campaignCosts?.campaigns || []).filter((c) => c.patients > 0)
  const [open, setOpen] = useState(false)
  return (
    <div className="dr-summary">
      <div className="dr-stat">
        <span className="dr-stat-lbl">الحضور</span>
        <strong className="dr-stat-val">{days ? daysText(days) : '—'}</strong>
        <span className="dr-stat-sub" title={minutes ? clockTitle(minutes) : undefined}>{minutes ? `${hoursText(minutes)} عمل` : 'لا ساعات مسجّلة'}
          {procOnly > 0 && <> · {procOnlyOfNote(procOnly, campDays)}</>}</span>
        {present > 0 && <span className="dr-stat-foot">حضر {present === 1 ? 'دكتورٌ واحد' : present === 2 ? 'دكتوران' : `${fmtNum(present)} ${present <= 10 ? 'دكاترة' : 'دكتوراً'}`}</span>}
      </div>
      <div className="dr-stat">
        <span className="dr-stat-lbl">المرضى</span>
        <strong className="dr-stat-val">{fmtNum(t.patients)}</strong>
        <span className="dr-stat-sub">من حضر وقُطع وصله</span>
        <span className="dr-stat-foot">ومعها {procText(t.procedures)}</span>
      </div>
      <div className="dr-stat dr-stat-income">
        <span className="dr-stat-lbl">الدخل</span>
        <strong className="dr-stat-val">{fmtNum(inc?.total ?? t.shifa)}<small> ل.س</small></strong>
        <ul className="dr-income-lines">
          <li><span>الكشوفات</span><b>{fmtNum(inc?.visits ?? t.visitShifa)}</b></li>
          <li><span>الإجراءات</span><b>{fmtNum(inc?.procedures ?? t.procShifa)}</b></li>
          {inc?.services > 0 && <li className="iron-revenue"><span>خدمات العيادة</span><b>{fmtNum(inc.services)}</b></li>}
        </ul>
        {campaigns.map((c) => (
          <div key={c.id} className="dr-income-camp">
            <b>حملة {c.name} <bdi dir="ltr">{campRange(c.startsOn, c.endsOn)}</bdi></b>
            <span>{countText(c.patients, 'مريض واحد', 'مريضان', 'مرضى', 'مريضاً')} بلا كشفية{c.waived > 0 && <> ({fmtNum(c.waived)})</>}</span>
          </div>
        ))}
        {inc && <button type="button" className="dr-income-btn" onClick={() => setOpen(true)}>تفصيل الدخل</button>}
      </div>
      <div className="dr-stat">
        <span className="dr-stat-lbl">المستحقّ للدكاترة</span>
        <strong className="dr-stat-val">{fmtNum(t.due)}<small> ل.س</small></strong>
        <span className="dr-stat-sub">رواتب {fmtNum(t.salary)}</span>
        <span className="dr-stat-foot">{t.procDoctor > 0 || t.ironDoctor > 0
          ? ['وحصصهم من', t.procDoctor > 0 && `الإجراءات ${fmtNum(t.procDoctor)}`, t.ironDoctor > 0 && `${t.procDoctor > 0 ? 'و' : ''}خدمات العيادة ${fmtNum(t.ironDoctor)}`].filter(Boolean).join(' ')
          : 'بلا حصص من الإجراءات'}</span>
      </div>
      {data.punct && (
        <div className="dr-stat">
          <span className="dr-stat-lbl">الالتزام بالدوام</span>
          <strong className="dr-stat-val">{actual ? pct(onTime / actual) : '—'}<small> بالوقت</small></strong>
          <span className="dr-stat-sub">{actual ? (late ? `تأخير في ${pct(late / actual)} من الأيام` : 'بلا أيّ تأخير') : 'لا حضور مسجَّل'}</span>
          <span className="dr-stat-foot">{[absent && `غياب ${dayCount(absent)}`, apologized && `اعتذار ${dayCount(apologized)}`,
            appt && `${fmtNum(appt)} بمواعيد خاصة`].filter(Boolean).join('، ') || 'لا غياب ولا اعتذار'}</span>
        </div>
      )}
      <div className={`dr-stat dr-stat-hero${net < 0 ? ' is-loss' : ''}`}>
        <span className="dr-stat-lbl">{net < 0 ? 'صافي الخسارة' : 'صافي الربح'}</span>
        <strong className="dr-stat-val">{signed(net)}<small> ل.س</small></strong>
        <span className="dr-stat-sub">{inc ? 'بعد الدكاترة والممرضات والمواد' : t.salary > 0 ? `بعد رواتب الدكاترة ${fmtNum(t.salary)}` : 'لا رواتب مضبوطة بعد'}</span>
        <span className="dr-stat-foot">{inc ? 'الدخل − ما يُخصم منه' : 'الدخل − الرواتب'}</span>
      </div>
      {open && inc && <IncomeDialog inc={inc} onClose={() => setOpen(false)} />}
    </div>
  )
}

// ═══ «تفصيل الدخل» («وين راحت المصاري؟» 2026-12-14) — الدخل كلّه، وما خرج منه سطراً سطراً، والباقي صافي الربح ═══
function IncomeDialog({ inc, onClose }) {
  const out = [
    ['رواتب الدكاترة', inc.salary],
    ['حصص الدكاترة من الإجراءات', inc.doctorsProcedures],
    ['حصص الدكاترة من خدمات العيادة', inc.doctorsServices],
    ['أجور الممرضات', inc.nurses, 'من خدمات العيادة'],
    ['المواد', inc.materials, [inc.materialsProcedures > 0 && `إجراءات ${fmtNum(inc.materialsProcedures)}`,
      inc.materialsServices > 0 && `خدمات ${fmtNum(inc.materialsServices)}`].filter(Boolean).join(' + ') + ' — ثمنها للصندوق'],
    ['الفاضل من خدمات العيادة', inc.surplus, 'للصندوق'],
  ].filter(([, v]) => v > 0)
  return (
    <Modal title="تفصيل الدخل" subtitle="الدخل، وما يُخصم منه، والباقي صافي الربح" onClose={onClose} sheet>
      <table className="dr-inc-table">
        <tbody>
          <tr className="is-group"><th colSpan={2}>الدخل</th></tr>
          <tr><td>الكشوفات</td><td>{fmtNum(inc.visits)}</td></tr>
          <tr><td>الإجراءات</td><td>{fmtNum(inc.procedures)}</td></tr>
          {inc.services > 0 && <tr><td>خدمات العيادة</td><td>{fmtNum(inc.services)}</td></tr>}
          <tr className="is-sum"><td>مجموع الدخل</td><td>{fmtNum(inc.total)}</td></tr>
          <tr className="is-group"><th colSpan={2}>يُخصم منه</th></tr>
          {out.map(([k, v, note]) => (
            <tr key={k}><td>{k}{note && <small>{note}</small>}</td><td>− {fmtNum(v)}</td></tr>
          ))}
          <tr className={`is-net${inc.net < 0 ? ' is-loss' : ''}`}><td>{inc.net < 0 ? 'صافي الخسارة' : 'صافي الربح'}</td><td>{signed(inc.net)}</td></tr>
        </tbody>
      </table>
      {inc.owed > 0 && (
        <p className="dr-inc-note">
          منه <b>{fmtNum(inc.owed)} ل.س</b> مستحقّة على جهات الإحالة، لم يدفعها المريض:{' '}
          {[inc.owedVisits > 0 && `كشوفات ${fmtNum(inc.owedVisits)}`, inc.owedProcedures > 0 && `إجراءات ${fmtNum(inc.owedProcedures)}`,
            inc.owedServices > 0 && `خدمات ${fmtNum(inc.owedServices)}`].filter(Boolean).join('، ')}.
        </p>
      )}
      <p className="dr-inc-note">لا يشمل رواتب الموظفين والإيجار وباقي المصاريف.</p>
      <div className="dialog-actions"><button type="button" className="ghost" onClick={onClose}>إغلاق</button></div>
    </Modal>
  )
}

// ═══ المستحقّ للدكتور: الراتب بمكوّناته + حصّته من الإجراءات والحديد = ما يُدفع له (طلب المستخدم 2026-11-14) ═══
// سطرٌ لكلّ مكوّن: «الأيام · ٣ أيام × ٥٬٠٠٠ ··· ١٥٬٠٠٠»؛ والراتب الشهري الثابت القديم للشهر الكامل وحده.
export function DueBlock({ d, title = 'المستحقّ للدكتور' }) {
  const a = d.attendance
  const lines = accountLines(d, { patients: salaryPatientsOf(d), days: a.days, minutes: a.minutes })
  const fixed = !partsOf(d) && d.payKind === 'fixed'
  return (
    <footer className="dr-due">
      <div className="dr-due-head">
        <span className="dr-due-lbl">{title}</span>
        {d.settleCycle && <span className="dr-cycle">يُحاسَب {d.settleCycle === 'daily' ? 'يومياً' : 'شهرياً'}</span>}
        <strong className="dr-due-val">{d.due === null ? '—' : <>{fmtNum(d.due)}<small> ل.س</small></>}</strong>
      </div>
      {(lines.length > 0 || d.noPay || fixed) && (
        <ul className="dr-due-lines">
          {d.noPay && <li className="is-muted"><span className="dr-due-k">الراتب</span><span className="dr-due-q">لم يُضبط بعد</span><b>—</b></li>}
          {fixed && <li><span className="dr-due-k">راتب شهري ثابت</span>
            <span className="dr-due-q">{d.salary === null ? 'يُحسب للشهر الكامل وحده' : `${fmtNum(d.payAmount)} للشهر`}</span>
            <b>{d.salary === null ? '—' : fmtNum(d.salary)}</b></li>}
          {lines.map((l) => (
            <li key={l.key}>
              <span className="dr-due-k">{l.label}</span>
              <span className="dr-due-q" title={l.key === 'hours' ? clockTitle(a.minutes) : undefined}>
                {l.qty}{l.rate != null ? ` × ${fmtNum(l.rate)}` : ' — حصّته'}</span>
              <b>{l.value ? fmtNum(l.value) : 'صفر'}</b>
            </li>
          ))}
        </ul>
      )}
    </footer>
  )
}

// البطاقة كلّها تفتح وجهتها (لوحة الدكتور في التقارير، البروفايل في الصندوق) — بالنقر وبـ Enter.
// الاسم يبقى رابطاً حقيقياً (فتحٌ في تبويب جديد، قارئ الشاشة)؛ ورابطٌ داخل رابط غير صالح فلا <a> حولها.
function DoctorCard({ d, share, link }) {
  const a = d.attendance
  const navigate = useNavigate()
  const open = (e) => {
    if (!link || e.target.closest('a, button')) return
    if (window.getSelection?.().toString()) return   // تحديد نصٍّ لنسخه ليس نقراً
    navigate(link)
  }
  return (
    <article className={`dr-card${link ? ' is-link' : ''}`} onClick={open}
      {...(link ? { role: 'link', tabIndex: 0,
        onKeyDown: (e) => { if (e.key === 'Enter') navigate(link) } } : {})}>
      <header className="dr-card-head">
        <span className="dr-avatar" aria-hidden="true">{initial(d.doctor)}</span>
        <div className="dr-who">
          <h4>{link ? <Link to={link}>{d.doctor}</Link> : d.doctor}</h4>
          <span className="dr-meta">
            {d.specialty && <span>{d.specialty}</span>}
            {!d.active && <span className="dr-off">موقوف</span>}
          </span>
        </div>
        <div className={`dr-profit${d.diff < 0 ? ' is-loss' : ''}`}>
          <span>{d.diff !== null && d.diff < 0 ? 'خسارة' : 'صافي الربح'}</span>
          <strong>{d.diff === null ? '—' : signed(d.diff)}</strong>
        </div>
      </header>

      <div className="dr-figs">
        <div className="dr-fig">
          <span className="dr-fig-lbl">الحضور</span>
          <strong>{workedDays(a) ? daysText(workedDays(a)) : '—'}</strong>
          <span className="dr-fig-sub" title={a.minutes ? clockTitle(a.minutes) : undefined}>{a.minutes ? hoursText(a.minutes) : workedDays(a) ? 'بلا ساعات' : 'لم يحضر'}
            {a.procOnlyDays > 0 && <> · {procOnlyOfNote(a.procOnlyDays, a.campaignDays)}</>}</span>
        </div>
        <div className="dr-fig">
          <span className="dr-fig-lbl">المرضى</span>
          <strong>{fmtNum(d.patients)}</strong>
          <span className="dr-fig-sub">{procText(d.procedures)}</span>
        </div>
        <div className="dr-fig">
          <span className="dr-fig-lbl">الدخل</span>
          <strong>{fmtNum(d.income ?? d.shifa)}</strong>
          <span className="dr-fig-sub">كشوفات {fmtNum(d.visitShifa)}</span>
          {(d.procFull ?? d.procShifa) > 0 && <span className="dr-fig-sub">إجراءات {fmtNum(d.procFull ?? d.procShifa)}</span>}
        </div>
      </div>

      <PunctStrip p={d.p} />

      <div className="dr-share" title="حصّته من الدخل كلّه في الفترة">
        <div className="dr-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share}
          aria-label="حصّته من دخل الفترة"><span style={{ width: `${Math.max(share, share > 0 ? 2 : 0)}%` }} /></div>
        <span className="dr-share-txt">{fmtOne(share)}% من دخل الفترة</span>
      </div>

      {(a.noDeparture > 0 || a.onDuty > 0) && (
        <div className="dr-flags">
          {a.noDeparture > 0 && (
            <span className="badge warn sm" title="هذه الأيام بلا ساعات حتى يُصحَّح الانصراف">
              انصراف غير مسجَّل في {a.noDeparture === 1 ? 'يوم واحد' : a.noDeparture === 2 ? 'يومين' : daysText(a.noDeparture)}</span>
          )}
          {a.onDuty > 0 && <span className="badge blue sm">في الدوام الآن</span>}
        </div>
      )}

      <DueBlock d={d} />
    </article>
  )
}

// linkDashboard: صفحة «تقارير الدكاترة» تفتح لوحة الدكتور من اسمه (بدل البروفايل للمشرفة في الصندوق)
// ═══ «أرباح الشفاء من الأطباء» PDF بكبسة (طلب المستخدم 2026-11-20): كلّ دكتور بنشاطٍ أو مستحقّ في الفترة،
// الأعلى ربحاً أوّلاً — الورقة في components/reports/ProfitSheet.jsx، والمكتبات تُحمَّل عند الضغط وحده ═══
function ProfitPdfButton({ data }) {
  const [busy, setBusy] = useState(false)
  const [toast, showToast] = useToast()
  const run = async () => {
    setBusy(true)
    try {
      const [{ sheetPdf }, sheet] = await Promise.all([import('../payroll-pdf.jsx'), import('../components/reports/ProfitSheet.jsx')])
      const { default: ProfitSheet, profitRow, PROFIT_TITLE } = sheet
      const rows = data.doctors.filter((d) => (d.due ?? 0) > 0 || hasActivity(d)).map(profitRow)
        .sort((a, b) => b.profit - a.profit || a.doctor.localeCompare(b.doctor, 'ar'))
      const now = new Date()
      const printedAt = `${fmtDay(now)} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      const period = data.month || (data.from === data.to ? data.from : `${data.from}_${data.to}`)
      await sheetPdf(<ProfitSheet data={data} rows={rows} printedAt={printedAt} />, `${PROFIT_TITLE.replace(/ /g, '-')}-${period}.pdf`)
    } catch (ex) { showToast(`تعذّر إنشاء الـ PDF: ${ex.message}`) } finally { setBusy(false) }
  }
  return (
    <>
      <button type="button" className="secondary dr-pdf" onClick={run} disabled={busy}>
        {busy ? 'جارٍ إنشاء الـ PDF…' : 'أرباح الشفاء (PDF)'}</button>
      {toast}
    </>
  )
}

export function DoctorsTab({ canWrite, linkDashboard = false, profitPdf = false }) {
  const p = usePeriodParams({ dflt: 'month' })
  // الشهر يُرسل ?month= كما كان (الخادم يرجّع data.month للرابط والـ PDF)، والباقي من–إلى
  const query = p.mode === 'month' ? { month: p.month } : p.range
  const [data, err] = useAccounts(query)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('profit')

  const dashQuery = periodSearch(p)
  const linkOf = (d) => (linkDashboard ? `/clinic/doctors/${d.doctorId}/dashboard?${dashQuery}`
    : canWrite ? `/clinic/doctors/${d.doctorId}` : null)

  const { active, idle, shown } = useMemo(() => {
    if (!data) return { active: [], idle: [], shown: [] }
    const withP = data.doctors.map((d) => ({ ...d, p: data.punct?.[d.doctorId] || null }))
    const act = withP.filter(hasActivity)
    const cmp = SORTS.find(([k]) => k === sort)[2]
    return {
      active: act,
      idle: withP.filter((d) => !hasActivity(d)),
      shown: act.filter((d) => matchesAr(`${d.doctor} ${d.specialty}`, search)).sort(cmp),
    }
  }, [data, search, sort])
  const searching = search.trim() !== ''
  // حصّة الدكتور من دخل الفترة كلّه (مع خدمات العيادة) — نفس رقم خانة «دخل الشفاء» فوق
  const shareOf = (d) => {
    const total = data.income?.total ?? data.revenue ?? data.totals.shifa
    const own = data.income ? d.income : d.shifa
    return total > 0 ? Math.round((own / total) * 1000) / 10 : 0
  }

  return (
    <div className="dr">
      <PeriodBar p={p} />

      {err ? <p className="error">{err}</p> : !data ? <p className="empty">جارٍ التحميل…</p>
        : data.doctors.length === 0 ? <p className="empty">لا دكاترة في هذه الفترة.</p> : (
          <>
            <Summary data={data} active={active} />

            {data.noDeparture > 0 && (
              <p className="dr-note is-warn" role="alert">
                {data.noDeparture === 1 ? 'دكتورٌ واحد' : `${fmtNum(data.noDeparture)} دكاترة`} يُحسب لهم بالساعة عندهم أيامٌ بلا
                انصراف: ساعاتها لا تُحسب، فراتبهم أقلّ من المستحقّ حتى يُصحَّح الانصراف
                {canWrite ? ' (لوحة الدكتور ← الحضور والانصراف).' : '.'}
              </p>
            )}

            <div className="dr-tools">
              <div className="dr-search" role="search">
                <SearchIcon />
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="ابحث باسم الدكتور أو الاختصاص…" aria-label="ابحث في الدكاترة" />
                {searching && <button type="button" className="dr-clear" aria-label="مسح البحث" onClick={() => setSearch('')}>×</button>}
              </div>
              <div className="dr-sort" role="group" aria-label="الترتيب">
                {SORTS.map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={sort === k} className={sort === k ? 'is-on' : ''}
                    onClick={() => setSort(k)}>{label}</button>
                ))}
              </div>
              <span className="dr-count" aria-live="polite">
                {searching ? `${fmtNum(shown.length)} من ${fmtNum(active.length)}` : `${fmtNum(active.length)} دكتور بنشاط`}
              </span>
              {profitPdf && <ProfitPdfButton data={data} />}
            </div>

            {shown.length === 0 ? (
              <div className="dr-empty">
                {searching ? <>
                  <strong>ما في دكتور بهالاسم</strong>
                  <span>لا نتائج لـ «{search.trim()}» بين دكاترة هذه الفترة.</span>
                  <button type="button" className="ghost" onClick={() => setSearch('')}>مسح البحث</button>
                </> : <strong>لا نشاط لأيّ دكتور في هذه الفترة.</strong>}
              </div>
            ) : (
              <div className="dr-grid">
                {shown.map((d) => <DoctorCard key={d.doctorId} d={d} share={shareOf(d)} link={linkOf(d)} />)}
              </div>
            )}

            {idle.length > 0 && !searching && (
              <div className="dr-idle">
                <span className="dr-idle-lbl">بلا نشاط في هذه الفترة:</span>
                {idle.map((d) => {
                  const l = linkOf(d)
                  return l ? <Link key={d.doctorId} to={l} className="dr-chip">{d.doctor}</Link>
                    : <span key={d.doctorId} className="dr-chip">{d.doctor}</span>
                })}
              </div>
            )}

            {data.noPay > 0 && (
              <p className="dr-note">
                {data.noPay === 1 ? 'دكتورٌ واحد' : `${fmtNum(data.noPay)} دكاترة`} لم يُضبط راتبهم بعد، فراتبهم صفرٌ هنا وربحهم = دخلهم كاملاً.
                {canWrite && ' يُضبط من بروفايل الدكتور ← حساب الدكتور.'}
              </p>
            )}
            {data.fixedPartial > 0 && (
              <p className="dr-note">
                {data.fixedPartial === 1 ? 'دكتورٌ واحد' : `${fmtNum(data.fixedPartial)} دكاترة`} على «راتب شهري ثابت» القديم —
                يُحسب للشهر الكامل وحده، فهو خارج مجموع هذه الفترة.
              </p>
            )}

            <details className="dr-how">
              <summary>كيف تُحسب هذه الأرقام؟</summary>
              <dl>
                <dt>الحضور</dt>
                <dd>الأيام التي سُجّل فيها وصول الدكتور، والساعات من الوصول إلى الانصراف. يومٌ بلا انصراف يُعدّ يوماً بلا ساعات.</dd>
                <dt>المرضى</dt>
                <dd>الكشوف التي انتهت في جلسات الفترة. الإجراءات تُعدّ وحدها.</dd>
                <dt>الدخل</dt>
                <dd>الكشوفات: رسم كلّ زيارةٍ حضرت (كما في الجرد)، ومريض الحملة بلا كشفية يُعدّ بصفر. الإجراءات: كلّ ما دفعه المريض عن كلّ إجراءٍ قُبض في الفترة، مع المواد.
                  خدمات العيادة: سعر كلّ جلسة. دخل الدكتور في بطاقته كشوفاته وإجراءاته وحدها. وما يُخصم منه في «تفصيل الدخل».</dd>
                <dt>الالتزام بالدوام</dt>
                <dd>من زرّ «وصل الطبيب»: بالوقت حتى {fmtNum(data.grace ?? 20)} دقيقة من بداية الدوام، وبعدها تأخير. نسبة التأخير = أيام التأخير ÷ أيام الحضور المسجَّل.
                  الغياب = يوم دوامٍ بلا وصول ولا مريض، والاعتذار لا يُعدّ غياباً. «بمواعيد خاصة» يأتي على مواعيده مع مرضاه فلا يُحسب عليه تأخير.</dd>
                <dt>صافي الربح</dt>
                <dd>الدخل ناقص رواتب الدكاترة وحصصهم والممرضات والمواد وفاضل الخدمات — وهو حصّة الشفاء ناقص الرواتب. وفي بطاقة الدكتور: حصّة الشفاء من دخله ناقص راتبه. للعرض فقط: الراتب لا يُسحب من الإيرادات ولا يمسّ الجرد ولا الصندوق.</dd>
                <dt>الراتب</dt>
                <dd>بإعداد الدكتور الحالي: مجموع ما اختير له من المرضى × سعر المريض، والأيام × اليومية، والساعات × سعر الساعة.</dd>
                <dt>المستحقّ للدكتور</dt>
                <dd>ما يُدفع له عن الفترة: راتبه بمكوّناته، ومعه حصّته من كلّ إجراءٍ قُبض في الفترة، وحصّته من خدمات العيادة.
                  في وضع «يوم» هو حساب ذلك اليوم وحده، وتفصيله يوماً بيوم في لوحة الدكتور.</dd>
              </dl>
            </details>
          </>
        )}
    </div>
  )
}
