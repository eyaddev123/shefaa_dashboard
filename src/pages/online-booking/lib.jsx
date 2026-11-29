// ═══ موقع الحجز أونلاين (/book) — المساعدات المشتركة: الطلبات، التنسيق، الأيقونات ═══
// كلّ ما هنا بلا حالة: الشاشات في OnlineBooking.jsx، والتذكرة في Pass.jsx.

export const BASE = '/api/public/online'
export const store = {
  get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { /* وضع خاصّ */ } },
}
export async function call(path, { token, method = 'GET', body } = {}) {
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

// ── الأرقام تُقرأ من اليسار داخل النصّ العربي ──
export const N = ({ children }) => <bdi className="ob-n" dir="ltr">{children}</bdi>

// ── تنسيق: أرقام إنجليزية (قرار النظام)، «الثلاثاء 24/11»، «4:40 م» ──
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']
const dayDate = (day) => new Date(`${day}T12:00:00Z`)
export const dayParts = (day) => { const d = dayDate(day); return { wd: WEEKDAYS[d.getUTCDay()], dm: `${d.getUTCDate()}/${d.getUTCMonth() + 1}` } }
export const fmtDayPlain = (day) => { if (!day) return ''; const p = dayParts(day); return `${p.wd} ${p.dm}` }
export const Day = ({ day }) => { if (!day) return null; const p = dayParts(day); return <>{p.wd} <N>{p.dm}</N></> }
export const relDay = (day, today, tomorrow) => (day === today ? 'اليوم' : day === tomorrow ? 'غداً' : '')
export const parts12 = (hhmm) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number)
  return { t: `${h % 12 || 12}:${String(m).padStart(2, '0')}`, ap: h < 12 ? 'ص' : 'م', long: h < 12 ? 'صباحاً' : h < 17 ? 'ظهراً' : 'مساءً' }
}
export const fmtTimePlain = (hhmm) => { const p = parts12(hhmm); return `${p.t} ${p.ap}` }
export const Time = ({ v }) => { const p = parts12(v); return <><N>{p.t}</N> {p.ap}</> }
export const Range = ({ a, b }) => {
  const x = parts12(a), y = parts12(b)
  return x.ap === y.ap ? <><N>{x.t}</N> – <N>{y.t}</N> {y.ap}</> : <><N>{x.t}</N> {x.ap} – <N>{y.t}</N> {y.ap}</>
}
export const Money = ({ n }) => <><N>{Number(n || 0).toLocaleString('en-US')}</N> ل.س</>
export const fmtMoneyPlain = (n) => `${Number(n || 0).toLocaleString('en-US')} ل.س`
export const fmtMobile = (d) => { const s = String(d || ''); return s.length === 10 ? `${s.slice(0, 4)} ${s.slice(4, 7)} ${s.slice(7)}` : s }
export const VISIT = { consultation: 'معاينة', followup: 'مراجعة' }
export const seatsText = (n) => (n === 1 ? 'بقي مكانٌ واحد' : n === 2 ? 'بقي مكانان' : n <= 10 ? <>بقي <N>{n}</N> أماكن</> : 'متاح')
export const firstName = (n) => String(n || '').trim().split(/\s+/)[0]
export const nameError = (v) => {
  const t = String(v || '').replace(/\s+/g, ' ').trim()
  if (!t) return 'اكتب الاسم الثلاثي'
  if (!/^[ء-يٱ-ۓ\s]+$/.test(t)) return 'الاسم بالأحرف العربية فقط'
  if (t.split(' ').length < 3) return 'اكتب الاسم ثلاثياً: الاسم واسم الأب والكنية'
  return null
}
export const ageText = (n) => (n < 1 ? 'أقلّ من سنة' : n === 1 ? 'سنة واحدة' : n === 2 ? 'سنتان' : n <= 10 ? `${n} سنوات` : `${n} سنة`)
// البحث: بلا تشكيل، أ/إ/آ = ا، ة = ه، ى = ي، وبلا «ال» و«د.» — «اطفال» تجد «عيادة الأطفال»
export const norm = (s) => String(s || '').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي')
  .replace(/(^|\s)ال/g, '$1').replace(/^د\.\s*/, '').replace(/\s+/g, ' ').trim()
export const greeting = () => (new Date().getHours() < 12 ? 'صباح الخير' : 'مساء الخير')

// «جلدية» ⇒ «عيادة الجلدية»؛ اسمٌ من كلماتٍ عدّة يبقى كما كُتب
export const specShort = (spec) => {
  const t = String(spec || '').replace(/^عيادة\s+/, '').trim()
  if (!t) return 'العامة'
  return /\s/.test(t) || /^ال/.test(t) ? t : `ال${t}`
}
export const clinicTitle = (spec) => (spec ? `عيادة ${specShort(spec)}` : 'العيادة العامة')

// ── أيقونات ──
export const sv = (d, w = 22, sw = 2) => (
  <svg width={w} height={w} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
)
export const I = {
  back: (w = 20) => sv(<path d="M9 6l6 6-6 6" />, w, 2.4),
  next: (w = 20) => sv(<path d="M15 6l-6 6 6 6" />, w, 2.4),
  plus: (w = 20) => sv(<path d="M12 5v14M5 12h14" />, w, 2.6),
  check: (w = 16, s = 2.8) => sv(<path d="M5 12.5l4.5 4.5L19 7.5" />, w, s),
  info: (w = 18) => sv(<><circle cx="12" cy="12" r="10" /><path d="M12 8v5M12 16.5v.5" /></>, w),
  alert: (w = 18) => sv(<><path d="M12 3l10 18H2z" /><path d="M12 10v4M12 17.5v.5" /></>, w),
  clock: (w = 18) => sv(<><circle cx="12" cy="12" r="9.5" /><path d="M12 6.5V12l3.5 2" /></>, w),
  id: (w = 20) => sv(<><rect x="3" y="5" width="18" height="14" rx="2.5" /><circle cx="9" cy="11" r="2.2" /><path d="M6 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14.5 10h4M14.5 13.5h3" /></>, w),
  ticket: (w = 20) => sv(<><path d="M4 7a2 2 0 012-2h12a2 2 0 012 2v2a2 2 0 000 4v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2a2 2 0 000-4z" /><path d="M10 9h4M10 13h4" /></>, w),
  phone: (w = 20) => sv(<><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M11 18h2" /></>, w),
  sun: () => sv(<><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" /></>, 20),
  moon: () => sv(<path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />, 20),
  search: (w = 20) => sv(<><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>, w),
  x: () => sv(<path d="M6 6l12 12M18 6L6 18" />, 16, 2.4),
  lock: (w = 13) => sv(<><rect x="5" y="11" width="14" height="10" rx="2.5" /><path d="M8 11V8a4 4 0 018 0v3" /></>, w, 2.4),
  wa: () => sv(<><path d="M20.5 11.6a8.6 8.6 0 01-12.7 7.6L3.5 20.5l1.3-4.1a8.6 8.6 0 1115.7-4.8z" /><path d="M9 8.6c.2 2.9 2.4 5.3 5.4 5.9l1.1-1.3-1.8-1-1 .7a4 4 0 01-1.9-1.9l.7-1-1-1.8z" /></>, 22),
  pin: (w = 16) => sv(<><path d="M12 21s-7-6.2-7-11.5A7 7 0 0119 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>, w),
  ret: (w = 16) => sv(<><path d="M9 14l-4-4 4-4" /><path d="M5 10h9a5 5 0 010 10h-2" /></>, w),
  book: () => sv(<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" /></>, 22),
  live: () => sv(<path d="M3 12h4l3-7 4 14 3-7h4" />, 22),
}
// أيقونة الاختصاص: المريض يبحث عن «عيادة الأطفال» قبل اسم الطبيب
const SPEC = [
  [/أطفال|اطفال/, <><circle cx="12" cy="7" r="3.2" /><path d="M7 21v-4.5a5 5 0 0110 0V21M9.5 5.5c.8.6 1.6.9 2.5.9" /></>],
  [/جلد/, <><path d="M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.5 6-11 6-11z" /><path d="M9.5 15a2.5 2.5 0 002.5 2.5" /></>],
  [/عظم|مفاصل/, <path d="M7 4.5a2.5 2.5 0 014 1.8l2.7 2.7a2.5 2.5 0 112.3 4L19.5 16a2.5 2.5 0 11-2 4 2.5 2.5 0 01-4-1.8L10.8 15.5a2.5 2.5 0 11-2.3-4L5 8a2.5 2.5 0 112-3.5z" />],
  [/نسائ|توليد/, <><circle cx="12" cy="9" r="5" /><path d="M12 14v7M9 18h6" /></>],
  [/قلب/, <><path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" /><path d="M5.5 12h3l1.5-2 2 4 1.5-2h5" /></>],
  [/أسنان|اسنان/, <path d="M7 3.5c-2 0-3.5 1.6-3.5 4 0 3 1.5 4 2 7s1 6 2.5 6 1.5-4.5 4-4.5 2.5 4.5 4 4.5 2-3 2.5-6 2-4 2-7c0-2.4-1.5-4-3.5-4-2 0-3 1-5 1s-3-1-5-1z" />],
  [/عين|عيون/, <><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z" /><circle cx="12" cy="12" r="2.8" /></>],
  [/أذن|اذن|أنف|حنجرة/, <path d="M7 9a5 5 0 0110 0c0 3-3 3.5-3 6.5a3 3 0 01-6 .5M10 9.5a2 2 0 014 0" />],
]
const STETH = <><path d="M6 3v6a4 4 0 008 0V3" /><path d="M10 13v3a5 5 0 0010 0v-2" /><circle cx="20" cy="12" r="2" /></>
export const specIcon = (spec, w = 24) => sv((SPEC.find(([re]) => re.test(spec || '')) || [null, STETH])[1], w, 1.9)

// شعارٌ يتبع الثيم: أسود على الفاتح وأبيض على الداكن (CSS يختار بـ data-theme)
export const ThemedLogo = ({ alt = '' }) => (
  <>
    <img className="ob-logo-l" src="/brand/logo.png" alt={alt} />
    <img className="ob-logo-d" src="/brand/logo-white.png" alt={alt} />
  </>
)

export const reducedMotion = () => {
  try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches } catch { return false }
}
