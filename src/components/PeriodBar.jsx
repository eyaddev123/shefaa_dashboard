import { useSearchParams } from 'react-router-dom'
import { todayLocal, fmtDay, fmtMonth } from '../api.js'

// ═══ شريط الفترة الموحّد — كلّ فلترةٍ بالتاريخ في النظام (طلب المستخدم 2026-12-09) ═══
// يوم · شهر · سنة · فترة، بسهمين يشيران للخارج: الأيمن للسابق والأيسر للتالي (RTL).
// «أسبوع» انشال من كلّ مكان (قراره). شاشات اليوم الواحد (اللوحة اليومية، الجرد): modes بوضعٍ واحد ⇒ بلا أزرار.
// السهمان أيقونتان لا محرفا ‹ ›: المحرفان يتمرأيان في النصّ العربيّ فكانا يشيران للداخل.
// الفترة في الرابط: ?day= · ?month= · ?year= · ?from=&to= — والخادم يأخذها كلّها من–إلى.

export const PERIOD_MODES = [['day', 'يوم'], ['month', 'شهر'], ['year', 'سنة'], ['custom', 'فترة']]
export const DAY_ONLY = [['day', 'يوم']]
const PERIOD_KEYS = ['period', 'day', 'week', 'month', 'year', 'from', 'to']

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/, MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/, YEAR_RE = /^\d{4}$/
export const isDayStr = (v) => DAY_RE.test(v || '')

export const shiftDay = (day, n) => {
  const [y, m, d] = day.split('-').map(Number)
  const x = new Date(Date.UTC(y, m - 1, d + n))
  return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}-${String(x.getUTCDate()).padStart(2, '0')}`
}
export const shiftMonth = (m, n) => {
  const [y, mm] = m.split('-').map(Number)
  const d = new Date(Date.UTC(y, mm - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
export const monthSpan = (m) => {
  const [y, mo] = m.split('-').map(Number)
  return { from: `${m}-01`, to: `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}` }
}
export const yearSpan = (y) => ({ from: `${y}-01-01`, to: `${y}-12-31` })
const weekStart = (day) => shiftDay(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 1) % 7))

/** المدى من–إلى لأيّ وضع */
export function spanOf({ mode, day, month, year, from, to }) {
  if (mode === 'day') return { from: day, to: day }
  if (mode === 'month') return monthSpan(month)
  if (mode === 'year') return yearSpan(year)
  return { from, to: to || from }
}

/**
 * الفترة من الرابط. dflt: الوضع حين لا شيء في الرابط (بقيمة اليوم).
 * روابط قديمة: ?period=today|yesterday|week|month|last_month و?week= تُقرأ ولا تكسر شيئاً.
 */
export function readPeriod(params, { dflt = 'month', modes = PERIOD_MODES, today = todayLocal() } = {}) {
  const get = (k, re) => (re.test(params.get(k) || '') ? params.get(k) : null)
  let from = get('from', DAY_RE), to = get('to', DAY_RE) || from
  let day = get('day', DAY_RE), month = get('month', MONTH_RE), year = get('year', YEAR_RE)
  const legacy = params.get('period'), week = get('week', DAY_RE)
  if (!from && !day && !month && !year) {
    if (week) { from = weekStart(week); to = shiftDay(from, 6) }
    else if (legacy === 'today') day = today
    else if (legacy === 'yesterday') day = shiftDay(today, -1)
    else if (legacy === 'week') { from = weekStart(today); to = today }
    else if (legacy === 'month') month = today.slice(0, 7)
    else if (legacy === 'last_month') month = shiftMonth(today.slice(0, 7), -1)
  }
  if (from && to < from) to = from
  let mode = from ? 'custom' : year ? 'year' : month ? 'month' : day ? 'day' : dflt
  if (!modes.some(([k]) => k === mode)) mode = dflt
  const p = {
    mode,
    day: day || today,
    month: month || today.slice(0, 7),
    year: year || today.slice(0, 4),
    from: from || today,
    to: to || from || today,
    today,
  }
  return { ...p, range: spanOf(p) }
}

/** الفترة كما تُكتب في الرابط — لروابط تنقل الفترة لصفحةٍ أخرى */
export const patchOf = (p) => (p.mode === 'day' ? { day: p.day } : p.mode === 'month' ? { month: p.month }
  : p.mode === 'year' ? { year: p.year } : { from: p.from, to: p.to })
export const periodSearch = (p) => new URLSearchParams(patchOf(p)).toString()

/** نسخةٌ من الرابط بالفترة الجديدة وحدها: patch = { day } | { month } | { year } | { from, to } */
export function writePeriod(params, patch, reset = []) {
  const next = new URLSearchParams(params)
  for (const k of [...PERIOD_KEYS, ...reset]) next.delete(k)
  for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v)
  return next
}

/**
 * الفترة في الرابط. reset: مفاتيح أخرى تُمسح حين تتغيّر الفترة (كـ doctor في أرباح الإجراءات).
 * يرجع { mode, day, month, year, from, to, today, range, key, set }.
 */
export function usePeriodParams({ dflt = 'month', modes = PERIOD_MODES, reset = [] } = {}) {
  const [params, setParams] = useSearchParams()
  const p = readPeriod(params, { dflt, modes })
  const set = (patch) => setParams(writePeriod(params, patch, reset), { replace: true })
  return { ...p, modes, key: `${p.range.from}|${p.range.to}`, set }
}

// ═══ العرض ═══
const dayLabel = (d) => fmtDay(`${d}T12:00:00Z`, { weekday: true, year: false, utc: true })
const shortDay = (d) => fmtDay(`${d}T12:00:00Z`, { year: false, utc: true })
const CalIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
)
// السابق يمين ويشير يميناً، والتالي يسار ويشير يساراً — للخارج
export const Chevron = ({ dir }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={dir === 'right' ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'} /></svg>
)

// حقل تاريخٍ بنصٍّ عربيّ: الحقل الأصليّ شفّافٌ فوق النصّ، والضغط يفتح منتقي المتصفّح
export function DateField({ type, value, label, onChange, min, max }) {
  return (
    <label className="dr-date">
      <span>{label}</span>
      <CalIcon />
      <input type={type} value={value || ''} min={min} max={max} aria-label={label}
        onClick={(e) => { try { e.currentTarget.showPicker?.() } catch { /* متصفّحٌ قديم: الحقل نفسه يكفي */ } }}
        onChange={(e) => e.target.value && onChange(e.target.value)} />
    </label>
  )
}

const STEP = {
  day: { prev: 'اليوم السابق', next: 'اليوم التالي', group: 'اليوم' },
  month: { prev: 'الشهر السابق', next: 'الشهر التالي', group: 'الشهر' },
  year: { prev: 'السنة السابقة', next: 'السنة التالية', group: 'السنة' },
}

/**
 * p: ما يرجعه usePeriodParams/readPeriod (mode, day, month, year, from, to, today, range).
 * set: يأخذ { day } | { month } | { year } | { from, to }. max: آخر يومٍ يُسمح به (الجرد: اليوم).
 */
export function PeriodBar({ p, set = p.set, modes = p.modes || PERIOD_MODES, max }) {
  const { mode, today = todayLocal() } = p
  const pick = (m) => {
    if (m === mode) return
    set(m === 'day' ? { day: today } : m === 'month' ? { month: today.slice(0, 7) }
      : m === 'year' ? { year: today.slice(0, 4) } : { from: p.range.from, to: p.range.to })
  }
  const shift = (n) => set(mode === 'day' ? { day: shiftDay(p.day, n) }
    : mode === 'month' ? { month: shiftMonth(p.month, n) } : { year: String(+p.year + n) })
  const atMax = max && (mode === 'day' ? p.day >= max : mode === 'month' ? p.month >= max.slice(0, 7)
    : mode === 'year' ? p.year >= max.slice(0, 4) : false)
  const s = STEP[mode]
  return (
    <div className={`dr-period${modes.length < 2 ? ' is-single' : ''}`}>
      {modes.length > 1 && (
        <div className="dr-seg" role="group" aria-label="الفترة">
          {modes.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={mode === k} className={mode === k ? 'is-on' : ''}
              onClick={() => pick(k)}>{label}</button>
          ))}
        </div>
      )}
      {mode !== 'custom' ? (
        <div className="dr-nav" role="group" aria-label={s.group}>
          <button type="button" className="dr-step" onClick={() => shift(-1)} aria-label={s.prev} title={s.prev}>
            <Chevron dir="right" /></button>
          {mode === 'day'
            ? <DateField type="date" value={p.day} max={max} label={dayLabel(p.day)}
              onChange={(v) => set({ day: max && v > max ? max : v })} />
            : mode === 'month'
              ? <DateField type="month" value={p.month} max={max?.slice(0, 7)} label={fmtMonth(p.month)}
                onChange={(v) => set({ month: v })} />
              : <span className="dr-date dr-year"><span>{p.year}</span><CalIcon /></span>}
          <button type="button" className="dr-step" onClick={() => shift(1)} disabled={!!atMax} aria-label={s.next} title={s.next}>
            <Chevron dir="left" /></button>
        </div>
      ) : (
        <div className="dr-nav dr-range">
          <span className="dr-range-lbl">من</span>
          <DateField type="date" value={p.from} max={max} label={shortDay(p.from)}
            onChange={(v) => set({ from: v, to: v > p.to ? v : p.to })} />
          <span className="dr-range-lbl">إلى</span>
          <DateField type="date" value={p.to} min={p.from} max={max} label={shortDay(p.to)}
            onChange={(v) => set({ from: p.from, to: v })} />
        </div>
      )}
    </div>
  )
}

// شاشات اليوم الواحد (اللوحة اليومية، جرد الصندوق): السهمان والتاريخ بلا أزرار الأوضاع
export function DayBar({ day, onChange, max }) {
  const p = readPeriod(new URLSearchParams({ day }), { dflt: 'day', modes: DAY_ONLY })
  return <PeriodBar p={p} modes={DAY_ONLY} max={max} set={(x) => x.day && onChange(x.day)} />
}
