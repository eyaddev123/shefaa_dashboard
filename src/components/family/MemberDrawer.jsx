import { useEffect, useId, useState } from 'react'
import { RELATIONS } from '../../api.js'
import Combobox from '../Combobox.jsx'
import { ageOf, CHILD_RELATIONS, MINOR_AGE, WITH_CHILDREN, isFemale, isWife, nextWife, firstName,
  NOT_WORKING_REASONS, EDUCATION_LEVELS, STUDYING_LEVELS, fmtAmount, educationText, joinName, splitHeadName, LEFT_GRADES, leftText, isStudying } from '../../family-file.js'
import MoneyHint from '../MoneyHint.jsx'
import WhoBadge, { relationLabel } from './WhoBadge.jsx'

// ═══ نافذة الفرد الجانبية (members-drawer، 2026-12-05) ═══
// فرد واحد بالمرّة، بثلاث أقسام: مين هو؟ · شو وضعه هلّق؟ · الصحة — والخانات بتطلع بس لما تلزم.
// «شو وضعه هلّق؟» مفتاحين مستقلّين «بيدرس» و«بيشتغل» (ممكن التنين مع بعض) فوق نفس الأعمدة القديمة:
//   بيدرس         ⇐ education_level مرحلة دراسة (+ not_working «دراسة» إذا ما بيشتغل)
//   بيشتغل        ⇐ working + المهنة والراتب ومكان العمل
//   التنين مطفيين ⇐ تحت 6 سنين «صغير»، وإلا not_working + السبب وشو كان يشتغل والتقاعد
// والمفاتيح بتنضبط لحالها من العمر لحدّ ما الموظفة تكبس عليها.

const STUDY_REASON = 'دراسة'
const SMALL_AGE = 6
const MARITAL = { single: ['أعزب', 'عزباء'], married: ['متزوج', 'متزوجة'], divorced: ['مطلّق', 'مطلّقة'], widowed: ['أرمل', 'أرملة'] }
const fem = (rel, m, f) => (isFemale(rel) ? f : m)
const IDLE_REASONS = NOT_WORKING_REASONS.filter((r) => r !== STUDY_REASON)
const STUDY_STEPS = ['primary', 'middle', 'secondary', 'institute', 'university']

// المفتاحين من القيم المحفوظة — للتعديل ولمسودة «فتح ملف»
export function flagsOf(m) {
  return {
    study: STUDYING_LEVELS.has(m.education_level) || (m.employment_status === 'not_working' && m.not_working_reason === STUDY_REASON),
    work: m.employment_status === 'working',
  }
}
// المتخرّج: معهد/جامعة + الفرع، بينحفظوا بـ education_notes «جامعة · هندسة مدنية» (بلا عمود جديد)
const GRAD_KINDS = ['معهد', 'جامعة']
export function splitGrad(notes) {
  const t = String(notes || '').trim()
  const k = GRAD_KINDS.find((g) => t === g || t.startsWith(g + ' · '))
  return k ? { kind: k, branch: t.slice(k.length).replace(/^ · /, '') } : { kind: '', branch: t }
}
const joinGrad = (kind, branch) => [kind, String(branch || '').trim()].filter(Boolean).join(' · ')
const hasStatus = (m) => !!(m.employment_status || m.education_level)
// اقتراح من العمر: تحت 6 «صغير»، لتحت 18 «بيدرس»
const guessFlags = (age) => (age == null ? null : age < SMALL_AGE ? { study: false, work: false } : age < 18 ? { study: true, work: false } : null)
// المرحلة المقترحة لما ينفتح «بيدرس»
const levelFor = (age) => (age == null ? '' : age < 12 ? 'primary' : age < 15 ? 'middle' : age < 18 ? 'secondary' : 'university')
const isSmall = (m, f) => !f.study && !f.work && (ageOf(m.birth_year) ?? 99) < SMALL_AGE

// القيم النهائية حسب المفتاحين — اللي ما إلو علاقة بينمسح
export function applyFlags(m, f) {
  const out = { ...m }
  if (f.work) { out.employment_status = 'working'; out.not_working_reason = ''; out.previous_occupation = '' }
  else { out.occupation = ''; out.monthly_wage = ''; out.workplace = '' }
  if (!f.study && STUDYING_LEVELS.has(out.education_level)) out.education_level = 'none'
  if (!f.study) out.education_notes = ['graduated', 'left'].includes(out.education_level) ? out.education_notes : ''
  if (!f.work) {
    if (f.study) Object.assign(out, { employment_status: 'not_working', not_working_reason: STUDY_REASON, previous_occupation: '', pension_amount: '' })
    else if (isSmall(m, f)) Object.assign(out, { employment_status: null, not_working_reason: '', previous_occupation: '', pension_amount: '', education_level: 'none' })
    else Object.assign(out, { employment_status: 'not_working', not_working_reason: out.not_working_reason === STUDY_REASON ? '' : out.not_working_reason })
  }
  return out
}

// ترتيب الزوجة بنافذة التعديل: الأربعة، ولو الترتيب لزوجة تانية بيتبدّلوا (الخادم بيبدّل)
export const WIFE_ORDERS = [['wife_1', 'الأولى'], ['wife_2', 'الثانية'], ['wife_3', 'الثالثة'], ['wife_4', 'الرابعة']]

// القرابات بالنافذة: الزوجة بأول ترتيب فاضي (أو ترتيبها هي إذا عم تتعدّل)
export const relationChoices = (members, current) => {
  const wife = isWife(current) ? current : nextWife(members)
  return [['son', 'ابن'], ['daughter', 'ابنة'], ...(wife ? [[wife, 'زوجة']] : []), ['father', 'أب'], ['mother', 'أم'], ['other', 'غير']]
}

// سطر الوصف تحت الاسم — نفس اللي بتعرضه البطاقة
// skipWho: الصفة والعمر بيطلعوا بشارة WhoBadge لحالها (كرت ملف العيلة، 12-11) — هون الباقي بس
export function memberSummary(m, { skipWho = false } = {}) {
  const age = ageOf(m.birth_year)
  const bits = skipWho ? [] : [RELATIONS[m.relation] === 'رب العائلة' || m.relation === 'head' ? 'رب الأسرة' : RELATIONS[m.relation]]
  if (m.is_deceased) { bits.push(fem(m.relation, 'متوفى', 'متوفاة')); if (m.birth_year && !skipWho) bits.push(`مواليد ${m.birth_year}`) }
  else if (age != null && !skipWho) bits.push(age < 1 ? 'أقل من سنة' : `${age} ${age >= 3 && age <= 10 ? 'سنين' : 'سنة'}`)
  const minorChild = CHILD_RELATIONS.has(m.relation) && age != null && age < MINOR_AGE
  if (m.marital_status && !minorChild && !m.is_deceased) bits.push(MARITAL[m.marital_status]?.[isFemale(m.relation) ? 1 : 0])
  // الولد: أمّه (مهمّ إذا بالملف أكتر من زوجة)
  if (CHILD_RELATIONS.has(m.relation) && m.mother_name) bits.push(`${fem(m.relation, 'أمّه', 'أمّها')} ${firstName(m.mother_name)}`)
  return bits.filter(Boolean).join(' · ')
}
export function memberWork(m) {
  const grad = m.education_level === 'graduated' ? [fem(m.relation, 'متخرّج', 'متخرّجة'), m.education_notes].filter(Boolean).join(' ')
    : m.education_level === 'left' && !isStudying(m) ? leftText(m) : ''
  return [workLine(m), grad].filter(Boolean).join(' · ')
}
// التقاعد: للعايش «تقاعد X»؛ للمتوفى «تقاعده للعيلة X» — أهله بيضلّوا ياخدوه وبينحسب بالدخل (12-11)
const pensionText = (m) => (Number(m.pension_amount) > 0
  ? `${m.is_deceased ? fem(m.relation, 'تقاعده للعيلة', 'تقاعدها للعيلة') : 'تقاعد'} ${fmtAmount(m.pension_amount)}` : '')
// سطر الشغل + التقاعد (إن وجد) — التقاعد بيبيّن حتى لو وضع الشغل مو مكتوب (متوفى من الأرشيف مثلاً)
function workLine(m) { return [workCore(m), pensionText(m)].filter(Boolean).join(' · ') }
function workCore(m) {
  const f = flagsOf(m)
  const was = m.is_deceased
  const verb = (now, past) => fem(m.relation, ...(was ? past : now))
  const parts = []
  if (f.study) parts.push([verb(['بيدرس', 'بتدرس'], ['كان يدرس', 'كانت تدرس']), educationText(m)].filter(Boolean).join(' '))
  if (f.work) parts.push([m.occupation ? (was ? `${verb([], ['كان يشتغل', 'كانت تشتغل'])} ${m.occupation}` : m.occupation) : verb(['بيشتغل', 'بتشتغل'], ['كان يشتغل', 'كانت تشتغل']),
    !was && Number(m.monthly_wage) > 0 && fmtAmount(m.monthly_wage)].filter(Boolean).join(' · '))
  if (parts.length) return parts.join(' · ')
  if (isSmall(m, f) && m.employment_status == null) return verb(['صغير', 'صغيرة'], ['كان صغير', 'كانت صغيرة'])
  if (m.employment_status === 'not_working')
    return [verb(['ما بيشتغل', 'ما بتشتغل'], ['ما كان يشتغل', 'ما كانت تشتغل']), m.not_working_reason].filter(Boolean).join(' · ')
  return ''
}

/**
 * props:
 *  initial      — قيم الفرد (جديد أو موجود بالمسودة)
 *  familyLabel  — «عائلة فلان · ملف 103»
 *  parents      — { father, mother } الاسم الأول من رب الأسرة والزوجة الأولى (للأولاد)
 *  surname      — كنية العائلة: الولد الجديد بينكتب اسمه الأول وبيكمل «الاسم + اسم الأب + الكنية»
 *  surnameGuessed — الكنية مخمّنة من اسم رب الأسرة (ملف قديم بلا كنية محفوظة)
 *  motherOptions — أسماء الزوجات إذا أكتر من وحدة
 *  relations    — القرابات المسموحة [[value,label]]؛ فاضي = القرابة مقفلة
 *  mode         — 'add' (فيه «حفظ وإضافة فرد تاني») أو 'edit'
 *  wifeHolders  — (تعديل زوجة) { wife_N: اسم الزوجة يلّي بهالترتيب } لملاحظة «بتتبدّل مع…»
 *  extra        — (اختياري) تحت الأقسام: بالتعديل «طلباته» و«سجل التعديلات» (family-simple)
 *  onSave(m, { again }) · onCancel · onRemove (اختياري) · busy · error
 */
// الاسم الأول للولد من اسم محفوظ: «عمر سامر الحلبي» ⇒ «عمر»؛ الاسم القديم المفرد («عمر») بيضل متل ما هو
function initName(initial, father, surname, mode) {
  if (initial.relation === 'head') {
    if (initial.first != null) return initial
    const p = splitHeadName(initial.name, initial.father_name, initial.surname)
    return { ...initial, first: p.first, father_name: initial.father_name || p.father, surname: initial.surname || p.surname }
  }
  if (!CHILD_RELATIONS.has(initial.relation) || initial.first != null || initial.nameEdited) return initial
  const name = joinName(initial.name)
  const tail = joinName(father, surname)
  if (!name) return { ...initial, first: '' }
  if (tail && name.endsWith(' ' + tail)) return { ...initial, first: name.slice(0, -(tail.length + 1)) }
  // تعديل ولد محفوظ باسمه الأول بس («ندى» من الأرشيف): بيكمل متل الجديد «ندى خليل الازوق» (قرار المستخدم 12-11)،
  // واسم الأب الفاضي بياخد اسم رب الأسرة — ظاهر بالنافذة وبينعدّل قبل الحفظ.
  // كلمتين = اسم مركّب («عبد الحليم»، «نور الهدى») متل الإضافة؛ 3 كلمات وأكتر = كامل أصلاً وبيضل متل ما هو.
  if (mode === 'edit') {
    if (name.split(' ').length > 2) return { ...initial, nameEdited: true }
    return { ...initial, first: name, ...(joinName(initial.father_name) ? {} : { fatherEdited: false }) }
  }
  return name.split(' ').length <= 2 ? { ...initial, first: name } : { ...initial, nameEdited: true }
}

export default function MemberDrawer({ initial, familyLabel, parents = {}, surname = '', surnameGuessed = false, motherOptions = [], relations = [], mode = 'add', wifeHolders = {},
  extra = null, onSave, onCancel, onRemove, busy, error }) {
  const uid = useId()
  const id = (k) => `${uid}-${k}`
  const [m, setM] = useState(() => {
    const x = initName(initial, initial.fatherEdited ? initial.father_name : parents.father, surname, mode)
    if (x.education_level !== 'graduated' || x.gradKind != null) return x
    const g = splitGrad(x.education_notes)
    return { ...x, gradKind: g.kind, gradBranch: g.branch }
  })
  const [flags, setFlags] = useState(() => flagsOf(initial))
  const [statusTouched, setStatusTouched] = useState(() => hasStatus(initial))
  // الرقم الوطني والملاحظة: مخفيين لحدّ ما يلزموا (أو إذا في قيمة محفوظة)
  const [more, setMore] = useState(() => !!initial.national_id)
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !busy) onCancel() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [busy, onCancel])

  const set = (k, v) => setM((x) => ({ ...x, [k]: v }))
  const inp = (k) => (e) => set(k, e.target.value)
  const isChild = CHILD_RELATIONS.has(m.relation)
  const isHead = m.relation === 'head'
  const age = ageOf(m.birth_year)
  const minor = isChild && age != null && age < MINOR_AGE
  // الوضع المعروض: المختار، أو المقترح من العمر لحدّ ما تكبس
  const dead = !!m.is_deceased
  // التعديل: ما منقترح من العمر — اللي محفوظ بيضل، وما بيتغيّر إلا إذا كبستِ (family-simple)
  const guessOn = mode === 'add'
  const shown = statusTouched || dead || !guessOn ? flags : (guessFlags(age) ?? flags)
  // صيغة الماضي للمتوفى: «كان بيشتغل»، «شو كان وضعه؟»
  const was = (now, past) => (dead ? past : now)
  const toggleFlag = (k) => {
    const next = { ...shown, [k]: !shown[k] }
    setFlags(next); setStatusTouched(true)
    if (k === 'study' && next.study && !STUDYING_LEVELS.has(m.education_level)) set('education_level', levelFor(age))
  }
  // المرحلة المعروضة: المحفوظة، أو المقترحة من العمر إذا «بيدرس» انفتح لحاله
  const level = STUDYING_LEVELS.has(m.education_level) ? m.education_level : (shown.study ? levelFor(age) : m.education_level)
  const small = isSmall(m, shown)
  const fatherName = isChild && !m.fatherEdited ? parents.father : m.father_name
  // أكتر من زوجة ⇒ ما منخمّن الأم: الموظفة بتختار مين أمّه (الزوجة الأولى تلقائياً بس إذا وحدة)
  const multiMother = isChild && motherOptions.length > 1
  const motherName = isChild && !m.motherEdited ? (multiMother ? '' : parents.mother) : m.mother_name
  const withCounts = isChild && !minor && WITH_CHILDREN.has(m.marital_status)

  // الولد: الاسم الأول + اسم أبوه + كنية العيلة، إلا إذا الموظفة كتبت الاسم الكامل بإيدها
  const autoFull = isChild && !m.nameEdited
  const fullName = isHead ? joinName(m.first, m.father_name, m.surname)
    : autoFull ? joinName(m.first, fatherName, surname) : joinName(m.name)
  const final = () => {
    let out = { ...m, name: fullName, father_name: fatherName || '', mother_name: motherName || '' }
    if (isHead) out.surname = joinName(m.surname)
    if (shown.study && !STUDYING_LEVELS.has(out.education_level)) out.education_level = levelFor(age) || null
    if (out.education_level === 'graduated') out.education_notes = joinGrad(m.gradKind, m.gradBranch)
    // ما حدا لمس المفاتيح وما في اقتراح من العمر ⇒ منترك الشغل فاضي (مو «ما بيشتغل» من عنّا)
    if (statusTouched || (guessOn && !dead && guessFlags(age))) out = applyFlags(out, shown)
    if (minor) out.marital_status = 'single'
    // السكن بينكتب هون بس (مش بالدراسة، 12-11): لكلّ ابن/بنت 15+ — العازب غالباً مع أهله فالافتراضي «معهم»
    if (!isChild || minor) out.lives_separately = false
    if (!out.has_chronic) { out.chronic_notes = ''; out.medication_cost = '' }
    if (!out.has_disability) out.disability_notes = ''
    if (!out.is_deceased) out.death_cause = ''
    return out
  }
  const save = (again) => onSave(final(), { again })
  const nameOk = (isHead || autoFull ? joinName(m.first) : fullName).length >= 2 && (!multiMother || !!joinName(motherName))
  // تبديل القرابة بين ولد وغيره: الاسم المكتوب بينتقل للخانة التانية
  const pickRelation = (v) => setM((x) => {
    const toChild = CHILD_RELATIONS.has(v), fromChild = CHILD_RELATIONS.has(x.relation)
    // زوجة جديدة ⇒ متزوجة؛ تغيير ترتيب زوجة موجودة ما بيلمس حالتها (أرملة بتضلّ أرملة)
    const y = { ...x, relation: v, marital_status: isWife(v) && !isWife(x.relation) ? 'married' : toChild ? (x.marital_status || 'single') : x.marital_status }
    if (toChild && !fromChild && !x.nameEdited) y.first = x.first || x.name
    if (!toChild && fromChild) y.name = x.nameEdited ? x.name : (x.name || x.first || '')
    return y
  })
  const preview = final()

  return (
    <div className="md-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel() }}>
      <aside className="md-drawer" role="dialog" aria-modal="true" aria-labelledby={id('t')}>
        <header className="md-h">
          <div>
            <h3 id={id('t')}>{mode === 'add' ? 'إضافة فرد' : m.relation === 'head' ? 'رب الأسرة' : 'تعديل الفرد'}</h3>
            {familyLabel && <div className="md-fam">{familyLabel}</div>}
          </div>
          <button type="button" className="md-x" onClick={onCancel} disabled={busy} aria-label="إغلاق">✕</button>
        </header>

        <div className="md-preview">
          {/* الولد: فوق اسمه هو بس (اللي عم ينكتب)، وتحت «ابن محمد الخياط» — حتى ما ينقرأ اسم أبوه كأنه اسمه */}
          <div className="md-av" aria-hidden="true">{firstName(autoFull ? m.first : fullName).slice(0, 2) || '؟'}</div>
          <div>
            <div className="md-pn">{(autoFull ? joinName(m.first) : fullName) || <span className="md-ph">{autoFull ? fem(m.relation, 'اسمه', 'اسمها') : 'الاسم'}</span>}</div>
            {autoFull && joinName(fatherName, surname) && <div className="md-kin">{fem(m.relation, 'ابن', 'بنت')} {joinName(fatherName, surname)}</div>}
            <div className="md-ps">{[autoFull ? memberSummary(preview).split(' · ').slice(1).join(' · ') : memberSummary(preview), memberWork(preview)].filter(Boolean).join(' · ')}</div>
          </div>
        </div>

        <div className="md-b">
          {/* ١ — مين هو؟ */}
          <section className="md-sec">
            <div className="md-st"><span className="md-n">1</span>مين {fem(m.relation, 'هو', 'هي')}؟</div>
            {relations.length > 0 ? (
              <div className="md-seg" role="radiogroup" aria-label="القرابة">
                {relations.map(([v, l]) => (
                  <button key={v} type="button" role="radio" aria-checked={m.relation === v} className={m.relation === v ? 'on' : ''}
                    onClick={() => pickRelation(v)}>{l}</button>
                ))}
              </div>
            ) : <div className="md-rel-fixed">{m.relation === 'head' ? 'رب الأسرة' : RELATIONS[m.relation]}</div>}
            {isWife(initial.relation) && m.relation !== initial.relation && wifeHolders[m.relation] && (
              <div className="md-auto md-swap">بتتبدّل مع {wifeHolders[m.relation]}: {wifeHolders[m.relation]} بتصير {RELATIONS[initial.relation]}</div>
            )}
            {isHead ? (<>
              {/* رب الأسرة بتلات خانات — الكنية بتنحفظ على الملف وبتكمّل أسماء الولاد */}
              <div className="md-row md-r3">
                <div className="field">
                  <label htmlFor={id('first')}>الاسم</label>
                  <input id={id('first')} autoFocus value={m.first || ''} onChange={inp('first')} placeholder="مثلاً: محمد" maxLength={80} />
                </div>
                <div className="field">
                  <label htmlFor={id('hfa')}>اسم الأب</label>
                  <input id={id('hfa')} value={m.father_name || ''} onChange={inp('father_name')} placeholder="مثلاً: عبد الرحيم" maxLength={80} />
                </div>
                <div className="field">
                  <label htmlFor={id('sur')}>الكنية</label>
                  <input id={id('sur')} value={m.surname || ''} onChange={inp('surname')} placeholder="مثلاً: الخياط" maxLength={100} />
                </div>
              </div>
              <div className="md-row md-r2">
              <div className="field">
                <label htmlFor={id('by')}>سنة التولّد</label>
                <div className="md-suf-wrap">
                  <input id={id('by')} value={m.birth_year || ''} onChange={inp('birth_year')} inputMode="numeric" dir="ltr" maxLength={4} placeholder="مثلاً 2014" />
                  {age != null && !dead && <span className="md-suf">{age} {age >= 3 && age <= 10 ? 'سنين' : 'سنة'}</span>}
                </div>
              </div>
                <div className="field">
                  <label htmlFor={id('hmo')}>اسم الأم <span className="md-muted">(اختياري)</span></label>
                  <input id={id('hmo')} value={m.mother_name || ''} onChange={inp('mother_name')} maxLength={200} />
                </div>
              </div>
            </>) : (
            <div className="md-row md-r-name">
              <div className="field">
                <label htmlFor={id('name')}>{autoFull ? 'الاسم' : 'الاسم الكامل'}</label>
                {autoFull
                  ? <input id={id('name')} autoFocus value={m.first || ''} onChange={inp('first')} placeholder="الاسم الأول — مثلاً: عمر" maxLength={80} />
                  : <input id={id('name')} autoFocus value={m.name} onChange={inp('name')} placeholder="الاسم الثلاثي" maxLength={200} />}
              </div>
              <div className="field">
                <label htmlFor={id('by')}>سنة التولّد</label>
                <div className="md-suf-wrap">
                  <input id={id('by')} value={m.birth_year || ''} onChange={inp('birth_year')} inputMode="numeric" dir="ltr" maxLength={4} placeholder="مثلاً 2014" />
                  {age != null && !dead && <span className="md-suf">{age} {age >= 3 && age <= 10 ? 'سنين' : 'سنة'}</span>}
                </div>
              </div>
            </div>
            )}
            {multiMother && (
              <div className="field md-field md-mother">
                <label htmlFor={id('mom')}>{fem(m.relation, 'مين أمّه؟', 'مين أمّها؟')}</label>
                <Combobox id={id('mom')} search={false} custom="اسم آخر…" placeholder="— اختاري الأم —" value={motherName || ''}
                  onChange={(v) => setM((x) => ({ ...x, mother_name: v, motherEdited: true }))}
                  options={motherOptions.map((n) => ({ value: n, label: n }))} />
                {!motherName && <div className="md-hint">بالملف أكتر من زوجة — لازم تختاري الأم قبل الحفظ</div>}
              </div>
            )}
            {!isHead && !isChild && (
              <div className="md-row md-r2">
                <div className="field">
                  <label htmlFor={id('fa')}>اسم الأب</label>
                  <input id={id('fa')} value={fatherName || ''} onChange={(e) => setM((x) => ({ ...x, father_name: e.target.value, fatherEdited: true }))} />
                </div>
                <div className="field">
                  <label htmlFor={id('mo')}>اسم الأم</label>
                  {isChild && motherOptions.length > 1
                    ? <Combobox id={id('mo')} search={false} custom="اسم آخر…" placeholder="— اختاري —" value={motherName || ''}
                        onChange={(v) => setM((x) => ({ ...x, mother_name: v, motherEdited: true }))}
                        options={motherOptions.map((n) => ({ value: n, label: n }))} />
                    : <input id={id('mo')} value={motherName || ''} onChange={(e) => setM((x) => ({ ...x, mother_name: e.target.value, motherEdited: true }))} />}
                </div>
              </div>
            )}
            {!minor && (
              <div className="field md-field">
                <span className="ff-lbl">الوضع الاجتماعي</span>
                <div className="md-seg">
                  {Object.keys(MARITAL).map((k) => (
                    <button key={k} type="button" aria-pressed={m.marital_status === k} className={m.marital_status === k ? 'on' : ''}
                      onClick={() => set('marital_status', m.marital_status === k ? '' : k)}>{MARITAL[k][isFemale(m.relation) ? 1 : 0]}</button>
                  ))}
                </div>
              </div>
            )}
            {withCounts && (
              <div className="md-row md-r2">
                <div className="field"><label htmlFor={id('sc')}>عدد الصبيان</label><input id={id('sc')} value={m.sons_count ?? ''} onChange={inp('sons_count')} inputMode="numeric" dir="ltr" /></div>
                <div className="field"><label htmlFor={id('dc')}>عدد البنات</label><input id={id('dc')} value={m.daughters_count ?? ''} onChange={inp('daughters_count')} inputMode="numeric" dir="ltr" /></div>
              </div>
            )}
            {isChild && !minor && !dead && (
              <label className="md-toggle">
                <input type="checkbox" checked={!!m.lives_separately} onChange={(e) => set('lives_separately', e.target.checked)} />
                <span className="md-sw" aria-hidden="true" />
                {fem(m.relation, 'ساكن لحاله', 'ساكنة لحالها')} (مو مع أهله) — {fem(m.relation, 'أجره', 'أجرها')} ما بينحسب على البيت
              </label>
            )}
            {/* متوفى: مفتاح لحاله — وكل التفاصيل (المواليد، الشغل، الصحة) بتضل تنكتب */}
            <label className="md-toggle">
              <input type="checkbox" checked={dead} onChange={(e) => setM((x) => ({ ...x, is_deceased: e.target.checked, lives_separately: e.target.checked ? false : x.lives_separately }))} />
              <span className="md-sw" aria-hidden="true" />
              {fem(m.relation, 'متوفى', 'متوفاة')} <span className="md-muted">— ما بينحسب بعدد أفراد البيت ولا بالدخل</span>
            </label>
            {dead && (
              <div className="field md-field"><label htmlFor={id('dth')}>سبب الوفاة <span className="md-muted">(اختياري)</span></label><input id={id('dth')} value={m.death_cause || ''} onChange={inp('death_cause')} placeholder="مثلاً: جلطة، حادث" maxLength={200} /></div>
            )}
            {more ? (
              <div className="md-row md-r2">
                <div className="field"><label htmlFor={id('nid')}>الرقم الوطني <span className="md-muted">(اختياري)</span></label><input id={id('nid')} value={m.national_id || ''} onChange={inp('national_id')} dir="ltr" inputMode="numeric" maxLength={30} /></div>
              </div>
            ) : <button type="button" className="md-more" onClick={() => setMore(true)}>+ الرقم الوطني</button>}
          </section>

          {/* ٢ — شو وضعه هلّق؟ (المتوفى: شو كان وضعه؟) */}
          {(
            <section className="md-sec">
              <div className="md-st"><span className="md-n">2</span>{was(`شو ${fem(m.relation, 'وضعه', 'وضعها')} هلّق؟`, `شو ${fem(m.relation, 'كان وضعه', 'كان وضعها')}؟`)}
                {guessOn && !statusTouched && !dead && guessFlags(age) && <span className="md-hint-inline">مقترح من العمر</span>}</div>
              {/* مفتاح «بيدرس» — وخاناته تحته */}
              <label className="md-toggle md-flag">
                <input type="checkbox" checked={shown.study} onChange={() => toggleFlag('study')} />
                <span className="md-sw" aria-hidden="true" />
                <b>{was(fem(m.relation, 'بيدرس', 'بتدرس'), fem(m.relation, 'كان يدرس', 'كانت تدرس'))}</b>
              </label>
              {shown.study && (
                <div className="md-sub">
                  <div className="field">
                    <span className="ff-lbl">المرحلة</span>
                    <div className="md-seg">
                      {STUDY_STEPS.map((k) => (
                        <button key={k} type="button" aria-pressed={level === k} className={level === k ? 'on' : ''}
                          onClick={() => set('education_level', k)}>{EDUCATION_LEVELS[k]}</button>
                      ))}
                    </div>
                  </div>
                  <div className="field md-field">
                    <label htmlFor={id('edn')}>الصف أو وين <span className="md-muted">(اختياري)</span></label>
                    <input id={id('edn')} value={m.education_notes || ''} onChange={inp('education_notes')} placeholder="مثلاً: سابع · هندسة سنة تانية" maxLength={200} />
                  </div>
                </div>
              )}
              {/* مفتاح «بيشتغل» */}
              <label className="md-toggle md-flag">
                <input type="checkbox" checked={shown.work} onChange={() => toggleFlag('work')} />
                <span className="md-sw" aria-hidden="true" />
                <b>{was(fem(m.relation, 'بيشتغل', 'بتشتغل'), fem(m.relation, 'كان يشتغل', 'كانت تشتغل'))}</b>
              </label>
              {shown.work && (
                <div className="md-sub">
                  <div className="md-row md-r-work" style={{ marginTop: 0 }}>
                    <div className="field"><label htmlFor={id('occ')}>شو {was(fem(m.relation, 'بيشتغل', 'بتشتغل'), fem(m.relation, 'كان يشتغل', 'كانت تشتغل'))}</label><input id={id('occ')} value={m.occupation || ''} onChange={inp('occupation')} placeholder="مثلاً: حلّاق" maxLength={150} /></div>
                    <div className="field money-field"><label htmlFor={id('wage')}>الراتب بالشهر</label><MoneyHint value={m.monthly_wage} /><input id={id('wage')} value={m.monthly_wage ?? ''} onChange={inp('monthly_wage')} inputMode="numeric" dir="ltr" /></div>
                  </div>
                  <div className="field md-field"><label htmlFor={id('wp')}>وين <span className="md-muted">(اختياري)</span></label><input id={id('wp')} value={m.workplace || ''} onChange={inp('workplace')} placeholder="مثلاً: محل بسوق الميدان" maxLength={200} /></div>
                </div>
              )}
              {/* التنين مطفيين: صغير، أو ليش ما بيشتغل */}
              {!shown.study && !shown.work && (small
                ? <div className="md-auto md-sub">{was(fem(m.relation, 'صغير', 'صغيرة'), fem(m.relation, 'كان صغير', 'كانت صغيرة'))} — ما في شي لازم ينكتب هون</div>
                : <div className="md-sub">
                  <div className="md-row md-r2" style={{ marginTop: 0 }}>
                    <div className="field">
                      <label htmlFor={id('why')}>ليش {was(fem(m.relation, 'ما بيشتغل', 'ما بتشتغل'), fem(m.relation, 'ما كان يشتغل', 'ما كانت تشتغل'))}</label>
                      <Combobox id={id('why')} search={false} custom="سبب آخر…" placeholder="— اختاري —" value={m.not_working_reason === STUDY_REASON ? '' : (m.not_working_reason || '')}
                        onChange={(v) => set('not_working_reason', v)} options={IDLE_REASONS.map((r) => ({ value: r, label: r }))} />
                    </div>
                    <div className="field"><label htmlFor={id('prev')}>شو كان {fem(m.relation, 'يشتغل', 'تشتغل')} قبل <span className="md-muted">(اختياري)</span></label><input id={id('prev')} value={m.previous_occupation || ''} onChange={inp('previous_occupation')} maxLength={150} /></div>
                  </div>
                </div>)}
              {/* التقاعد/المعونة: لـ«بيشتغل» و«ما بيشتغل» سوا — في ناس بيشتغلوا وإلهم تقاعد (قرار المستخدم 12-11)؛
                  مش للي بيدرس بس ولا للصغير */}
              {(shown.work || (!shown.study && !small)) && (
                <div className="field md-field md-pen money-field"><MoneyHint value={m.pension_amount} /><label htmlFor={id('pen')}>{dead ? <>{fem(m.relation, 'راتبه التقاعدي', 'راتبها التقاعدي')} — بيضلّ ياخدوه أهله بالشهر</> : 'راتب تقاعدي أو معونة بالشهر'} <span className="md-muted">(إذا في)</span></label><input id={id('pen')} value={m.pension_amount ?? ''} onChange={inp('pension_amount')} inputMode="numeric" dir="ltr" /></div>
              )}
              {/* مو عم يدرس: خلّص جامعة/معهد؟ */}
              {!shown.study && !small && (
                <div className="field md-field">
                  <span className="ff-lbl">الدراسة <span className="md-muted">(اختياري)</span></span>
                  <div className="md-seg md-seg-sm">
                    {['none', 'left', 'graduated'].map((k) => (
                      <button key={k} type="button" aria-pressed={m.education_level === k} className={m.education_level === k ? 'on' : ''}
                        onClick={() => setM((x) => ({ ...x, education_level: x.education_level === k ? '' : k, ...(k === 'left' || x.education_level === 'left' ? { education_notes: '' } : {}) }))}>
                        {k === 'none' ? fem(m.relation, 'ما درس', 'ما درست') : k === 'left' ? fem(m.relation, 'ترك المدرسة', 'تركت المدرسة') : fem(m.relation, 'متخرّج', 'متخرّجة')}</button>
                    ))}
                  </div>
                  {/* ترك المدرسة: لوين وصل (12-11) */}
                  {m.education_level === 'left' && (
                    <div className="field md-field">
                      <span className="ff-lbl">لوين {fem(m.relation, 'وصل', 'وصلت')}؟</span>
                      <div className="md-seg md-seg-sm md-grades" role="radiogroup" aria-label="لوين وصل">
                        {LEFT_GRADES.map(([v, l]) => (
                          <button key={v} type="button" role="radio" aria-checked={m.education_notes === v} className={m.education_notes === v ? 'on' : ''}
                            onClick={() => set('education_notes', m.education_notes === v ? '' : v)}>{l}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  {m.education_level === 'graduated' && (
                    <div className="md-row md-r-grad">
                      <div className="field">
                        <span className="ff-lbl">من</span>
                        <div className="md-seg">
                          {GRAD_KINDS.map((k) => (
                            <button key={k} type="button" aria-pressed={m.gradKind === k} className={m.gradKind === k ? 'on' : ''}
                              onClick={() => set('gradKind', m.gradKind === k ? '' : k)}>{k}</button>
                          ))}
                        </div>
                      </div>
                      <div className="field">
                        <label htmlFor={id('grb')}>شو الفرع</label>
                        <input id={id('grb')} value={m.gradBranch || ''} onChange={inp('gradBranch')} placeholder="مثلاً: هندسة مدنية، تمريض" maxLength={150} />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* ٣ — الصحة */}
          <section className="md-sec">
            <div className="md-st"><span className="md-n">3</span>الصحة</div>
            <div className="md-seg">
              <button type="button" aria-pressed={!m.has_chronic && !m.has_disability}
                className={!m.has_chronic && !m.has_disability ? 'on' : ''}
                onClick={() => setM((x) => ({ ...x, has_chronic: false, has_disability: false }))}>ما في شي</button>
              <button type="button" aria-pressed={!!m.has_chronic} className={m.has_chronic ? 'on' : ''} onClick={() => set('has_chronic', !m.has_chronic)}>مرض</button>
              <button type="button" aria-pressed={!!m.has_disability} className={m.has_disability ? 'on' : ''} onClick={() => set('has_disability', !m.has_disability)}>إعاقة</button>
            </div>
            {m.has_chronic && (
              <div className="md-row md-r-work">
                <div className="field"><label htmlFor={id('chn')}>شو المرض</label><input id={id('chn')} value={m.chronic_notes || ''} onChange={inp('chronic_notes')} placeholder="مثلاً: سكري وضغط" maxLength={300} /></div>
                <div className="field money-field"><label htmlFor={id('med')}>كلفة الدوا بالشهر</label><MoneyHint value={m.medication_cost} /><input id={id('med')} value={m.medication_cost ?? ''} onChange={inp('medication_cost')} inputMode="numeric" dir="ltr" placeholder="إذا معروفة" /></div>
              </div>
            )}
            {m.has_disability && (
              <div className="field md-field"><label htmlFor={id('dis')}>شو الإعاقة</label><input id={id('dis')} value={m.disability_notes || ''} onChange={inp('disability_notes')} placeholder="مثلاً: شلل نصفي" maxLength={300} /></div>
            )}
          </section>

          {/* ٤ — ملاحظة: ظاهرة دايماً آخر النافذة (طلب المستخدم 12-11) */}
          <section className="md-sec">
            <label className="md-st" htmlFor={id('nt')}><span className="md-n">4</span>ملاحظة <span className="md-muted">(اختياري)</span></label>
            <textarea id={id('nt')} className="md-note" rows={3} value={m.notes || ''} onChange={inp('notes')} maxLength={500}
                      placeholder={fem(m.relation, 'أيّ شي بدّك تتذكّريه عنه', 'أيّ شي بدّك تتذكّريه عنها')} />
          </section>
          {extra}
          {error && <div className="ff-row-error md-err" role="alert">{error}</div>}
        </div>

        <footer className="md-f">
          <button type="button" disabled={busy || !nameOk} onClick={() => save(false)}>{busy ? 'جارٍ الحفظ…' : mode === 'add' ? 'حفظ' : 'تمّ'}</button>
          {mode === 'add' && <button type="button" className="ff-btn-soft" disabled={busy || !nameOk} onClick={() => save(true)}>حفظ وإضافة فرد تاني</button>}
          <span className="md-grow" />
          {onRemove && <button type="button" className="ghost md-del" disabled={busy} onClick={onRemove}>حذف الفرد</button>}
          <button type="button" className="ghost" disabled={busy} onClick={onCancel}>إلغاء</button>
        </footer>
      </aside>
    </div>
  )
}

// ═══ المتوفون: سطر لكل واحد تحت البطاقات، مش مربع متل الأحياء (المستخدم 12-11: «المتوفي يظهر بمربع، مو هيك يكون») ═══
// items: [{ key, m, onClick }] — متل «متوفون» بصفحة الطلب
export function DeadMembers({ items }) {
  if (!items.length) return null
  return (
    <div className="mdl">
      <div className="mdl-h">متوفون</div>
      {items.map(({ key, m, onClick }) => (
        <button type="button" key={key} className="mdl-r" onClick={onClick}>
          <b>{m.name?.trim() || relationLabel(m)}</b>
          <span>{[relationLabel(m), m.birth_year && `مواليد ${m.birth_year}`, memberWork(m), m.death_cause && `الوفاة: ${m.death_cause}`].filter(Boolean).join(' · ')}</span>
        </button>
      ))}
    </div>
  )
}

// ═══ بطاقة فرد — بصفحة العيلة وبفتح ملف جديد ═══
export function MemberCard({ m, onClick, error, isNew, empty }) {
  const tags = []
  if (m.lives_separately) tags.push(['sep', fem(m.relation, 'ساكن لحاله', 'ساكنة لحالها')])
  if (m.has_chronic) tags.push(['sick', m.chronic_notes ? `مرض: ${m.chronic_notes}` : 'مرض'])
  if (m.has_disability) tags.push(['sick', 'إعاقة'])
  if (m.is_deceased) tags.push(['dead', fem(m.relation, 'متوفى', 'متوفاة') + (m.death_cause ? ` — ${m.death_cause}` : '')])
  if (m.requests_count > 0) tags.push(['req', `${m.requests_count} طلب`])
  return (
    <button type="button" className={`mc${m.is_deceased ? ' dead' : ''}${error ? ' err' : ''}${isNew ? ' new' : ''}${empty ? ' empty' : ''}`} onClick={onClick}>
      <span className="mc-nm">{m.name?.trim() || <span className="md-ph">{m.relation === 'head' ? 'رب الأسرة — اكتبي الاسم' : `${RELATIONS[m.relation]} — اكتبي الاسم`}</span>}</span>
      <WhoBadge m={m} />
      {memberSummary(m, { skipWho: true }) && <span className="mc-rl">{memberSummary(m, { skipWho: true })}</span>}
      {memberWork(m) && <span className="mc-ln">{memberWork(m)}</span>}
      {m.notes?.trim() && <span className="mc-note" title={m.notes}>ملاحظة: {m.notes.trim()}</span>}
      {tags.length > 0 && <span className="mc-tags">{tags.map(([c, t], i) => <span key={i} className={`mc-t ${c}`}>{t}</span>)}</span>}
      {error && <span className="mc-err">{error}</span>}
    </button>
  )
}
