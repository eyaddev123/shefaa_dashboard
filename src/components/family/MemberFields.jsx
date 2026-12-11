import { ageOf, CHILD_RELATIONS, MINOR_AGE, WITH_CHILDREN, isFemale, EMPLOYMENT, NOT_WORKING_REASONS, EDUCATION_LEVELS } from '../../family-file.js'
import { RELATIONS } from '../../api.js'
import Combobox from '../Combobox.jsx'
import MoneyHint from '../MoneyHint.jsx'

// ═══ سطر فرد بشكل ورقة «عائلة المريض» — سطران (وثالث للابن المتزوج) ═══
// m: قيم الفرد الفعلية (اسم الأب/الأم بعد التعبئة التلقائية)
// auto: { father, mother } — الخانتان تعبّتا من الزوج والزوجة (إطار منقّط ووسم «تلقائي»)
// onChange(field, value) · onRemove (اختياري) · error: رسالة الخادم لهذا السطر

const MARITAL = {
  single: ['أعزب', 'عزباء'], married: ['متزوج', 'متزوجة'],
  divorced: ['مطلّق', 'مطلّقة'], widowed: ['أرمل', 'أرملة'],
}
const maritalText = (k, rel) => MARITAL[k]?.[isFemale(rel) ? 1 : 0] || k
// أفراد يُختار نوعهم من «+ فرد آخر» — الزوج والزوجتان والأبناء لهم أزرارهم
export const OTHER_RELATIONS = ['father', 'mother', 'other']

// motherOptions: أسماء الزوجات الأولى — تُقترح بخانة «اسم الأم» حين للأب أكثر من زوجة
export default function MemberFields({ m, idx, auto = {}, onChange, onRemove, error, relationLocked, motherOptions = [] }) {
  const id = (k) => `m${idx}-${k}`
  const set = (k) => (e) => onChange(k, e.target.type === 'checkbox' ? e.target.checked : e.target.value)
  const isChild = CHILD_RELATIONS.has(m.relation)
  const age = ageOf(m.birth_year)
  const minor = isChild && age != null && age < MINOR_AGE
  const withCounts = isChild && !minor && WITH_CHILDREN.has(m.marital_status)
  const canPickRelation = !relationLocked && (isChild || OTHER_RELATIONS.includes(m.relation))
  const relOptions = isChild ? ['son', 'daughter'] : OTHER_RELATIONS

  return (
    <div className={`ff-mrow${error ? ' has-error' : ''}`} data-member-row={idx}>
      <div className="ff-l1">
        {canPickRelation
          ? (
            <div className="field">
              <label htmlFor={id('rel')}>القرابة</label>
              <Combobox id={id('rel')} search={false} value={m.relation} onChange={(v) => onChange('relation', v)}
                        options={relOptions.map((r) => ({ value: r, label: RELATIONS[r] }))} />
            </div>)
          : <div className="ff-rel">{m.relation === 'head' ? 'رب الأسرة' : RELATIONS[m.relation]}</div>}
        <div className="field">
          <label htmlFor={id('name')}>{isChild ? 'الاسم' : 'الاسم الكامل'}</label>
          <input id={id('name')} value={m.name || ''} onChange={set('name')}
                 placeholder={isChild ? 'الاسم الأول' : 'الاسم الثلاثي'} />
        </div>
        <div className={`field${auto.father ? ' ff-auto' : ''}`}>
          <label htmlFor={id('father')}>اسم الأب{auto.father && <span className="ff-tag">تلقائي</span>}</label>
          <input id={id('father')} value={m.father_name || ''} onChange={set('father_name')} />
        </div>
        <div className={`field${auto.mother ? ' ff-auto' : ''}`}>
          <label htmlFor={id('mother')}>اسم الأم{auto.mother && <span className="ff-tag">تلقائي</span>}</label>
          {/* أكثر من زوجة: الأم تُختار من أسمائهنّ، و«اسم آخر» يفتح الخانة */}
          {isChild && motherOptions.length > 1
            ? <Combobox id={id('mother')} search={false} custom="اسم آخر…" placeholder="— اختاري —"
                        value={m.mother_name || ''} onChange={(v) => onChange('mother_name', v)}
                        options={motherOptions.map((n) => ({ value: n, label: n }))} />
            : <input id={id('mother')} value={m.mother_name || ''} onChange={set('mother_name')} />}
        </div>
        <div className="field">
          <label htmlFor={id('by')}>التولّد</label>
          <input id={id('by')} value={m.birth_year || ''} onChange={set('birth_year')} inputMode="numeric"
                 dir="ltr" placeholder="سنة" maxLength={4} />
        </div>
        {onRemove
          ? <button type="button" className="ff-icon-btn" onClick={onRemove} aria-label={`حذف ${m.name || 'الفرد'}`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
            </button>
          : <span />}
      </div>

      <div className="ff-l2">
        <div className="ff-age">{age != null ? `${age} سنة` : ''}</div>
        <div className="field">
          <label htmlFor={id('ms')}>الوضع الاجتماعي</label>
          {minor
            ? <div className="ff-readonly">{isFemale(m.relation) ? 'عزباء' : 'أعزب'} (قاصر)</div>
            : (
              <Combobox id={id('ms')} search={false} placeholder="— اختر —" value={m.marital_status || ''}
                        onChange={(v) => onChange('marital_status', v)}
                        options={Object.keys(MARITAL).map((k) => ({ value: k, label: maritalText(k, m.relation) }))} />)}
        </div>
        {/* الشغل: يعمل ⇒ المهنة والأجر ومكان العمل · لا يعمل ⇒ شو كان يعمل وليش والتقاعد */}
        {minor ? <span /> : (
          <div className="field">
            <span className="ff-lbl" id={id('emp-l')}>الشغل</span>
            <div className="ff-seg ff-seg-sm" role="group" aria-labelledby={id('emp-l')}>
              {Object.entries(EMPLOYMENT).map(([k, v]) => (
                <button key={k} type="button" aria-pressed={m.employment_status === k} className={m.employment_status === k ? 'on' : ''}
                        onClick={() => onChange('employment_status', m.employment_status === k ? null : k)}>{v}</button>
              ))}
            </div>
          </div>)}
        {minor ? <><span /><span /><span /></> : m.employment_status === 'not_working' ? (
          <>
            <div className="field">
              <label htmlFor={id('prev')}>شو كان يعمل</label>
              <input id={id('prev')} value={m.previous_occupation || ''} onChange={set('previous_occupation')} />
            </div>
            <div className="field">
              <label htmlFor={id('why')}>ليش ما بيعمل</label>
              <Combobox id={id('why')} search={false} custom="سبب آخر…" placeholder="— اختاري —"
                        value={m.not_working_reason || ''} onChange={(v) => onChange('not_working_reason', v)}
                        options={NOT_WORKING_REASONS.map((r) => ({ value: r, label: r }))} />
            </div>
            <div className="field money-field">
              <label htmlFor={id('pen')}>تقاعد / معونة</label>
              <MoneyHint value={m.pension_amount} />
              <input id={id('pen')} value={m.pension_amount ?? ''} onChange={set('pension_amount')} inputMode="numeric" dir="ltr" placeholder="إذا في" />
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor={id('occ')}>المهنة</label>
              <input id={id('occ')} value={m.occupation || ''} onChange={set('occupation')} />
            </div>
            <div className="field money-field">
              <label htmlFor={id('wage')}>الراتب الشهري</label>
              <MoneyHint value={m.monthly_wage} />
              <input id={id('wage')} value={m.monthly_wage ?? ''} onChange={set('monthly_wage')} inputMode="numeric" dir="ltr" />
            </div>
            <div className="field">
              <label htmlFor={id('wp')}>مكان العمل / ملاحظات</label>
              <input id={id('wp')} value={m.workplace || ''} onChange={set('workplace')} />
            </div>
          </>
        )}
      </div>

      {withCounts && (
        <div className="ff-l3">
          <span className="ff-spacer" />
          <div className="field">
            <label htmlFor={id('sc')}>عدد الصبيان</label>
            <input id={id('sc')} value={m.sons_count ?? ''} onChange={set('sons_count')} inputMode="numeric" dir="ltr" />
          </div>
          <div className="field">
            <label htmlFor={id('dc')}>عدد البنات</label>
            <input id={id('dc')} value={m.daughters_count ?? ''} onChange={set('daughters_count')} inputMode="numeric" dir="ltr" />
          </div>
          <label className="ff-check">
            <input type="checkbox" checked={!!m.lives_separately} onChange={set('lives_separately')} />
            ساكن لحاله — أجره ما بينحسب على البيت
          </label>
        </div>
      )}
      <CaseDetailFields m={m} id={id} onChange={onChange} />
      {error && <div className="ff-row-error" role="alert">{error}</div>}
    </div>
  )
}

// ═══ الدراسة والصحة (case-details) — سطر تحت الشغل، والوصف بيطلع لمّا تنعلَّم الخانة ═══
// مشتركة بين فتح الملف وإضافة فرد وتعديله (PersonDetail)
export function CaseDetailFields({ m, id, onChange }) {
  const set = (k) => (e) => onChange(k, e.target.value)
  const toggle = (k) => onChange(k, !m[k])
  const studies = m.education_level && m.education_level !== 'none'
  return (
    <>
      <div className="ff-l4">
        <div className="ff-l4-h">الدراسة والصحة</div>
        <div className="field">
          <label htmlFor={id('edu')}>الدراسة</label>
          <Combobox id={id('edu')} search={false} placeholder="— مو محدّد —" value={m.education_level || ''}
                    onChange={(v) => onChange('education_level', v)}
                    options={Object.entries(EDUCATION_LEVELS).map(([k, v]) => ({ value: k, label: v }))} />
        </div>
        <div className="field">
          <label htmlFor={id('edun')}>{studies ? 'وين / شو بيدرس' : 'تفاصيل الدراسة'}</label>
          <input id={id('edun')} value={m.education_notes || ''} onChange={set('education_notes')} disabled={!studies}
                 placeholder={studies ? 'مثلاً: هندسة سنة تانية' : ''} />
        </div>
        <div className="field">
          <span className="ff-lbl" id={id('h-l')}>الصحة</span>
          <div className="ff-seg ff-seg-sm" role="group" aria-labelledby={id('h-l')}>
            <button type="button" aria-pressed={!!m.has_chronic} className={m.has_chronic ? 'on' : ''} onClick={() => toggle('has_chronic')}>مرض</button>
            <button type="button" aria-pressed={!!m.has_disability} className={m.has_disability ? 'on' : ''} onClick={() => toggle('has_disability')}>إعاقة</button>
            <button type="button" aria-pressed={!!m.is_deceased} className={m.is_deceased ? 'on dead' : ''} onClick={() => toggle('is_deceased')}>{isFemale(m.relation) ? 'متوفاة' : 'متوفى'}</button>
          </div>
        </div>
      </div>
      {(m.has_chronic || m.has_disability || m.is_deceased) && (
        <div className="ff-l5">
          <span className="ff-spacer" />
          {m.has_chronic && <>
            <div className="field">
              <label htmlFor={id('chn')}>شو المرض</label>
              <input id={id('chn')} value={m.chronic_notes || ''} onChange={set('chronic_notes')} placeholder="مثلاً: سكري وضغط" maxLength={300} />
            </div>
            <div className="field">
              <label htmlFor={id('med')}>كلفة الدوا بالشهر</label>
              <input id={id('med')} value={m.medication_cost ?? ''} onChange={set('medication_cost')} inputMode="numeric" dir="ltr" placeholder="إذا معروفة" />
            </div>
          </>}
          {m.has_disability && (
            <div className="field">
              <label htmlFor={id('dis')}>شو الإعاقة</label>
              <input id={id('dis')} value={m.disability_notes || ''} onChange={set('disability_notes')} placeholder="مثلاً: شلل نصفي" maxLength={300} />
            </div>
          )}
          {m.is_deceased && (
            <div className="field">
              <label htmlFor={id('death')}>سبب الوفاة <span className="muted">(اختياري)</span></label>
              <input id={id('death')} value={m.death_cause || ''} onChange={set('death_cause')} placeholder="مثلاً: جلطة، حادث" maxLength={200} />
            </div>
          )}
        </div>
      )}
    </>
  )
}

// قيم الدراسة والصحة المرسلة للخادم
export function caseDetailPayload(m) {
  const num = (v) => (v == null || v === '' ? null : Number(String(v).replace(/[,\s]/g, '')))
  return {
    education_level: m.education_level || null,
    education_notes: m.education_notes || null,
    has_chronic: !!m.has_chronic,
    chronic_notes: m.chronic_notes || null,
    medication_cost: num(m.medication_cost),
    has_disability: !!m.has_disability,
    disability_notes: m.disability_notes || null,
    is_deceased: !!m.is_deceased,
    death_cause: m.is_deceased ? (m.death_cause || null) : null,
  }
}

// القيم المرسلة للخادم من سطر — أرقام لا نصوص، والفارغ null
export function memberPayload(m) {
  const num = (v) => (v == null || v === '' ? null : Number(String(v).replace(/[,\s]/g, '')))
  return {
    relation: m.relation,
    name: m.name,
    father_name: m.father_name || null,
    mother_name: m.mother_name || null,
    birth_year: num(m.birth_year),
    marital_status: m.marital_status || null,
    sons_count: num(m.sons_count),
    daughters_count: num(m.daughters_count),
    employment_status: m.employment_status || null,
    occupation: m.occupation || null,
    monthly_wage: num(m.monthly_wage),
    workplace: m.workplace || null,
    previous_occupation: m.previous_occupation || null,
    not_working_reason: m.not_working_reason || null,
    pension_amount: num(m.pension_amount),
    lives_separately: !!m.lives_separately,
    national_id: m.national_id ? String(m.national_id).trim() || null : null,
    notes: m.notes ? String(m.notes).trim() || null : null,
    ...caseDetailPayload(m),
  }
}
