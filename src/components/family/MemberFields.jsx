import { ageOf, CHILD_RELATIONS, MINOR_AGE, WITH_CHILDREN, isFemale, EMPLOYMENT, NOT_WORKING_REASONS } from '../../family-file.js'
import { RELATIONS } from '../../api.js'
import Combobox from '../Combobox.jsx'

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
            <div className="field">
              <label htmlFor={id('pen')}>تقاعد / معونة</label>
              <input id={id('pen')} value={m.pension_amount ?? ''} onChange={set('pension_amount')} inputMode="numeric" dir="ltr" placeholder="إذا في" />
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor={id('occ')}>المهنة</label>
              <input id={id('occ')} value={m.occupation || ''} onChange={set('occupation')} />
            </div>
            <div className="field">
              <label htmlFor={id('wage')}>الراتب الشهري</label>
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
      {error && <div className="ff-row-error" role="alert">{error}</div>}
    </div>
  )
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
  }
}
