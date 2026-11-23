import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './online-booking.css'

// ═══════════════════════════════════════════════════════════════════
// موقع الحجز أونلاين للمريض — /book (فرع online-booking، تجربة محلّية 2026-11-23)
// ═══════════════════════════════════════════════════════════════════
// الجوال أوّلاً. الدخول برقم الموبايل ⇒ الأشخاص على الرقم ⇒ الطبيب ⇒ التأكيد (النوع يقرّره الخادم).
// بلا وقتٍ ولا موعد: رقم الدور عند الوصول. و«العيادة الآن» أرقامٌ فقط.
// صفحةٌ مستقلّة عن لوحة الموظفين: توكنها غير توكنهم (ob_token) وطلباتها إلى /api/public/online.

const BASE = '/api/public/online'
const store = {
  get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { /* وضع خاصّ */ } },
}
async function call(path, { token, method = 'GET', body } = {}) {
  let r
  try {
    r = await fetch(BASE + path, {
      method, body: body ? JSON.stringify(body) : undefined,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    })
  } catch { throw Object.assign(new Error('لا اتصال بالإنترنت — حاول مرّة أخرى'), { code: 'NETWORK' }) }
  let data = null
  try { data = await r.json() } catch { /* ردّ بلا JSON */ }
  if (!r.ok) throw Object.assign(new Error(data?.error || 'تعذّر الطلب — حاول مرّة أخرى'), { status: r.status, code: data?.code })
  return data
}

// ── تنسيق: أرقام إنجليزية (قرار النظام)، تاريخ «الثلاثاء 24/11»، ساعة «4:00 م» ──
const toLatin = (s) => String(s ?? '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول']
const dayDate = (day) => new Date(`${day}T12:00:00Z`)
const fmtDay = (day) => { if (!day) return ''; const d = dayDate(day); return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}` }
const relDay = (day, today, tomorrow) => (day === today ? 'اليوم' : day === tomorrow ? 'غداً' : '')
const parts12 = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return { t: `${h % 12 || 12}:${String(m).padStart(2, '0')}`, ap: h < 12 ? 'ص' : 'م' } }
const fmtTime = (hhmm) => { const p = parts12(hhmm); return `${p.t} ${p.ap}` }
const fmtRange = (a, b) => { const x = parts12(a), y = parts12(b); return x.ap === y.ap ? `${x.t} – ${y.t} ${y.ap}` : `${x.t} ${x.ap} – ${y.t} ${y.ap}` }
const fmtMoney = (n) => `${Number(n || 0).toLocaleString('en-US')} ل.س`
const VISIT = { consultation: 'معاينة', followup: 'مراجعة' }
const seatsText = (n) => (n === 1 ? 'بقي مكانٌ واحد' : n === 2 ? 'بقي مكانان' : n <= 10 ? `بقي ${n} أماكن` : `بقي ${n} مكاناً`)
const nameError = (v) => {
  const t = String(v || '').replace(/\s+/g, ' ').trim()
  if (!t) return 'اكتب الاسم الثلاثي'
  if (!/^[ء-ي٠-٩ٱ-ۓ\s]+$/.test(t) || /[٠-٩]/.test(t)) return 'الاسم بالأحرف العربية فقط'
  if (t.split(' ').length < 3) return 'اكتب الاسم ثلاثياً: الاسم واسم الأب والكنية'
  return null
}

// ── أيقونات ──
const I = {
  back: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M9 6l6 6-6 6" /></svg>,
  next: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>,
  phone: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M11 18h2" /></svg>,
  plus: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>,
  check: <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>,
  info: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v5M12 16.5v.5" strokeLinecap="round" /></svg>,
  clock: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="9.5" /><path d="M12 6.5V12l3.5 2" /></svg>,
  steth: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 3v6a4 4 0 008 0V3" /><path d="M10 13v3a5 5 0 0010 0v-2" /><circle cx="20" cy="12" r="2" /></svg>,
  book: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" /></svg>,
  list: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></svg>,
  live: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 12h4l3-7 4 14 3-7h4" /></svg>,
  logo: (
    <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect x="15" y="5" width="10" height="30" rx="3.5" fill="#7fd6b8" /><rect x="5" y="15" width="30" height="10" rx="3.5" fill="#7fd6b8" />
      <path d="M20 15v10M15 20h10" stroke="#0b3d3a" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  ),
}

// ═══ الدخول برقم الموبايل ═══
function Login({ onIn }) {
  const [mobile, setMobile] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const submit = async (e) => {
    e.preventDefault()
    const m = toLatin(mobile).replace(/[\s-]/g, '')
    if (!/^09\d{8}$/.test(m)) { setErr('رقم الموبايل يبدأ بـ 09 ويتكوّن من 10 أرقام'); return }
    setBusy(true); setErr(null)
    try { const r = await call('/login', { method: 'POST', body: { mobile: m } }); onIn(r.token, r.mobile) }
    catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  return (
    <div className="ob ob-login">
      <div className="ob-hero ob-hero-tall">
        <div className="ob-login-intro">
          <div className="ob-logo">{I.logo}</div>
          <div className="ob-kicker">جمعية الشفاء الخيرية · العيادات</div>
          <h1>احجز دورك<br />وأنت في بيتك</h1>
          <p className="ob-lead">اكتب رقم موبايلك لتظهر لك الأسماء المسجّلة عليه، ثمّ اختر الطبيب.</p>
        </div>
      </div>
      <form className="ob-sheet ob-body" onSubmit={submit} noValidate>
        <label className="ob-label" htmlFor="ob-mobile">رقم الموبايل</label>
        <div className={`ob-input${err ? ' is-error' : ''}`} dir="ltr">
          <span className="ob-input-icon">{I.phone}</span>
          <input id="ob-mobile" type="tel" inputMode="numeric" autoComplete="tel" placeholder="09XX XXX XXX" maxLength={14}
            value={mobile} onChange={(e) => { setMobile(e.target.value); setErr(null) }} autoFocus />
        </div>
        {err && <p className="ob-error" role="alert">{err}</p>}
        <button className="ob-btn" disabled={busy}>{busy ? 'لحظة…' : <>متابعة {I.next}</>}</button>
        <div className="ob-grow" />
        <p className="ob-foot">للحالات الإسعافية لا تنتظر الحجز — توجّه إلى العيادة مباشرة</p>
      </form>
    </div>
  )
}

// ═══ الرأس الداكن: رجوع + عنوان + سطرٌ تحته + شريط الخطوات ═══
function Head({ title, sub, onBack, step, children, onLogout, mobile }) {
  return (
    <header className="ob-hero">
      <div className="ob-bar">
        {onBack ? <button type="button" className="ob-back" onClick={onBack} aria-label="رجوع">{I.back}</button> : <div className="ob-logo-sm">{I.logo}</div>}
        <div className="ob-bar-text"><h2>{title}</h2>{sub && <small>{sub}</small>}</div>
        {onLogout && (
          <button type="button" className="ob-num" onClick={onLogout} title="الدخول برقمٍ آخر">
            <bdi dir="ltr">{mobile}</bdi><span>تغيير</span>
          </button>
        )}
      </div>
      {step != null && <div className="ob-steps" aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= step ? 'on' : ''} />)}</div>}
      {children}
    </header>
  )
}

// ═══ ١) لمن الحجز؟ ═══
function PersonStep({ me, onPick, onNew }) {
  const booked = (pid) => me.bookings.filter((b) => String(b.patient_id) === String(pid))
  if (!me.persons.length) {
    return (
      <div className="ob-body">
        <div className="ob-empty-card">
          <div className="ob-empty-icon">{I.info}</div>
          <b>لا أسماء مسجّلة على هذا الرقم</b>
          <p>أضف المريض باسمه الثلاثي كما في الهوية وتاريخ ميلاده.</p>
        </div>
        <button type="button" className="ob-btn" onClick={onNew}>{I.plus} إضافة المريض</button>
      </div>
    )
  }
  return (
    <div className="ob-body">
      {me.persons.map((p) => (
        <button key={p.id} type="button" className="ob-card ob-person" onClick={() => onPick(p)}>
          <span className="ob-av">{p.full_name.trim()[0]}</span>
          <span className="ob-person-text">
            <b>{p.full_name}</b>
            {p.birth_year && <span className="ob-muted">مواليد {p.birth_year}</span>}
            {booked(p.id).map((b) => (
              <span key={b.id} className="ob-pill ok">● محجوز {fmtDay(b.day)} عند د. {b.doctor_name}</span>
            ))}
          </span>
          <span className="ob-chev">{I.next}</span>
        </button>
      ))}
      <button type="button" className="ob-add" onClick={onNew}>{I.plus} شخص آخر غير موجود في القائمة</button>
    </div>
  )
}

// ═══ ١-ب) شخص جديد: الاسم الثلاثي كما في الهوية + تاريخ الميلاد ═══
function NewPersonStep({ initial, onDone }) {
  const nowY = new Date().getFullYear()
  const [name, setName] = useState(initial?.full_name || '')
  const [d, setD] = useState(initial?.birth_date ? Number(initial.birth_date.slice(8)) : '')
  const [m, setM] = useState(initial?.birth_date ? Number(initial.birth_date.slice(5, 7)) : '')
  const [y, setY] = useState(initial?.birth_date ? Number(initial.birth_date.slice(0, 4)) : '')
  const [err, setErr] = useState(null)
  const years = useMemo(() => Array.from({ length: 111 }, (_, i) => nowY - i), [nowY])
  const daysIn = y && m ? new Date(Date.UTC(y, m, 0)).getUTCDate() : 31
  const submit = (e) => {
    e.preventDefault()
    const ne = nameError(name)
    if (ne) { setErr({ field: 'name', msg: ne }); return }
    if (!d || !m || !y || d > daysIn) { setErr({ field: 'date', msg: 'اختر تاريخ الميلاد كاملاً: اليوم والشهر والسنة' }); return }
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    if (dayDate(iso) > new Date()) { setErr({ field: 'date', msg: 'تاريخ الميلاد في المستقبل' }); return }
    onDone({ full_name: name.replace(/\s+/g, ' ').trim(), birth_date: iso })
  }
  return (
    <form className="ob-body ob-gap" onSubmit={submit} noValidate>
      <div>
        <label className="ob-label" htmlFor="ob-name">الاسم الثلاثي</label>
        <div className={`ob-input ob-input-text${err?.field === 'name' ? ' is-error' : ''}`}>
          <input id="ob-name" value={name} autoComplete="name" placeholder="مثال: رنا محمد العلي"
            onChange={(e) => { setName(e.target.value); setErr(null) }} autoFocus />
        </div>
        <p className="ob-hint">الاسم، ثمّ اسم الأب، ثمّ الكنية — كما في الهوية، بالأحرف العربية</p>
      </div>
      <div>
        <span className="ob-label">تاريخ الميلاد</span>
        <div className={`ob-date${err?.field === 'date' ? ' is-error' : ''}`}>
          <select aria-label="اليوم" value={d} onChange={(e) => { setD(Number(e.target.value)); setErr(null) }}>
            <option value="">اليوم</option>
            {Array.from({ length: daysIn }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <select aria-label="الشهر" value={m} onChange={(e) => { setM(Number(e.target.value)); setErr(null) }}>
            <option value="">الشهر</option>
            {MONTHS.map((n, i) => <option key={n} value={i + 1}>{n} ({i + 1})</option>)}
          </select>
          <select aria-label="السنة" value={y} onChange={(e) => { setY(Number(e.target.value)); setErr(null) }}>
            <option value="">السنة</option>
            {years.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>
      {err && <p className="ob-error" role="alert">{err.msg}</p>}
      <div className="ob-note">{I.info}<span>إن كان مسجّلاً عندنا من قبل، يُربط بملفّه وتُحسب له المراجعة إن كانت له. والاستقبال تتحقّق من الهوية عند الوصول.</span></div>
      <div className="ob-grow" />
      <button className="ob-btn">متابعة {I.next}</button>
    </form>
  )
}

// ═══ ٢) الطبيب — من جلسات اليوم والغد المفتوحة للموقع ═══
function DoctorStep({ data, day, setDay, onPick, busyId }) {
  const [spec, setSpec] = useState('')
  const current = data.days.find((x) => x.day === day) || data.days[0]
  const specs = useMemo(() => [...new Set((current?.sessions || []).map((s) => s.specialty).filter(Boolean))], [current])
  if (!current) {
    return (
      <div className="ob-body">
        <ClosedState data={data} />
      </div>
    )
  }
  const list = current.sessions.filter((s) => !spec || s.specialty === spec)
  return (
    <div className="ob-body">
      {specs.length > 1 && (
        <div className="ob-chips" role="tablist">
          <button type="button" className={`ob-chip${!spec ? ' on' : ''}`} onClick={() => setSpec('')}>الكل</button>
          {specs.map((s) => <button type="button" key={s} className={`ob-chip${spec === s ? ' on' : ''}`} onClick={() => setSpec(s)}>{s}</button>)}
        </div>
      )}
      {list.map((s) => {
        const pct = s.full ? 100 : Math.max(8, Math.min(92, 100 - s.left * 10))
        return (
          <button key={s.session_id} type="button" className={`ob-card ob-doc${s.full ? ' is-full' : ''}`} disabled={s.full || busyId != null}
            onClick={() => onPick(s)} aria-busy={busyId === s.session_id}>
            <span className="ob-doc-top">
              <span className="ob-doc-ic">{I.steth}</span>
              <span className="ob-doc-name"><b>د. {s.doctor_name}</b><span className="ob-muted">{s.specialty || 'عيادة عامة'}</span></span>
              {s.full ? <span className="ob-tag-full">اكتملت حجوزات الموقع</span> : <span className="ob-chev">{busyId === s.session_id ? '…' : I.next}</span>}
            </span>
            <span className="ob-doc-meta">
              <span>الدوام {fmtRange(s.start_time, s.end_time)}</span>
              {!s.full && <span className="ob-seats">{seatsText(s.left)}<span className="ob-meter"><i style={{ width: `${pct}%` }} /></span></span>}
            </span>
          </button>
        )
      })}
      {data.days.length === 1 && !data.tomorrow_open && (
        <p className="ob-hint ob-center">حجز الغد يُفتح الساعة {fmtTime(data.open_time)}</p>
      )}
    </div>
  )
}
function ClosedState({ data }) {
  return (
    <div className="ob-closed">
      <div className="ob-clock">{I.clock}</div>
      {!data.tomorrow_open ? (
        <>
          <h3>لم يُفتح حجز الغد بعد</h3>
          <p>يُفتح الحجز كلّ يومٍ الساعة</p>
          <div className="ob-big-time">{fmtTime(data.open_time)}</div>
          <p className="ob-hint">الأماكن محدودة لكلّ طبيب، فاحجز باكراً.</p>
        </>
      ) : (
        <>
          <h3>لا عيادات متاحة للحجز الآن</h3>
          <p>جرّب لاحقاً — تُضاف عيادات الغد مساءً.</p>
        </>
      )}
    </div>
  )
}

// ═══ ٣) التأكيد — النوع والأجر من الخادم مع سببه ═══
function ConfirmStep({ preview, person, today, tomorrow, onConfirm, busy, err }) {
  const s = preview.session
  const why = preview.visit_type === 'followup'
    ? `لأنّ المعاينة السابقة عند د. ${s.doctor_name} كانت يوم ${fmtDay(preview.last_consultation_day)}، والمراجعة متاحة حتى ${fmtDay(preview.followup_until)}.`
    : person.patient_id ? 'لا معاينة سابقة عند هذا الطبيب خلال مدّة المراجعة.'
      : 'إن تبيّن عند الوصول أنّ له معاينةً قريبة عند هذا الطبيب، يحوّلها الاستقبال إلى مراجعة.'
  const rel = relDay(s.day, today, tomorrow)
  return (
    <div className="ob-body ob-gap-sm">
      <div className="ob-vt">
        <div className="ob-vt-k">نوع الزيارة</div>
        <div className="ob-vt-v">{VISIT[preview.visit_type]}<span className="ob-price">{fmtMoney(preview.fee)}</span></div>
        <p>{why}</p>
      </div>
      <div className="ob-card ob-sum">
        <div><span>المريض</span><b>{preview.full_name}</b></div>
        <div><span>الطبيب</span><b>د. {s.doctor_name}{s.specialty ? ` · ${s.specialty}` : ''}</b></div>
        <div><span>اليوم</span><b>{rel ? `${rel} · ` : ''}{fmtDay(s.day)}</b></div>
        <div><span>الدوام</span><b>{fmtRange(s.start_time, s.end_time)}</b></div>
      </div>
      <div className="ob-note">{I.clock}<span>رقم الدور يُعطى عند وصولك إلى العيادة، والأسبقية لمن يصل أوّلاً. أحضر الهوية.</span></div>
      {err && <p className="ob-error" role="alert">{err}</p>}
      <div className="ob-grow" />
      <button type="button" className="ob-btn" disabled={busy} onClick={onConfirm}>{busy ? 'جارٍ الحجز…' : 'تأكيد الحجز'}</button>
    </div>
  )
}

// ═══ تمّ ═══
function DoneScreen({ done, today, tomorrow, onAnother, onMine }) {
  const s = done.session
  const rel = relDay(s.day, today, tomorrow)
  return (
    <div className="ob ob-done">
      <div className="ob-hero ob-hero-fill">
        <div className="ob-done-head">
          <div className="ob-ok-ring"><div>{I.check}</div></div>
          <h1>تمّ حجزك</h1>
          <p className="ob-lead">ننتظرك {rel ? `${rel} ` : ''}{fmtDay(s.day)} — الدوام من {fmtTime(s.start_time)}</p>
        </div>
        <div className="ob-done-body">
          <div className="ob-card ob-ticket">
            <div className="ob-tk-h">
              <div><b>{done.full_name}</b><span>{VISIT[done.visit_type]} · {fmtMoney(done.fee)}</span></div>
              <span className="ob-pill t">أونلاين</span>
            </div>
            <div className="ob-dash" />
            <div className="ob-tk-g">
              <div><span>الطبيب</span><b>د. {s.doctor_name}</b></div>
              <div><span>الاختصاص</span><b>{s.specialty || '—'}</b></div>
              <div><span>اليوم</span><b>{fmtDay(s.day)}</b></div>
              <div><span>الدوام</span><b>{fmtRange(s.start_time, s.end_time)}</b></div>
            </div>
            <p className="ob-tk-note">رقم الدور عند الوصول · أحضر الهوية</p>
          </div>
          <button type="button" className="ob-btn ob-btn-glass" onClick={onAnother}>حجز لشخص آخر</button>
          <button type="button" className="ob-link-light" onClick={onMine}>حجوزاتي</button>
        </div>
      </div>
    </div>
  )
}

// ═══ حجوزاتي ═══
const STATUS_LINE = (b) => {
  if (b.apologized && b.status === 'waiting') return { cls: 'bad', text: 'الطبيب معتذر عن هذا اليوم — تواصل مع العيادة' }
  if (b.status === 'waiting') return { cls: 'wait', text: 'بانتظار وصولك — رقم الدور يُعطى عند الوصول' }
  if (b.status === 'arrived') return { cls: 'ok', text: b.ahead > 0 ? `رقمك ${b.arrival_number} — قبلك ${b.ahead}` : `رقمك ${b.arrival_number} — أنت التالي` }
  if (b.status === 'in_service') return { cls: 'ok', text: 'أنت عند الطبيب الآن' }
  if (b.status === 'waiting_return') return { cls: 'wait', text: `رقمك ${b.arrival_number} — خروج مؤقت، عد حين تُنادى` }
  return { cls: '', text: '' }
}
function MineView({ me, today, tomorrow, token, onChanged, onBook }) {
  const [asking, setAsking] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const cancel = async (id) => {
    setBusy(true); setErr(null)
    try { await call('/cancel', { token, method: 'POST', body: { appointment_id: id } }); setAsking(null); onChanged() }
    catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  if (!me.bookings.length) {
    return (
      <div className="ob-body">
        <div className="ob-empty-card"><div className="ob-empty-icon">{I.book}</div><b>لا حجوزات قائمة</b><p>احجز دوراً لك أو لأحد أفراد عائلتك.</p></div>
        <button type="button" className="ob-btn" onClick={onBook}>احجز الآن</button>
      </div>
    )
  }
  return (
    <div className="ob-body">
      {me.bookings.map((b) => {
        const st = STATUS_LINE(b), rel = relDay(b.day, today, tomorrow)
        return (
          <div key={b.id} className="ob-card ob-mine">
            <div className="ob-mine-h">
              <div><b>{b.full_name}</b><span className="ob-muted">د. {b.doctor_name}{b.specialty ? ` · ${b.specialty}` : ''}</span></div>
              <span className="ob-pill t">{VISIT[b.visit_type] || 'زيارة'}</span>
            </div>
            <div className="ob-mine-meta">
              <span>{rel ? `${rel} · ` : ''}{fmtDay(b.day)}</span><span>{fmtRange(b.start_time, b.end_time)}</span><span>{fmtMoney(b.fee)}</span>
            </div>
            {st.text && <div className={`ob-status ${st.cls}`}>{st.text}</div>}
            {b.can_cancel && (asking === b.id ? (
              <div className="ob-ask">
                <span>إلغاء حجز {b.full_name.split(' ')[0]}؟ يتحرّر مكانه لغيره.</span>
                <div><button type="button" className="ob-mini danger" disabled={busy} onClick={() => cancel(b.id)}>{busy ? '…' : 'نعم، ألغِ'}</button>
                  <button type="button" className="ob-mini" disabled={busy} onClick={() => setAsking(null)}>لا</button></div>
              </div>
            ) : (
              <button type="button" className="ob-cancel" onClick={() => { setAsking(b.id); setErr(null) }}>إلغاء الحجز</button>
            ))}
          </div>
        )
      })}
      {err && <p className="ob-error" role="alert">{err}</p>}
    </div>
  )
}

// ═══ العيادة الآن — أرقامٌ فقط ═══
const LIVE_EVERY_MS = 20000
function LiveView({ mineToday }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [at, setAt] = useState(null)
  const load = useCallback(async () => {
    try { const d = await call('/live'); setData(d); setErr(null); setAt(new Date()) } catch (ex) { setErr(ex.message) }
  }, [])
  useEffect(() => {
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, LIVE_EVERY_MS)
    const v = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', v)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v) }
  }, [load])
  if (!data) return <div className="ob-body"><p className="ob-hint ob-center">{err || 'جارٍ التحميل…'}</p></div>
  const mine = (doctor) => new Set(mineToday.filter((b) => b.doctor_name === doctor && b.arrival_number != null).map((b) => b.arrival_number))
  return (
    <div className="ob-body">
      <p className="ob-live-stamp"><span className="ob-dot" /> يتحدّث وحده كلّ 20 ثانية{at ? ` · آخر تحديث ${fmtTime(`${at.getHours()}:${at.getMinutes()}`)}` : ''}</p>
      {data.urgent_present && <div className="ob-note ob-note-warn">{I.info}<span>في العيادة حالةٌ إسعافية الآن — قد يتأخّر الدور قليلاً.</span></div>}
      {!data.board.length && <div className="ob-empty-card"><div className="ob-empty-icon">{I.live}</div><b>لا عيادات تعمل الآن</b><p>تظهر هنا أرقام الدور عند بدء الدوام.</p></div>}
      {data.board.map((c) => {
        const my = mine(c.doctor_name)
        return (
          <div key={`${c.doctor_name}-${c.room}`} className={`ob-card ob-live${c.closed ? ' is-closed' : ''}`}>
            <div className="ob-live-h">
              <div><b>د. {c.doctor_name}</b><span className="ob-muted">{c.specialty}{c.room ? ` · العيادة ${c.room}` : ''}</span></div>
              <div className="ob-now">
                <span>عند الطبيب</span>
                <b className={c.current && my.has(c.current.queue_number) ? 'is-mine' : ''}>{c.closed ? '—' : c.current ? c.current.queue_number : '—'}</b>
              </div>
            </div>
            {c.closed ? <p className="ob-live-msg">انتهى الدوام</p> : c.awaiting_doctor ? <p className="ob-live-msg">الطبيب لم يصل بعد</p> : null}
            {!c.closed && (
              <>
                <Row label="في الصالة" nums={c.queue.filter((q) => q.arrived).map((q) => q.queue_number)} my={my} empty="لا أحد ينتظر" />
                {c.returning.length > 0 && <Row label="خروج مؤقت" nums={c.returning.map((q) => q.queue_number)} my={my} tone="ret" />}
              </>
            )}
            <Row label="انتهى" nums={c.done} my={my} tone="done" empty="لم ينتهِ أحد بعد" />
          </div>
        )
      })}
    </div>
  )
}
function Row({ label, nums, my, tone = '', empty }) {
  return (
    <div className="ob-row">
      <span className="ob-row-k">{label}</span>
      <span className="ob-nums">
        {nums.length ? nums.map((n) => <i key={n} className={`${tone}${my.has(n) ? ' is-mine' : ''}`}>{n}</i>) : <em>{empty}</em>}
      </span>
    </div>
  )
}

// ═══ الصفحة ═══
export default function OnlineBooking() {
  const [token, setToken] = useState(() => store.get('ob_token'))
  const [mobile, setMobile] = useState(() => store.get('ob_mobile'))
  const [tab, setTab] = useState('book')            // book | mine | live
  const [step, setStep] = useState('person')        // person | new | doctor | confirm | done
  const [me, setMe] = useState(null)
  const [sessions, setSessions] = useState(null)
  const [day, setDay] = useState(null)
  const [person, setPerson] = useState(null)        // { patient_id, full_name } أو { full_name, birth_date }
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const top = useRef(null)

  const logout = useCallback(() => {
    store.set('ob_token', null); store.set('ob_mobile', null)
    setToken(null); setMobile(null); setMe(null); setSessions(null); setStep('person'); setTab('book')
  }, [])
  const guard = useCallback((ex) => { if (ex.status === 401) { logout(); return true } return false }, [logout])
  const loadMe = useCallback(async () => {
    try { setMe(await call('/me', { token })) } catch (ex) { if (!guard(ex)) setErr(ex.message) }
  }, [token, guard])
  const loadSessions = useCallback(async () => {
    try {
      const d = await call('/sessions', { token })
      setSessions(d)
      setDay((cur) => (d.days.some((x) => x.day === cur) ? cur : d.days[0]?.day || null))
    } catch (ex) { if (!guard(ex)) setErr(ex.message) }
  }, [token, guard])
  useEffect(() => { if (token) loadMe() }, [token, loadMe])
  useEffect(() => { top.current?.scrollTo?.(0, 0); window.scrollTo(0, 0) }, [step, tab])

  if (!token) return <Login onIn={(t, m) => { store.set('ob_token', t); store.set('ob_mobile', m); setToken(t); setMobile(m) }} />

  const today = me?.today || sessions?.today || null
  const tomorrow = me?.tomorrow || sessions?.tomorrow || null
  const restart = () => { setPerson(null); setPreview(null); setDone(null); setErr(null); setStep('person'); setTab('book'); loadMe() }
  const pickPerson = (p) => { setPerson(p); setErr(null); setStep('doctor'); loadSessions() }
  const pickSession = async (s) => {
    setBusyId(s.session_id); setErr(null)
    try {
      const body = { session_id: s.session_id, ...(person.patient_id ? { patient_id: person.patient_id } : { full_name: person.full_name, birth_date: person.birth_date }) }
      setPreview(await call('/preview', { token, method: 'POST', body })); setStep('confirm')
    } catch (ex) { if (!guard(ex)) { setErr(ex.message); loadSessions() } } finally { setBusyId(null) }
  }
  const confirm = async () => {
    setBusy(true); setErr(null)
    try {
      const body = { session_id: preview.session.session_id, ...(person.patient_id ? { patient_id: person.patient_id } : { full_name: person.full_name, birth_date: person.birth_date }) }
      const r = await call('/book', { token, method: 'POST', body })
      setDone(r); setStep('done'); loadMe()
    } catch (ex) { if (!guard(ex)) setErr(ex.message) } finally { setBusy(false) }
  }

  if (tab === 'book' && step === 'done' && done) {
    return <DoneScreen done={done} today={today} tomorrow={tomorrow} onAnother={restart} onMine={() => { restart(); setTab('mine') }} />
  }

  const who = person ? (person.full_name || '') : ''
  let head
  if (tab === 'mine') head = <Head title="حجوزاتي" sub="لكلّ الأسماء على رقمك" onLogout={logout} mobile={mobile} />
  else if (tab === 'live') head = <Head title="العيادة الآن" sub="أرقام الدور فقط — بلا أسماء" onLogout={logout} mobile={mobile} />
  else if (step === 'person') head = <Head title="لمن الحجز؟" sub="اختر من الأسماء المسجّلة على رقمك" step={1} onLogout={logout} mobile={mobile} />
  else if (step === 'new') head = <Head title="بيانات المريض" sub="اكتبها كما هي في الهوية الشخصية" step={1} onBack={() => setStep('person')} />
  else if (step === 'doctor') {
    const days = sessions?.days || []
    head = (
      <Head title="اختر الطبيب" sub={`الحجز لـ ${who}`} step={2} onBack={() => setStep(person?.patient_id ? 'person' : 'new')}>
        {days.length > 1 ? (
          <div className="ob-days" role="tablist">
            {days.map((x) => (
              <button type="button" key={x.day} role="tab" aria-selected={x.day === day} className={x.day === day ? 'on' : ''} onClick={() => setDay(x.day)}>
                <span>{relDay(x.day, today, tomorrow)}</span><b>{fmtDay(x.day)}</b>
              </button>
            ))}
          </div>
        ) : days.length === 1 ? (
          <div className="ob-day-one"><span>{relDay(days[0].day, today, tomorrow) || 'يوم الحجز'}</span><b>{fmtDay(days[0].day)}</b></div>
        ) : null}
      </Head>
    )
  } else head = <Head title="تأكيد الحجز" sub="راجع التفاصيل ثمّ أكّد" step={3} onBack={() => { setStep('doctor'); loadSessions() }} />

  let body
  if (tab === 'mine') body = me ? <MineView me={me} today={today} tomorrow={tomorrow} token={token} onChanged={loadMe} onBook={() => setTab('book')} /> : null
  else if (tab === 'live') body = <LiveView mineToday={(me?.bookings || []).filter((b) => b.day === today)} />
  else if (step === 'person') body = me ? <PersonStep me={me} onPick={(p) => pickPerson({ patient_id: p.id, full_name: p.full_name })} onNew={() => setStep('new')} /> : null
  else if (step === 'new') body = <NewPersonStep initial={person?.patient_id ? null : person} onDone={pickPerson} />
  else if (step === 'doctor') body = sessions ? <DoctorStep data={sessions} day={day} setDay={setDay} onPick={pickSession} busyId={busyId} /> : null
  else if (step === 'confirm' && preview) body = <ConfirmStep preview={preview} person={person} today={today} tomorrow={tomorrow} onConfirm={confirm} busy={busy} err={err} />

  const mineCount = me?.bookings?.length || 0
  return (
    <div className="ob ob-app" ref={top}>
      {head}
      <main className="ob-sheet">
        {!body && <div className="ob-body"><p className="ob-hint ob-center">جارٍ التحميل…</p></div>}
        {body}
        {err && step !== 'confirm' && tab === 'book' && <p className="ob-error ob-error-float" role="alert">{err}</p>}
      </main>
      <nav className="ob-tabs" aria-label="أقسام الموقع">
        <button type="button" className={tab === 'book' ? 'on' : ''} onClick={() => { setTab('book'); if (step === 'done') restart() }}>{I.book}<span>احجز</span></button>
        <button type="button" className={tab === 'mine' ? 'on' : ''} onClick={() => { setTab('mine'); loadMe() }}>{I.list}<span>حجوزاتي{mineCount ? ` (${mineCount})` : ''}</span></button>
        <button type="button" className={tab === 'live' ? 'on' : ''} onClick={() => { setTab('live'); if (!sessions) loadSessions() }}>{I.live}<span>العيادة الآن</span></button>
      </nav>
    </div>
  )
}
