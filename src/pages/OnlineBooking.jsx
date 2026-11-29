import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './online-booking.css'
import { latinize } from '../latin-input.js'
import { setThemePref } from '../theme.js'
import Pass from './online-booking/Pass.jsx'
import {
  Day, I, N, Range, ThemedLogo, Time, VISIT, ageText, call, clinicTitle, firstName, fmtDayPlain, fmtMobile,
  fmtTimePlain, greeting, nameError, norm, parts12, reducedMotion, relDay, seatsText, specIcon, specShort, store,
} from './online-booking/lib.jsx'

// ═══════════════════════════════════════════════════════════════════
// موقع الحجز أونلاين للمريض — /book (التصميم «B» المعتمد، 2026-11-29)
// ═══════════════════════════════════════════════════════════════════
// إطارٌ ثابت: شريطٌ علوي (رجوع · الشعار · الوضع · الرقم) وتحته خطوات الحجز حين يكون المريض داخلها،
// والأقسام الثلاثة (احجز · حجوزاتي · العيادة الآن) أسفل الجوال أو في الشريط العلوي على اللابتوب.
// المحتوى وحده ينزلق باتّجاه السير. التذكرة نفسها في «راجع وأكّد» و«تمّ الحجز» و«حجوزاتي».
// «تعال حوالي» على التذكرة وحدها — لا على بطاقات العيادات (قرار المستخدم).
// صفحةٌ مستقلّة عن لوحة الموظفين: توكنها ob_token وطلباتها /api/public/online (بلا أيّ تغيير في الخادم).

// ترتيب الشاشات لاتّجاه الانزلاق: الأمام يدخل من اليسار، والرجوع من اليمين
const ORDER = { home: 1, new: 2, clinic: 3, confirm: 4, done: 5, mine: 10, live: 20 }
const TAB_OF = { home: 'book', new: 'book', clinic: 'book', confirm: 'book', done: 'book', mine: 'mine', live: 'live' }
const TAB_I = { book: 0, mine: 1, live: 2 }
const ACTIVE = ['arrived', 'in_service', 'waiting_return']
const AV_TONES = ['t1', 't2', 't3', 't4']
const EMERGENCY = 'الحالات الإسعافية لا تنتظر الحجز — توجّه إلى العيادة مباشرة'
const LIVE_EVERY_MS = 20000

// ═══ داكن / فاتح — ثيم النظام نفسه (theme.js يضبط data-theme على <html>) ═══
const isDarkNow = () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark'
function useDark() {
  const [dark, setDark] = useState(isDarkNow)
  useEffect(() => {
    if (typeof MutationObserver === 'undefined') return undefined
    const mo = new MutationObserver(() => setDark(isDarkNow()))
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => mo.disconnect()
  }, [])
  return dark
}
function ThemeBtn({ className = '' }) {
  const dark = useDark()
  return (
    <button type="button" className={`ob-ibtn ob-theme ${className}`} onClick={() => setThemePref(dark ? 'light' : 'dark')}
      aria-label={dark ? 'الوضع الفاتح' : 'الوضع الداكن'} title={dark ? 'الوضع الفاتح' : 'الوضع الداكن'}>
      {dark ? I.sun() : I.moon()}
    </button>
  )
}

// ═══ أضواء الخلفية — الشرارات في الترحيب و«تمّ» وحدهما ═══
const Backdrop = ({ festive }) => (
  <div className="ob-bg" aria-hidden="true">
    <i className="g1" /><i className="g2" /><i className="g3" /><div className="dots" />
    {festive && [1, 2, 3, 4, 5, 6].map((n) => <b key={n} className={`sp sp${n}`} />)}
  </div>
)

// ═══ شاشة: انزلاق المحتوى + دخول العناصر متتابعة؛ يُزال «enter» بعد الدخول فلا يعيد التحديثُ الحركة ═══
function Pane({ cls = '', dir, children }) {
  const [enter, setEnter] = useState(true)
  useEffect(() => { const t = setTimeout(() => setEnter(false), 1400); return () => clearTimeout(t) }, [])
  return <section className={`ob-pane ${cls}${enter ? ' enter' : ''}${dir === 'back' ? ' back-dir' : ''}`}>{children}</section>
}
const stg = (k) => ({ className: 'ob-stg', style: { '--k': k } })
const Skeleton = ({ n = 3, h = 92 }) => (
  <div className="ob-wrap" aria-busy="true" aria-label="جارٍ التحميل">
    {Array.from({ length: n }, (_, i) => <div key={i} className="ob-skel" style={{ height: h }} />)}
  </div>
)

// ═══ الترحيب: الشعار خلفيةً (هلال + خطّ) والاسم في الزاوية مقابل زرّ الوضع ═══
const Watermark = () => (
  <span className="ob-wm" aria-hidden="true">
    <span className="ob-wm-glow" />
    <img className="ob-wm-moon" src="/brand/wm-crescent.png" alt="" />
    <img className="ob-wm-ink ob-logo-l" src="/brand/wm-ink-black.png" alt="" />
    <img className="ob-wm-ink ob-logo-d" src="/brand/wm-ink-white.png" alt="" />
    <span className="ob-wm-shine" />
  </span>
)
const LoginCorner = () => (
  <>
    <span className="ob-login-brand">
      <span className="ob-login-logo"><ThemedLogo alt="شعار جمعية الشفاء" /></span>
      <span className="ob-lb-t"><b>جمعية الشفاء الخيرية</b><small>العيادات · الحجز أونلاين</small></span>
    </span>
    <ThemeBtn className="ob-float-theme" />
  </>
)

function Login({ onIn }) {
  const [mobile, setMobile] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const inputRef = useRef(null)
  const digits = latinize(mobile).replace(/\D/g, '')
  const submit = async (e) => {
    e.preventDefault()
    if (!/^09\d{8}$/.test(digits)) { setErr('اكتب رقم الموبايل كاملاً: 10 أرقام تبدأ بـ 09'); inputRef.current?.focus(); return }
    setBusy(true); setErr(null)
    try { const r = await call('/login', { method: 'POST', body: { mobile: digits } }); onIn(r.token, r.mobile) }
    catch (ex) { setErr(ex.message); setBusy(false) }
  }
  return (
    <div className="ob-wrap ob-login-wrap">
      <Watermark />
      <div {...stg(0)}><div className="ob-login-head"><h1>احجز دورك<br /><span className="ob-shine">وأنت في بيتك</span></h1></div></div>
      <ol className="ob-how ob-stg" style={{ '--k': 1 }}>
        <li><b>1</b>رقم موبايلك</li><li><b>2</b>المريض والعيادة</li><li><b>3</b>تعال بالوقت</li>
      </ol>
      <form className="ob-card ob-login-card ob-stg" style={{ '--k': 2 }} onSubmit={submit} noValidate>
        <label className="ob-lbl" htmlFor="ob-mobile">ما رقم موبايلك؟</label>
        <div className={`ob-field phone${err ? ' bad' : ''}`} dir="ltr">
          {I.phone()}
          <input id="ob-mobile" ref={inputRef} type="tel" inputMode="numeric" autoComplete="tel" placeholder="09XX XXX XXX" maxLength={14}
            value={mobile} onChange={(e) => { setMobile(latinize(e.target.value).replace(/[^\d\s]/g, '')); setErr(null) }} />
          {digits.length > 0 && <span className={`ob-count${digits.length === 10 ? ' ok' : ''}`}>{digits.length === 10 ? '✓' : `${digits.length}/10`}</span>}
        </div>
        {err ? <p className="ob-err" role="alert">{I.alert(15)}<span>{err}</span></p> : <p className="ob-hint">نعرض لك الأسماء المسجّلة على هذا الرقم.</p>}
        <button className="ob-btn primary" type="submit" disabled={busy}>
          {busy ? <><span className="ob-spin" /><span className="ob-sr">جارٍ الدخول</span></> : <>متابعة {I.next()}</>}
        </button>
      </form>
      <p className="ob-foot ob-stg" style={{ '--k': 3 }}>{EMERGENCY}</p>
    </div>
  )
}

// ═══ الموقع مُطفأ (إعداد «الحجز أونلاين» معطّل): الترحيب نفسه، وبدل الدخول ما يفعله الزائر الآن ═══
function Soon() {
  return (
    <div className="ob-wrap ob-login-wrap">
      <Watermark />
      <div {...stg(0)}><div className="ob-login-head"><h1>الحجز أونلاين<br /><span className="ob-shine">قريباً</span></h1></div></div>
      <div className="ob-card ob-off-card ob-stg" style={{ '--k': 1 }}>
        <div className="ob-ic-xl">{I.clock(28)}</div>
        <b>الحجز من الموقع غير متاح حالياً</b>
        <p>يمكنك الحجز بالاتصال بالعيادة أو بالحضور إليها، والدور بترتيب الحضور كالعادة.</p>
      </div>
      <p className="ob-foot ob-stg" style={{ '--k': 2 }}>{EMERGENCY}</p>
    </div>
  )
}

// ═══ الرئيسية: التحيّة + «حجزك القادم» بحالته الحيّة + «لمن الحجز؟» ═══
const sortBookings = (list, today) => list.slice().sort((a, b) => {
  const ra = (a.day === today ? 0 : 10) + (ACTIVE.includes(a.status) ? 0 : 1)
  const rb = (b.day === today ? 0 : 10) + (ACTIVE.includes(b.status) ? 0 : 1)
  return ra - rb || String(a.day).localeCompare(String(b.day)) || String(a.eta || a.start_time).localeCompare(String(b.eta || b.start_time))
})
function walletFoot(b, today, tomorrow) {
  if (b.apologized) return { cls: 'bad', body: <>{I.alert(15)}الطبيب معتذر عن هذا اليوم — تواصل مع العيادة</> }
  if (b.status === 'in_service') return { body: <><span className="ob-here-dot" />أنت عند الطبيب الآن</> }
  if (b.status === 'arrived') {
    return { body: <><span className="ob-here-dot" />{b.ahead > 0 ? <>قبلك <N>{b.ahead}</N></> : 'أنت التالي'}{b.doctor_here ? ' — الطبيب موجود' : b.doctor_here === false ? ' — الطبيب لم يصل بعد' : ''}</> }
  }
  if (b.status === 'waiting_return') return { body: <>{I.ret(15)}خروج مؤقت — عد حين تُنادى</> }
  if (b.doctor_here === true) return { body: <><span className="ob-here-dot" />الطبيب موجود في العيادة الآن</> }
  if (b.doctor_here === false) return { body: <>{I.clock(15)}الطبيب لم يصل بعد</> }
  const rel = relDay(b.day, today, tomorrow)
  return { body: <>{I.clock(15)}{rel ? `${rel} · ` : ''}<Day day={b.day} /></> }
}
function Home({ me, mobile, onMine, onPick, onNew }) {
  const act = sortBookings(me.bookings, me.today)
  let k = 0
  let wallet = null
  if (act.length) {
    const b = act[0], rel = relDay(b.day, me.today, me.tomorrow)
    let big
    if (b.status === 'in_service') big = <><small>الآن</small><b>عند الطبيب</b></>
    else if (ACTIVE.includes(b.status) && b.arrival_number != null) big = <><small>رقمك</small><b><N>{b.arrival_number}</N></b></>
    else if (b.eta) big = <><small>تعال حوالي</small><b><N>{parts12(b.eta).t}</N></b></>
    else big = <><small>الدوام</small><b><N>{parts12(b.start_time).t}</N></b></>
    const foot = walletFoot(b, me.today, me.tomorrow)
    const more = act.length - 1
    wallet = (
      <>
        <div className="ob-sec ob-stg" style={{ '--k': k++ }}><h2>حجزك القادم</h2></div>
        <button type="button" className="ob-wallet ob-stg" style={{ '--k': k++ }} onClick={onMine} aria-label="عرض حجوزاتي">
          {act.length > 2 && <span className="layer l2" />}{act.length > 1 && <span className="layer" />}
          <span className="ob-wcard">
            <span className="ob-wband">
              <span className="ob-bic">{specIcon(b.specialty)}</span>
              <span className="t"><b>{firstName(b.full_name)} — {clinicTitle(b.specialty)}</b><small>{rel ? <>{rel}</> : <Day day={b.day} />} · د. {b.doctor_name}</small></span>
              <span className="big">{big}</span>
            </span>
            <span className={`ob-wfoot${foot.cls ? ` ${foot.cls}` : ''}`}>
              {foot.body}
              {more > 0
                ? <span className="ob-chev">+<N>{more}</N> {more === 1 ? 'حجز آخر' : 'حجوزات أخرى'} {I.next(16)}</span>
                : <span className="ob-chev">{I.next(16)}</span>}
            </span>
          </span>
        </button>
      </>
    )
  }
  return (
    <div className="ob-wrap">
      <div className="ob-greet ob-stg" style={{ '--k': k++ }}><span className="hi">{greeting()} · <b><N>{fmtMobile(mobile)}</N></b></span></div>
      {wallet}
      <div className="ob-qh ob-stg" style={{ '--k': k++, marginTop: 6 }}>
        <span className="ob-eyebrow">{act.length ? 'حجز جديد' : 'ابدأ الحجز'}</span>
        <h1 className="ob-q">لمن الحجز؟</h1>
        <p className="ob-sub">اختر المريض، ثمّ العيادة، ثمّ أكّد.</p>
      </div>
      {!me.persons.length ? (
        <>
          <div className="ob-card ob-empty ob-stg" style={{ '--k': k++ }}>
            <div className="ob-ic-xl">{I.id(26)}</div>
            <b>لا أسماء مسجّلة على هذا الرقم بعد</b>
            <p>أضف المريض باسمه الثلاثي كما في الهوية وسنة ميلاده — مرّةً واحدة، ويظهر بعدها هنا دائماً.</p>
          </div>
          <button type="button" className="ob-btn primary ob-stg" style={{ '--k': k++ }} onClick={onNew}>{I.plus()} إضافة المريض</button>
        </>
      ) : (
        <>
          <div className="ob-persons">
            {me.persons.map((p, i) => (
              <button key={p.id} type="button" className="ob-card ob-tap ob-pcard ob-stg" style={{ '--k': k++ }} onClick={() => onPick(p)}>
                <span className={`ob-av ${AV_TONES[i % AV_TONES.length]}`}>{p.full_name.trim()[0]}</span>
                <span className="ob-pc-t">
                  <b>{p.full_name}</b>
                  {p.birth_year && <small>مواليد <N>{p.birth_year}</N></small>}
                  {me.bookings.filter((b) => String(b.patient_id) === String(p.id)).map((b) => {
                    const rel = relDay(b.day, me.today, me.tomorrow)
                    return <span key={b.id} className="ob-pill ok">{I.check(13)}محجوز {rel || <Day day={b.day} />} — {clinicTitle(b.specialty)}</span>
                  })}
                </span>
                <span className="ob-chev">{I.next()}</span>
              </button>
            ))}
          </div>
          <button type="button" className="ob-add ob-stg" style={{ '--k': k++ }} onClick={onNew}><span>{I.plus(18)}</span>مريض آخر غير موجود في القائمة</button>
        </>
      )}
      <p className="ob-foot ob-stg" style={{ '--k': k++, marginTop: 8 }}>{EMERGENCY}</p>
    </div>
  )
}

// ═══ مريض جديد: الاسم الثلاثي كما في الهوية + سنة الميلاد (أربعة أرقام، تُحوَّل لاتينية) + الجنس ═══
// على الجوال زرّ «متابعة» في مرسىً ثابت يركب فوق الكيبورد حين يفتح، والخانة المكتوب فيها تبقى ظاهرة فوقه.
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
function useWide(q = '(min-width: 700px)') {
  const [wide, setWide] = useState(() => { try { return window.matchMedia(q).matches } catch { return false } })
  useEffect(() => {
    let mq
    try { mq = window.matchMedia(q) } catch { return undefined }
    const on = () => setWide(mq.matches)
    if (mq.addEventListener) mq.addEventListener('change', on); else if (mq.addListener) mq.addListener(on)
    return () => { if (mq.removeEventListener) mq.removeEventListener('change', on); else if (mq.removeListener) mq.removeListener(on) }
  }, [q])
  return wide
}
function NewPerson({ initial, first, mobile, onDone, host, kb }) {
  const nowY = new Date().getFullYear()
  const [name, setName] = useState(initial?.full_name || '')
  const [y, setY] = useState(initial?.birth_year ? String(initial.birth_year) : '')
  // الجنس (طلب المستخدم 2026-11-27): يُؤخذ هنا فلا يضطرّ الاستقبال لإكماله
  const [gender, setGender] = useState(initial?.gender || '')
  const [err, setErr] = useState(null)
  const wide = useWide()
  const formRef = useRef(null), dockRef = useRef(null), nameRef = useRef(null), yearRef = useRef(null), genderRef = useRef(null)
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
  const yr = Number(y)
  const yearOk = /^\d{4}$/.test(y) && yr <= nowY && yr >= nowY - 125
  const ready = !nameError(name) && yearOk && !!gender
  const fail = (field, msg, el) => {
    setErr({ field, msg })
    if (el) { el.focus(); try { el.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' }) } catch { /* قديم */ } }
  }
  const submit = (e) => {
    e.preventDefault()
    const ne = nameError(name)
    if (ne) return fail('name', ne, nameRef.current)
    if (!/^\d{4}$/.test(String(y))) return fail('year', 'اكتب سنة الميلاد بأربعة أرقام، مثل 2004', yearRef.current)
    if (yr > nowY || yr < nowY - 125) return fail('year', `سنة الميلاد بين ${nowY - 125} و${nowY}`, yearRef.current)
    if (!gender) return fail('gender', 'اختر الجنس: ذكر أو أنثى', genderRef.current?.querySelector('button'))
    onDone({ full_name: name.replace(/\s+/g, ' ').trim(), birth_year: yr, gender })
  }
  const errP = (field) => (err?.field === field ? <p className="ob-err" role="alert">{I.alert(15)}<span>{err.msg}</span></p> : null)
  const btn = (
    <button type="submit" form="ob-new-form" className={`ob-btn primary${ready ? '' : ' dim'}`}>متابعة إلى اختيار العيادة {I.next()}</button>
  )
  const segs = [['الاسم', words[0]], ['اسم الأب', words[1]], ['الكنية', words.slice(2).join(' ')]]
  return (
    <form id="ob-new-form" ref={formRef} className="ob-wrap" onSubmit={submit} noValidate>
      {first && <div className="ob-greet ob-stg" style={{ '--k': 0 }}><span className="hi">{greeting()} · <b><N>{fmtMobile(mobile)}</N></b></span></div>}
      <div className="ob-qh ob-stg" style={{ '--k': 0 }}>
        {first && <span className="ob-eyebrow">ابدأ الحجز</span>}
        <h1 className="ob-q">{first ? 'من المريض؟' : 'مريض جديد'}</h1>
        <p className="ob-sub">{first ? 'لا أسماء مسجّلة على هذا الرقم بعد — اكتب بيانات المريض كما في الهوية، مرّةً واحدة ويظهر بعدها هنا دائماً.' : 'اكتب بياناته كما في الهوية — مرّةً واحدة فقط.'}</p>
      </div>
      <div className="ob-card ob-idcard ob-stg" style={{ '--k': 1 }}>
        <div className="row">
          <label htmlFor="ob-name">الاسم الثلاثي <small>{I.id(16)}كما هو في الهوية</small></label>
          <div className={`ob-field${err?.field === 'name' ? ' bad' : ''}`}>
            <input id="ob-name" ref={nameRef} value={name} autoComplete="name" placeholder="مثال: رنا محمد العلي" enterKeyHint="next"
              onChange={(e) => { setName(e.target.value); if (err?.field === 'name') setErr(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); yearRef.current?.focus() } }} />
          </div>
          <div className="ob-segs" aria-hidden="true">
            {segs.map(([kk, w]) => (
              <div key={kk} className={`ob-seg${w ? ' on' : ''}`}><small>{kk}</small><b key={w || '-'}>{w || '…'}</b></div>
            ))}
          </div>
          {errP('name')}
        </div>
        <div className="row">
          <label htmlFor="ob-year">سنة الميلاد</label>
          <div className="ob-yr-row">
            <div className={`ob-field${err?.field === 'year' ? ' bad' : ''}`} dir="ltr">
              <input id="ob-year" ref={yearRef} type="text" inputMode="numeric" autoComplete="bday-year" maxLength={4} placeholder="2004" enterKeyHint="done"
                value={y} onChange={(e) => { setY(latinize(e.target.value).replace(/\D/g, '').slice(0, 4)); if (err?.field === 'year') setErr(null) }} />
            </div>
            {yearOk && <span className="ob-age" key={y}><small>العمر</small><b>{ageText(nowY - yr)}</b></span>}
          </div>
          {errP('year')}
        </div>
        <div className="row">
          <span className="lab" id="ob-gender-l">الجنس</span>
          <div ref={genderRef} className={`ob-gender${err?.field === 'gender' ? ' bad' : ''}`} role="radiogroup" aria-labelledby="ob-gender-l">
            {[['male', 'ذكر'], ['female', 'أنثى']].map(([v, t]) => (
              <button key={v} type="button" role="radio" aria-checked={gender === v} onClick={() => { setGender(v); if (err?.field === 'gender') setErr(null) }}><i />{t}</button>
            ))}
          </div>
          {errP('gender')}
        </div>
      </div>
      <p className="ob-soft ob-stg" style={{ '--k': 2 }}>{I.info()}<span>إن كان مسجّلاً عندنا من قبل، يُربط بملفّه وتُحسب له المراجعة إن كانت له.</span></p>
      {wide ? <div className="ob-dock">{btn}</div> : host && createPortal(
        <div ref={dockRef} className={`ob-fdock${kb ? ' kb' : ''}`} style={kb ? { transform: `translateY(${-kb}px)` } : undefined}>{btn}</div>, host)}
    </form>
  )
}

// ═══ أيّ عيادة؟ — اليوم/الغد، بحثٌ بلا همزات، المتاح أوّلاً ثمّ «غير متاحة للحجز» ═══
function Clinics({ data, day, setDay, dayDir, person, mineIds, busyId, onPick, onShowMine, err, q, setQ }) {
  const [flash, setFlash] = useState(null)
  const { today, tomorrow } = data
  const locked = !data.tomorrow_open
  const sessionsOf = (d) => (data.days.find((x) => x.day === d)?.sessions || [])
  const list = sessionsOf(day)
  const qn = norm(q)
  const who = firstName(person?.full_name)
  useEffect(() => {
    if (!flash) return undefined
    const el = document.getElementById(`ob-cc-${flash}`)
    try { el?.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' }) } catch { /* قديم */ }
    const t = setTimeout(() => setFlash(null), 1600)
    return () => clearTimeout(t)
  }, [flash])
  const go = (d, flashId) => { setDay(d); if (flashId) setFlash(flashId) }

  const card = (s, k) => {
    const mine = mineIds.has(String(s.session_id))
    const top = (tag) => (
      <span className="ob-cc-top">
        <span className="ob-cc-ic">{specIcon(s.specialty)}</span>
        <span className="ob-cc-t"><b>{clinicTitle(s.specialty)}</b><span>د. {s.doctor_name}</span></span>
        {tag}
      </span>
    )
    const meta = (extra) => <span className="ob-cc-meta">{I.clock(16)}<span>الدوام <Range a={s.start_time} b={s.end_time} /></span>{extra}</span>
    const fl = flash === String(s.session_id) ? ' flash' : ''
    if (mine) {
      return (
        <div key={s.session_id} id={`ob-cc-${s.session_id}`} className={`ob-card ob-cc is-mine ob-stg${fl}`} style={{ '--k': k }}>
          {top(<span className="ob-tag mine">{I.check(13)}محجوز</span>)}{meta()}
          <span className="note"><span>{who ? `لـ${who}` : 'لك'} حجزٌ عند هذا الطبيب — لا يمكن أخذ حجزين عنده</span>
            <button type="button" className="ob-lnk" onClick={onShowMine}>عرض الحجز</button></span>
        </div>
      )
    }
    if (s.full) {
      let alt = null
      if (day === today && !locked) {
        const t = sessionsOf(tomorrow).find((x) => x.doctor_name === s.doctor_name)
        if (t && !t.full && !mineIds.has(String(t.session_id))) alt = <button type="button" className="ob-lnk" onClick={() => go(tomorrow, String(t.session_id))}>متاح غداً ←</button>
      }
      return (
        <div key={s.session_id} id={`ob-cc-${s.session_id}`} className={`ob-card ob-cc is-full ob-stg${fl}`} style={{ '--k': k }}>
          {top(<span className="ob-tag full">مكتمل</span>)}{meta()}
          <span className="note"><span>اكتملت حجوزات الموقع لهذا اليوم</span>{alt}</span>
        </div>
      )
    }
    return (
      <button key={s.session_id} id={`ob-cc-${s.session_id}`} type="button" className={`ob-card ob-tap ob-cc ob-stg${fl}`} style={{ '--k': k }}
        disabled={busyId != null} aria-busy={busyId === s.session_id} onClick={() => onPick(s)}>
        {top(<span className={`ob-tag ${s.left <= 3 ? 'low' : 'ok'}`}>{seatsText(s.left)}</span>)}
        {meta(<span className="go">احجز {I.next(15)}</span>)}
        {busyId === s.session_id && <span className="busy"><i /></span>}
      </button>
    )
  }

  let body
  if (day === tomorrow && locked) {
    body = (
      <div className="ob-card ob-closed ob-stg" style={{ '--k': 2 }}>
        <div className="clock">{I.clock(36)}</div>
        <h3>لم يُفتح حجز الغد بعد</h3>
        <p>يُفتح الحجز كلّ يومٍ الساعة</p>
        <div className="bigt"><Time v={data.open_time} /></div>
        <p className="ob-hint">الأماكن محدودة لكلّ طبيب، فاحجز باكراً.</p>
        {sessionsOf(today).length > 0 && <button type="button" className="ob-btn ghost" onClick={() => go(today)}>عيادات اليوم</button>}
      </div>
    )
  } else if (!list.length) {
    const otherDay = day === today ? tomorrow : today
    const canOther = sessionsOf(otherDay).length > 0 && !(otherDay === tomorrow && locked)
    body = (
      <div className="ob-card ob-closed ob-stg" style={{ '--k': 2 }}>
        <div className="clock">{I.clock(36)}</div>
        <h3>{day === today ? 'لا عيادات متاحة للحجز اليوم' : 'لا عيادات للغد بعد'}</h3>
        <p>{day === today ? 'انتهى وقت الحجز من الموقع لعيادات اليوم، أو لا دوام اليوم.' : 'تُضاف عيادات الغد مساءً — جرّب لاحقاً.'}</p>
        {day === today && locked && <p className="ob-hint">حجز الغد يُفتح الساعة <Time v={data.open_time} /></p>}
        {canOther && <button type="button" className="ob-btn ghost" onClick={() => go(otherDay)}>{otherDay === today ? 'عيادات اليوم' : 'عيادات الغد'}</button>}
      </div>
    )
  } else {
    const found = list.filter((s) => !qn || [clinicTitle(s.specialty), s.specialty, s.doctor_name].some((t) => norm(t).includes(qn)))
    const open = found.filter((s) => !s.full && !mineIds.has(String(s.session_id)))
    const rest = found.filter((s) => s.full || mineIds.has(String(s.session_id)))
      .sort((a, b) => (mineIds.has(String(b.session_id)) ? 1 : 0) - (mineIds.has(String(a.session_id)) ? 1 : 0))
    let k = 3
    const rel = relDay(day, today, tomorrow)
    body = (
      <>
        <div className={`ob-search ob-stg${q ? ' has' : ''}`} style={{ '--k': 2 }}>
          {I.search()}
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث: أطفال، أسنان، أو اسم الطبيب" aria-label="ابحث عن عيادة أو طبيب" />
          {q && <button type="button" className="x" onClick={() => setQ('')} aria-label="مسح البحث">{I.x()}</button>}
        </div>
        <div className="ob-clist multi">
          {!found.length ? (
            <div className="ob-card ob-empty" style={{ gridColumn: '1 / -1' }}>
              <div className="ob-ic-xl">{I.search()}</div>
              <b>لا عيادة بهذا الاسم {rel}</b>
              <p>جرّب كلمةً أخرى، أو امسح البحث لترى كلّ العيادات.</p>
              <button type="button" className="ob-lnk" onClick={() => setQ('')}>عرض كلّ العيادات</button>
            </div>
          ) : (
            <>
              {open.map((s) => card(s, k++))}
              {rest.length > 0 && <div className="grp ob-stg" style={{ '--k': k++ }}>غير متاحة للحجز {rel || 'في هذا اليوم'}</div>}
              {rest.map((s) => card(s, k++))}
            </>
          )}
        </div>
      </>
    )
  }

  return (
    <div className="ob-wrap wide">
      <div className="ob-qh ob-stg" style={{ '--k': 0 }}>
        <h1 className="ob-q">أيّ عيادة؟</h1>
        <p className="ob-sub">الحجز لـ <b>{person?.full_name}</b></p>
      </div>
      <div className="ob-days ob-stg" style={{ '--k': 1 }} role="tablist" aria-label="اليوم" data-i={day === tomorrow ? 1 : 0}>
        <span className="ind" aria-hidden="true" />
        {[today, tomorrow].map((d) => {
          const lk = d === tomorrow && locked
          return (
            <button key={d} type="button" role="tab" aria-selected={d === day} className={lk ? 'locked' : ''} onClick={() => go(d)}>
              <b>{relDay(d, today, tomorrow)}</b>
              <span>{lk ? <>{I.lock()}يُفتح <Time v={data.open_time} /></> : <Day day={d} />}</span>
            </button>
          )
        })}
      </div>
      {err && <p className="ob-err box" role="alert">{I.alert(15)}<span>{err}</span></p>}
      <div key={day} className={dayDir ? `ob-slide-${dayDir}` : ''}>{body}</div>
    </div>
  )
}

// ═══ راجع وأكّد: التذكرة (مسوّدة) + تغيير المريض/العيادة + «لماذا معاينة/مراجعة؟» ═══
function Confirm({ preview, person, today, tomorrow, onConfirm, onChangePerson, onChangeClinic, busy, err }) {
  const s = preview.session
  const why = preview.visit_type === 'followup' && preview.last_consultation_day
    ? <>المعاينة السابقة عند د. {s.doctor_name} كانت <Day day={preview.last_consultation_day} />، والمراجعة متاحة حتى <Day day={preview.followup_until} />.</>
    : person?.patient_id ? 'لا معاينة سابقة عند هذا الطبيب خلال مدّة المراجعة.'
      : 'إن كانت له معاينةٌ قريبة عند هذا الطبيب، يحوّلها الاستقبال إلى مراجعة.'
  const b = { ...s, full_name: preview.full_name, visit_type: preview.visit_type, fee: preview.fee, status: 'waiting', doctor_here: null }
  return (
    <div className="ob-wrap">
      <div className="ob-qh ob-stg" style={{ '--k': 0 }}><h1 className="ob-q">راجع وأكّد</h1><p className="ob-sub">هذا هو حجزك — لم يُثبَّت بعد.</p></div>
      <div className="ob-stg" style={{ '--k': 1 }}><Pass b={b} mode="draft" today={today} tomorrow={tomorrow} /></div>
      <div className="ob-chg-row ob-stg" style={{ '--k': 2 }}>
        <button type="button" className="ob-btn ghost" onClick={onChangePerson}>تغيير المريض</button>
        <button type="button" className="ob-btn ghost" onClick={onChangeClinic}>تغيير العيادة</button>
      </div>
      <p className="ob-why ob-stg" style={{ '--k': 2 }}>{I.info()}<span><b>لماذا {VISIT[preview.visit_type]}؟</b> {why}</span></p>
      {err && <p className="ob-err box" role="alert">{I.alert(15)}<span>{err}</span></p>}
      <div className="ob-dock">
        <button type="button" className="ob-btn primary" disabled={busy} onClick={onConfirm}>
          {busy ? <><span className="ob-spin" /><span className="ob-sr">جارٍ التأكيد</span></> : 'تأكيد الحجز'}
        </button>
      </div>
    </div>
  )
}

// ═══ تمّ: احتفال + التذكرة مختومة «محجوز» + واتساب + «قبل أن تأتي» ═══
function shareText(d) {
  const s = d.session
  return `حجز في عيادات جمعية الشفاء الخيرية\nالمريض: ${d.full_name}\n${clinicTitle(s.specialty)} — د. ${s.doctor_name}\n${fmtDayPlain(s.day)}، ${d.eta ? `تعال حوالي الساعة ${fmtTimePlain(d.eta)}` : `الدوام من ${fmtTimePlain(s.start_time)}`}\nتأخذ رقمك عند وصولك إلى العيادة — أحضر الهوية`
}
function confetti(el, fx, dark) {
  if (!el || !fx || reducedMotion() || typeof el.animate !== 'function') return
  const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2
  const cols = dark ? ['#0090DC', '#8FD0F5', '#E9C46A', '#FFFFFF', '#F6DC97', '#33A9E8'] : ['#0090DC', '#0A2D4D', '#E9C46A', '#8FD0F5', '#0077C2', '#F0B429']
  for (let i = 0; i < 46; i++) {
    const p = document.createElement('i'), w = 5 + Math.random() * 6, round = Math.random() < 0.3
    p.style.cssText = `left:${cx}px;top:${cy}px;width:${w}px;height:${round ? w : w * 0.45}px;background:${cols[i % cols.length]};border-radius:${round ? '50%' : '2px'}`
    fx.appendChild(p)
    const ang = Math.random() * Math.PI * 2, dist = 80 + Math.random() * 150, dx = Math.cos(ang) * dist, dy = Math.sin(ang) * dist * 0.75 - 50, rot = Math.random() * 720 - 360
    const an = p.animate([
      { transform: 'translate(-50%,-50%) scale(.3)', opacity: 1 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) rotate(${rot / 2}deg)`, opacity: 1, offset: 0.4 },
      { transform: `translate(calc(-50% + ${dx * 1.2}px), calc(-50% + ${dy + 220}px)) rotate(${rot}deg)`, opacity: 0 },
    ], { duration: 1500 + Math.random() * 800, easing: 'cubic-bezier(.15,.7,.35,1)', fill: 'forwards' })
    an.onfinish = () => p.remove()
  }
}
function Done({ done, live, today, tomorrow, fxRef, onShare, onMine, onAnother }) {
  const okRef = useRef(null)
  useEffect(() => {
    try { navigator.vibrate?.([18, 40, 28]) } catch { /* لا اهتزاز */ }
    const t = setTimeout(() => confetti(okRef.current, fxRef.current, isDarkNow()), 380)
    return () => clearTimeout(t)
  }, [fxRef])
  const s = done.session
  const b = { ...s, full_name: done.full_name, visit_type: done.visit_type, fee: done.fee, eta: done.eta, status: live?.status || 'waiting',
    doctor_here: live?.doctor_here ?? null, time_was: live?.time_was, apologized: live?.apologized }
  if (ACTIVE.includes(b.status)) b.status = 'waiting'
  return (
    <div className="ob-wrap ob-done">
      <div className="ob-celebrate">
        <div className="ob-okb" ref={okRef}><span className="rip" /><span className="rip r2" /><span className="core">{I.check(34, 3)}</span></div>
        <h1>تمّ الحجز</h1>
        <p>لـ {done.full_name} في {clinicTitle(s.specialty)}</p>
      </div>
      <Pass b={b} mode="done" today={today} tomorrow={tomorrow} />
      <button type="button" className="ob-btn wa" style={{ marginTop: 6 }} onClick={onShare}>{I.wa()} أرسل تفاصيل الحجز لعائلتك</button>
      <div className="ob-row2">
        <button type="button" className="ob-btn ghost" onClick={onMine}>حجوزاتي</button>
        <button type="button" className="ob-btn ghost" onClick={onAnother}>حجز لشخص آخر</button>
      </div>
      <div className="ob-sec"><h2>قبل أن تأتي</h2></div>
      <ol className="ob-card ob-todo">
        <li><span>{I.clock(18)}</span>تعال قبل الوقت بقليل</li>
        <li><span>{I.id(18)}</span>أحضر الهوية الشخصية</li>
        <li><span>{I.ticket(18)}</span>خذ رقم دورك من الاستقبال عند وصولك</li>
      </ol>
    </div>
  )
}

// ═══ حجوزاتي: التذاكر بحالتها الحيّة، والإلغاء بتأكيدٍ داخل البطاقة، والملغى في هذه الجلسة يبقى باهتاً ═══
function Mine({ me, cancelled, asking, setAsking, busy, cancelErr, onCancel, rebook, onRebook, onBook }) {
  const ids = new Set(me.bookings.map((b) => String(b.id)))
  const gone = cancelled.filter((b) => !ids.has(String(b.id)) && b.day >= me.today)
  const all = [...me.bookings, ...gone].sort((a, b) => String(a.day).localeCompare(String(b.day))
    || String(a.start_time).localeCompare(String(b.start_time)) || String(a.eta || '').localeCompare(String(b.eta || '')))
  if (!all.length) {
    return (
      <div className="ob-wrap wide">
        <div className="ob-qh ob-stg" style={{ '--k': 0 }}><h1 className="ob-q">حجوزاتي</h1><p className="ob-sub">لكلّ الأسماء على رقمك</p></div>
        <div className="ob-wrap" style={{ width: '100%' }}>
          <div className="ob-card ob-empty ob-stg" style={{ '--k': 1 }}><div className="ob-ic-xl">{I.ticket(26)}</div><b>لا حجوزات قائمة</b><p>احجز دوراً لك أو لأحد أفراد عائلتك.</p></div>
          <button type="button" className="ob-btn primary ob-stg" style={{ '--k': 2 }} onClick={onBook}>احجز الآن</button>
        </div>
      </div>
    )
  }
  const days = [...new Set(all.map((b) => b.day))]
  let k = 1
  const foot = (b) => {
    if (b.cancelled) {
      const rb = rebook?.id === b.id ? rebook : null
      return (
        <div className="ob-gone">
          <span>أُلغي الحجز وتحرّر المكان لمريضٍ آخر.</span>
          <button type="button" className="ob-mini" disabled={!!rb?.busy} onClick={() => onRebook(b)}>{rb?.busy ? <span className="ob-spin dark" /> : 'احجز من جديد'}</button>
          {rb?.err && <p className="ob-err" role="alert">{I.alert(15)}<span>{rb.err}</span></p>}
        </div>
      )
    }
    if (b.can_cancel && asking === b.id) {
      return (
        <div className="ob-ask">
          <p>إلغاء حجز {firstName(b.full_name)}؟ يتحرّر مكانه لمريضٍ آخر.</p>
          <div>
            <button type="button" className="ob-mini danger" disabled={busy} onClick={() => onCancel(b)}>{busy ? '…' : 'نعم، ألغِ الحجز'}</button>
            <button type="button" className="ob-mini" disabled={busy} onClick={() => setAsking(null)}>لا، أبقِه</button>
          </div>
          {cancelErr && <p className="ob-err" role="alert">{I.alert(15)}<span>{cancelErr}</span></p>}
        </div>
      )
    }
    if (b.can_cancel) {
      return (
        <div className="ob-p-foot"><span className="muted">يمكنك الإلغاء ما دمت لم تصل</span>
          <button type="button" className="ob-cancel" onClick={() => setAsking(b.id)}>إلغاء الحجز</button></div>
      )
    }
    return (
      <div className="ob-p-foot">
        <span className="muted">{b.room ? <>{I.pin(14)} غرفة <N>{b.room}</N></> : clinicTitle(b.specialty)}</span>
        <span className="muted">أحضر الهوية</span>
      </div>
    )
  }
  return (
    <div className="ob-wrap wide">
      <div className="ob-qh ob-stg" style={{ '--k': 0 }}><h1 className="ob-q">حجوزاتي</h1><p className="ob-sub">لكلّ الأسماء على رقمك</p></div>
      {days.map((d) => {
        const rel = relDay(d, me.today, me.tomorrow)
        return (
          <div key={d} style={{ display: 'contents' }}>
            <div className="ob-dayhead ob-stg" style={{ '--k': k++ }}>{rel ? <>{rel} <em>· <Day day={d} /></em></> : <Day day={d} />}</div>
            <div className="ob-passes">
              {all.filter((b) => b.day === d).map((b) => (
                <div key={b.id} className="ob-stg" style={{ '--k': k++ }}>
                  <Pass b={b} mode="mine" today={me.today} tomorrow={me.tomorrow} foot={foot(b)} />
                </div>
              ))}
            </div>
          </div>
        )
      })}
      <p className="ob-refresh">{I.ret(14)}تتحدّث وحدها كلّ 30 ثانية — حضور الطبيب ورقم دورك</p>
    </div>
  )
}

// ═══ العيادة الآن: أرقامٌ فقط، وأرقام العائلة مُبرزة ═══
function Live({ me }) {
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
  const head = <div className="ob-qh ob-stg" style={{ '--k': 0 }}><h1 className="ob-q">العيادة الآن</h1></div>
  if (!data) {
    return (
      <div className="ob-wrap wide">{head}
        {err ? <p className="ob-err box" role="alert">{I.alert(15)}<span>{err}</span></p> : <Skeleton n={2} h={170} />}
      </div>
    )
  }
  const mineToday = (me?.bookings || []).filter((b) => b.day === me.today && b.arrival_number != null && ACTIVE.includes(b.status))
  const myOf = (doctor) => new Set(mineToday.filter((b) => b.doctor_name === doctor).map((b) => Number(b.arrival_number)))
  const chips = (nums, cls, my, empty, cap) => {
    if (!nums.length) return empty ? <em>{empty}</em> : null
    let shown = nums, more = 0
    if (cap && nums.length > cap) { shown = nums.slice(nums.length - cap); more = nums.length - cap }
    return (
      <>
        {more > 0 && <i className="more">+<N>{more}</N></i>}
        {shown.map((n) => <i key={n} className={`${cls}${my.has(Number(n)) ? ' mine' : ''}`}><N>{n}</N></i>)}
      </>
    )
  }
  let k = 2
  return (
    <div className="ob-wrap wide">
      {head}
      <p className="ob-stamp-live ob-stg" style={{ '--k': 1 }}><span className="ob-here-dot" />مباشر — يتحدّث وحده{at ? <> · <Time v={`${at.getHours()}:${at.getMinutes()}`} /></> : ''}</p>
      {mineToday.map((b) => (
        <div key={b.id} className="ob-mynum ob-stg" style={{ '--k': k++ }}>
          <span className="nb"><N>{b.arrival_number}</N></span>
          <div>
            <small>رقم {firstName(b.full_name)} في {clinicTitle(b.specialty)}</small>
            <b>{b.status === 'in_service' ? 'عند الطبيب الآن' : b.status === 'waiting_return' ? 'خروج مؤقت — يعود حين يُنادى'
              : b.ahead > 0 ? <>قبله <N>{b.ahead}</N> في الدور</> : 'هو التالي'}</b>
          </div>
        </div>
      ))}
      {data.urgent_present && <div className="ob-warnbox ob-stg" style={{ '--k': k++ }}>{I.info()}<span>في العيادة حالةٌ إسعافية الآن — قد يتأخّر الدور قليلاً.</span></div>}
      {!data.board.length && (
        <div className="ob-card ob-empty ob-stg" style={{ '--k': k++ }}><div className="ob-ic-xl">{I.live()}</div><b>لا عيادات تعمل الآن</b><p>تظهر هنا أرقام الدور عند بدء الدوام.</p></div>
      )}
      <div className="ob-lgrid">
        {data.board.map((c) => {
          const my = myOf(c.doctor_name)
          const cur = c.current?.queue_number
          return (
            <div key={`${c.doctor_name}-${c.room}`} className="ob-stg" style={{ '--k': k++ }}>
              <div className={`ob-card ob-lc${c.closed ? ' is-closed' : ''}`}>
                <div className="ob-lc-h">
                  <span className="ob-cc-ic">{specIcon(c.specialty)}</span>
                  <span className="ob-cc-t"><b>{clinicTitle(c.specialty)}</b><span>د. {c.doctor_name}{c.room ? <> · غرفة <N>{c.room}</N></> : ''}</span></span>
                  <span className="ob-now"><small>عند الطبيب</small><b className={cur != null && my.has(Number(cur)) ? 'mine' : ''}>{!c.closed && cur != null ? <N>{cur}</N> : '—'}</b></span>
                </div>
                {c.closed ? <div className="ob-st-line off">انتهى الدوام</div>
                  : c.awaiting_doctor ? <div className="ob-st-line away">{I.clock(15)}الطبيب لم يصل بعد</div>
                    : <div className="ob-st-line here"><span className="ob-here-dot" />الطبيب موجود</div>}
                {!c.closed && (
                  <>
                    <div className="ob-lrow"><span className="k">في الصالة</span><span className="ob-nums">{chips(c.queue.filter((x) => x.arrived).map((x) => x.queue_number), '', my, 'لا أحد ينتظر')}</span></div>
                    {c.returning.length > 0 && <div className="ob-lrow"><span className="k">خروج مؤقت</span><span className="ob-nums">{chips(c.returning.map((x) => x.queue_number), 'ret', my)}</span></div>}
                  </>
                )}
                <div className="ob-lrow"><span className="k">انتهى</span><span className="ob-nums">{chips(c.done || [], 'done', my, 'لم ينتهِ أحد بعد', 6)}</span></div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ═══ الورقة السفلية (رقمك · واتساب) ═══
function Sheet({ title, onClose, children }) {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setOn(true)))
    const esc = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', esc)
    return () => { cancelAnimationFrame(r); document.removeEventListener('keydown', esc) }
  }, [onClose])
  return (
    <>
      <div className={`ob-scrim${on ? ' on' : ''}`} onClick={onClose} />
      <div className={`ob-sheet${on ? ' on' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="grab" />
        <div className="body"><h3>{title}</h3>{children}</div>
      </div>
    </>
  )
}

// ═══ خطوات الحجز في الشريط العلوي — المنتهي منها يُلمس للرجوع إليه ═══
function Rail({ screen, person, preview, onTo }) {
  const isNew = screen === 'new'
  const steps = [
    { k: 'المريض', v: isNew ? 'جديد' : firstName(person?.full_name), st: isNew ? 'on' : 'done', to: 'person' },
    { k: 'العيادة', v: screen === 'confirm' && preview ? specShort(preview.session.specialty) : 'اختر', st: screen === 'confirm' ? 'done' : screen === 'clinic' ? 'on' : 'later', to: 'clinic' },
    { k: 'التأكيد', v: screen === 'confirm' ? 'راجع وأكّد' : '—', st: screen === 'confirm' ? 'on' : 'later' },
  ]
  return (
    <ol aria-label="خطوات الحجز">
      {steps.map((s, i) => {
        const inner = <><i>{s.st === 'done' ? I.check(13, 3) : <N>{i + 1}</N>}</i><span><small>{s.k}</small><b key={s.v} className={s.st === 'done' ? 'pop' : ''}>{s.v}</b></span></>
        return (
          <li key={s.k}>
            {s.st === 'done'
              ? <button type="button" className="ob-st done" onClick={() => onTo(s.to)} aria-label={`تغيير ${s.k}: ${s.v}`}>{inner}</button>
              : <div className={`ob-st ${s.st}`} aria-current={s.st === 'on' ? 'step' : undefined}>{inner}</div>}
          </li>
        )
      })}
    </ol>
  )
}

// ═══ الصفحة ═══
export default function OnlineBooking() {
  const [token, setToken] = useState(() => store.get('ob_token'))
  const [mobile, setMobile] = useState(() => store.get('ob_mobile'))
  const [screen, setScreen] = useState('home')     // home | new | clinic | confirm | done | mine | live
  const [dir, setDir] = useState('fwd')
  const [me, setMe] = useState(null)
  const [sessions, setSessions] = useState(null)
  const [day, setDayRaw] = useState(null)
  const [dayDir, setDayDir] = useState(null)
  const [q, setQ] = useState('')
  const [person, setPerson] = useState(null)        // { patient_id, full_name } أو { full_name, birth_year, gender }
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)              // خطأ اختيار العيادة
  const [confirmErr, setConfirmErr] = useState(null)
  const [asking, setAsking] = useState(null)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [cancelErr, setCancelErr] = useState(null)
  // الملغى في هذه الجلسة: الخادم لا يعيد الملغى، فيبقى هنا باهتاً بـ«احجز من جديد» (ذاكرة الصفحة وحدها)
  const [cancelled, setCancelled] = useState([])
  const [rebook, setRebook] = useState(null)
  const [sheet, setSheet] = useState(null)          // account | share
  const [toast, setToast] = useState(null)
  const [homeErr, setHomeErr] = useState(null)
  const rootRef = useRef(null), fxRef = useRef(null)
  const [host, setHost] = useState(null)
  const kb = useKeyboardInset()

  const screenRef = useRef(screen)
  screenRef.current = screen
  const go = useCallback((next, d) => {
    const cur = screenRef.current
    setDir(d || ((ORDER[next] ?? 0) >= (ORDER[cur] ?? 0) ? 'fwd' : 'back'))
    setScreen(next)
  }, [])
  const flash = useCallback((msg, bad = false) => setToast({ msg, bad, n: Date.now() }), [])
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(null), 2800); return () => clearTimeout(t) }, [toast])

  // هل الموقع مُشغَّل؟ (null = لم نعرف بعد). يُسأل قبل كلّ شيء، وأيّ ردّ ONLINE_DISABLED لاحقاً يُطفئه
  const [siteOn, setSiteOn] = useState(null)
  useEffect(() => {
    call('/status').then((r) => setSiteOn(!!r?.enabled)).catch((ex) => setSiteOn(ex.code === 'ONLINE_DISABLED' ? false : true))
  }, [])
  const logout = useCallback(() => {
    store.set('ob_token', null); store.set('ob_mobile', null)
    setToken(null); setMobile(null); setMe(null); setSessions(null); setPerson(null); setPreview(null); setDone(null)
    setCancelled([]); setSheet(null); setScreen('home'); setDir('back')
  }, [])
  const guard = useCallback((ex) => {
    if (ex.code === 'ONLINE_DISABLED') { setSiteOn(false); return true }
    if (ex.status === 401) { logout(); return true }
    return false
  }, [logout])
  const loadMe = useCallback(async () => {
    try { setMe(await call('/me', { token })); setHomeErr(null) } catch (ex) { if (!guard(ex)) setHomeErr(ex.message) }
  }, [token, guard])
  const loadSessions = useCallback(async () => {
    try {
      const d = await call('/sessions', { token })
      setSessions(d)
      setDayRaw((cur) => {
        const has = (x) => d.days.some((y) => y.day === x && y.sessions.length)
        if (cur && (cur === d.today || cur === d.tomorrow) && (has(cur) || cur === d.today)) return cur
        return d.days.find((x) => x.sessions.length)?.day || d.today
      })
    } catch (ex) { if (!guard(ex)) setErr(ex.message) }
  }, [token, guard])
  useEffect(() => { if (token) loadMe() }, [token, loadMe])
  useEffect(() => { setHost(rootRef.current) }, [token, siteOn])

  // رقمٌ بلا أسماء ولا حجوزات ⇒ مباشرةً إلى نموذج المريض الجديد (مرّةً بعد الدخول)
  const noPeople = !!me && !me.persons.length && !me.bookings.length
  const routed = useRef(false)
  useEffect(() => {
    if (!me || routed.current) return
    routed.current = true
    if (noPeople && screenRef.current === 'home') { setDir('fwd'); setScreen('new') }
  }, [me, noPeople])
  useEffect(() => { if (!token) routed.current = false }, [token])

  // الرئيسية و«حجوزاتي» تتحدّثان كلّ 30 ثانية والصفحة ظاهرة (وصول الطبيب، رقم الدور)
  useEffect(() => {
    if (!token || (screen !== 'mine' && screen !== 'home')) return undefined
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadMe() }, 30000)
    const v = () => { if (document.visibilityState === 'visible') loadMe() }
    document.addEventListener('visibilitychange', v)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', v) }
  }, [token, screen, loadMe])
  useEffect(() => { window.scrollTo(0, 0) }, [screen])
  useEffect(() => { if (screen !== 'mine') { setAsking(null); setCancelErr(null) } }, [screen])

  const setDay = (d) => { if (d !== day) { setDayDir(sessions && d === sessions.tomorrow ? 'f' : 'b'); setDayRaw(d) } }

  const goHome = (d = 'back') => go(noPeople ? 'new' : 'home', d)
  const restart = () => { setPerson(null); setPreview(null); setDone(null); setErr(null); goHome('back'); loadMe() }
  const who = (p) => (p.patient_id ? { patient_id: p.patient_id } : { full_name: p.full_name, birth_year: p.birth_year, gender: p.gender })
  const pickPerson = (p) => {
    setPerson(p); setErr(null); setQ(''); setDayDir(null); setSessions(null); setPreview(null)
    go('clinic'); loadSessions()
  }
  const pickSession = async (s) => {
    setBusyId(s.session_id); setErr(null)
    try { setPreview(await call('/preview', { token, method: 'POST', body: { session_id: s.session_id, ...who(person) } })); setConfirmErr(null); go('confirm') }
    catch (ex) { if (!guard(ex)) { setErr(ex.message); loadSessions(); loadMe() } } finally { setBusyId(null) }
  }
  const confirm = async () => {
    setBusy(true); setConfirmErr(null)
    try {
      const r = await call('/book', { token, method: 'POST', body: { session_id: preview.session.session_id, ...who(person) } })
      setDone(r); go('done'); loadMe()
    } catch (ex) { if (!guard(ex)) setConfirmErr(ex.message) } finally { setBusy(false) }
  }
  const toClinic = () => { setErr(null); go('clinic', 'back'); loadSessions() }
  const toPerson = () => go(person?.patient_id ? 'home' : 'new', 'back')
  const cancel = async (b) => {
    setCancelBusy(true); setCancelErr(null)
    try {
      await call('/cancel', { token, method: 'POST', body: { appointment_id: b.id } })
      setCancelled((list) => [...list.filter((x) => x.id !== b.id), { ...b, cancelled: true, status: 'waiting', can_cancel: false, doctor_here: null }])
      setAsking(null); flash('أُلغي الحجز — تحرّر المكان لمريضٍ آخر'); loadMe()
    } catch (ex) { if (!guard(ex)) setCancelErr(ex.message) } finally { setCancelBusy(false) }
  }
  // «احجز من جديد»: معاينةٌ جديدة للشخص نفسه في الجلسة نفسها؛ إن صحّت ⇒ «راجع وأكّد»، وإلا رسالة الخادم
  const doRebook = async (b) => {
    setRebook({ id: b.id, busy: true })
    try {
      const pv = await call('/preview', { token, method: 'POST', body: { session_id: b.session_id, patient_id: b.patient_id } })
      setPerson({ patient_id: b.patient_id, full_name: b.full_name }); setPreview(pv); setConfirmErr(null); setDayRaw(b.day)
      setCancelled((list) => list.filter((x) => x.id !== b.id)); setRebook(null)
      go('confirm', 'fwd')
    } catch (ex) {
      if (guard(ex)) return
      const msg = ex.code === 'ALREADY_BOOKED' ? ex.message : `لا يمكن الحجز من جديد هنا: ${ex.message}`
      setRebook({ id: b.id, busy: false, err: msg })
    }
  }

  // ═══ زرّ الرجوع في الهاتف/المتصفّح (طلب المستخدم 2026-11-27: «رجعت خطوة لورا طلعني من الموقع») ═══
  // الخطوات حالةٌ داخل الصفحة لا عناوين: ما دمنا خارج البداية يبقى في سجلّ المتصفّح قيدٌ حارسٌ واحد؛
  // الرجوع يستهلكه فنرجع خطوةً داخل الموقع، ثمّ يُعاد الحارس إن بقينا خارج البداية. في البداية لا حارس.
  const rootScreen = screen === 'home' || (screen === 'new' && noPeople)
  const atRoot = !token || (rootScreen && !sheet)
  const guardOn = useRef(false), skipPop = useRef(false), backRef = useRef(null)
  useEffect(() => {
    if (!atRoot && !guardOn.current) { window.history.pushState({ ...(window.history.state || {}), obStep: 1 }, ''); guardOn.current = true }
    else if (atRoot && guardOn.current) { guardOn.current = false; skipPop.current = true; window.history.back() }
  }, [atRoot, screen, sheet])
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
  const back = () => {
    if (sheet) { setSheet(null); return }
    if (screen === 'mine' || screen === 'live') return goHome('back')
    if (screen === 'done') return restart()
    if (screen === 'confirm') return toClinic()
    if (screen === 'clinic') return toPerson()
    if (screen === 'new') return go('home', 'back')
    return undefined
  }
  backRef.current = back

  const tab = TAB_OF[screen]
  const goTab = (t) => {
    const target = t === 'mine' ? 'mine' : t === 'live' ? 'live' : (noPeople ? 'new' : 'home')
    if (target === screen) { window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); return }
    let d = TAB_I[t] >= TAB_I[tab] ? 'fwd' : 'back'
    if (t === 'book' && tab === 'book') d = 'back'
    if (screen === 'done') { setPerson(null); setPreview(null); setDone(null) }
    if (t === 'mine' || t === 'book') loadMe()
    go(target, d)
  }

  const mineIds = useMemo(() => new Set((me?.bookings || [])
    .filter((b) => person?.patient_id && String(b.patient_id) === String(person.patient_id)).map((b) => String(b.session_id))), [me, person])

  // ── الشاشات العارية: الترحيب و«قريباً» ──
  if (siteOn !== true || !token) {
    let content = null
    if (siteOn === false) content = <Soon />
    else if (siteOn === true) content = <Login onIn={(t, m) => { store.set('ob_token', t); store.set('ob_mobile', m); setToken(t); setMobile(m); setScreen('home'); setDir('fwd') }} />
    return (
      <div className="ob" dir="rtl" lang="ar" ref={rootRef}>
        <Backdrop festive />
        <main className="ob-stage">
          {content && <Pane key={siteOn === false ? 'soon' : 'login'} cls="bare"><LoginCorner />{content}</Pane>}
        </main>
      </div>
    )
  }

  const today = me?.today || sessions?.today || null
  const tomorrow = me?.tomorrow || sessions?.tomorrow || null
  const inFlow = screen === 'new' || screen === 'clinic' || screen === 'confirm'
  const showBack = inFlow && !(screen === 'new' && noPeople)
  const fdock = screen === 'new'

  let body
  if (!me) {
    body = homeErr ? <div className="ob-wrap"><p className="ob-err box" role="alert">{I.alert(15)}<span>{homeErr}</span></p>
      <button type="button" className="ob-btn ghost" onClick={loadMe}>حاول مرّة أخرى</button></div> : <Skeleton n={3} h={84} />
  } else if (screen === 'home') {
    body = <Home me={me} mobile={mobile} onMine={() => goTab('mine')} onNew={() => { setPerson(null); go('new') }}
      onPick={(p) => pickPerson({ patient_id: p.id, full_name: p.full_name })} />
  } else if (screen === 'new') {
    body = <NewPerson initial={person?.patient_id ? null : person} first={noPeople} mobile={mobile} onDone={pickPerson} host={host} kb={kb} />
  } else if (screen === 'clinic') {
    body = sessions && day
      ? <Clinics data={sessions} day={day} setDay={setDay} dayDir={dayDir} person={person} mineIds={mineIds} busyId={busyId}
        onPick={pickSession} onShowMine={() => goTab('mine')} err={err} q={q} setQ={setQ} />
      : (err ? <div className="ob-wrap"><p className="ob-err box" role="alert">{I.alert(15)}<span>{err}</span></p></div> : <Skeleton n={3} h={128} />)
  } else if (screen === 'confirm' && preview) {
    body = <Confirm preview={preview} person={person} today={today} tomorrow={tomorrow} onConfirm={confirm} busy={busy} err={confirmErr}
      onChangePerson={toPerson} onChangeClinic={toClinic} />
  } else if (screen === 'done' && done) {
    body = <Done done={done} live={me.bookings.find((b) => String(b.id) === String(done.appointment_id))} today={today} tomorrow={tomorrow} fxRef={fxRef}
      onShare={() => setSheet('share')} onMine={() => goTab('mine')} onAnother={restart} />
  } else if (screen === 'mine') {
    body = <Mine me={me} cancelled={cancelled} asking={asking} setAsking={(id) => { setAsking(id); setCancelErr(null) }} busy={cancelBusy} cancelErr={cancelErr}
      onCancel={cancel} rebook={rebook} onRebook={doRebook} onBook={() => goTab('book')} />
  } else if (screen === 'live') {
    body = <Live me={me} />
  } else {
    body = <Skeleton />
  }

  const paneCls = `${inFlow ? 'with-rail' : ''}${fdock ? ' has-fdock' : ''}`
  const count = me?.bookings.length || 0
  return (
    <div className={`ob${inFlow ? ' in-flow' : ''}${kb && fdock ? ' kb-open' : ''}`} dir="rtl" lang="ar" ref={rootRef}>
      <Backdrop festive={screen === 'done'} />
      <header className="ob-top">
        <div className="ob-top-in">
          {showBack && <button type="button" className="ob-ibtn" onClick={back} aria-label="رجوع">{I.back()}</button>}
          <button type="button" className="ob-brand" onClick={() => goTab('book')} aria-label="الرئيسية">
            <span className="ob-brand-mark"><ThemedLogo /></span>
            <span className="ob-brand-t"><b>جمعية الشفاء الخيرية</b><small>العيادات · الحجز أونلاين</small></span>
          </button>
          <div className="ob-top-act">
            <ThemeBtn />
            <button type="button" className="ob-ibtn ob-acct" onClick={() => setSheet('account')} aria-label="رقمك وتغيير الرقم">
              {I.phone()}<span className="ob-acct-num"><N>{fmtMobile(mobile)}</N></span>
            </button>
          </div>
        </div>
        <div className="ob-rail">{inFlow && <Rail screen={screen} person={person} preview={preview} onTo={(to) => (to === 'clinic' ? toClinic() : toPerson())} />}</div>
      </header>

      <main className="ob-stage">
        <Pane key={screen} cls={paneCls} dir={dir}>{body}</Pane>
      </main>

      <nav className="ob-tabs" aria-label="أقسام الموقع">
        <div className="ob-tabs-in" data-i={TAB_I[tab] ?? -1}>
          <span className="ind" aria-hidden="true" />
          <button type="button" aria-current={tab === 'book' ? 'page' : undefined} onClick={() => goTab('book')}>{I.book()}<span>احجز</span></button>
          <button type="button" aria-current={tab === 'mine' ? 'page' : undefined} onClick={() => goTab('mine')}>
            {I.ticket(22)}<span>حجوزاتي</span>{count > 0 && <em><N>{count}</N></em>}
          </button>
          <button type="button" aria-current={tab === 'live' ? 'page' : undefined} onClick={() => goTab('live')}>{I.live()}<span>العيادة الآن</span><i className="ldot" aria-hidden="true" /></button>
        </div>
      </nav>

      <div className="ob-fx" ref={fxRef} aria-hidden="true" />
      <div className={`ob-toast${toast ? ' on' : ''}${toast?.bad ? ' bad' : ''}`} role="status" aria-live="polite">
        {toast && <>{toast.bad ? I.alert(16) : I.check(16)}<span>{toast.msg}</span></>}
      </div>

      {sheet === 'account' && (
        <Sheet title="رقمك" onClose={() => setSheet(null)}>
          <div className="ob-card ob-acct-card">
            <span className="ob-cc-ic">{I.phone()}</span>
            <span className="ob-cc-t"><b><N>{fmtMobile(mobile)}</N></b>
              <span>{!me ? '' : !me.persons.length ? 'لا أسماء مسجّلة على هذا الرقم بعد'
                : me.persons.length === 1 ? 'اسمٌ واحد مسجّل على هذا الرقم' : me.persons.length === 2 ? 'اسمان مسجّلان على هذا الرقم'
                  : <><N>{me.persons.length}</N> {me.persons.length <= 10 ? 'أسماء مسجّلة' : 'اسماً مسجّلاً'} على هذا الرقم</>}</span></span>
          </div>
          <button type="button" className="ob-btn ghost" onClick={logout}>الدخول برقمٍ آخر</button>
          <button type="button" className="ob-lnk" onClick={() => setSheet(null)}>إغلاق</button>
        </Sheet>
      )}
      {sheet === 'share' && done && (
        <Sheet title="أرسل تفاصيل الحجز لعائلتك" onClose={() => setSheet(null)}>
          <p className="ob-hint">يفتح واتساب برسالةٍ جاهزة، تختار أنت لمن ترسلها:</p>
          <div className="ob-msg">{shareText(done)}</div>
          <a className="ob-btn primary" href={`https://wa.me/?text=${encodeURIComponent(shareText(done))}`} target="_blank" rel="noopener noreferrer"
            onClick={() => setTimeout(() => setSheet(null), 300)}>{I.wa()} فتح واتساب</a>
          <button type="button" className="ob-lnk" onClick={() => setSheet(null)}>إغلاق</button>
        </Sheet>
      )}
    </div>
  )
}

