import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './online-booking.css'
import { latinize } from '../latin-input.js'
import { setThemePref } from '../theme.js'
import ThemeToggle from '../components/ThemeToggle.jsx'

// ═══════════════════════════════════════════════════════════════════
// موقع الحجز أونلاين للمريض — /book (فرع online-booking، تجربة محلّية 2026-11-23)
// ═══════════════════════════════════════════════════════════════════
// لمن لا خبرة له بالتقنية: سؤالٌ واحد في كلّ شاشة بخطٍّ كبير، بطاقاتٌ تُلمس كلّها، والزرّ الأساسي أسفل
// الإبهام. العيادة تُعرف باختصاصها أوّلاً (أيقونة + «عيادة الأطفال») ثمّ الطبيب.
// «تعال حوالي الساعة 4:40» = دوام الطبيب ÷ سعته الكلّية (يحسبه الخادم). الدخول لمن يصل أوّلاً.
// صفحةٌ مستقلّة عن لوحة الموظفين: توكنها ob_token وطلباتها /api/public/online.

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
  } catch { throw Object.assign(new Error('لا يوجد اتصال بالإنترنت — حاول مرّة أخرى'), { code: 'NETWORK' }) }
  let data = null
  try { data = await r.json() } catch { /* ردّ بلا JSON */ }
  if (!r.ok) throw Object.assign(new Error(data?.error || 'تعذّر الطلب — حاول مرّة أخرى'), { status: r.status, code: data?.code })
  return data
}

// ── تنسيق: أرقام إنجليزية (قرار النظام)، «الثلاثاء 24/11»، «4:40 مساءً» ──
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const dayDate = (day) => new Date(`${day}T12:00:00Z`)
const fmtDay = (day) => { if (!day) return ''; const d = dayDate(day); return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}` }
const relDay = (day, today, tomorrow) => (day === today ? 'اليوم' : day === tomorrow ? 'غداً' : '')
const parts12 = (hhmm) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number)
  return { t: `${h % 12 || 12}:${String(m).padStart(2, '0')}`, ap: h < 12 ? 'ص' : 'م', long: h < 12 ? 'صباحاً' : h < 17 ? 'ظهراً' : 'مساءً' }
}
const fmtTime = (hhmm) => { const p = parts12(hhmm); return `${p.t} ${p.ap}` }
const fmtRange = (a, b) => { const x = parts12(a), y = parts12(b); return x.ap === y.ap ? `${x.t} – ${y.t} ${y.ap}` : `${x.t} ${x.ap} – ${y.t} ${y.ap}` }
const fmtMoney = (n) => `${Number(n || 0).toLocaleString('en-US')} ل.س`
const VISIT = { consultation: 'معاينة', followup: 'مراجعة' }
const seatsText = (n) => (n === 1 ? 'بقي مكانٌ واحد' : n === 2 ? 'بقي مكانان' : n <= 10 ? `بقي ${n} أماكن` : 'متاح')
const firstName = (n) => String(n || '').trim().split(/\s+/)[0]
const nameError = (v) => {
  const t = String(v || '').replace(/\s+/g, ' ').trim()
  if (!t) return 'اكتب الاسم الثلاثي'
  if (!/^[ء-يٱ-ۓ\s]+$/.test(t)) return 'الاسم بالأحرف العربية فقط'
  if (t.split(' ').length < 3) return 'اكتب الاسم ثلاثياً: الاسم واسم الأب والكنية'
  return null
}

// ── أيقونات ──
const sv = (d, w = 24, sw = 2) => (
  <svg width={w} height={w} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
)
const I = {
  back: sv(<path d="M9 6l6 6-6 6" />, 20, 2.4),
  next: sv(<path d="M15 6l-6 6 6 6" />, 20, 2.4),
  phone: sv(<><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M11 18h2" /></>, 22),
  plus: sv(<path d="M12 5v14M5 12h14" />, 22, 2.6),
  check: sv(<path d="M5 12.5l4.5 4.5L19 7.5" />, 36, 3),
  info: sv(<><circle cx="12" cy="12" r="10" /><path d="M12 8v5M12 16.5v.5" /></>, 22),
  clock: sv(<><circle cx="12" cy="12" r="9.5" /><path d="M12 6.5V12l3.5 2" /></>, 22),
  id: sv(<><rect x="3" y="5" width="18" height="14" rx="2.5" /><circle cx="9" cy="11" r="2.2" /><path d="M6 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14.5 10h4M14.5 13.5h3" /></>, 22),
  ticket: sv(<><path d="M4 7a2 2 0 012-2h12a2 2 0 012 2v2a2 2 0 000 4v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2a2 2 0 000-4z" /><path d="M10 9h4M10 13h4" /></>, 22),
  book: sv(<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" /></>, 24),
  list: sv(<><path d="M8 6h12M8 12h12M8 18h12" /><circle cx="4" cy="6" r="1" /><circle cx="4" cy="12" r="1" /><circle cx="4" cy="18" r="1" /></>, 24),
  live: sv(<path d="M3 12h4l3-7 4 14 3-7h4" />, 24),
  sun: sv(<><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" /></>, 21),
  moon: sv(<path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />, 21),
  share: sv(<><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4" /></>, 20),
  logo: (
    <svg width="40" height="40" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect x="15" y="5" width="10" height="30" rx="3.5" fill="#7fd6b8" /><rect x="5" y="15" width="30" height="10" rx="3.5" fill="#7fd6b8" />
      <path d="M20 15v10M15 20h10" stroke="#0b3d3a" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  ),
}
// أيقونة الاختصاص: المريض يبحث عن «عيادة الأطفال» قبل اسم الطبيب
const SPEC_ICONS = [
  [/أطفال|اطفال/, sv(<><circle cx="12" cy="7" r="3.2" /><path d="M7 21v-4.5a5 5 0 0110 0V21M9.5 5.5c.8.6 1.6.9 2.5.9" /></>, 26)],
  [/جلد/, sv(<><path d="M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.5 6-11 6-11z" /><path d="M9.5 15a2.5 2.5 0 002.5 2.5" /></>, 26)],
  [/عظم|مفاصل/, sv(<path d="M7 4.5a2.5 2.5 0 014 1.8l2.7 2.7a2.5 2.5 0 112.3 4L19.5 16a2.5 2.5 0 11-2 4 2.5 2.5 0 01-4-1.8L10.8 15.5a2.5 2.5 0 11-2.3-4L5 8a2.5 2.5 0 112-3.5z" />, 26)],
  [/نسائ|توليد/, sv(<><circle cx="12" cy="9" r="5" /><path d="M12 14v7M9 18h6" /></>, 26)],
  [/قلب/, sv(<path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" />, 26)],
  [/أسنان|اسنان/, sv(<path d="M7 3.5c-2 0-3.5 1.6-3.5 4 0 3 1.5 4 2 7s1 6 2.5 6 1.5-4.5 4-4.5 2.5 4.5 4 4.5 2-3 2.5-6 2-4 2-7c0-2.4-1.5-4-3.5-4-2 0-3 1-5 1s-3-1-5-1z" />, 26)],
  [/عين|عيون/, sv(<><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z" /><circle cx="12" cy="12" r="2.8" /></>, 26)],
  [/أذن|اذن|أنف|حنجرة/, sv(<path d="M7 9a5 5 0 0110 0c0 3-3 3.5-3 6.5a3 3 0 01-6 .5M10 9.5a2 2 0 014 0" />, 26)],
]
const DEFAULT_ICON = sv(<><path d="M6 3v6a4 4 0 008 0V3" /><path d="M10 13v3a5 5 0 0010 0v-2" /><circle cx="20" cy="12" r="2" /></>, 26)
const specIcon = (spec) => (SPEC_ICONS.find(([re]) => re.test(spec || '')) || [null, DEFAULT_ICON])[1]
const clinicTitle = (spec) => (spec ? `عيادة ${spec.replace(/^عيادة\s+/, '')}` : 'العيادة العامة')
const AV_TONES = ['t1', 't2', 't3', 't4', 't5']

// ═══ داكن / فاتح — ثيم النظام نفسه (طلب المستخدم: «مثل السيستم كامل») ═══
// theme.js يضبط data-theme على <html> لكلّ الصفحات (initTheme في main.jsx)، بالمفتاح نفسه «theme»
// وبالخيارات نفسها: فاتح / داكن / تلقائي (= وضع الجوال). شاشة الترحيب تعرض الأزرار الثلاثة كشاشة دخول
// النظام، وداخل الموقع زرّ شمس/قمر صغير يبدّل بين الفاتح والداكن.
const isDarkNow = () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
function ThemeBtn({ className = '' }) {
  const [dark, setDark] = useState(isDarkNow)
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(isDarkNow()))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => mo.disconnect()
  }, [])
  const toggle = () => { setThemePref(dark ? 'light' : 'dark'); setDark(!dark) }
  return (
    <button type="button" className={`ob-theme ${className}`} onClick={toggle} aria-label={dark ? 'الوضع الفاتح' : 'الوضع الداكن'} title={dark ? 'الوضع الفاتح' : 'الوضع الداكن'}>
      {dark ? I.sun : I.moon}
    </button>
  )
}

// ═══ الإضاءة الخلفية: ثلاث هالات تنساب ببطء + شرارات ضوء صاعدة — CSS وحده (transform/opacity) ═══
// لا filter blur ولا canvas: تبقى خفيفة على جوّالٍ قديم، وتتوقّف لمن طلب «حركة مخفّفة».
function Aurora({ sparks = 7 }) {
  return (
    <div className="ob-aurora" aria-hidden="true">
      <i className="a1" /><i className="a2" /><i className="a3" />
      {Array.from({ length: sparks }, (_, n) => <b key={n} className={`sp sp${n + 1}`} />)}
    </div>
  )
}

// ── هياكل التحميل: شكل المحتوى قبل وصوله بدل «جارٍ التحميل» ──
const Skeleton = ({ n = 3, h = 92 }) => (
  <div className="ob-body" aria-busy="true" aria-label="جارٍ التحميل">
    {Array.from({ length: n }, (_, i) => <div key={i} className="ob-skel" style={{ height: h }} />)}
  </div>
)

// ═══ الترحيب والدخول ═══
function Login({ onIn }) {
  const [mobile, setMobile] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const digits = latinize(mobile).replace(/\D/g, '')
  const submit = async (e) => {
    e.preventDefault()
    if (!/^09\d{8}$/.test(digits)) { setErr('اكتب رقم الموبايل كاملاً: 10 أرقام تبدأ بـ 09'); return }
    setBusy(true); setErr(null)
    try { const r = await call('/login', { method: 'POST', body: { mobile: digits } }); onIn(r.token, r.mobile) }
    catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  return (
    <div className="ob ob-login">
      <div className="ob-hero ob-hero-tall">
        <Aurora sparks={9} />
        <div className="ob-theme-bar"><ThemeToggle /></div>
        <div className="ob-login-intro ob-rise">
          <div className="ob-logo"><span className="ob-ring" /><span className="ob-ring r2" />{I.logo}</div>
          <div className="ob-kicker">جمعية الشفاء الخيرية · العيادات</div>
          <h1>احجز دورك<br /><span className="ob-shine-text">وأنت في بيتك</span></h1>
          <ol className="ob-how">
            <li><span>1</span>رقم موبايلك</li>
            <li><span>2</span>المريض والعيادة</li>
            <li><span>3</span>تعال بالوقت</li>
          </ol>
        </div>
      </div>
      <form className="ob-sheet ob-body" onSubmit={submit} noValidate>
        <label className="ob-q" htmlFor="ob-mobile">ما رقم موبايلك؟</label>
        <div className={`ob-input ob-input-phone${err ? ' is-error' : ''}`} dir="ltr">
          <span className="ob-input-icon">{I.phone}</span>
          <input id="ob-mobile" type="tel" inputMode="numeric" autoComplete="tel" placeholder="09XX XXX XXX" maxLength={14}
            value={mobile} onChange={(e) => { setMobile(latinize(e.target.value).replace(/[^\d\s]/g, '')); setErr(null) }} />
          {digits.length > 0 && <span className={`ob-count${digits.length === 10 ? ' ok' : ''}`}>{digits.length === 10 ? '✓' : `${digits.length}/10`}</span>}
        </div>
        {err ? <p className="ob-error" role="alert">{err}</p> : <p className="ob-hint">نعرض لك الأسماء المسجّلة على هذا الرقم.</p>}
        <div className="ob-grow" />
        <button className="ob-btn" disabled={busy}>{busy ? <span className="ob-spin" /> : <>متابعة {I.next}</>}</button>
        <p className="ob-foot">الحالات الإسعافية لا تنتظر الحجز — توجّه إلى العيادة مباشرة</p>
      </form>
    </div>
  )
}

// ═══ الموقع مُطفأ (إعداد «الحجز أونلاين» معطّل — 2026-11-28) ═══
// نفس رأس الترحيب الفخم، وبدل الدخول جملةٌ تقول ما يفعله الزائر الآن. لا حقل رقم: الخادم يردّ 503 على كلّ شيء.
function SiteClosed() {
  return (
    <div className="ob ob-login">
      <div className="ob-hero ob-hero-tall">
        <Aurora sparks={9} />
        <div className="ob-theme-bar"><ThemeToggle /></div>
        <div className="ob-login-intro ob-rise">
          <div className="ob-logo"><span className="ob-ring" /><span className="ob-ring r2" />{I.logo}</div>
          <div className="ob-kicker">جمعية الشفاء الخيرية · العيادات</div>
          <h1>الحجز أونلاين<br /><span className="ob-shine-text">قريباً</span></h1>
        </div>
      </div>
      <div className="ob-sheet ob-body ob-off">
        <div className="ob-off-ic">{I.clock}</div>
        <b>الحجز من الموقع غير متاح حالياً</b>
        <p>يمكنك الحجز بالاتصال بالعيادة أو بالحضور إليها، والدور بترتيب الحضور كالعادة.</p>
        <div className="ob-grow" />
        <p className="ob-foot">الحالات الإسعافية لا تنتظر الحجز — توجّه إلى العيادة مباشرة</p>
      </div>
    </div>
  )
}

// ═══ الرأس الداكن: رجوع + السؤال + سطرٌ تحته + الخطوات ═══
function Head({ title, sub, onBack, step, children, onLogout, mobile }) {
  return (
    <header className="ob-hero">
      <Aurora sparks={4} />
      <div className="ob-bar">
        <div className="ob-side-brand"><span>{I.logo}</span><b>جمعية الشفاء الخيرية</b><small>العيادات · الحجز</small></div>
        <span className="ob-br" aria-hidden="true" />
        {onBack ? <button type="button" className="ob-back" onClick={onBack} aria-label="رجوع">{I.back}</button> : <div className="ob-logo-sm">{I.logo}</div>}
        <div className="ob-bar-text" key={title}><h2>{title}</h2>{sub && <small>{sub}</small>}</div>
        <ThemeBtn />
        {onLogout && (
          <button type="button" className="ob-num" onClick={onLogout} aria-label="الدخول برقمٍ آخر">
            <bdi dir="ltr">{mobile}</bdi><span>تغيير الرقم</span>
          </button>
        )}
      </div>
      {step != null && (
        <div className="ob-steps" aria-label={`الخطوة ${step} من 3`}>
          {['المريض', 'العيادة', 'التأكيد'].map((t, i) => (
            <div key={t} className={i + 1 < step ? 'done' : i + 1 === step ? 'on' : ''}><i /><span>{t}</span></div>
          ))}
        </div>
      )}
      {children}
    </header>
  )
}

// ═══ ١) لمن الحجز؟ ═══
function PersonStep({ me, onPick, onNew }) {
  const booked = (pid) => me.bookings.filter((b) => String(b.patient_id) === String(pid))
  if (!me.persons.length) {
    return (
      <div className="ob-body ob-narrow ob-anim">
        <div className="ob-empty-card">
          <div className="ob-empty-icon">{I.id}</div>
          <b>لا أسماء مسجّلة على هذا الرقم بعد</b>
          <p>أضف المريض باسمه الثلاثي كما في الهوية وسنة ميلاده — مرّةً واحدة، ويظهر بعدها هنا دائماً.</p>
        </div>
        <div className="ob-grow" />
        <button type="button" className="ob-btn" onClick={onNew}>{I.plus} إضافة المريض</button>
      </div>
    )
  }
  return (
    <div className="ob-body ob-anim">
      <div className="ob-grid">
      {me.persons.map((p, i) => (
        <button key={p.id} type="button" className="ob-card ob-person" onClick={() => onPick(p)}>
          <span className={`ob-av ${AV_TONES[i % AV_TONES.length]}`}>{p.full_name.trim()[0]}</span>
          <span className="ob-person-text">
            <b>{p.full_name}</b>
            {p.birth_year && <span className="ob-muted">مواليد {p.birth_year}</span>}
            {booked(p.id).map((b) => (
              <span key={b.id} className="ob-pill ok">✓ محجوز {relDay(b.day, me.today, me.tomorrow) || fmtDay(b.day)} — {clinicTitle(b.specialty)}</span>
            ))}
          </span>
          <span className="ob-chev">{I.next}</span>
        </button>
      ))}
      </div>
      <button type="button" className="ob-add" onClick={onNew}><span>{I.plus}</span>مريض آخر غير موجود في القائمة</button>
    </div>
  )
}

// ═══ ١-ب) مريض جديد: الاسم الثلاثي كما في الهوية + سنة الميلاد (تُكتب باليد، بأرقام إنجليزية) ═══
// بطاقةٌ كالهوية؛ الاسم يتوزّع حيّاً على «الاسم · اسم الأب · الكنية»، والعمر يظهر مع السنة،
// والزرّ في مرسىً سفليّ يركب فوق الكيبورد حين يفتح ويقول ما الناقص حتى يكتمل.
const ageText = (n) => (n < 1 ? 'أقلّ من سنة' : n === 1 ? 'سنة واحدة' : n === 2 ? 'سنتان' : n <= 10 ? `${n} سنوات` : `${n} سنة`)
function useKeyboardInset() {
  const [kb, setKb] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return undefined
    const upd = () => { const d = window.innerHeight - vv.height - vv.offsetTop; setKb(d > 80 ? Math.round(d) : 0) }
    vv.addEventListener('resize', upd); vv.addEventListener('scroll', upd); upd()
    return () => { vv.removeEventListener('resize', upd); vv.removeEventListener('scroll', upd) }
  }, [])
  return kb
}
function NewPersonStep({ initial, onDone }) {
  const nowY = new Date().getFullYear()
  const [name, setName] = useState(initial?.full_name || '')
  const [y, setY] = useState(initial?.birth_year ? String(initial.birth_year) : '')
  // الجنس (طلب المستخدم 2026-11-27): يُؤخذ هنا فلا يضطرّ الاستقبال لإكماله
  const [gender, setGender] = useState(initial?.gender || '')
  const [err, setErr] = useState(null)
  const [host, setHost] = useState(null)
  const kb = useKeyboardInset()
  const formRef = useRef(null), dockRef = useRef(null), nameRef = useRef(null), yearRef = useRef(null)
  // الجوال وحده: مرسى ثابت أسفل الشاشة (يُرسَم في .ob-app كي لا يتحرّك مع انزلاق المحتوى). التابلت واللابتوب: الزرّ تحت البطاقة
  const [wide, setWide] = useState(() => window.matchMedia?.('(min-width: 700px)').matches || false)
  useEffect(() => {
    setHost(document.querySelector('.ob-app'))
    const mq = window.matchMedia?.('(min-width: 700px)')
    if (!mq) return undefined
    const on = () => setWide(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  // الخانة المكتوب فيها تبقى ظاهرةً فوق المرسى والكيبورد
  useEffect(() => {
    const show = () => {
      const el = document.activeElement, vv = window.visualViewport
      if (!el || !formRef.current?.contains(el)) return
      const bottom = (vv ? vv.offsetTop + vv.height : window.innerHeight) - (dockRef.current?.offsetHeight || 0) - 14
      const d = el.getBoundingClientRect().bottom - bottom
      if (d > 0) window.scrollBy({ top: d, behavior: 'smooth' })
    }
    const later = () => { setTimeout(show, 280); setTimeout(show, 620) }
    const f = formRef.current
    f?.addEventListener('focusin', later)
    window.visualViewport?.addEventListener('resize', later)
    return () => { f?.removeEventListener('focusin', later); window.visualViewport?.removeEventListener('resize', later) }
  }, [])

  const words = name.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  const nameOk = !nameError(name)
  const yr = Number(y)
  const yearOk = /^\d{4}$/.test(y) && yr <= nowY && yr >= nowY - 125
  const ready = nameOk && yearOk && !!gender

  const submit = (e) => {
    e.preventDefault()
    const ne = nameError(name)
    if (ne) { setErr({ field: 'name', msg: ne }); nameRef.current?.focus(); return }
    if (!/^\d{4}$/.test(String(y))) { setErr({ field: 'year', msg: 'اكتب سنة الميلاد بأربعة أرقام، مثل 2004' }); yearRef.current?.focus(); return }
    if (yr > nowY || yr < nowY - 125) { setErr({ field: 'year', msg: `سنة الميلاد بين ${nowY - 125} و${nowY}` }); yearRef.current?.focus(); return }
    if (!gender) { setErr({ field: 'gender', msg: 'اختر الجنس: ذكر أو أنثى' }); return }
    onDone({ full_name: name.replace(/\s+/g, ' ').trim(), birth_year: yr, gender })
  }
  const segs = [['الاسم', words[0]], ['اسم الأب', words[1]], ['الكنية', words.slice(2).join(' ')]]
  return (
    <form id="ob-new-form" ref={formRef} className="ob-body ob-narrow ob-gap-sm ob-anim ob-has-dock" onSubmit={submit} noValidate>
      <div className="ob-card ob-idcard">
        <div className="ob-field">
          <label className="ob-label ob-label-id" htmlFor="ob-name">الاسم الثلاثي <span>{I.id} كما هو في الهوية</span></label>
          <div className={`ob-input ob-input-text${err?.field === 'name' ? ' is-error' : ''}`}>
            <input id="ob-name" ref={nameRef} value={name} autoComplete="name" placeholder="مثال: رنا محمد العلي" enterKeyHint="next"
              onChange={(e) => { setName(e.target.value); setErr(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); yearRef.current?.focus() } }} autoFocus />
          </div>
          <div className="ob-segs" aria-hidden="true">
            {segs.map(([k, w], i) => (
              <div key={k} className={`ob-seg${w ? ' on' : ''}`} style={{ '--d': `${i * 60}ms` }}>
                <small>{k}</small>
                <b key={w || '-'}>{w || '…'}</b>
              </div>
            ))}
          </div>
          {err?.field === 'name' && <p className="ob-error" role="alert">{err.msg}</p>}
        </div>
        <div className="ob-idcard-line" />
        <div className="ob-field">
          <label className="ob-label" htmlFor="ob-year">سنة الميلاد</label>
          <div className="ob-year-row">
            <div className={`ob-input ob-input-year${err?.field === 'year' ? ' is-error' : ''}`} dir="ltr">
              <input id="ob-year" ref={yearRef} type="text" inputMode="numeric" autoComplete="bday-year" maxLength={4} placeholder="2004" enterKeyHint="done"
                value={y} onChange={(e) => { setY(latinize(e.target.value).replace(/\D/g, '').slice(0, 4)); setErr(null) }} />
            </div>
            {yearOk && <span className="ob-age" key={y}><small>العمر</small><b>{ageText(nowY - yr)}</b></span>}
          </div>
          {err?.field === 'year' && <p className="ob-error" role="alert">{err.msg}</p>}
        </div>
        <div className="ob-idcard-line" />
        <div className="ob-field">
          <span className="ob-label" id="ob-gender-l">الجنس</span>
          <div className={`ob-gender${err?.field === 'gender' ? ' is-error' : ''}`} role="radiogroup" aria-labelledby="ob-gender-l">
            {[['male', 'ذكر'], ['female', 'أنثى']].map(([v, t]) => (
              <button key={v} type="button" role="radio" aria-checked={gender === v} className={gender === v ? 'on' : ''}
                onClick={() => { setGender(v); setErr(null) }}>{t}</button>
            ))}
          </div>
          {err?.field === 'gender' && <p className="ob-error" role="alert">{err.msg}</p>}
        </div>
      </div>
      <p className="ob-soft">{I.info}<span>إن كان مسجّلاً عندنا من قبل، يُربط بملفّه وتُحسب له المراجعة إن كانت له.</span></p>
      {(() => {
        const btn = (
          <button type="submit" form="ob-new-form" className={`ob-btn ob-dock-btn${ready ? ' is-ready' : ''}`}>
            متابعة {I.next}
          </button>
        )
        if (wide) return btn
        return host && createPortal(
          <div ref={dockRef} className={`ob-dock${kb ? ' kb' : ''}`} style={{ transform: kb ? `translateY(${-kb}px)` : undefined }}>{btn}</div>, host)
      })()}
    </form>
  )
}

// ═══ ٢) أيّ عيادة؟ — الاختصاص أوّلاً. لا «تعال حوالي» هنا (قرار المستخدم): الوقت بعد اختيار العيادة وحده ═══
// mine: جلسات المريض المختار المحجوزة — بطاقتها «محجوز ✓» لا تُضغط، فلا يكتشف الرفض بعد الضغط (طلب المستخدم 2026-11-27)
function DoctorStep({ data, day, onPick, busyId, mine = new Set(), who = '' }) {
  const [spec, setSpec] = useState('')
  const current = data.days.find((x) => x.day === day) || data.days[0]
  const specs = useMemo(() => [...new Set((current?.sessions || []).map((s) => s.specialty).filter(Boolean))], [current])
  useEffect(() => { if (spec && !specs.includes(spec)) setSpec('') }, [specs, spec])
  if (!current) return <div className="ob-body ob-narrow ob-anim"><ClosedState data={data} /></div>
  const list = current.sessions.filter((s) => !spec || s.specialty === spec)
  return (
    <div className="ob-body ob-anim">
      {specs.length > 1 && (
        <div className="ob-chips" role="group" aria-label="الاختصاص">
          <button type="button" className={`ob-chip${!spec ? ' on' : ''}`} onClick={() => setSpec('')}>كلّ العيادات</button>
          {specs.map((s) => <button type="button" key={s} className={`ob-chip${spec === s ? ' on' : ''}`} onClick={() => setSpec(s)}>{s}</button>)}
        </div>
      )}
      <div className="ob-grid">
      {list.map((s) => {
        const low = !s.full && s.left <= 3
        const booked = mine.has(String(s.session_id))
        return (
          <button key={s.session_id} type="button" className={`ob-card ob-doc${booked ? ' is-mine' : s.full ? ' is-full' : ''}`} disabled={booked || s.full || busyId != null}
            onClick={() => onPick(s)} aria-busy={busyId === s.session_id}>
            <span className="ob-doc-top">
              <span className="ob-doc-ic">{specIcon(s.specialty)}</span>
              <span className="ob-doc-name"><b>{clinicTitle(s.specialty)}</b><span>د. {s.doctor_name}</span></span>
              {booked ? <span className="ob-pill ok ob-tag-mine">✓ محجوز</span>
                : s.full ? <span className="ob-tag-full">مكتمل</span>
                : <span className={`ob-tag-left${low ? ' low' : ''}`}>{seatsText(s.left)}</span>}
            </span>
            <span className="ob-doc-meta">
              <span className="ob-doc-hours">{I.clock}<span>الدوام {fmtRange(s.start_time, s.end_time)}</span></span>
            </span>
            {booked ? <span className="ob-full-note">{who ? `لـ${who}` : 'لك'} حجزٌ عند هذا الطبيب — لا يمكن أخذ حجزين عنده</span>
              : s.full && <span className="ob-full-note">اكتملت حجوزات الموقع لهذا اليوم</span>}
            {busyId === s.session_id && <span className="ob-card-spin"><span className="ob-spin dark" /></span>}
          </button>
        )
      })}
      </div>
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

// ═══ الوقت التقريبي — أكبر ما في الشاشة: هو ما سيتذكّره المريض ═══
function EtaBlock({ eta, day, today, tomorrow }) {
  const p = parts12(eta)
  const rel = relDay(day, today, tomorrow)
  return (
    <div className="ob-eta">
      <span className="ob-eta-k">تعال {rel ? `${rel} ` : ''}حوالي الساعة</span>
      <span className="ob-eta-v"><b>{p.t}</b><span>{p.long}</span></span>
      <span className="ob-eta-d">{fmtDay(day)}</span>
    </div>
  )
}

// ═══ ٣) التأكيد ═══
function ConfirmStep({ preview, person, today, tomorrow, onConfirm, busy, err }) {
  const s = preview.session
  const why = preview.visit_type === 'followup'
    ? `المعاينة السابقة عند د. ${s.doctor_name} كانت ${fmtDay(preview.last_consultation_day)}، والمراجعة متاحة حتى ${fmtDay(preview.followup_until)}.`
    : person.patient_id ? 'لا معاينة سابقة عند هذا الطبيب خلال مدّة المراجعة.'
      : 'إن كانت له معاينةٌ قريبة عند هذا الطبيب، يحوّلها الاستقبال إلى مراجعة.'
  return (
    <div className="ob-body ob-narrow ob-gap-sm ob-anim">
      <div className="ob-card ob-ticket-pre">
        <EtaBlock eta={s.eta} day={s.day} today={today} tomorrow={tomorrow} />
        <div className="ob-dash" />
        <div className="ob-tk-g">
          <div><span>المريض</span><b>{preview.full_name}</b></div>
          <div><span>العيادة</span><b>{clinicTitle(s.specialty)}</b></div>
          <div><span>الطبيب</span><b>د. {s.doctor_name}</b></div>
          <div><span>الدوام</span><b>{fmtRange(s.start_time, s.end_time)}</b></div>
        </div>
      </div>
      <div className="ob-vt">
        <div className="ob-vt-row"><span className="ob-vt-k">نوع الزيارة</span><b className="ob-vt-v">{VISIT[preview.visit_type]}</b><span className="ob-price">{fmtMoney(preview.fee)}</span></div>
        <p>{why}</p>
      </div>
      {err && <p className="ob-error" role="alert">{err}</p>}
      <div className="ob-grow" />
      <button type="button" className="ob-btn" disabled={busy} onClick={onConfirm}>{busy ? <span className="ob-spin" /> : 'تأكيد الحجز'}</button>
    </div>
  )
}

// ═══ تمّ ═══
function shareText(done) {
  const s = done.session
  return `حجز في عيادات جمعية الشفاء الخيرية\nالمريض: ${done.full_name}\n${clinicTitle(s.specialty)} — د. ${s.doctor_name}\n${fmtDay(s.day)}، تعال حوالي الساعة ${fmtTime(done.eta)}\nالدور لمن يصل أوّلاً — أحضر الهوية`
}
function DoneScreen({ done, today, tomorrow, onAnother, onMine }) {
  const s = done.session
  useEffect(() => { try { navigator.vibrate?.([18, 40, 28]) } catch { /* لا اهتزاز */ } }, [])
  return (
    <div className="ob ob-done">
      <div className="ob-hero ob-hero-fill">
        <Aurora sparks={10} />
        <ThemeBtn className="ob-theme-float" />
        <div className="ob-done-head ob-rise">
          <div className="ob-ok-ring">
            <span className="ob-ripple" /><span className="ob-ripple r2" />
            <span className="ob-burst" aria-hidden="true">{Array.from({ length: 12 }, (_, n) => <i key={n} style={{ '--a': `${n * 30}deg` }} />)}</span>
            <div>{I.check}</div>
          </div>
          <h1>تمّ الحجز</h1>
          <p className="ob-lead">لـ {done.full_name} في {clinicTitle(s.specialty)}</p>
        </div>
        <div className="ob-done-body">
          <div className="ob-card ob-ticket ob-rise d1">
            <EtaBlock eta={done.eta} day={s.day} today={today} tomorrow={tomorrow} />
            <div className="ob-dash" />
            <ol className="ob-todo">
              <li><span>{I.clock}</span>تعال قبل الوقت بقليل — الدور لمن يصل أوّلاً</li>
              <li><span>{I.id}</span>أحضر الهوية الشخصية</li>
              <li><span>{I.ticket}</span>خذ رقم دورك من الاستقبال عند وصولك</li>
            </ol>
            <div className="ob-tk-foot"><span>{VISIT[done.visit_type]} · {fmtMoney(done.fee)}</span><span>د. {s.doctor_name}</span></div>
          </div>
          <a className="ob-btn ob-btn-glass ob-rise d2" href={`https://wa.me/?text=${encodeURIComponent(shareText(done))}`} target="_blank" rel="noopener noreferrer">
            {I.share} أرسل تفاصيل الحجز لعائلتك
          </a>
          <div className="ob-done-links ob-rise d3">
            <button type="button" className="ob-link-light" onClick={onAnother}>حجز لشخص آخر</button>
            <button type="button" className="ob-link-light" onClick={onMine}>حجوزاتي</button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ═══ حجوزاتي ═══
const STATUS_LINE = (b) => {
  if (b.apologized && b.status === 'waiting') return { cls: 'bad', text: 'الطبيب معتذر عن هذا اليوم — تواصل مع العيادة' }
  if (b.status === 'arrived') return { cls: 'ok', text: b.ahead > 0 ? `رقمك ${b.arrival_number} — قبلك ${b.ahead}` : `رقمك ${b.arrival_number} — أنت التالي` }
  if (b.status === 'in_service') return { cls: 'ok', text: 'أنت عند الطبيب الآن' }
  if (b.status === 'waiting_return') return { cls: 'wait', text: `رقمك ${b.arrival_number} — خروج مؤقت، عد حين تُنادى` }
  return null
}
function MineView({ me, token, onChanged, onBook }) {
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
      <div className="ob-body ob-narrow ob-anim">
        <div className="ob-empty-card"><div className="ob-empty-icon">{I.book}</div><b>لا حجوزات قائمة</b><p>احجز دوراً لك أو لأحد أفراد عائلتك.</p></div>
        <div className="ob-grow" />
        <button type="button" className="ob-btn" onClick={onBook}>احجز الآن</button>
      </div>
    )
  }
  return (
    <div className="ob-body ob-anim">
      <div className="ob-grid">
      {me.bookings.map((b) => {
        const st = STATUS_LINE(b), rel = relDay(b.day, me.today, me.tomorrow)
        return (
          <div key={b.id} className="ob-card ob-mine">
            <div className="ob-mine-h">
              <span className="ob-doc-ic sm">{specIcon(b.specialty)}</span>
              <div><b>{b.full_name}</b><span className="ob-muted">{clinicTitle(b.specialty)} · د. {b.doctor_name}</span></div>
              <span className="ob-pill t">{VISIT[b.visit_type] || 'زيارة'}</span>
            </div>
            {/* تغيّر وقت الطبيب لهذا اليوم بعد أن حجز (تعديل المسؤولة) — والوقت التقريبي أُزيح تلقائياً */}
            {b.time_was && b.status === 'waiting' && !b.apologized && (
              <div className="ob-changed" role="status">
                <span className="ob-changed-ic">{I.clock}</span>
                <span>تغيّر وقت الطبيب: صار يبدأ <b>{fmtTime(b.start_time)}</b> بدل {fmtTime(b.time_was)}</span>
              </div>
            )}
            {/* حجز اليوم: هل وصل الطبيب؟ (طلب المستخدم 2026-11-27: «لمّا تصل الطبيبة يظهر للناس إنّه موجود») */}
            {b.doctor_here != null && !b.apologized && ['waiting', 'arrived', 'waiting_return'].includes(b.status) && (
              b.doctor_here
                ? <div className="ob-here" role="status"><i aria-hidden="true" /><span>الطبيب موجود في العيادة الآن</span></div>
                : <div className="ob-here is-away" role="status">{I.clock}<span>الطبيب لم يصل بعد</span></div>
            )}
            {st ? <div className={`ob-status ${st.cls}`}>{st.text}</div> : (
              <div className="ob-mine-eta">
                <span>{rel ? `${rel} · ` : ''}{fmtDay(b.day)}</span>
                <b>{b.eta ? <>تعال حوالي {fmtTime(b.eta)}</> : <>الدوام {fmtRange(b.start_time, b.end_time)}</>}</b>
              </div>
            )}
            {b.can_cancel && (asking === b.id ? (
              <div className="ob-ask">
                <span>إلغاء حجز {firstName(b.full_name)}؟ يتحرّر مكانه لمريضٍ آخر.</span>
                <div><button type="button" className="ob-mini danger" disabled={busy} onClick={() => cancel(b.id)}>{busy ? '…' : 'نعم، ألغِ الحجز'}</button>
                  <button type="button" className="ob-mini" disabled={busy} onClick={() => setAsking(null)}>لا، أبقِه</button></div>
              </div>
            ) : (
              <div className="ob-mine-f"><span className="ob-muted">{fmtMoney(b.fee)}</span>
                <button type="button" className="ob-cancel" onClick={() => { setAsking(b.id); setErr(null) }}>إلغاء الحجز</button></div>
            ))}
          </div>
        )
      })}
      </div>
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
  if (!data) return err ? <div className="ob-body"><p className="ob-error">{err}</p></div> : <Skeleton n={3} h={170} />
  const mine = (doctor) => new Set(mineToday.filter((b) => b.doctor_name === doctor && b.arrival_number != null).map((b) => b.arrival_number))
  return (
    <div className="ob-body ob-anim">
      <p className="ob-live-stamp"><span className="ob-dot" /> مباشر — يتحدّث وحده{at ? ` · ${fmtTime(`${at.getHours()}:${at.getMinutes()}`)}` : ''}</p>
      {data.urgent_present && <div className="ob-note ob-note-warn">{I.info}<span>في العيادة حالةٌ إسعافية الآن — قد يتأخّر الدور قليلاً.</span></div>}
      {!data.board.length && <div className="ob-empty-card"><div className="ob-empty-icon">{I.live}</div><b>لا عيادات تعمل الآن</b><p>تظهر هنا أرقام الدور عند بدء الدوام.</p></div>}
      <div className="ob-grid ob-grid-live">
      {data.board.map((c) => {
        const my = mine(c.doctor_name)
        return (
          <div key={`${c.doctor_name}-${c.room}`} className={`ob-card ob-live${c.closed ? ' is-closed' : ''}`}>
            <div className="ob-live-h">
              <span className="ob-doc-ic sm">{specIcon(c.specialty)}</span>
              <div><b>{clinicTitle(c.specialty)}</b><span className="ob-muted">د. {c.doctor_name}{c.room ? ` · غرفة ${c.room}` : ''}</span></div>
              <div className="ob-now">
                <span>عند الطبيب</span>
                <b className={c.current && my.has(c.current.queue_number) ? 'is-mine' : ''}>{c.closed ? '—' : c.current ? c.current.queue_number : '—'}</b>
              </div>
            </div>
            {c.closed ? <p className="ob-live-msg">انتهى الدوام</p> : c.awaiting_doctor ? <p className="ob-live-msg">الطبيب لم يصل بعد</p>
              : <div className="ob-here"><i aria-hidden="true" /><span>الطبيب موجود</span></div>}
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
  const [person, setPerson] = useState(null)        // { patient_id, full_name } أو { full_name, birth_year }
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  // هل الموقع مُشغَّل؟ (null = لم نعرف بعد). يُسأل قبل كلّ شيء، وأيّ ردّ ONLINE_DISABLED لاحقاً يُطفئه
  const [siteOn, setSiteOn] = useState(null)
  useEffect(() => {
    call('/status').then((r) => setSiteOn(!!r?.enabled)).catch((ex) => setSiteOn(ex.code === 'ONLINE_DISABLED' ? false : true))
  }, [])
  const logout = useCallback(() => {
    store.set('ob_token', null); store.set('ob_mobile', null)
    setToken(null); setMobile(null); setMe(null); setSessions(null); setStep('person'); setTab('book')
  }, [])
  const guard = useCallback((ex) => {
    if (ex.code === 'ONLINE_DISABLED') { setSiteOn(false); return true }
    if (ex.status === 401) { logout(); return true }
    return false
  }, [logout])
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
  // «حجوزاتي» مفتوحة ⇒ تتحدّث كلّ 30 ثانية والصفحة ظاهرة (وصول الطبيب، رقم الدور) بلا سحبٍ باليد
  useEffect(() => {
    if (!token || tab !== 'mine') return undefined
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadMe() }, 30000)
    const v = () => { if (document.visibilityState === 'visible') loadMe() }
    document.addEventListener('visibilitychange', v)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v) }
  }, [token, tab, loadMe])
  useEffect(() => { window.scrollTo({ top: 0 }) }, [step, tab])
  // اتّجاه الانتقال بين الصفحات: للأمام (خطوة تالية/قسمٌ إلى اليسار) يدخل المحتوى من اليسار، وللخلف من اليمين
  const pos = tab === 'book' ? ['person', 'new', 'doctor', 'confirm', 'done'].indexOf(step) : tab === 'mine' ? 10 : 20
  const posRef = useRef(null), dirRef = useRef('fwd')
  if (posRef.current !== pos) { dirRef.current = posRef.current == null || pos > posRef.current ? 'fwd' : 'back'; posRef.current = pos }
  // شريطٌ علويّ رفيع يظهر حين يخرج الرأس من الشاشة بالتمرير: يبقى اسم الصفحة والرجوع ظاهرين (الجوال والتابلت)
  const [past, setPast] = useState(false)
  useEffect(() => {
    let raf = 0
    const on = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        // يظهر حين يغيب سطر العنوان نفسه (لا الرأس كلّه — قد لا تطول الصفحة بما يكفي لإخفائه)
        const bar = document.querySelector('.ob-app > .ob-side > .ob-hero > .ob-bar')
        setPast(!!bar && window.scrollY > bar.offsetTop + bar.offsetHeight - 16)
      })
    }
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => { window.removeEventListener('scroll', on); cancelAnimationFrame(raf) }
  }, [token, tab, step])

  // ═══ زرّ الرجوع في الهاتف/المتصفّح (طلب المستخدم 2026-11-27: «رجعت خطوة لورا طلعني من الموقع») ═══
  // الخطوات حالةٌ داخل الصفحة لا عناوين، فالرجوع كان يخرج من الموقع كلّه. الحلّ: ما دمنا خارج البداية
  // (احجز ← لمن الحجز؟) يبقى في سجلّ المتصفّح قيدٌ حارسٌ واحد؛ الرجوع يستهلكه فنرجع خطوةً داخل الموقع،
  // ثمّ يُعاد الحارس إن بقينا خارج البداية. في البداية لا حارس ⇒ الرجوع يخرج كالمعتاد.
  const atRoot = !token || (tab === 'book' && step === 'person')
  const guardOn = useRef(false), skipPop = useRef(false), backRef = useRef(null)
  useEffect(() => {
    if (!atRoot && !guardOn.current) { window.history.pushState({ ...(window.history.state || {}), obStep: 1 }, ''); guardOn.current = true }
    // وصلنا البداية بزرٍّ داخل الموقع والحارس باقٍ ⇒ نزيله، وإلا احتاج الخروج ضغطتين
    else if (atRoot && guardOn.current) { guardOn.current = false; skipPop.current = true; window.history.back() }
  }, [atRoot, tab, step])   // مع كلّ خطوة لا مع atRoot وحده: رجوعٌ من «التأكيد» إلى «العيادة» يبقى خارج البداية ويحتاج حارساً جديداً
  useEffect(() => {
    const on = () => {
      if (skipPop.current) { skipPop.current = false; return }
      if (!guardOn.current) return
      guardOn.current = false
      backRef.current?.()
    }
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  }, [])

  if (siteOn === false) return <SiteClosed />
  if (siteOn === null) return <div className="ob ob-login"><div className="ob-hero ob-hero-tall"><Aurora sparks={9} /></div></div>
  if (!token) return <Login onIn={(t, m) => { store.set('ob_token', t); store.set('ob_mobile', m); setToken(t); setMobile(m) }} />

  const today = me?.today || sessions?.today || null
  const tomorrow = me?.tomorrow || sessions?.tomorrow || null
  const restart = () => { setPerson(null); setPreview(null); setDone(null); setErr(null); setStep('person'); setTab('book'); loadMe() }
  const who = (p) => (p.patient_id ? { patient_id: p.patient_id } : { full_name: p.full_name, birth_year: p.birth_year, gender: p.gender })
  const pickPerson = (p) => { setPerson(p); setErr(null); setSessions(null); setStep('doctor'); loadSessions() }
  const pickSession = async (s) => {
    setBusyId(s.session_id); setErr(null)
    try { setPreview(await call('/preview', { token, method: 'POST', body: { session_id: s.session_id, ...who(person) } })); setStep('confirm') }
    catch (ex) { if (!guard(ex)) { setErr(ex.message); loadSessions() } } finally { setBusyId(null) }
  }
  const confirm = async () => {
    setBusy(true); setErr(null)
    try { setDone(await call('/book', { token, method: 'POST', body: { session_id: preview.session.session_id, ...who(person) } })); setStep('done'); loadMe() }
    catch (ex) { if (!guard(ex)) setErr(ex.message) } finally { setBusy(false) }
  }

  // خطوةٌ للوراء — نفس أزرار الرجوع في الرأس؛ يستدعيها رجوع الهاتف
  backRef.current = () => {
    if (tab !== 'book') setTab('book')
    else if (step === 'done') restart()
    else if (step === 'confirm') { setStep('doctor'); loadSessions() }
    else if (step === 'doctor') setStep(person?.patient_id ? 'person' : 'new')
    else if (step === 'new') setStep('person')
  }

  if (tab === 'book' && step === 'done' && done) {
    return <DoneScreen done={done} today={today} tomorrow={tomorrow} onAnother={restart} onMine={() => { restart(); setTab('mine') }} />
  }

  let head
  if (tab === 'mine') head = <Head title="حجوزاتي" sub="لكلّ الأسماء على رقمك" onLogout={logout} mobile={mobile} />
  else if (tab === 'live') head = <Head title="العيادة الآن" sub="أرقام فقط، بلا أسماء" onLogout={logout} mobile={mobile} />
  else if (step === 'person') head = <Head title="لمن الحجز؟" sub="اختر المريض" step={1} onLogout={logout} mobile={mobile} />
  else if (step === 'new') head = <Head title="مريض جديد" sub="اكتب بياناته كما في الهوية" step={1} onBack={() => setStep('person')} />
  else if (step === 'doctor') {
    const days = sessions?.days || []
    head = (
      <Head title="أيّ عيادة؟" sub={`الحجز لـ ${person?.full_name || ''}`} step={2} onBack={() => setStep(person?.patient_id ? 'person' : 'new')}>
        {days.length > 1 && (
          <div className="ob-days" role="tablist" aria-label="اليوم">
            {days.map((x) => (
              <button type="button" key={x.day} role="tab" aria-selected={x.day === day} className={x.day === day ? 'on' : ''} onClick={() => setDay(x.day)}>
                <b>{relDay(x.day, today, tomorrow) || fmtDay(x.day)}</b><span>{fmtDay(x.day)}</span>
              </button>
            ))}
          </div>
        )}
        {days.length === 1 && (
          <div className="ob-day-one"><b>{relDay(days[0].day, today, tomorrow) || 'يوم الحجز'}</b><span>{fmtDay(days[0].day)}</span></div>
        )}
      </Head>
    )
  } else head = <Head title="راجع وأكّد" sub="هذا هو حجزك" step={3} onBack={() => { setStep('doctor'); loadSessions() }} />

  let body
  if (tab === 'mine') body = me ? <MineView me={me} token={token} onChanged={loadMe} onBook={() => setTab('book')} /> : <Skeleton n={2} h={150} />
  else if (tab === 'live') body = <LiveView mineToday={(me?.bookings || []).filter((b) => b.day === today)} />
  else if (step === 'person') body = me ? <PersonStep me={me} onPick={(p) => pickPerson({ patient_id: p.id, full_name: p.full_name })} onNew={() => setStep('new')} /> : <Skeleton n={3} h={84} />
  else if (step === 'new') body = <NewPersonStep initial={person?.patient_id ? null : person} onDone={pickPerson} />
  else if (step === 'doctor') body = sessions ? <DoctorStep data={sessions} day={day} onPick={pickSession} busyId={busyId}
    mine={new Set((me?.bookings || []).filter((b) => person?.patient_id && String(b.patient_id) === String(person.patient_id)).map((b) => String(b.session_id)))}
    who={person?.full_name?.trim().split(/\s+/)[0] || ''} /> : <Skeleton n={3} h={128} />
  else if (step === 'confirm' && preview) body = <ConfirmStep preview={preview} person={person} today={today} tomorrow={tomorrow} onConfirm={confirm} busy={busy} err={err} />

  // داخل خطوات الحجز (بعد اختيار المريض) يختفي الشريط السفلي على الجوال (CSS): شاشةٌ واحدة بزرٍّ واحد، والرجوع من الرأس
  const focused = tab === 'book' && ['new', 'doctor', 'confirm'].includes(step)
  return (
    <div className={`ob ob-app${focused ? ' is-focused' : ''}`}>
      <div className={`ob-topbar${past ? ' on' : ''}`} aria-hidden={!past}>
        {head.props.onBack && <button type="button" className="ob-back" onClick={head.props.onBack} tabIndex={past ? 0 : -1} aria-label="رجوع">{I.back}</button>}
        <b>{head.props.title}</b>
        <button type="button" className="ob-topbar-up" tabIndex={past ? 0 : -1} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="إلى الأعلى">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
        </button>
      </div>
      {/* الجوال: الرأس فوق والشريط ثابت تحت (ob-side بلا صندوق). الشاشة الكبيرة: عمودٌ جانبيّ داكن ثابت فيه الرأس والأقسام */}
      <div className="ob-side">
        {head}
        <nav className="ob-tabs" aria-label="أقسام الموقع" style={{ '--i': tab === 'book' ? 0 : tab === 'mine' ? 1 : 2 }}>
          <button type="button" className={tab === 'book' ? 'on' : ''} aria-current={tab === 'book' ? 'page' : undefined}
            onClick={() => { setTab('book'); if (step === 'done') restart() }}>{I.book}<span>احجز</span></button>
          <button type="button" className={tab === 'mine' ? 'on' : ''} aria-current={tab === 'mine' ? 'page' : undefined}
            onClick={() => { setTab('mine'); loadMe() }}>{I.list}<span>حجوزاتي</span></button>
          <button type="button" className={tab === 'live' ? 'on' : ''} aria-current={tab === 'live' ? 'page' : undefined}
            onClick={() => setTab('live')}>{I.live}<span>العيادة الآن</span></button>
        </nav>
      </div>
      <main className="ob-sheet" key={`${tab}-${step}`} data-dir={dirRef.current}>
        {body}
        {err && step !== 'confirm' && tab === 'book' && <p className="ob-error ob-error-float" role="alert">{err}</p>}
      </main>
    </div>
  )
}
