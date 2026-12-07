// ═══ مكوّنات راتب الدكتور: مرضى · أيام · ساعات (2026-11-12) ═══
// الخادم يُرسل payParts (أو parts في «راتبي») وأسعارها لكلّ نوعٍ غير «راتب شهري ثابت» القديم —
// فالعرض يقرأ المكوّنات لا النوع، ويغطّي «يومية + ساعة» و«حسب عدد المرضى» القديمين بلا فرع.
import { fmtClock } from './components/Punctuality.jsx'

export const PAY_PARTS = [
  { key: 'patients', label: 'المرضى', unit: 'عن كل مريض', rate: 'patientRate', salary: 'salaryPatients' },
  { key: 'days', label: 'الأيام', unit: 'عن كل يوم حضور', rate: 'dailyRate', salary: 'salaryDays' },
  { key: 'hours', label: 'الساعات', unit: 'عن كل ساعة', rate: 'hourlyRate', salary: 'salaryHours' },
]
const SHORT = { patients: 'مرضى', days: 'أيام', hours: 'ساعات' }

// «سعر المريض» على مَن (2026-11-12): كلّ مَن انتهى، أو المعاينات وحدها (لا مراجعة ولا «إجراء فقط»)
export const PATIENT_SCOPES = [['all', 'كل المرضى'], ['consultation', 'المعاينات فقط']]
const consult = (scope) => scope === 'consultation'
/** اسم المكوّن: «المرضى» أو «المعاينات» */
export const patientsLabel = (scope) => (consult(scope) ? 'المعاينات' : 'المرضى')

const fmt = (n) => Number(n || 0).toLocaleString('ar-SY-u-nu-latn', { maximumFractionDigits: 2 })
const countText = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : `${fmt(n)} ${n >= 3 && n <= 10 ? few : many}`)

/**
 * المكوّنات من سطر حسابٍ أو راتب: payParts/parts إن وُجدت، وإلّا تُشتقّ من النوع القديم وأسعاره.
 * null = «راتب شهري ثابت» أو بلا إعداد.
 */
export function partsOf(src) {
  if (!src) return null
  if (src.payParts || src.parts) return src.payParts || src.parts
  const kind = src.payKind || src.kind
  if (kind === 'per_patient') return Number(src.patientRate ?? src.payAmount ?? src.rate) > 0 ? ['patients'] : []
  if (kind === 'daily_hourly') return [...(src.dailyRate > 0 ? ['days'] : []), ...(src.hourlyRate > 0 ? ['hours'] : [])]
  return null
}

/** «مرضى + ساعات» — اسم الحساب من مكوّناته */
export const partsTitle = (parts, scope) => (parts?.length
  ? parts.map((p) => (p === 'patients' && consult(scope) ? 'معاينات' : SHORT[p])).join(' + ') : null)

/** كمّية المكوّن بالكلام: «٢٠ مريضاً» (أو «٢٠ معاينة») · «٤ أيام» · «١٢:٣٠ ساعة» */
export function partQty(key, { patients = 0, days = 0, minutes = 0, scope = 'all' }) {
  if (key === 'patients') return consult(scope) ? countText(patients, 'معاينة واحدة', 'معاينتان', 'معاينات', 'معاينة')
    : countText(patients, 'مريض واحد', 'مريضان', 'مرضى', 'مريضاً')
  if (key === 'days') return countText(days, 'يوم واحد', 'يومان', 'أيام', 'يوماً')
  return `${fmtClock(minutes)} ساعة`
}

/**
 * أسطر الحساب لعرضٍ واحد: [{ key, label, qty, rate, value }] بترتيب المرضى ثمّ الأيام ثمّ الساعات.
 * src: سطر الحساب (patientRate/dailyRate/hourlyRate و salaryPatients/Days/Hours و patientScope)، q: الكمّيات —
 * q.patients هو مَن يُضرب بالسعر (salaryPatientCount من الخادم، أو patients في «راتبي»).
 */
export function partLines(parts, src, q) {
  return PAY_PARTS.filter((p) => parts?.includes(p.key)).map((p) => ({
    key: p.key, label: p.key === 'patients' ? patientsLabel(src.patientScope) : p.label,
    qty: partQty(p.key, { ...q, scope: src.patientScope }),
    rate: p.key === 'patients' ? (src.patientRate ?? src.payAmount ?? src.rate) : src[p.rate],
    value: p.key === 'patients' ? (src.salaryPatients ?? src.salary ?? src.total) : src[p.salary],
  }))
}

/** سطرٌ واحد مختصر: «٢٠ مريضاً × ١٬٠٠٠ + ١٢:٣٠ ساعة × ٥٬٠٠٠» */
export const partsFormula = (parts, src, q) =>
  partLines(parts, src, q).map((l) => `${l.qty} × ${fmt(l.rate)}`).join(' + ')

/** وصف الإعداد بلا كمّيات: «١٬٠٠٠ ل.س للمريض + ٥٬٠٠٠ ل.س للساعة» */
export const ratesText = (parts, src) => PAY_PARTS.filter((p) => parts?.includes(p.key))
  .map((p) => `${fmt(src[p.rate])} ل.س ${{ patients: consult(src.patientScope) ? 'للمعاينة' : 'للمريض', days: 'لليوم', hours: 'للساعة' }[p.key]}`)
  .join(' + ')

/** مَن يُضرب بسعر المريض في سطر حساب: المعاينات وحدها أو كلّ من حضر (منذ الوصل كالجرد — 2026-11-18) */
export const salaryPatientsOf = (d) => d.salaryPatientCount ?? d.patients

/**
 * حساب الدكتور كاملاً لفترة أو يوم (طلب المستخدم 2026-11-14: «الإجراءات والساعات والأيام كلّها من ضمن الراتب»):
 * أسطر الراتب بمكوّناته، ثمّ حصّته من الإجراءات ومن الحديد — [{ key, label, qty, rate?, value }].
 * src: سطر حساب (procedures/procDoctor/ironCount/ironDoctor مع حقول الراتب)، q كما في partLines.
 * الإجراء والحديد يظهران حين وقعا فقط؛ المجموع = src.due من الخادم.
 */
export function accountLines(src, q) {
  const parts = partsOf(src)
  const out = parts ? partLines(parts, src, q) : []
  if (src.procedures > 0) out.push({ key: 'procedures', label: 'الإجراءات',
    qty: countText(src.procedures, 'إجراء واحد', 'إجراءان', 'إجراءات', 'إجراءً'), value: src.procDoctor })
  if (src.ironCount > 0) out.push({ key: 'iron', label: 'خدمات العيادة',
    qty: countText(src.ironCount, 'جلسة واحدة', 'جلستان', 'جلسات', 'جلسة'), value: src.ironDoctor })
  return out
}

// ═══ يوم «إجراءات فقط» (2026-11-30): حضر الطبيب للإجراءات وحدها ⇒ لا يومية ولا ساعات لذلك اليوم ═══
/** «يوم واحد»، «يومان»، «3 أيام»، «11 يوماً» — كـ procOnlyDaysText في الخادم */
export const daysCountAr = (k) => (k === 1 ? 'يوم واحد' : k === 2 ? 'يومان' : k <= 10 ? `${k} أيام` : `${k} يوماً`)
// ويوم حملةٍ تبرّع فيها الدكتور مثله (2026-12-06: «الحملة بتحذف اليوم مع اليومية مع الساعات»):
// procOnlyDays يشمل أيام الحملة، وcampaignDays عددها منها — كـ unpaidDayParts في الخادم
const unpaidParts = (k, camp = 0) => {
  const c = Math.min(Number(camp) || 0, k), p = k - c
  return [...(p > 0 ? [[p, 'إجراءات فقط']] : []), ...(c > 0 ? [[c, 'حملة متبرَّع بها']] : [])]
}
/** «+ يومان إجراءات فقط» / «+ يوم واحد حملة متبرَّع بها» أو '' */
export const procOnlyNote = (k, camp = 0) => (k > 0
  ? `+ ${unpaidParts(k, camp).map(([n, w]) => `${daysCountAr(n)} ${w}`).join(' و')}` : '')
/** وسم يومٍ واحد: «حملة «عيد التحرير»» أو «إجراءات فقط» */
export const unpaidDayLabel = (campaign) => (campaign ? `حملة «${campaign}» متبرَّع بها` : 'إجراءات فقط')
/** أيام الحضور كلّها: المحسوبة (days) + «إجراءات فقط» — «داوم 3 أيام» لا «يومان» (طلب المستخدم 2026-11-30) */
export const workedDays = (a) => (a?.days || 0) + (a?.procOnlyDays || 0)
/** «منها يوم إجراءات فقط» / «منها يومان إجراءات فقط» / «منها 3 أيام إجراءات فقط» أو '' */
export const procOnlyOfNote = (k, camp = 0) => (k > 0
  ? `منها ${unpaidParts(k, camp).map(([n, w], i) => `${i === 0 && n === 1 ? 'يوم' : daysCountAr(n)} ${w}`).join(' و')}` : '')
