// ═══ ملف العائلة — ثوابت وحسابات مشتركة بين فتح الملف وصفحته والدراسة ═══
// القاعدة: كل معلومة تُكتب مرّة واحدة، وما يُشتقّ منها يُحسب هنا لا يُكتب.
import { todayLocal } from './api.js'

export const HOUSING_OWNERSHIP = { owned: 'ملك', rent: 'إيجار', hosted: 'استضافة' }
// الأملاك بملف العائلة: النوع حرّ (الثلاثة + ما أُدخل سابقاً)، والملكية له أو مع الورثة
export const DEFAULT_PROPERTY_KINDS = ['بيت', 'محل', 'أرض']
export const PROPERTY_OWNERSHIP = { owned: 'ملك له', inheritance: 'مع الورثة' }
// الشغل: يعمل / لا يعمل — وأسباب مقترحة لعدم العمل (تُكتب غيرها عادي)
export const EMPLOYMENT = { working: 'يعمل', not_working: 'لا يعمل' }
export const NOT_WORKING_REASONS = ['مرض', 'إعاقة أو إصابة', 'كبر بالعمر', 'ما في شغل', 'دراسة', 'ربّة منزل']
export const CONDITIONS = { good: 'جيدة', fair: 'وسط', poor: 'سيئة' }
export const FURNITURE = { good: 'جيد', fair: 'وسط', poor: 'سيئ' }
export const RESOURCE_KINDS = { charity: 'جمعية', person: 'شخص' }

// ═══ الصحة والدراسة ووضع الأب (case-details) ═══
// الدراسة: none = ما بيدرس، graduated = متخرّج، والباقي = بيدرس هلّق
export const EDUCATION_LEVELS = { none: 'ما بيدرس', primary: 'ابتدائي', middle: 'إعدادي', secondary: 'ثانوي',
  institute: 'معهد', university: 'جامعة', graduated: 'متخرّج', left: 'ترك المدرسة' }
// «ترك المدرسة»: لوين وصل — بينحفظ نصّ بـ education_notes (12-11)
export const LEFT_GRADES = [['الصف الأول', '1'], ['الصف الثاني', '2'], ['الصف الثالث', '3'], ['الصف الرابع', '4'], ['الصف الخامس', '5'],
  ['الصف السادس', '6'], ['الصف السابع', '7'], ['الصف الثامن', '8'], ['الصف التاسع', '9'], ['الصف العاشر', 'عاشر'],
  ['الصف الحادي عشر', 'حادي عشر'], ['البكالوريا', 'بكالوريا'], ['الجامعة أو المعهد', 'جامعة/معهد']]
// «ترك المدرسة بالصف السابع» · «ترك الدراسة بالجامعة أو المعهد»
export const leftText = (m) => {
  const f = isFemale(m.relation), g = m.education_notes
  if (g === 'الجامعة أو المعهد') return `${f ? 'تركت' : 'ترك'} الدراسة بالجامعة أو المعهد`
  return `${f ? 'تركت' : 'ترك'} المدرسة${g ? ` ب${g}` : ''}`
}
export const STUDYING_LEVELS = new Set(['primary', 'middle', 'secondary', 'institute', 'university'])
export const isStudying = (m) => STUDYING_LEVELS.has(m?.education_level)
// «جامعة — هندسة سنة تانية» · «متخرّج — معهد تمريض» · null
export const educationText = (m) => {
  if (!m?.education_level || m.education_level === 'none') return null
  return [EDUCATION_LEVELS[m.education_level], m.education_notes].filter(Boolean).join(' — ')
}
// وضع الأب على العائلة — الأب غالباً مو مسجّل بالأفراد
export const FATHER_STATUS = { present: 'موجود', deceased: 'متوفّى', traveling: 'مسافر', prisoner: 'سجين',
  missing: 'مفقود', left: 'تارك العيلة' }
// «الأب متوفّى من 2021 — بحادث» · null لـ«موجود» أو غير محدّد
export const fatherText = (h) => {
  if (!h?.father_status || h.father_status === 'present') return null
  const since = h.father_status_year ? ` من ${h.father_status_year}` : ''
  return `الأب ${FATHER_STATUS[h.father_status]}${since}${h.father_status_notes ? ` — ${h.father_status_notes}` : ''}`
}

export const CHILD_RELATIONS = new Set(['son', 'daughter'])
// حتى أربع زوجات — الترتيب يُعطى تلقائياً بزرّ «+ زوجة» واحد
export const WIVES = ['wife_1', 'wife_2', 'wife_3', 'wife_4']
export const isWife = (relation) => WIVES.includes(relation)
export const isFemale = (relation) => isWife(relation) || relation === 'daughter' || relation === 'mother'
export const nextWife = (members) => WIVES.find((w) => !members.some((m) => m.relation === w)) || null
// بعد حذف زوجة من النموذج: الباقيات يُرقَّمن بترتيبهنّ (الأولى، الثانية…) بلا فراغ
export const renumberWives = (members) => {
  let i = 0
  return members.map((m) => (isWife(m.relation) ? { ...m, relation: WIVES[i++] } : m))
}
export const MINOR_AGE = 15
export const WITH_CHILDREN = new Set(['married', 'divorced', 'widowed'])

export const thisYear = () => Number(todayLocal().slice(0, 4))
export const ageOf = (birthYear) => {
  const y = Number(birthYear)
  return y > 1900 && y <= thisYear() ? thisYear() - y : null
}
// الاسم الأول — «أحمد محمود الخطيب» ⇒ «أحمد» (اسم الأب للأولاد)
export const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || ''

// ═══ الاسم الكامل من أجزائه (members-drawer) ═══
// رب الأسرة بتلات خانات (الاسم · اسم الأب · الكنية) والكنية بتنحفظ على الملف (families.surname)؛
// الولد الجديد بينكتب اسمه الأول بس: «عمر» ⇒ «عمر سامر الحلبي». أسماء الولاد القديمة ما بتتغيّر.
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean)
export const joinName = (...parts) => parts.map((p) => String(p || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ')
// «أبو لطيف»، «الشيخ خليل»، «عبد الرحمن»، «نور الدين» — كلمتين مع بعض
const NAME_PREFIX = new Set(['عبد', 'أبو', 'ابو', 'آل', 'بن', 'الشيخ', 'شيخ'])
const NAME_SUFFIX = new Set(['الدين', 'الله'])
// تخمين للملفات القديمة اللي ما إلها كنية محفوظة — آخر كلمة (أو كلمتين بعد «أبو/الشيخ…»)
export function guessSurname(name) {
  const w = words(name)
  if (w.length < 2) return ''
  const i = w.length >= 3 && NAME_PREFIX.has(w[w.length - 2]) ? w.length - 2 : w.length - 1
  return w.slice(i).join(' ')
}
export function guessFirst(name) {
  const w = words(name)
  if (w.length > 1 && (NAME_PREFIX.has(w[0]) || NAME_SUFFIX.has(w[1]))) return w.slice(0, 2).join(' ')
  return w[0] || ''
}
// أجزاء اسم رب الأسرة: من المحفوظ إذا الاسم = الاسم + اسم الأب + الكنية، وإلا تخمين
export function splitHeadName(name, father, surname) {
  const full = joinName(name)
  const tail = joinName(father, surname)
  if (tail && full.endsWith(' ' + tail) && full.length > tail.length + 1)
    return { first: full.slice(0, -(tail.length + 1)), father: joinName(father), surname: joinName(surname) }
  const sur = joinName(surname) && full.endsWith(' ' + joinName(surname)) ? joinName(surname) : guessSurname(full)
  const rest = sur ? full.slice(0, -(sur.length + 1)) : full
  const first = guessFirst(rest)
  return { first, father: joinName(rest.slice(first.length)), surname: sur }
}

// مبلغ من خانة: «600,000» ⇒ 600000؛ الفارغ ⇒ null
export const parseAmount = (v) => {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/[,\s٬]/g, ''))
  return Number.isFinite(n) ? n : null
}
// عرض مبلغ بلا «ل.س» في الخانات والجداول الضيّقة
export const fmtAmount = (n) => (n == null || n === '' ? '—' : Number(n).toLocaleString('en-US'))

// ═══ «العائلة بالأرقام» ═══
// الساكنون بالبيت = الأفراد عدا الساكن لحاله. دخل البيت = أجور من يعمل منهم + رواتبهم
// التقاعدية + إيجار الأملاك المؤجّرة. والمساعدات = موارد الأسرة + ما يعطيه الأبناء الساكنون
// لحالهم (من الدراسة). وإيجار البيت (إن كان بالإيجار) يُطرح.
export function familyNumbers({ members: all = [], resources = [], properties = [], study = null }) {
  // المتوفى ما بينحسب: لا بعدد الأفراد ولا بالدخل (discount-deceased) — مرآة familyNumbersSrv
  const members = all.filter((m) => !m.is_deceased)
  const living = members.filter((m) => !m.lives_separately)
  const wageOf = (m) => (m.employment_status === 'not_working' ? 0 : parseAmount(m.monthly_wage) || 0)
  const wages = living.reduce((s, m) => s + wageOf(m), 0)
  // التقاعد: للساكنين، وكمان تقاعد المتوفى يلّي بيضلّ ياخدوه أهله (قرار المستخدم 12-11)
  const pensions = [...living, ...all.filter((m) => m.is_deceased)].reduce((s, m) => s + (parseAmount(m.pension_amount) || 0), 0)
  const propertyRent = properties.reduce((s, p) => s + (parseAmount(p.monthly_rent) || 0), 0)
  const income = wages + pensions + propertyRent
  const earners = living.filter((m) => wageOf(m) > 0).length
  const fromResources = resources.reduce((s, r) => s + (parseAmount(r.monthly_amount) || 0), 0)
  const fromChildren = study
    ? (study.members || []).reduce((s, m) => s + (parseAmount(m.monthly_support) || 0), 0)
    : 0
  const outside = fromResources + fromChildren
  const rent = study && study.housing_ownership === 'rent' ? parseAmount(study.rent_amount) || 0 : 0
  return { total: members.length, living: living.length, income, wages, pensions, propertyRent, earners, outside, rent }
}

// وصف شغل الفرد بسطر: «سائق» · «لا يعمل — كان عامل بناء (مرض)» · «—»
export function workText(m) {
  if (m.employment_status === 'not_working') {
    const was = m.previous_occupation ? ` — كان ${m.previous_occupation}` : ''
    return `لا يعمل${was}${m.not_working_reason ? ` (${m.not_working_reason})` : ''}`
  }
  return m.occupation || (m.employment_status === 'working' ? 'يعمل' : '—')
}

// «2026-11-30» ⇒ «30/11/2026» — عرضٌ لتاريخ نصّي بلا مرور بـ Date (لا انزياح يوم)
export const fmtYmd = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''))
  return m ? `${Number(m[3])}/${Number(m[2])}/${m[1]}` : '—'
}

// ═══ ترتيب الأفراد بكل مكان (view-order 12-11، طلب المستخدم): رب الأسرة ⇐ الزوجات (الأولى…الرابعة)
// ⇐ الشباب (الأكبر أوّل) ⇐ البنات (الأكبر أوّل) ⇐ الباقي (أب، أم، حفيد…). مرآة loadMembers بالخادم.
export const memberRank = (m) => (m.is_head || m.relation === 'head' ? 0 : isWife(m.relation) ? 1
  : m.relation === 'son' ? 2 : m.relation === 'daughter' ? 3 : 4)
export const byFamilyOrder = (a, b) => (memberRank(a) - memberRank(b))
  || (isWife(a.relation) && isWife(b.relation) ? a.relation.localeCompare(b.relation) : 0)
  || ((Number(a.birth_year) || 9999) - (Number(b.birth_year) || 9999))
  || (Number(a.id) || 0) - (Number(b.id) || 0)
export const sortMembers = (list) => [...(list || [])].sort(byFamilyOrder)
// الصفة الظاهرة على الكرت: «رب الأسرة» · «الزوجة الأولى» · «ابن»… ولونها حسب الرتبة
export const relationKind = (m) => ['head', 'wife', 'son', 'daughter', 'other'][memberRank(m)]
