import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { withTitle } from '../announce.js'
import { callAudio, loadSettings } from '../call-audio.js'
import { roomClip, CLIP_TEXT } from '../audio-clips.js'
// التخطيط مشتركٌ مع شاشة الدور (/order) — مصدرٌ واحد فلا تنحرف الشاشتان
import { pickGrid, lastRowOffset, cardFonts, planChips, tierOf, chipMinPx, TIERS, SPECIALTY_FIT_MIN } from '../display-layout.js'

// شبكة أمان فقط: البثّ المباشر (SSE) هو مصدر التحديث الفعلي، وهذه السحبة تُصلح
// أي فرق لو انقطع الاتصال دون أن يلاحظ المتصفح
const FALLBACK_REFRESH_MS = 60000
const BANNER_MS = 12000          // مدة بقاء شريط النداء على الشاشة
const FLASH_MS = 3000            // وميض البطاقة عند تغيّر رقمها
const QUIET_MS = 15000           // نافذة «التحديث الصامت»: تكفي سحبة اللوحة التي يُطلقها الحدث
const OFFLINE_ALERT_MS = 120000  // بعد دقيقتين انقطاع: لافتة صريحة لا مؤشّر صغير
const DAILY_RELOAD_HOUR = 3      // إعادة تحميل مسكّرة: تتخلّص من تراكم الذاكرة وبناءٍ قديم

// تباعد متزايد لإعادة الاتصال: EventSource يعيد المحاولة بثبات، ونحن نتحكّم بها
// بأنفسنا لأنّ رمز الجهاز قد يُرفض (401) فلا معنى لمحاولةٍ كل ثانية.
const RETRY_MS = [1000, 2000, 5000, 10000, 30000]

// ═══ شريط النداء: يحلّ مكان الترويسة لحظة النداء ═══
// لا فوق البطاقات ولا بينها: الشبكة لا تتغيّر أبداً — كلّ عيادةٍ في مكانها وبحجمها طوال
// النداء، فمن يراقب عيادته لا يضيعها. والشعار والساعة يغيبان ثواني النداء وحدها.
const BAND_OUT_MS = 620          // خروج الشريط قبل أن يُرفع وتعود الترويسة
const ROLL_MS = 900              // دوران الرقم: القديم يصعد والجديد يحلّ مكانه
const BRAND_LINE = 'جمعية الشفاء الخيرية · داووا مرضاكم بالصدقة'

// من يعاني حساسية الحركة (أو فحصٌ آليّ يطلبها): بلا خروجٍ متدرّج — الشريط يظهر ويختفي فوراً
const reducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// ═══ المنتظرون المعروضون ═══
// الحاضرون وحدهم (arrived): من حجز ولم يحضر ليس في الطابور بعد، وإظهاره يُربك
// من ينتظر فعلاً. والترتيب يأتي من الخادم (ATTENDANCE_ORDER: الإسعافي الحاضر
// أولاً ثمّ ترتيب الحضور) — فلا نُعيد ترتيبه هنا ولا نكشف سببه.
export const waitingOf = (b) => (b.queue || []).filter((q) => q.arrived)

// ═══ «بانتظار العودة» ═══
// خرجوا مؤقتاً (قطرة، صورة…) وسيُنادَون ليُكملوا: ليسوا في «التالي» ولا «يُخدَم الآن».
// حبّاتٌ زرقاء هادئة بأرقامهم فقط — بلا وميض. والحقل يغيب عن خادمٍ أقدم، فالغياب = لا أحد.
export const returningOf = (b) => b.returning || []

// ═══ العيادة التي انتهى دوامها تغيب عن الصالة ═══
// كانت تبقى باهتةً بـ«انتهى الدوام» إلى آخر اليوم؛ وقرار صاحب النظام (2026-11-29): «العيادة يلي
// بتخلص ما تضل طالعة ع الشاشة». العلم closed محسوبٌ في الخادم، والتصفية هنا عند استلام اللوحة
// (اللقطة والسحبة) فكلّ ما بعدها — التوزيع والمقاسات والوميض — يرى العيادات العاملة وحدها.
export const withoutClosed = (d) => (d && d.board ? { ...d, board: d.board.filter((b) => !b.closed) } : d)

// ═══ بطاقةٌ باهتة بجملة: «الدكتور لم يصل بعد» ═══
// العلم محسوب في الخادم (awaiting_doctor) — لا منطق جديد يصل التلفاز القديم.
// «لم يصل» = لا نداء في الجلسة بعد؛ أوّل نداءٍ يُعيد البطاقة طبيعيةً. والغياب (خادمٌ أقدم) = وصل.
// (closed باقٍ في الشرط احتياطاً: التصفية أعلاه تُسقطه قبل أن يصل هنا.)
export const dimmedOf = (b) => !!(b.closed || b.awaiting_doctor)

// ═══ القياس بعد الرسم والتصغير المتدرّج ═══
// العنوان (الاختصاص) واسم المريض في بطاقة النداء نصٌّ حرّ: «نطق وتربية خاصة» في بطاقةٍ من
// ثمانٍ لا يتّسع بمقاسه المحسوب. كشاشة الدور (/order): نرسم، نقيس قبل أن يُرى، فإن فاض
// العنصر (عرضاً، أو طولاً للاسم ذي السطرين) صغُر خطّه درجةً (٠٫٩) ونقيس ثانيةً — حتى يتّسع
// أو يبلغ حدّه الأدنى (data-fit-min)، وتحته يُقصّ بنقاطٍ (CSS) فلا يدفع شيئاً.
// الخطّ بـ calc(… * var(--fit)) — يعمل في Chrome 66.
const FIT_RATIO = 0.9
const fitStyle = (steps, key) => (steps[key] ? { '--fit': String(Math.pow(FIT_RATIO, steps[key])) } : undefined)

// يُعاد القياس حين يظهر صفّ حبّاتٍ أو يختفي (يتغيّر توزيع البطاقة)
const rowsKey = (d) => {
  const open = ((d && d.board) || []).filter((b) => !dimmedOf(b))
  return `${open.some((b) => waitingOf(b).length > 0)}|${open.some((b) => returningOf(b).length > 0)}`
}

// أيقونة «عودة» (↩) مرسومةً لا محرفاً: خطوط تلفاز أندرويد القديم قد ترسم ↩ رمزاً ملوّناً
// أو مربّعاً فارغاً. SVG مضمَّن يعمل في Chrome 66 ويأخذ لونه من النصّ.
const ReturnIcon = () => (
  <svg className="pd-return-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" fill="none" stroke="currentColor"
      strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

// ═══ الرقم الدوّار ═══
// القديم يصعد ويخرج والجديد يصعد من تحته، ثمّ لا يبقى في الصفحة إلّا الجديد (فنصّ العنصر
// سليمٌ لمن يقرؤه). أوّل رسمٍ بلا دوران. والقديم مطلق الموضع فلا يغيّر عرض الرقم ولا ارتفاعه
// — مقاس الرقم داخلٌ في ميزانية cardFonts. useLayoutEffect لا useEffect: الصنف يُضاف قبل
// أوّل رسمٍ للرقم الجديد، فلا يُرى لحظةً في مكانه ثمّ يقفز إلى بداية الحركة.
function RollNumber({ value }) {
  const last = useRef(value)
  const [prev, setPrev] = useState(null)
  useLayoutEffect(() => {
    if (last.current === value) return undefined
    const old = last.current
    last.current = value
    if (reducedMotion()) return undefined
    setPrev({ v: old, k: Date.now() })
    const t = setTimeout(() => setPrev(null), ROLL_MS)
    return () => clearTimeout(t)
  }, [value])
  return (
    <>
      {prev && <span key={`o${prev.k}`} className="pd-roll pd-roll-out" aria-hidden="true">{prev.v}</span>}
      <span key={`v${value}`} className={`pd-roll${prev ? ' pd-roll-in' : ''}`}>{value}</span>
    </>
  )
}

// ═══ الحبّات تنزلق إلى مقعدها الجديد ═══
// بعد كلّ رسم: الحبّة التي تغيّر مكانها (نوديَ مَن قبلها، أو خرج مؤقتاً فانتقل صفّه) تُعاد
// لحظةً إلى مكانها القديم ثمّ تنزلق إلى الجديد بـ transition الـ CSS — transform وحده، رخيصٌ
// على معالج التلفاز. والجديدة تدخل بحركتها هي (pd-chip-in). offsetLeft/Top لا
// getBoundingClientRect: لا يتأثّران بانزلاقٍ جارٍ فلا تتراكم الإزاحات.
function useChipGlide(ref) {
  const pos = useRef({})
  useLayoutEffect(() => {
    const box = ref.current
    const seen = {}
    const calm = reducedMotion()
    if (box) {
      const els = box.querySelectorAll('[data-k]')
      for (let i = 0; i < els.length; i++) {
        const el = els[i]
        const k = el.getAttribute('data-k')
        const x = el.offsetLeft
        const y = el.offsetTop
        seen[k] = [x, y]
        const was = pos.current[k]
        if (!was || calm || (was[0] === x && was[1] === y)) continue
        el.style.transition = 'none'
        el.style.transform = `translate(${was[0] - x}px, ${was[1] - y}px)`
        el.getBoundingClientRect() // يثبّت النقطة الأولى قبل الانزلاق
        el.style.transition = ''
        el.style.transform = ''
      }
    }
    pos.current = seen
  })
}

// ═══ حبّات «التالي» و«بانتظار العودة» ═══
// العدد محسوب من العرض (planChips) والمقاس من cardFonts — لا قياس بعد الرسم.
// RTL: أوّل حبّة (التالي مباشرةً) في أقصى اليمين، وهي نفسها التي تُنادى بعدُ.
// ★ أرقامٌ فقط: لا اسم، ولا تمييز للإسعافي بلونٍ أو شارة — تمييزه على شاشةٍ عامة
// يكشف واقعةً طبية عن شخصٍ بعينه. التمييز الوحيد للأولى: «هي التالية».
function UpcomingChips({ next, ret, fonts }) {
  const plan = planChips(next, ret, fonts)
  const tier = TIERS[fonts.tier]
  const showNext = plan.next.length > 0
  const showRet = plan.ret.length > 0 || plan.retMore > 0
  const boxRef = useRef(null)
  useChipGlide(boxRef)
  // لا منتظرين ولا عائدين: لا صفّ إطلاقاً (ولا مكان محجوز داخل البطاقة)
  if (!showNext && !showRet) return null
  const nextChips = showNext && (
    <>
      {plan.next.map((n, i) => (
        <span key={n} data-k={n} className={`pd-chip${i === 0 ? ' pd-chip-first' : ''}`}>{n}</span>
      ))}
      {/* dir=ltr: في سياق RTL تُرسم «+2» مقلوبةً «2+» */}
      {plan.nextMore > 0 && <span className="pd-chip pd-chip-more" dir="ltr">+{plan.nextMore}</span>}
    </>
  )
  const retChips = showRet && (
    <>
      {plan.ret.map((n) => <span key={n} data-k={n} className="pd-chip pd-chip-return">{n}</span>)}
      {plan.retMore > 0 && <span className="pd-chip pd-chip-return pd-chip-more" dir="ltr">+{plan.retMore}</span>}
    </>
  )
  if (tier.merged) {
    // المكبوس: صفٌّ واحد بلا أيّ عنوان — اللون يفرّق العائدين عن التالين
    return (
      <div className="pd-chips" ref={boxRef}>
        <div className="pd-chip-row">
          {nextChips}
          {showNext && showRet && <span className="pd-chip-sep" />}
          {retChips}
        </div>
      </div>
    )
  }
  return (
    <div className="pd-chips" ref={boxRef}>
      {showNext && tier.nextTitle && <div className="pd-chip-title">التالي</div>}
      {showNext && <div className="pd-chip-row">{nextChips}</div>}
      {showRet && (
        <div className={`pd-chip-row${showNext ? ' pd-chip-row-gap' : ''}`}>
          <span className={`pd-return-mark${tier.returnTitle ? '' : ' pd-return-mark-icon'}`}>
            <ReturnIcon />
            {tier.returnTitle && <span className="pd-return-word">بانتظار العودة</span>}
          </span>
          {retChips}
        </div>
      )}
    </div>
  )
}

const two = (n) => String(n).padStart(2, '0')
const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت']

export default function PublicDisplay() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const [live, setLive] = useState(false)
  const [offlineSince, setOfflineSince] = useState(null)
  const [audioReady, setAudioReady] = useState(false)
  const [banner, setBanner] = useState(null)
  // ما يُعرض فعلاً من النداء: { card, out } — يتبع banner لكن بإيقاعٍ مرئيّ (دخول، تبديل، خروج)
  const [band, setBand] = useState(null)
  // خطّ الثواني تحت الساعة يمتلئ كلّ دقيقة بحركة CSS: يُضبط على الثانية الحاليّة مرّةً
  // عند التحميل ثمّ يدور وحده — تغييره كلّ ثانية يُعيد تشغيل الحركة
  const [secDelay] = useState(() => `-${new Date().getSeconds()}s`)
  const [settings, setSettings] = useState(() => loadSettings())
  const [showSettings, setShowSettings] = useState(false)
  const [now, setNow] = useState(() => new Date())
  // نسبة النافذة: أعرض من 2:1 تعني ارتفاعاً لا يكفي صفّين من البطاقات
  const [wide, setWide] = useState(
    () => typeof window !== 'undefined' && window.innerWidth / window.innerHeight > 2)
  // ═══ الارتفاع المرئي الفعلي بالبكسل ═══
  // 100vh في متصفحات التلفاز (وبعض الأجهزة اللوحية) = الشاشة كاملةً **بما تحت شريط
  // المتصفح**، فتطول اللوحة عن المرئي ويُقصّ صفّ «التالي/بعده» أسفلها — حدث على شاشة
  // الصالة. innerHeight هو المرئي فعلاً في كل متصفح، فنثبّت الارتفاع عليه ونحدّثه مع
  // كل تغيّر (مقاس، ملء شاشة، ظهور الشريط). وCSS يبقى احتياطاً (100dvh ثم 100vh).
  const [viewH, setViewH] = useState(() => (typeof window !== 'undefined' ? window.innerHeight : 0))
  // العرض يحدّد الحدّ الأدنى لرقم الحبّة (chipMinPx) — انظر display-layout.js
  const [viewW, setViewW] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 0))
  // البطاقات التي تغيّر رقمها حديثاً — تُومض ليلفت التغيّر النظر حتى لو الصوت مقفول
  const [flashing, setFlashing] = useState({})

  // مقاس الشبكة الفعلي بالبكسل — منه تُحسب الأعمدة ومقاسات الخطّ.
  // يُقاس بعد الرسم لا يُخمَّن: الترويسة واللافتات تتغيّر فيتغيّر المتاح.
  const gridRef = useRef(null)
  const rootRef = useRef(null)
  const [gridBox, setGridBox] = useState({ w: 0, h: 0 })
  // درجات التصغير بعد القياس: { key: مفتاح التخطيط, steps: { data-fit → درجة } } — انظر fitStyle
  const [fit, setFit] = useState({ key: '', steps: {} })
  // الخطوط: عرض النصّ يتغيّر حين يكتمل تحميل Cairo — فنقيس من جديد
  const [fontTick, setFontTick] = useState(0)

  const bannerTimer = useRef(null)
  const flashTimers = useRef({})
  const lastSeq = useRef(0)       // يُسقط الحدث المكرّر فلا تُنطق نداءةٌ مرّتين
  const prevNumbers = useRef({})  // doctor_name → رقم «يُخدَم الآن» السابق
  // doctor_name → حتى متى (ms) يتغيّر «يُخدَم الآن» بصمت: «بدء كشف» بلا نداء وأبواب الكشف الصامتة.
  // الرقم يتحدّث في خانته فوراً، بلا وميض ولا صوت — الوميض للنداء وحده.
  const quietUntil = useRef({})
  const retryStep = useRef(0)

  // رمز الجهاز من عنوان الصفحة: ?key=... — الشاشة تُفتح بهذا الرابط عند إقلاع الجهاز
  const deviceKey = new URLSearchParams(window.location.search).get('key') || ''

  const load = useCallback(
    () => api.clinic.publicBoard().then((d) => { setData(withoutClosed(d)); setErr(null) }).catch((e) => setErr(e.message)),
    [])

  // ── الساعة ──
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  // ── نسبة النافذة: تُعيد توزيع البطاقات عند تغيّر المقاس أو دوران الشاشة ──
  useEffect(() => {
    const onResize = () => {
      const h = window.innerHeight || document.documentElement.clientHeight || 0
      const w = window.innerWidth || document.documentElement.clientWidth || 0
      setWide(h > 0 && w / h > 2)
      if (h > 0) setViewH(h)
      if (w > 0) setViewW(w)
    }
    window.addEventListener('resize', onResize)
    // شريط المتصفح يظهر ويختفي دون resize في بعض المتصفحات؛ وملء الشاشة كذلك.
    // visualViewport غائبةٌ في متصفّحات أندرويد القديمة — نفحص قبل الاستعمال،
    // و`resize` أعلاه يكفيها وحدَه. وorientationchange لأن القديم منها لا يُطلق
    // resize عند الدوران.
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (vv && vv.addEventListener) vv.addEventListener('resize', onResize)
    document.addEventListener('fullscreenchange', onResize)
    window.addEventListener('orientationchange', onResize)
    onResize()
    return () => {
      window.removeEventListener('resize', onResize)
      if (vv && vv.removeEventListener) vv.removeEventListener('resize', onResize)
      document.removeEventListener('fullscreenchange', onResize)
      window.removeEventListener('orientationchange', onResize)
    }
  }, [])

  // ── إعادة تحميل مسكّرة مرّة باليوم ──
  // الشاشة تعمل أسابيع بلا إعادة تشغيل: الذاكرة تتراكم، والبناء الجديد لا يصلها.
  // الثالثة فجراً: لا مرضى ولا نداءات تُقطع.
  useEffect(() => {
    const t = setInterval(() => {
      const d = new Date()
      if (d.getHours() === DAILY_RELOAD_HOUR && d.getMinutes() === 0) window.location.reload()
    }, 60000)
    return () => clearInterval(t)
  }, [])

  // ── سحب اللوحة كشبكة أمان دورية (اللقطة الأولى تأتي من البثّ) ──
  useEffect(() => {
    const timer = setInterval(load, FALLBACK_REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  // ── تحميل المقاطع مسبقاً: عند معرفة غرف اليوم، لا وقت النداء ──
  useEffect(() => {
    if (!data?.board) return
    const rooms = data.board.map((b) => b.room).filter(Boolean).map(roomClip)
    callAudio.preload(rooms)
  }, [data?.board])

  // ── حالة الصوت: الزرّ يظهر ما دام السياق معلّقاً ──
  useEffect(() => {
    callAudio.onStateChange = () => {
      setAudioReady(callAudio.unlocked)
      setSettings({ ...callAudio.settings })
    }
    setAudioReady(callAudio.unlocked)
    return () => { callAudio.onStateChange = null }
  }, [])

  // ── قياس الشبكة: المصدر الوحيد لمقاسات الخطّ على التلفاز ──
  // Chrome 66 بلا container queries، فلا سبيل لربط الخطّ بالبطاقة من CSS.
  // نقيس بالـ JS بعد الرسم ونمرّر المقاسات متغيّراتِ CSS.
  useLayoutEffect(() => {
    const measure = () => {
      const el = gridRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const w = Math.round(r.width)
      const h = Math.round(r.height)
      setGridBox((p) => (p.w === w && p.h === h ? p : { w, h }))
    }
    measure()
    // ResizeObserver غائبة في بعض متصفّحات التلفاز — القياس عند تغيّر viewH
    // والبيانات يكفي، وهذه تحسينٌ لمن يملكها.
    let ro
    if (typeof ResizeObserver === 'function' && gridRef.current) {
      ro = new ResizeObserver(measure)
      ro.observe(gridRef.current)
    }
    return () => { if (ro) ro.disconnect() }
  }, [viewH, data?.board?.length, !!data?.urgent_delays, audioReady, showSettings, err, rowsKey(data)])

  // ── الخطوط: document.fonts موجودة في Chrome 66، ونفحصها مع ذلك ──
  useEffect(() => {
    const f = typeof document !== 'undefined' ? document.fonts : null
    if (!f) return undefined
    const bump = () => setFontTick((x) => x + 1)
    if (f.ready && f.ready.then) f.ready.then(bump)
    if (f.addEventListener) f.addEventListener('loadingdone', bump)
    return () => { if (f.removeEventListener) f.removeEventListener('loadingdone', bump) }
  }, [])

  // ── وميض البطاقة عند تغيّر رقمها ──
  const flashDoctor = useCallback((key) => {
    setFlashing((f) => ({ ...f, [key]: true }))
    clearTimeout(flashTimers.current[key])
    flashTimers.current[key] = setTimeout(
      () => setFlashing((f) => { const n = { ...f }; delete n[key]; return n }), FLASH_MS)
  }, [])

  // يكشف تغيّر «يُخدَم الآن» في اللقطة أو بعد سحبة اللوحة — فتومض البطاقة حتى لو
  // لم يصل حدث call (سحبة دورية، أو نداء من نسخةٍ أخرى).
  useEffect(() => {
    if (!data?.board) return
    for (const b of data.board) {
      const num = b.current?.queue_number ?? null
      const key = b.doctor_name
      const quiet = (quietUntil.current[key] || 0) > Date.now()
      if (prevNumbers.current[key] !== undefined && prevNumbers.current[key] !== num && num != null && !quiet) {
        flashDoctor(key)
      }
      prevNumbers.current[key] = num
    }
  }, [data?.board, flashDoctor])

  // ═══════ البثّ المباشر ═══════
  // اللقطة تعرض ولا تصوّت؛ والنداء وحده يصوّت. فإعادة الاتصال — وتتكرّر كثيراً —
  // لا تُعيد النداء على أرقامٍ خُدمت وانتهت.
  useEffect(() => {
    if (!deviceKey) { setErr('رمز جهاز العرض ناقص من الرابط (?key=...)'); return }

    let es, retryTimer, closed = false

    // EventSource غائبةٌ في بعض متصفّحات أندرويد القديمة. بلا هذا الفحص يرمي
    // `new EventSource` فيسقط المكوّن كلّه وتبيضّ الشاشة. البديل: السحبةُ
    // الدورية (FALLBACK_REFRESH_MS) تُبقي اللوحة محدَّثة بلا نداءٍ صوتيّ.
    if (typeof window === 'undefined' || typeof window.EventSource === 'undefined') {
      setLive(false)
      setErr('متصفّح الجهاز لا يدعم البثّ المباشر — تُحدَّث اللوحة دوريّاً بلا صوت')
      const poll = setInterval(load, 15000)
      load()
      return () => clearInterval(poll)
    }

    const connect = () => {
      if (closed) return
      // اتصالٌ جديد = لقطةٌ جديدة، وعدّاد الخادم قد يكون صُفِّر بإعادة الحاوية.
      // فنُصفّر مرجعنا هنا لا في اللقطة وحدها: لو تعذّرت اللقطة (القاعدة تتأخّر
      // لحظة الإقلاع) لبقينا على عدّادٍ قديم فأسقطنا كل نداءات اليوم كأنها مكرّرة.
      lastSeq.current = 0
      es = new EventSource(api.clinic.displayStreamUrl(deviceKey))

      es.onopen = () => {
        setLive(true); setOfflineSince(null); setErr(null)
        retryStep.current = 0
      }

      es.onerror = () => {
        setLive(false)
        setOfflineSince((s) => s || Date.now())
        es.close()
        // تباعد متزايد: الشاشة قد تنتظر عودة الخادم دقائق، فلا تُغرقه بمحاولاتٍ كل ثانية
        const wait = RETRY_MS[Math.min(retryStep.current++, RETRY_MS.length - 1)]
        retryTimer = setTimeout(connect, wait)
      }

      // اللقطة: الحالة الكاملة الآن — تُعرض بلا أي صوت
      es.addEventListener('snapshot', (ev) => {
        try {
          const snap = JSON.parse(ev.data)
          setData(withoutClosed(snap))
          setErr(null)
          // نعتمد عدّاد الخادم مرجعاً: أي حدث رقمه ≤ هذا خُدم قبل وصولنا فلا يُنطق
          if (Number.isInteger(snap.seq)) lastSeq.current = snap.seq
        } catch { /* إطار تالف — السحبة الدورية تُصلح الصورة */ }
      })

      es.addEventListener('snapshot-failed', (ev) => {
        setErr('تعذّر تحميل اللوحة — إعادة المحاولة')
        // الخادم يرسل seq مع الفشل أيضاً، فنلتقطه ولا نبقى على عدّادٍ قديم
        try {
          const f = JSON.parse(ev.data)
          if (Number.isInteger(f.seq)) lastSeq.current = f.seq
        } catch { /* لا seq — والتصفير أعلاه كافٍ */ }
      })

      // النداء: هو وحده الذي يصوّت
      es.addEventListener('call', (ev) => {
        let card
        try { card = JSON.parse(ev.data) } catch { return }

        // إسقاط المكرّر: نفس الحدث قد يصل مرّتين (شاشتان، أو إعادة اتصال لحظة البثّ)
        if (Number.isInteger(card.seq)) {
          if (card.seq <= lastSeq.current) return
          lastSeq.current = card.seq
        }

        setBanner(card)
        clearTimeout(bannerTimer.current)
        bannerTimer.current = setTimeout(() => setBanner(null), BANNER_MS)
        flashDoctor(card.doctor_name)

        callAudio.enqueue(card)
        load() // النداء غيّر «يُخدَم الآن» و«التالي» — أعِد سحب اللوحة
      })

      // تحديثٌ بلا صوت. ومن أبواب الكشف (بدء كشف بعد النداء أو بلاه، استئناف، إنهاء، تراجع) يحمل appointment_id:
      // بطاقة النداء الكبيرة لهذا المريض تُسحب ونداؤه المنتظر في الطابور يسقط — دخل فعلاً.
      // وquiet: تغيّر «يُخدَم الآن» الناتج عنه لا يومض.
      es.addEventListener('refresh', (ev) => {
        let p = null
        try { p = JSON.parse(ev.data) } catch (e) { p = null }
        if (p && p.quiet && p.doctor_name) quietUntil.current[p.doctor_name] = Date.now() + QUIET_MS
        if (p && p.appointment_id != null) {
          const id = String(p.appointment_id)
          setBanner((b) => (b && String(b.id) === id ? null : b))
          callAudio.queue = callAudio.queue.filter((c) => String(c.id) !== id)
        }
        load()
      })
    }

    connect()
    return () => {
      closed = true
      es?.close()
      clearTimeout(retryTimer)
      clearTimeout(bannerTimer.current)
    }
  }, [load, deviceKey, flashDoctor])

  // ═══ إيقاع شريط النداء ═══
  // banner يبقى كما هو (يُضبط بالنداء ويُرفع بالمؤقّت أو بـ refresh)، والشريط يتبعه:
  //  • نداء: يظهر الشريط مكان الترويسة — ونداءٌ والشريط ظاهر يُبدّل محتواه في مكانه
  //  • رُفع النداء: ينطوي الشريط (BAND_OUT_MS) ثمّ يُرفع وتعود الترويسة
  // وحركة مخفّفة مطلوبة: يختفي فوراً.
  const bandRef = useRef(band)
  bandRef.current = band
  const bandTimer = useRef(null)
  useEffect(() => {
    clearTimeout(bandTimer.current)
    const cur = bandRef.current
    if (banner) { setBand({ card: banner, out: false }); return }
    if (!cur) return
    if (reducedMotion()) { setBand(null); return }
    setBand({ card: cur.card, out: true })
    bandTimer.current = setTimeout(() => setBand(null), BAND_OUT_MS)
  }, [banner])
  useEffect(() => () => clearTimeout(bandTimer.current), [])

  // ── قفل السكون: الشاشة تُطفأ من نفسها بعد دقائق بلا لمس ──
  useEffect(() => {
    let lock
    const acquire = async () => {
      try { lock = await navigator.wakeLock?.request?.('screen') }
      catch { /* غير مدعوم أو مرفوض — يبقى ضبط الجهاز نفسه هو الضمان */ }
    }
    acquire()
    // المتصفح يُسقط القفل عند إخفاء الصفحة، فنعيد طلبه عند عودتها
    const onVis = () => { if (document.visibilityState === 'visible') acquire() }
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); lock?.release?.().catch(() => {}) }
  }, [])

  const enableAudio = async () => {
    await callAudio.unlock()
    setAudioReady(callAudio.unlocked)
    const rooms = (data?.board || []).map((b) => b.room).filter(Boolean).map(roomClip)
    callAudio.preload(rooms)
  }

  const patchSettings = (patch) => { callAudio.setSettings(patch); setSettings({ ...callAudio.settings }) }

  const goFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else document.documentElement.requestFullscreen?.().catch(() => {})
  }

  // ═══ الشبكة والمقاسات: تُحسب من مقاس الشبكة المقيس لا من النافذة ═══
  const docCount = data?.board?.length || 0
  const grid = pickGrid(docCount, gridBox.w, gridBox.h)
  const offset = lastRowOffset(docCount, grid.cols)
  // الفجوات تُطرح قبل القسمة وإلا حُسبت البطاقة أكبر مما هي فطفح النصّ
  const GAP = 10
  const cardW = grid.cols ? (gridBox.w - GAP * (grid.cols - 1)) / grid.cols : 0
  const cardH = grid.rows ? (gridBox.h - GAP * (grid.rows - 1)) / grid.rows : 0
  // ═══ المستوى بعدد العيادات (١–٢ · ٣–٤ · ٥+) ═══
  // صفّا «التالي» و«بانتظار العودة» يُحجز ارتفاعهما في كل البطاقات معاً متى وُجدا في
  // إحداها: المقاسات واحدة للشبكة كلّها، فلا تختلف بطاقةٌ عن جارتها في حجم رقمها.
  // الباهتة (انتهى/لم يصل) بلا حبّات — فلا تحجز لها صفّاً
  const openBoard = (data?.board || []).filter((b) => !dimmedOf(b))
  const tier = tierOf(docCount)
  // أطول رقمٍ قد يُعرض في حبّة: ثلاث خانات تحتاج حبّةً أعرض فيتّسع عددٌ أقل
  const digits = openBoard.reduce((m, b) => Math.max(m, ...waitingOf(b).concat(returningOf(b))
    .map((q) => String(q.queue_number).length)), 2)
  const fonts = cardFonts(cardW, cardH, {
    tier,
    chipMin: chipMinPx(viewW),
    nextRow: openBoard.some((b) => waitingOf(b).length > 0),
    returnRow: openBoard.some((b) => returningOf(b).length > 0),
    digits,
  })
  // متغيّرات CSS: قيمٌ بالبكسل محسوبة هنا، فتعمل على Chrome 66 بلا container queries
  const fontVars = fonts ? {
    '--pd-number': `${fonts.number}px`,
    '--pd-room': `${fonts.room}px`,
    '--pd-doctor': `${fonts.doctor}px`,
    '--pd-label': `${fonts.label}px`,
    '--pd-specialty': `${fonts.specialty}px`,
    '--pd-chip': `${fonts.chip}px`,
    '--pd-chip-title': `${fonts.chipTitle}px`,
    '--pd-pad-x': `${fonts.padX}px`,
    '--pd-pad-y': `${fonts.padY}px`,
  } : {}

  // ═══ التصغير بالقياس: الدرجات صالحةٌ لمفتاح تخطيطٍ واحد ═══
  // تغيّر المقاس أو البيانات أو النداء أو الخطّ ⇒ مفتاحٌ جديد ⇒ تبدأ الدرجات من الصفر.
  // والمفتاح محفوظٌ مع الدرجات (لا تصفيرٌ في أثرٍ منفصل) فلا يقيس أثرٌ درجاتٍ بائتة.
  const fitKey = `${gridBox.w}x${gridBox.h}|${viewW}|${fonts ? `${fonts.specialty}/${fonts.doctor}` : 0}|${
    (data?.board || []).map((b) => `${b.specialty}/${b.doctor_name}`).join(',')}|${
    band ? `${band.card.seq}/${band.card.patient_name}` : ''}|${fontTick}`
  const fitSteps = fit.key === fitKey ? fit.steps : {}
  useLayoutEffect(() => {
    if (fit.key !== fitKey) { setFit({ key: fitKey, steps: {} }); return }
    const root = rootRef.current
    if (!root) return
    const grow = {}
    Array.prototype.forEach.call(root.querySelectorAll('[data-fit]'), (el) => {
      // الطول للمحدود بسطرين (data-fit-lines) وحده: سطرٌ واحدٌ بخطّ Cairo وارتفاع 1.15 يُبلغ
      // دائماً عن فيضٍ عموديّ ببضع بكسلات (رؤوس الحروف) فيصغر كلّ عنوانٍ إلى حدّه بلا سبب
      // وحتى فيه: فيضُ سطرٍ كامل (نصف ارتفاع سطرٍ فأكثر) لا بضع بكسلات رؤوس الحروف
      const tall = el.hasAttribute('data-fit-lines')
        && el.scrollHeight - el.clientHeight > parseFloat(getComputedStyle(el).lineHeight) / 2
      if (el.scrollWidth <= el.clientWidth + 1 && !tall) return
      const k = el.getAttribute('data-fit')
      const px = parseFloat(getComputedStyle(el).fontSize)
      if (px * FIT_RATIO >= Number(el.getAttribute('data-fit-min') || 0)) grow[k] = (fit.steps[k] || 0) + 1
    })
    if (Object.keys(grow).length) setFit({ key: fitKey, steps: { ...fit.steps, ...grow } })
  })

  const offlineLong = offlineSince && Date.now() - offlineSince > OFFLINE_ALERT_MS
  const clock = `${two(now.getHours())}:${two(now.getMinutes())}`
  const dateText = `${AR_DAYS[now.getDay()]} ${now.getDate()}/${now.getMonth() + 1}/${now.getFullYear()}`

  return (
    <div className="pd-root" dir="rtl" ref={rootRef} style={viewH ? { height: `${viewH}px` } : undefined}>
      {/* لافتة الصوت المقفول: كبيرة وقابلة للضغط — بدون ضغطةٍ صريحة يمنع المتصفح كل صوت */}
      {!audioReady && (
        <button type="button" className="pd-audio-gate" onClick={enableAudio}>
          🔇 الصوت متوقف — اضغط للتشغيل
        </button>
      )}

      {offlineLong && (
        <div className="pd-offline-alert" role="alert">
          ⚠️ انقطع الاتصال — الأرقام المعروضة قد لا تكون محدَّثة
        </div>
      )}

      {/* الترويسة وشريط النداء في خانةٍ واحدة: الشريط يغطّيها لحظة النداء، وارتفاعها
          ثابت فلا تتغيّر الشبكة تحتها */}
      <div className="pd-top">
        <header className={`pd-head${band && !band.out ? ' pd-head-away' : ''}`}>
          <div className="pd-brand">
            <img className="pd-logo-img" src="/brand/logo-white.png" alt="" />
            <span className="pd-titles">
              <span className="pd-title">مجمع عيادات الشفاء الطبي</span>
              <span className="pd-sub">{BRAND_LINE}</span>
            </span>
          </div>
          <div className="pd-clock">
            <div className="pd-time" dir="ltr"><RollNumber value={clock} /></div>
            {/* خطّ الثواني: يمتلئ كلّ دقيقة — علامة حياةٍ هادئة للشاشة */}
            <div className="pd-sec"><i style={{ animationDelay: secDelay }} /></div>
            <div className="pd-date">{dateText}</div>
          </div>
          <div className="pd-tools">
            <span className={`pd-dot ${live ? 'pd-dot-on' : 'pd-dot-off'}`} title={live ? 'متصل' : 'منقطع'} />
            <button type="button" className="pd-icon-btn" onClick={goFullscreen} title="ملء الشاشة">⛶</button>
            <button type="button" className="pd-icon-btn" onClick={() => setShowSettings((v) => !v)} title="إعدادات الصوت">⚙</button>
          </div>
        </header>
        {/* ═══ شريط النداء: مكان الترويسة لا فوق البطاقات ═══
            من ينتظر عيادةً أخرى يبقى يرى رقمه، والشبكة لا تتحرّك ولا تصغر. */}
        {band && (
          <div className={`pd-banner${band.out ? ' pd-banner-out' : ''}`} role="alert" aria-live="assertive">
            {/* المفتاح بالنداء: نداءٌ جديدٌ والشريط ظاهر يُعيد حركة المحتوى وحده */}
            <div className="pd-banner-inner" key={band.card.seq != null ? band.card.seq : band.card.id}>
              <div className="pd-banner-label">نداء</div>
              <div className="pd-banner-number" dir="ltr">{band.card.queue_number}</div>
              <div className="pd-banner-sep" />
              <div className="pd-banner-main">
                {/* اسم المريض كتابةً لحظة النداء ولا يُنطق (الصوت كما هو) — قرار صاحبة النظام.
                    يغيب عن خادمٍ أقدم فلا فراغ. يظهر كلمةً كلمة، والطويل يصغر ثمّ يُقصّ بنقاط. */}
                {band.card.patient_name && (
                  <div className="pd-banner-name" data-fit="banner" data-fit-min="20"
                    style={fitStyle(fitSteps, 'banner')}>
                    {String(band.card.patient_name).split(' ').map((w, k) => (
                      <span key={k}>{k > 0 && ' '}<span className="pd-banner-wm">
                        <span className="pd-banner-word" style={{ '--w': k }}>{w}</span></span></span>
                    ))}
                  </div>
                )}
                <div className="pd-banner-dest">
                  {band.card.room
                    ? <><span className="pd-banner-go">يرجى التوجه إلى</span> <b>العيادة {band.card.room}</b></>
                    : <><span className="pd-banner-go">يرجى التوجه إلى</span> {withTitle(band.card.doctor_name)}</>}
                  {band.card.specialty && <span className="pd-banner-spec">{band.card.specialty}</span>}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* لافتة التأخير: عامة بلا ربطٍ بأي بطاقة — ذكر العيادة يكشف واقعةً طبية عن مريض بعينه */}
      {data?.urgent_delays > 0 && (
        <div className="pd-urgent-banner">يوجد حالات إسعافية، نعتذر عن التأخير</div>
      )}

      {showSettings && (
        <div className="pd-settings">
          {/* الصفّ الداخليّ يحمل الفراغات بالهوامش — لا gap في flex على Chrome 66 */}
          <div className="pd-settings-row">
          <label>
            مستوى الصوت
            <input type="range" min="0" max="1" step="0.05" value={settings.volume}
              onChange={(e) => patchSettings({ volume: Number(e.target.value) })} />
            <span>{Math.round(settings.volume * 100)}%</span>
          </label>
          <label>
            عدد الإعادات
            <input type="number" min="1" max="4" value={settings.repeats}
              onChange={(e) => patchSettings({ repeats: Number(e.target.value) })} />
          </label>
          {callAudio.missingClips().length > 0 && (
            // الاسم ومعه النصّ المطلوب تسجيله — «room-3 («الغرفة الثالثة»)» — فيعرف من يسجّل ماذا يقول
            <p className="pd-missing">مقاطع ناقصة: {callAudio.missingClips()
              .map((c) => (CLIP_TEXT[c] ? `${c} («${CLIP_TEXT[c]}»)` : c)).join('، ')}</p>
          )}
          </div>
        </div>
      )}

      {err && <p className="pd-err">{err}</p>}

      {!deviceKey ? (
        // بلا رمز لا اتصال: نصرّح بالسبب بدل «جارٍ التحميل…» تبقى للأبد
        <p className="pd-msg">الرابط ناقص رمز الجهاز — راجع SERVER_DEPLOYMENT.md</p>
      ) : !data ? (
        <p className="pd-msg">جارٍ التحميل…</p>
      ) : data.board.length === 0 ? (
        <p className="pd-msg">لا عيادات مفتوحة حالياً</p>
      ) : (
        <div
          className="pd-grid"
          ref={gridRef}
          style={{ '--cols': grid.cols, '--rows': grid.rows, '--pd-gap': `${GAP}px`, ...fontVars }}
        >
          {data.board.map((b, i) => (
            <div
              key={b.doctor_name}
              data-tier={fonts ? fonts.tier : tier}
              className={`pd-card ${flashing[b.doctor_name] ? 'pd-flash' : ''} ${
                band && !band.out && band.card.doctor_name === b.doctor_name ? 'pd-card-active' : ''} ${
                dimmedOf(b) ? 'pd-card-closed' : ''} ${!b.closed && b.awaiting_doctor ? 'pd-card-awaiting' : ''}`}
              /* أولى بطاقات الصفّ الأخير تُزاح لتوسيطه — الصفوف الكاملة بلا إزاحة */
              /* --i: ترتيب دخول البطاقات عند فتح الشاشة (موجةٌ من اليمين) — بحدٍّ فلا يطول انتظار الأخيرة */
              style={{ '--i': Math.min(i, 9),
                ...(offset && i === docCount - (docCount - (grid.rows - 1) * grid.cols)
                  ? { gridColumnStart: offset + 1 } : null) }}
            >
              <div className="pd-card-head">
                {/* الاختصاص عنوانٌ بارز، واسم الدكتور تحته أصغر — يظهر ولا يُنطق أبداً.
                    بلا اختصاصٍ مسجَّل: الاسم نفسه عنواناً. ولا اسم مريض في البطاقة إطلاقاً. */}
                <div className="pd-specialty" data-fit={`s${i}`} data-fit-min={SPECIALTY_FIT_MIN}
                  style={fitStyle(fitSteps, `s${i}`)}>{b.specialty || b.doctor_name}</div>
                {b.specialty && (
                  <div className="pd-doctor" data-fit={`d${i}`} data-fit-min="11"
                    style={fitStyle(fitSteps, `d${i}`)}>{b.doctor_name}</div>
                )}
              </div>

              {/* عند ضيق الارتفاع تُقلَّل الأسطر لا تُصغَّر الخطوط: يسقط «يُخدَم الآن»
                  أولاً، ثم تنتقل الغرفة بجانب الرقم مختصرةً إلى رقمها. فالغرفة —
                  ثانية الأهمية — تبقى مقروءةً بدل أن يقصّها الضيق فتختفي بلا أثر. */}
              {/* «انتهى الدوام» لا يصل هنا: العيادة المنتهية تغيب عن الصالة (withoutClosed) */}
              <div className={`pd-current-wrap${fonts?.roomCompact ? ' pd-current-row' : ''}`}>
                {b.awaiting_doctor ? (
                  // بطاقةٌ باهتة وجملة — وأوّل نداءٍ يُعيدها طبيعية
                  <div className="pd-closed pd-awaiting">الدكتور لم يصل بعد</div>
                ) : (
                  <>
                    {fonts?.showLabel !== false && <div className="pd-label">يُخدَم الآن</div>}
                    <div className={`pd-number ${b.current ? '' : 'pd-dim'}`}>
                      <RollNumber value={b.current ? b.current.queue_number : '—'} />
                    </div>
                  </>
                )}
                {/* «العيادة» على الشاشة، و«الغرفة» في الصوت كما سُجّل — نصٌّ فقط */}
                {b.room && (
                  <div className="pd-room" title={`العيادة ${b.room}`}>
                    {fonts?.roomCompact ? b.room : `العيادة ${b.room}`}
                  </div>
                )}
              </div>

              {/* ═══ المنتظرون بترتيب خدمتهم (حبّات) ═══
                  الترتيب يأتي من الخادم (الإسعافي أولاً ثمّ ترتيب الحضور)، والحاضرون
                  وحدهم: من حجز ولم يحضر ليس في الطابور بعد. */}
              {!dimmedOf(b) && fonts && (
                <UpcomingChips
                  next={waitingOf(b).map((q) => q.queue_number)}
                  ret={returningOf(b).map((q) => q.queue_number)}
                  fonts={fonts} />
              )}
            </div>
          ))}
        </div>
      )}

    </div>
  )
}
