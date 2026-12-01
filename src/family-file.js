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
export function familyNumbers({ members = [], resources = [], properties = [], study = null }) {
  const living = members.filter((m) => !m.lives_separately)
  const wageOf = (m) => (m.employment_status === 'not_working' ? 0 : parseAmount(m.monthly_wage) || 0)
  const wages = living.reduce((s, m) => s + wageOf(m), 0)
  const pensions = living.reduce((s, m) => s + (parseAmount(m.pension_amount) || 0), 0)
  const propertyRent = properties.reduce((s, p) => s + (parseAmount(p.monthly_rent) || 0), 0)
  const income = wages + pensions + propertyRent
  const earners = living.filter((m) => wageOf(m) > 0).length
  const fromResources = resources.reduce((s, r) => s + (parseAmount(r.monthly_amount) || 0), 0)
  const fromChildren = study
    ? (study.members || []).reduce((s, m) => s + (parseAmount(m.monthly_support) || 0), 0)
    : 0
  const outside = fromResources + fromChildren
  const rent = study && study.housing_ownership === 'rent' ? parseAmount(study.rent_amount) || 0 : 0
  const perPerson = living.length ? Math.round((income + outside - rent) / living.length) : null
  return { total: members.length, living: living.length, income, wages, pensions, propertyRent, earners, outside, rent, perPerson }
}

// وصف شغل الفرد بسطر: «سائق» · «لا يعمل — كان عامل بناء (مرض)» · «—»
export function workText(m) {
  if (m.employment_status === 'not_working') {
    const was = m.previous_occupation ? ` — كان ${m.previous_occupation}` : ''
    return `لا يعمل${was}${m.not_working_reason ? ` (${m.not_working_reason})` : ''}`
  }
  return m.occupation || (m.employment_status === 'working' ? 'يعمل' : '—')
}

// ═══ الغلاف من الأفراد ═══
export function coverFrom({ members = [], file_number, serial_no, opened_at }) {
  const by = (rel) => members.find((m) => m.relation === rel)?.name || ''
  // الأولى والثانية دائماً (سطرا الورقة)، والثالثة والرابعة إن وُجدتا
  const wives = WIVES.map((w) => ({ relation: w, name: by(w) }))
    .filter((w, i) => i < 2 || w.name)
  return {
    husband: by('head'),
    wives,
    file_number, serial_no,
    year: String(opened_at || todayLocal()).slice(0, 4),
    opened_at,
  }
}

// «2026-11-30» ⇒ «30/11/2026» — عرضٌ لتاريخ نصّي بلا مرور بـ Date (لا انزياح يوم)
export const fmtYmd = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''))
  return m ? `${Number(m[3])}/${Number(m[2])}/${m[1]}` : '—'
}
