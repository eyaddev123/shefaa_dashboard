import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, todayLocal, mobileError, cleanMobile } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import useDraft, { fmtDraftTime } from '../useDraft.js'
import MemberFields, { memberPayload } from '../components/family/MemberFields.jsx'
import { CoverCard, NumbersCard, SimilarCard } from '../components/family/FamilyAside.jsx'
import PropertyFields from '../components/family/PropertyFields.jsx'
import Combobox from '../components/Combobox.jsx'
import { CHILD_RELATIONS, RESOURCE_KINDS, PROPERTY_OWNERSHIP, DEFAULT_PROPERTY_KINDS, ageOf, coverFrom, familyNumbers, firstName, isWife, nextWife, renumberWives } from '../family-file.js'

// ═══ فتح ملف عائلة جديد — كل معلومة مرّة واحدة ═══
// الغلاف ومجاميع الدخل يتركّبان بالجنب؛ اسم الأب والأم للأولاد من الزوج والزوجة؛
// رقم الملف مقترح (التالي) والمسلسل يتبعه ما لم يُغيَّر.

let seq = 0
const key = () => `k${Date.now().toString(36)}${(seq++).toString(36)}`
const blankMember = (relation) => ({
  key: key(), relation, name: '', father_name: '', mother_name: '', birth_year: '',
  // الزوجان متزوجان والأولاد عزّاب افتراضياً — الموظفة تغيّر الاستثناء فقط
  marital_status: relation === 'head' || relation.startsWith('wife') ? 'married' : relation === 'son' || relation === 'daughter' ? 'single' : '',
  sons_count: '', daughters_count: '', occupation: '', monthly_wage: '', workplace: '',
  employment_status: null, previous_occupation: '', not_working_reason: '', pension_amount: '',
  lives_separately: false, fatherEdited: false, motherEdited: false,
})
const blankResource = () => ({ key: key(), source_kind: 'charity', name: '', relation: '', monthly_amount: '', notes: '' })
const blankProperty = () => ({ key: key(), kind: '', ownership: 'owned', monthly_rent: '', notes: '' })
const BLANK = () => ({
  form: {
    file_number: '', serial_no: '', serialEdited: false, opened_at: todayLocal(),
    family_card_no: '', family_card_date: '', civil_registry: '',
    current_address: '', previous_address: '', mobile: '', phone: '',
    applicant: 'head', applicant_other: '', applicant_phone: '', notes: '',
  },
  members: [blankMember('head'), blankMember('wife_1')],
  resources: [],
  properties: [],
})
// المسودة «فارغة» ما دام ما في شي كتبته الموظفة (الرقم المقترح والتاريخ لا يُحسبان)
const isEmptyDraft = (s) =>
  s.members.every((m) => !m.name.trim()) && s.resources.length === 0 && !(s.properties || []).length &&
  !['current_address', 'previous_address', 'mobile', 'phone', 'family_card_no', 'civil_registry', 'notes']
    .some((k) => String(s.form[k] || '').trim())

const APPLICANT_LABEL = { head: 'رب الأسرة', wife_1: 'الزوجة الأولى', wife_2: 'الزوجة الثانية',
  wife_3: 'الزوجة الثالثة', wife_4: 'الزوجة الرابعة', son: 'الابن', daughter: 'الابنة' }
const applicantValue = (m) => (m.relation === 'head' || isWife(m.relation) ? m.relation : m.key)
const isAdult = (m) => !CHILD_RELATIONS.has(m.relation) || (ageOf(m.birth_year) ?? 0) >= 18
// السطور التي تُرسل: كل سطر فيه اسم، ورب الأسرة دائماً (ليرجع خطأه لسطره)
const sentRows = (rows) => rows.filter((m) => m.name.trim() || m.relation === 'head')

export default function NewFamily() {
  const { role } = useRole()
  const navigate = useNavigate()
  const [state, setState] = useState(BLANK)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)            // { message, field, index }
  const [similar, setSimilar] = useState([])
  const errRef = useRef(null)
  const { form, members, resources } = state
  const properties = state.properties || []
  const [kinds, setKinds] = useState(DEFAULT_PROPERTY_KINDS)
  useEffect(() => { api.propertyKinds().then((r) => setKinds(r.kinds)).catch(() => {}) }, [])

  const { savedAt, restored, clearDraft } = useDraft('draft:new-family-v2', state,
    (d) => setState({ ...BLANK(), ...d }), isEmptyDraft)

  // رقم الملف التالي — إن لم تكن المسودة قد أتت برقم
  useEffect(() => {
    api.familyNextNumber().then(({ file_number }) => setState((s) => (s.form.file_number ? s
      : { ...s, form: { ...s.form, file_number, serial_no: s.form.serialEdited ? s.form.serial_no : file_number } })))
      .catch(() => {})
  }, [])

  const head = members.find((m) => m.relation === 'head')
  const wife1 = members.find((m) => m.relation === 'wife_1')
  const autoFather = firstName(head?.name)
  const autoMother = firstName(wife1?.name)

  // اسم مشابه بملف آخر — بعد توقّف الكتابة
  const headName = head?.name?.trim() || ''
  useEffect(() => {
    if (headName.split(/\s+/).length < 2) { setSimilar([]); return }
    const t = setTimeout(() => api.familySimilar(headName).then((r) => setSimilar(r.items || [])).catch(() => {}), 500)
    return () => clearTimeout(t)
  }, [headName])

  if (role !== 'officer') {
    return (
      <>
        <h2>فتح ملف عائلة جديد</h2>
        <div className="card"><p className="empty">فتح الملفات من صلاحية موظف الإدخال فقط.</p></div>
      </>
    )
  }

  // القيم الفعلية لسطر: الأولاد يأخذون اسم الأب/الأم تلقائياً ما لم تُعدَّل الخانة
  const effective = (m) => (!CHILD_RELATIONS.has(m.relation) ? m : {
    ...m,
    father_name: m.fatherEdited ? m.father_name : autoFather,
    mother_name: m.motherEdited ? m.mother_name : autoMother,
  })
  const effMembers = members.map(effective)
  const numbers = familyNumbers({ members: effMembers.filter((m) => m.name.trim()), resources, properties })
  const cover = coverFrom({ members: effMembers, ...form })

  const setForm = (k) => (e) => {
    const v = e.target.value
    setState((s) => {
      const f = { ...s.form, [k]: v }
      if (k === 'file_number' && !s.form.serialEdited) f.serial_no = v
      if (k === 'serial_no') f.serialEdited = true
      return { ...s, form: f }
    })
  }
  const setMember = (k) => (field, value) => setState((s) => ({
    ...s,
    members: s.members.map((m) => {
      if (m.key !== k) return m
      const next = { ...m, [field]: value }
      // أوّل كتابة بخانة الأب/الأم تفكّها عن التعبئة التلقائية
      if (field === 'father_name') next.fatherEdited = true
      if (field === 'mother_name') next.motherEdited = true
      return next
    }),
  }))
  // «+ زوجة» تأخذ الترتيب التالي الفارغ (الثانية، الثالثة، الرابعة)
  const addMember = (relation) => setState((s) => {
    const rel = relation === 'wife' ? nextWife(s.members) : relation
    if (!rel) return s
    // الزوجة الجديدة بعد آخر زوجة، لا في آخر القائمة بعد الأولاد
    const lastWife = s.members.map((m) => isWife(m.relation)).lastIndexOf(true)
    const at = rel.startsWith('wife') ? Math.max(lastWife, s.members.findIndex((m) => m.relation === 'head')) + 1 : s.members.length
    return { ...s, members: [...s.members.slice(0, at), blankMember(rel), ...s.members.slice(at)] }
  })
  const removeMember = (k) => setState((s) => ({ ...s, members: renumberWives(s.members.filter((m) => m.key !== k)) }))
  const setResource = (k, field) => (e) => setState((s) => ({
    ...s, resources: s.resources.map((r) => (r.key === k ? { ...r, [field]: e.target.value } : r)),
  }))
  const addResource = () => setState((s) => ({ ...s, resources: [...s.resources, blankResource()] }))
  const removeResource = (k) => setState((s) => ({ ...s, resources: s.resources.filter((r) => r.key !== k) }))
  const setProperty = (k, field) => (v) => setState((s) => ({
    ...s, properties: (s.properties || []).map((p) => (p.key === k ? { ...p, [field]: v?.target ? v.target.value : v } : p)),
  }))
  const addProperty = () => setState((s) => ({ ...s, properties: [...(s.properties || []), blankProperty()] }))
  const removeProperty = (k) => setState((s) => ({ ...s, properties: (s.properties || []).filter((p) => p.key !== k) }))

  const canAddWife = !!nextWife(members)
  const wifeNames = effMembers.filter((m) => isWife(m.relation) && m.name.trim()).map((m) => firstName(m.name))
  const applicantOptions = effMembers.filter((m) => m.name.trim() && isAdult(m))
  const applicantName = form.applicant === 'other'
    ? form.applicant_other
    : effMembers.find((m) => applicantValue(m) === form.applicant)?.name || ''

  const showError = (message, field, index = null) => {
    setErr({ message, field, index })
    requestAnimationFrame(() => errRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
  }

  const submit = async (thenStudy) => {
    setErr(null)
    const mErr = mobileError(form.mobile)
    if (mErr) return showError(`الجوال: ${mErr}`, 'mobile')
    if (!head?.name.trim()) return showError('اكتبي اسم رب الأسرة', 'members', members.indexOf(head))
    const rows = sentRows(effMembers)
    setBusy(true)
    try {
      const body = {
        file_number: form.file_number, serial_no: form.serial_no, opened_at: form.opened_at,
        family_card_no: form.family_card_no, family_card_date: form.family_card_date || null,
        civil_registry: form.civil_registry,
        current_address: form.current_address, previous_address: form.previous_address,
        mobile: cleanMobile(form.mobile), phone: form.phone,
        applicant_name: applicantName || null, applicant_phone: form.applicant_phone, notes: form.notes,
        members: rows.map(memberPayload),
        resources: resources.filter((r) => r.name.trim()).map((r) => ({
          source_kind: r.source_kind, name: r.name, relation: r.relation, monthly_amount: r.monthly_amount, notes: r.notes,
        })),
        properties: properties.filter((p) => p.kind.trim()).map((p) => ({
          kind: p.kind, ownership: p.ownership, monthly_rent: p.monthly_rent, notes: p.notes,
        })),
      }
      const created = await api.addFamily(body)
      clearDraft()
      navigate(thenStudy ? `/families/${created.id}/study/new` : `/families/${created.id}`)
    } catch (ex) {
      setBusy(false)
      const d = ex.data || {}
      // خطأ سطر فرد: نعيده لسطره بالشاشة (الخادم يعدّ السطور المرسلة وحدها)
      const m = /^members\.(\d+)\./.exec(d.field || '')
      const idx = m ? members.findIndex((x) => x.key === rows[Number(m[1])]?.key) : null
      showError(ex.message, d.field, idx)
    }
  }

  const discard = () => { clearDraft(); setState(BLANK()); setErr(null) }
  const fieldErr = (f) => (err && err.field === f ? 'ff-field-error' : '')

  return (
    <div className="ff-page">
      <div className="ff-head">
        <div>
          <p className="subtitle" style={{ margin: 0 }}><Link className="plain" to="/families">ملفات العائلات</Link> ‹ ملف جديد</p>
          <h2 style={{ margin: '2px 0 0' }}>فتح ملف عائلة جديد</h2>
          <p className="subtitle" style={{ margin: 0 }}>
            اكتبي كل معلومة مرّة وحدة — الغلاف والمجاميع بيطلعوا لحالهم
            {savedAt && !restored && <span className="draft-saved" style={{ marginInlineStart: 10 }}>يُحفظ تلقائياً ✓ {fmtDraftTime(savedAt)}</span>}
          </p>
        </div>
        <div className="ff-actions">
          <button type="button" className="ghost" disabled={busy} onClick={() => submit(false)}>حفظ وفتح الملف</button>
          <button type="button" disabled={busy} onClick={() => submit(true)}>{busy ? 'جارٍ الحفظ…' : 'حفظ ومتابعة للدراسة ←'}</button>
        </div>
      </div>

      {restored && (
        <div className="draft-bar">
          📝 استُعيدت مسودة محفوظة {savedAt && `(آخر حفظ ${fmtDraftTime(savedAt)})`}.
          <button type="button" onClick={discard}>تجاهل المسودة والبدء من جديد</button>
        </div>
      )}
      {err && <div className="ff-error-bar" role="alert" ref={errRef}>{err.message}</div>}

      <div className="ff-layout">
        <div className="ff-main">
          <section className="card" aria-labelledby="ff-s1">
            <h3 id="ff-s1" className="ff-sec-h"><span className="ff-num">1</span>بيانات الملف</h3>
            <p className="ff-sec-sub">رقم الملف مقترح (التالي بعد آخر ملف)، والمسلسل بيمشي معه — وفيكِ تغيّريهم</p>
            <div className="ff-grid4">
              <div className={`field ff-auto ${fieldErr('file_number')}`}>
                <label htmlFor="ff-fno">رقم الملف<span className="ff-tag">مقترح</span></label>
                <input id="ff-fno" value={form.file_number} onChange={setForm('file_number')} dir="ltr" required />
              </div>
              <div className="field">
                <label htmlFor="ff-ser">المسلسل</label>
                <input id="ff-ser" value={form.serial_no} onChange={setForm('serial_no')} dir="ltr" />
              </div>
              <div className={`field ${fieldErr('opened_at')}`}>
                <label htmlFor="ff-opn">تاريخ فتح الملف</label>
                <input id="ff-opn" type="date" value={form.opened_at} max={todayLocal()} onChange={setForm('opened_at')} />
              </div>
              <div className="field">
                <label htmlFor="ff-fcn">رقم البطاقة العائلية</label>
                <input id="ff-fcn" value={form.family_card_no} onChange={setForm('family_card_no')} dir="ltr" />
              </div>
              <div className={`field ${fieldErr('family_card_date')}`}>
                <label htmlFor="ff-fcd">تاريخ البطاقة</label>
                <input id="ff-fcd" type="date" value={form.family_card_date} max={todayLocal()} onChange={setForm('family_card_date')} />
              </div>
              <div className="field ff-span2">
                <label htmlFor="ff-reg">مكان ورقم القيد</label>
                <input id="ff-reg" value={form.civil_registry} onChange={setForm('civil_registry')} placeholder="مثال: داريا — 1245" />
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="ff-s2">
            <h3 id="ff-s2" className="ff-sec-h"><span className="ff-num">2</span>السكن والتواصل</h3>
            <p className="ff-sec-sub">الجوال هو رقم الواتساب اللي بتوصل عليه رسائل الجمعية</p>
            <div className="ff-grid4">
              <div className="field ff-span2">
                <label htmlFor="ff-adr">العنوان الحالي</label>
                <input id="ff-adr" value={form.current_address} onChange={setForm('current_address')} />
              </div>
              <div className="field ff-span2">
                <label htmlFor="ff-pad">العنوان في داريا سابقاً</label>
                <input id="ff-pad" value={form.previous_address} onChange={setForm('previous_address')} />
              </div>
              <div className={`field ${fieldErr('mobile')}`}>
                <label htmlFor="ff-mob">الجوال (واتساب)</label>
                <input id="ff-mob" value={form.mobile} onChange={setForm('mobile')} dir="ltr" placeholder="09XXXXXXXX" inputMode="tel" />
              </div>
              <div className={`field ${fieldErr('phone')}`}>
                <label htmlFor="ff-tel">هاتف أرضي</label>
                <input id="ff-tel" value={form.phone} onChange={setForm('phone')} dir="ltr" inputMode="tel" />
              </div>
              <div className="field">
                <label htmlFor="ff-app">مقدّم الطلب</label>
                <Combobox id="ff-app" search={false} value={form.applicant} onChange={(v) => setForm('applicant')({ target: { value: v } })}
                          options={[
                            ...(applicantOptions.some((m) => m.relation === 'head') ? [] : [{ value: 'head', label: 'رب الأسرة' }]),
                            ...applicantOptions.map((m) => ({ value: applicantValue(m), label: `${APPLICANT_LABEL[m.relation] || 'فرد'} — ${firstName(m.name)}` })),
                            { value: 'other', label: 'شخص من خارج العائلة…' },
                          ]} />
              </div>
              <div className={`field ${fieldErr('applicant_phone')}`}>
                <label htmlFor="ff-apt">هاتف مقدّم الطلب</label>
                <input id="ff-apt" value={form.applicant_phone} onChange={setForm('applicant_phone')} dir="ltr"
                       placeholder="إذا غير الجوال" inputMode="tel" />
              </div>
              {form.applicant === 'other' && (
                <div className="field ff-span2">
                  <label htmlFor="ff-apo">اسم مقدّم الطلب</label>
                  <input id="ff-apo" value={form.applicant_other} onChange={setForm('applicant_other')} />
                </div>
              )}
            </div>
          </section>

          <section className="card" aria-labelledby="ff-s3">
            <div className="ff-sec-row">
              <div>
                <h3 id="ff-s3" className="ff-sec-h"><span className="ff-num">3</span>أفراد العائلة</h3>
                <p className="ff-sec-sub">اسم الأب والأم للأولاد بيتعبّوا من الزوج والزوجة — عدّليهم إذا اختلفوا</p>
              </div>
              <div className="ff-add-row">
                <button type="button" className="ff-btn-soft" onClick={() => addMember('son')}>+ ابن</button>
                <button type="button" className="ff-btn-soft" onClick={() => addMember('daughter')}>+ ابنة</button>
                {canAddWife && <button type="button" className="ff-btn-soft" onClick={() => addMember('wife')}>+ زوجة</button>}
                <button type="button" className="ff-btn-soft" onClick={() => addMember('other')}>+ فرد آخر</button>
              </div>
            </div>
            <div className="ff-members">
              {members.map((m, i) => {
                const isChild = CHILD_RELATIONS.has(m.relation)
                return (
                  <MemberFields key={m.key} idx={i} m={effective(m)}
                    auto={{ father: isChild && !m.fatherEdited && !!autoFather, mother: isChild && !m.motherEdited && !!autoMother }}
                    onChange={setMember(m.key)} motherOptions={wifeNames}
                    onRemove={m.relation === 'head' ? null : () => removeMember(m.key)}
                    error={err && err.index === i ? err.message : null} />
                )
              })}
            </div>
          </section>

          <section className="card" aria-labelledby="ff-s4">
            <h3 id="ff-s4" className="ff-sec-h"><span className="ff-num">4</span>موارد الأسرة</h3>
            <p className="ff-sec-sub">أي مساعدة ثابتة بتجي العائلة من جمعية أو من قريب — بتنحسب بالمجموع وبتطلع بالدراسة لحالها</p>
            <ResourcesEditor resources={resources} onChange={setResource} onRemove={removeResource} />
            <button type="button" className="ff-btn-soft" onClick={addResource}>+ مورد</button>
          </section>

          <section className="card" aria-labelledby="ff-s4b">
            <h3 id="ff-s4b" className="ff-sec-h"><span className="ff-num">5</span>الأملاك</h3>
            <p className="ff-sec-sub">بيت، محل، أرض… ملك إله أو لسا مع الورثة. وإذا مأجّر، إيجاره بيدخل بدخل العائلة</p>
            <PropertiesEditor properties={properties} kinds={kinds} onChange={setProperty} onRemove={removeProperty} />
            <button type="button" className="ff-btn-soft" onClick={addProperty}>+ ملك</button>
          </section>

          <section className="card ff-cta" aria-labelledby="ff-s5">
            <div>
              <h3 id="ff-s5" className="ff-sec-h"><span className="ff-num">6</span>الدراسة الاجتماعية</h3>
              <p className="ff-sec-sub" style={{ margin: 0 }}>السكن، الأولاد المنتجون، الأملاك، واقتراح لجنة الدراسة. تنضاف هلق أو بعدين من صفحة الملف</p>
            </div>
            <button type="button" disabled={busy} onClick={() => submit(true)}>حفظ ومتابعة للدراسة ←</button>
          </section>

          <div className="ff-foot">
            <button type="button" className="ghost" onClick={() => navigate('/families')}>إلغاء (تبقى المسودة محفوظة)</button>
          </div>
        </div>

        <aside className="ff-aside" aria-label="ملخص الملف">
          <CoverCard cover={cover} />
          <NumbersCard n={numbers}
            note={[numbers.pensions > 0 && 'الدخل فيه رواتب تقاعدية', numbers.propertyRent > 0 && 'وإيجار أملاك',
              members.some((m) => m.lives_separately) && 'الساكن لحاله ما بينحسب أجره — بتحدّد الدراسة قدّيش بيساعد']
              .filter(Boolean).join(' · ') || null} />
          <SimilarCard items={similar} />
        </aside>
      </div>
    </div>
  )
}

// موارد قابلة للتعديل — للفتح (حالة محلّية)
export function ResourcesEditor({ resources, onChange, onRemove }) {
  if (resources.length === 0) return <p className="ff-empty">ما في موارد — اضغطي «+ مورد» إذا العائلة بتاخد مساعدة ثابتة</p>
  return (
    <div className="ff-resources">
      {resources.map((r, i) => (
        <div key={r.key} className="ff-res-row">
          <div className="field">
            <label htmlFor={`r${i}-k`}>من</label>
            <Combobox id={`r${i}-k`} search={false} value={r.source_kind} onChange={(v) => onChange(r.key, 'source_kind')({ target: { value: v } })}
                      options={Object.entries(RESOURCE_KINDS).map(([value, label]) => ({ value, label }))} />
          </div>
          <div className="field">
            <label htmlFor={`r${i}-n`}>الاسم</label>
            <input id={`r${i}-n`} value={r.name} onChange={onChange(r.key, 'name')} />
          </div>
          <div className="field">
            <label htmlFor={`r${i}-r`}>القرابة</label>
            <input id={`r${i}-r`} value={r.source_kind === 'person' ? r.relation || '' : ''} disabled={r.source_kind !== 'person'}
                   onChange={onChange(r.key, 'relation')} placeholder={r.source_kind === 'person' ? 'أخو الزوج…' : '—'} />
          </div>
          <div className="field">
            <label htmlFor={`r${i}-a`}>المبلغ الشهري</label>
            <input id={`r${i}-a`} value={r.monthly_amount ?? ''} onChange={onChange(r.key, 'monthly_amount')} dir="ltr" inputMode="numeric" />
          </div>
          <div className="field">
            <label htmlFor={`r${i}-x`}>ملاحظات</label>
            <input id={`r${i}-x`} value={r.notes || ''} onChange={onChange(r.key, 'notes')} />
          </div>
          <button type="button" className="ff-icon-btn" onClick={() => onRemove(r.key)} aria-label="حذف المورد">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>
          </button>
        </div>
      ))}
    </div>
  )
}

// الأملاك قابلة للتعديل — للفتح (حالة محلّية). النوع والملكية قائمتان، و«نوع آخر…» أسفل قائمة النوع
export function PropertiesEditor({ properties, kinds, onChange, onRemove }) {
  if (properties.length === 0) return <p className="ff-empty">ما في أملاك — اضغطي «+ ملك» إذا العائلة بتملك بيت أو محل أو أرض</p>
  return (
    <div className="ff-resources">
      {properties.map((p, i) => (
        <PropertyFields key={p.key} idx={i} p={p} kinds={kinds} set={(field) => onChange(p.key, field)} onRemove={() => onRemove(p.key)} />
      ))}
    </div>
  )
}

