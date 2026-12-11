import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, todayLocal, mobileError, cleanMobile } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import useDraft, { fmtDraftTime } from '../useDraft.js'
import { memberPayload } from '../components/family/MemberFields.jsx'
import MemberDrawer, { MemberCard, DeadMembers, relationChoices } from '../components/family/MemberDrawer.jsx'
import { SimilarCard } from '../components/family/FamilyAside.jsx'
import Combobox from '../components/Combobox.jsx'
import { CHILD_RELATIONS, ageOf, firstName, isWife, nextWife, renumberWives, FATHER_STATUS, joinName, guessFirst, splitHeadName } from '../family-file.js'

// ═══ فتح ملف عائلة جديد — كل معلومة مرّة واحدة ═══
// اسم الأب والأم للأولاد من الزوج والزوجة (الغلاف والمجاميع أُزيلا — study-assets)؛
// رقم الملف مقترح (التالي) والمسلسل يتبعه ما لم يُغيَّر.

let seq = 0
const key = () => `k${Date.now().toString(36)}${(seq++).toString(36)}`
const blankMember = (relation) => ({
  key: key(), relation, name: '', father_name: '', mother_name: '', birth_year: '',
  // first/surname: أجزاء الاسم (رب الأسرة بتلات خانات، والولد اسمه الأول بس) — nameEdited: الاسم الكامل بالإيد
  first: '', surname: '', nameEdited: false,
  // الزوجان متزوجان والأولاد عزّاب افتراضياً — الموظفة تغيّر الاستثناء فقط
  marital_status: relation === 'head' || relation.startsWith('wife') ? 'married' : relation === 'son' || relation === 'daughter' ? 'single' : '',
  sons_count: '', daughters_count: '', occupation: '', monthly_wage: '', workplace: '',
  employment_status: null, previous_occupation: '', not_working_reason: '', pension_amount: '',
  education_level: '', education_notes: '', has_chronic: false, chronic_notes: '', medication_cost: '',
  has_disability: false, disability_notes: '', is_deceased: false, death_cause: '',
  lives_separately: false, fatherEdited: false, motherEdited: false,
})
const BLANK = () => ({
  form: {
    file_number: '', serial_no: '', serialEdited: false, opened_at: todayLocal(),
    family_card_no: '', family_card_date: '', civil_registry: '',
    current_address: '', previous_address: '', mobile: '', phone: '', other_phone: '', other_phone_name: '',
    applicant: 'head', applicant_other: '', applicant_phone: '', notes: '',
    father_status: '', father_status_year: '', father_status_notes: '',
  },
  members: [blankMember('head'), blankMember('wife_1')],
})
// المسودة «فارغة» ما دام ما في شي كتبته الموظفة (الرقم المقترح والتاريخ لا يُحسبان)
const isEmptyDraft = (s) =>
  s.members.every((m) => !m.name.trim()) &&
  !['current_address', 'previous_address', 'mobile', 'phone', 'other_phone', 'other_phone_name', 'family_card_no', 'civil_registry', 'notes']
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
  // النافذة الجانبية: { key } لفرد موجود، أو { relation } لفرد جديد؛ n يتغيّر بعد «حفظ وإضافة تاني»
  const [drawer, setDrawer] = useState(null)
  const errRef = useRef(null)
  // المساعدات والأملاك صارت بالدراسة (study-assets) — فتح الملف بلاها
  const { form, members } = state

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
  // الكنية من خانة رب الأسرة (ومسودة قديمة بلا خانات ⇒ تخمين من اسمه)
  const headParts = head?.first != null && head.first !== '' ? { first: head.first, surname: head.surname || '' } : splitHeadName(head?.name)
  const autoFather = headParts.first || guessFirst(head?.name)
  const familySurname = headParts.surname || ''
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
  // والاسم الكامل للولد بيتبع رب الأسرة كمان: «عمر» + اسم الأب + الكنية
  const effective = (m) => {
    if (!CHILD_RELATIONS.has(m.relation)) return m
    const father = m.fatherEdited ? m.father_name : autoFather
    return {
      ...m,
      father_name: father,
      mother_name: m.motherEdited ? m.mother_name : autoMother,
      name: m.nameEdited || !m.first ? m.name : joinName(m.first, father, familySurname),
    }
  }
  const effMembers = members.map(effective)

  const setForm = (k) => (e) => {
    const v = e.target.value
    setState((s) => {
      const f = { ...s.form, [k]: v }
      if (k === 'file_number' && !s.form.serialEdited) f.serial_no = v
      if (k === 'serial_no') f.serialEdited = true
      return { ...s, form: f }
    })
  }
  // حفظ فرد من النافذة: موجود ⇒ مكانه، جديد ⇒ الزوجة بعد آخر زوجة والباقي بالآخر
  const putMember = (k, m) => setState((s) => {
    const row = { ...m, key: k || key() }
    // الأولاد: اسم الأب/الأم التلقائي ما بينحفظ كقيمة — بيضل يتبع الزوج والزوجة لحدّ ما ينعدّل
    if (CHILD_RELATIONS.has(row.relation)) {
      if (!row.fatherEdited) row.father_name = ''
      if (!row.motherEdited) row.mother_name = ''
    }
    if (k) return { ...s, members: renumberWives(s.members.map((x) => (x.key === k ? row : x))) }
    const lastWife = s.members.map((x) => isWife(x.relation)).lastIndexOf(true)
    const at = isWife(row.relation) ? Math.max(lastWife, s.members.findIndex((x) => x.relation === 'head')) + 1 : s.members.length
    return { ...s, members: renumberWives([...s.members.slice(0, at), row, ...s.members.slice(at)]) }
  })
  const removeMember = (k) => setState((s) => ({ ...s, members: renumberWives(s.members.filter((m) => m.key !== k)) }))
  const relationsFor = relationChoices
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
        other_phone: form.other_phone || null, other_phone_name: form.other_phone_name || null,
        applicant_name: applicantName || null, applicant_phone: form.applicant_phone, notes: form.notes,
        father_status: form.father_status || null,
        father_status_year: form.father_status && form.father_status !== 'present' && form.father_status_year ? Number(form.father_status_year) : null,
        father_status_notes: form.father_status && form.father_status !== 'present' ? form.father_status_notes || null : null,
        surname: familySurname || null,
        members: rows.map(memberPayload),
      }
      const created = await api.addFamily(body)
      clearDraft()
      // نموذج العيلة الجديدة بيتبدّل بملف العيلة (replace) فـ«رجوع» ما بيرجّع للنموذج؛
      // ومع «وبعدها الدراسة» الدراسة بتنفتح فوق الملف، فبعد حفظها منرجع للملف
      navigate(`/families/${created.id}`, { replace: true })
      if (thenStudy) navigate(`/families/${created.id}/study/new`)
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
            اكتبي كل معلومة مرّة وحدة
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
              {/* وضع الأب: على العائلة — بأغلب حالات الوفاة أو الغياب الأب مو مسجّل بالأفراد */}
              <div className={`field ${fieldErr('father_status')}`}>
                <label htmlFor="ff-fst">وضع الأب</label>
                <Combobox id="ff-fst" search={false} placeholder="— مو محدّد —" value={form.father_status}
                          onChange={(v) => setForm('father_status')({ target: { value: v } })}
                          options={Object.entries(FATHER_STATUS).map(([v, t]) => ({ value: v, label: t }))} />
              </div>
              {form.father_status && form.father_status !== 'present' && <>
                <div className={`field ${fieldErr('father_status_year')}`}>
                  <label htmlFor="ff-fsy">من سنة</label>
                  <input id="ff-fsy" value={form.father_status_year} onChange={setForm('father_status_year')} dir="ltr" inputMode="numeric" maxLength={4} />
                </div>
                <div className="field ff-span2">
                  <label htmlFor="ff-fsn">ملاحظة عن الأب</label>
                  <input id="ff-fsn" value={form.father_status_notes} onChange={setForm('father_status_notes')} placeholder="مثلاً: توفّي بحادث" maxLength={300} />
                </div>
              </>}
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
                <label htmlFor="ff-mob">الموبايل (واتساب)</label>
                <input id="ff-mob" value={form.mobile} onChange={setForm('mobile')} dir="ltr" placeholder="09XXXXXXXX" inputMode="tel" />
              </div>
              <div className={`field ${fieldErr('phone')}`}>
                <label htmlFor="ff-tel">الهاتف الأرضي</label>
                <input id="ff-tel" value={form.phone} onChange={setForm('phone')} dir="ltr" inputMode="tel" />
              </div>
              <div className={`field ${fieldErr('other_phone')}`}>
                <label htmlFor="ff-oph">رقم آخر</label>
                <input id="ff-oph" value={form.other_phone} onChange={setForm('other_phone')} dir="ltr" inputMode="tel" />
              </div>
              <div className={`field ${fieldErr('other_phone_name')}`}>
                <label htmlFor="ff-opn">رقم مين؟</label>
                <input id="ff-opn" value={form.other_phone_name} onChange={setForm('other_phone_name')} placeholder="مثلاً: أخوه أبو محمد" maxLength={100} />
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
              <button type="button" onClick={() => setDrawer({ relation: 'son', n: 0 })}>+ إضافة فرد</button>
            </div>
            <div className="mc-grid">
              {members.map((m, i) => (m.is_deceased ? null :
                <MemberCard key={m.key} m={effective(m)} empty={!m.name.trim()}
                  error={err && err.index === i ? err.message : null}
                  onClick={() => setDrawer({ key: m.key })} />
              ))}
              <button type="button" className="mc mc-add" onClick={() => setDrawer({ relation: 'son', n: 0 })}>
                <span className="mc-add-t">+ إضافة فرد</span><span className="mc-add-s">ابن، ابنة، زوجة، أب، أم…</span>
              </button>
            </div>
            <DeadMembers items={members.filter((m) => m.is_deceased).map((m) => ({ key: m.key, m: effective(m), onClick: () => setDrawer({ key: m.key }) }))} />
            {err && members[err.index]?.is_deceased && <div className="ff-row-error" role="alert">{members[err.index].name}: {err.message}</div>}
            {drawer && (() => {
              const cur = drawer.key ? members.find((x) => x.key === drawer.key) : null
              const idx = cur ? members.indexOf(cur) : -1
              const initial = cur ? effective(cur) : blankMember(drawer.relation)
              const others = members.filter((x) => x.key !== drawer.key)
              const relations = !cur ? relationsFor(others, null)
                : cur.relation === 'head' ? [] : relationsFor(others, cur.relation)
              return (
                <MemberDrawer key={drawer.key || `new-${drawer.n}`} initial={{ ...initial, fatherEdited: cur?.fatherEdited, motherEdited: cur?.motherEdited }}
                  mode={cur ? 'edit' : 'add'} familyLabel={drawer.saved?.length ? <span className="md-saved">✓ انضاف: {drawer.saved.join('، ')}</span> : 'ملف جديد'}
                  parents={{ father: autoFather, mother: autoMother }} surname={familySurname} motherOptions={wifeNames} relations={relations}
                  error={cur && err && err.index === idx ? err.message : null}
                  onRemove={cur && cur.relation !== 'head' ? () => { removeMember(cur.key); setDrawer(null) } : null}
                  onCancel={() => setDrawer(null)}
                  onSave={(m, { again }) => {
                    putMember(cur?.key, m)
                    if (err && err.index === idx) setErr(null)
                    setDrawer(again ? { relation: isWife(m.relation) ? 'son' : m.relation, n: (drawer.n || 0) + 1, saved: [...(drawer.saved || []), firstName(m.name)] } : null)
                  }} />
              )
            })()}
          </section>

          <section className="card ff-cta" aria-labelledby="ff-s5">
            <div>
              <h3 id="ff-s5" className="ff-sec-h"><span className="ff-num">4</span>الدراسة الاجتماعية</h3>
              <p className="ff-sec-sub" style={{ margin: 0 }}>السكن، الأولاد المنتجون، المساعدات والأملاك، واقتراح لجنة الدراسة. تنضاف هلق أو بعدين من صفحة الملف</p>
            </div>
            <button type="button" disabled={busy} onClick={() => submit(true)}>حفظ ومتابعة للدراسة ←</button>
          </section>

          <div className="ff-foot">
            <button type="button" className="ghost" onClick={() => navigate('/families')}>إلغاء (تبقى المسودة محفوظة)</button>
          </div>
        </div>

        {similar.length > 0 && (
          <aside className="ff-aside" aria-label="تنبيه">
            <SimilarCard items={similar} />
          </aside>
        )}
      </div>
    </div>
  )
}
