import { Fragment, useCallback, useEffect, useState } from 'react'
import { useDialogs } from '../dialogs.jsx'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, RELATIONS, ARCHIVE_TONES, isArchiveResult, paidUnknown, statusLabel, MARITAL_STATUS, fmtDate, fmtDateTime, fmtMoney, todayLocal, cleanMobile } from '../api.js'
import { memberPayload } from '../components/family/MemberFields.jsx'
import MemberDrawer, { MemberCard, relationChoices, WIFE_ORDERS } from '../components/family/MemberDrawer.jsx'
import { AssetsTables } from '../components/family/StudyAssets.jsx'
import ArchiveIssues from '../components/family/ArchiveIssues.jsx'
import FamilyDocuments from '../components/family/FamilyDocuments.jsx'
import { CHILD_RELATIONS, HOUSING_OWNERSHIP, RESOURCE_KINDS, PROPERTY_OWNERSHIP, CONDITIONS, EMPLOYMENT,
  firstName, fmtAmount, fmtYmd, isFemale, isWife, nextWife, workText, FATHER_STATUS, EDUCATION_LEVELS, educationText, splitHeadName, sortMembers } from '../family-file.js'
import { ArchiveDecisions, PaidTotal } from '../components/request/ArchiveResult.jsx'
import Combobox from '../components/Combobox.jsx'
import { useRole } from '../RoleContext.jsx'

function statusBadge(r) {
  const { status } = r
  const cls =
    isArchiveResult(r) ? ARCHIVE_TONES[r.status_key]
    : status === 'rejected' ? 'bad'
    : ['decided', 'disbursing', 'disbursed', 'closed'].includes(status) ? 'good'
    : ['submitted', 'under_review'].includes(status) ? 'warn'
    : ''
  return <span className={`badge ${cls}`}>{statusLabel(r)}</span>
}

// ═══ إضافة فرد لملف قائم — نافذة جانبية، فرد واحد بالمرّة (members-drawer) ═══
// اسم الأب والأم للأولاد من رب الأسرة والزوجة الأولى تلقائياً.
export const blankPerson = (relation) => ({
  relation, name: '', father_name: '', mother_name: '', birth_year: '',
  marital_status: relation.startsWith('wife') || relation === 'head' ? 'married' : relation === 'son' || relation === 'daughter' ? 'single' : '',
  sons_count: '', daughters_count: '', occupation: '', monthly_wage: '', workplace: '', lives_separately: false,
  employment_status: null, previous_occupation: '', not_working_reason: '', pension_amount: '',
  education_level: '', education_notes: '', has_chronic: false, chronic_notes: '', medication_cost: '',
  has_disability: false, disability_notes: '', is_deceased: false, death_cause: '',
  fatherEdited: false, motherEdited: false,
})

function AddMember({ familyId, family, members, onCreated, onClose }) {
  const [n, setN] = useState(0)                 // يتغيّر بعد «حفظ وإضافة تاني» ⇒ نافذة فاضية جديدة
  const [rel, setRel] = useState('son')
  const [saved, setSaved] = useState([])
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const head = members.find((m) => m.is_head)
  // أمّ الولد التلقائية: الزوجة الوحيدة بأيّ ترتيب كانت (ممكن تكون «الثانية» والأولى مو بالملف)، وإلا الأولى
  const wivesNow = members.filter((m) => isWife(m.relation))
  const wife1 = wivesNow.length === 1 ? wivesNow[0] : members.find((m) => m.relation === 'wife_1')
  const wifeNames = members.filter((m) => isWife(m.relation)).map((m) => firstName(m.name))
  // الكنية المحفوظة على الملف، أو تخمين من اسم رب الأسرة للملفات القديمة
  const headParts = splitHeadName(head?.name, head?.father_name, family.surname)
  const surname = family.surname || headParts.surname
  const save = async (m, { again }) => {
    setErr(null); setBusy(true)
    try {
      await api.addPerson(familyId, { ...memberPayload(m), is_head: false })
      onCreated()
      if (again) { setSaved((x) => [...x, firstName(m.name)]); setRel(isWife(m.relation) ? 'son' : m.relation); setN((x) => x + 1) } else onClose()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <MemberDrawer key={n} initial={blankPerson(rel)} mode="add"
      familyLabel={<>{`عائلة ${family.head_name} · ملف ${family.file_number}`}{saved.length > 0 && <span className="md-saved"> · ✓ انحفظ: {saved.join('، ')}</span>}</>}
      parents={{ father: headParts.first, mother: firstName(wife1?.name) }} surname={surname} surnameGuessed={!family.surname && !!surname}
      motherOptions={wifeNames}
      relations={relationChoices(members)} onSave={save} onCancel={onClose} busy={busy} error={err} />
  )
}

// ═══ تعديل فرد — نفس نافذة الإضافة (family-simple 2026-12-10) ═══
// وتحت: «طلباته» و«سجل التعديلات» مخفي بكبسة — سجل الفرد هون وحده، مش بأثر الملف.
// اسم رب الأسرة أو الزوجة انعدّل ⇒ الخادم بينزّله عند الولاد (cascadeParentNames).
function EditMember({ member, family, members, onSaved, onClose }) {
  const dlg = useDialogs()
  const { role } = useRole()
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [hist, setHist] = useState(null)        // null مسكّر | 'loading' | [] | { error }
  const head = members.find((m) => m.is_head)
  // أمّ الولد التلقائية: الزوجة الوحيدة بأيّ ترتيب كانت (ممكن تكون «الثانية» والأولى مو بالملف)، وإلا الأولى
  const wivesNow = members.filter((m) => isWife(m.relation))
  const wife1 = wivesNow.length === 1 ? wivesNow[0] : members.find((m) => m.relation === 'wife_1')
  const wifeNames = members.filter((m) => isWife(m.relation)).map((m) => firstName(m.name))
  const headParts = splitHeadName(head?.name, head?.father_name, family.surname)
  const surname = family.surname || headParts.surname
  const isHead = member.is_head || member.relation === 'head'
  const initial = {
    ...blankPerson(isHead ? 'head' : member.relation),
    ...Object.fromEntries(Object.entries(member).map(([k, v]) => [k, v == null ? '' : v])),
    relation: isHead ? 'head' : member.relation,
    employment_status: member.employment_status || null,
    surname: isHead ? (family.surname || headParts.surname) : '',
    fatherEdited: true, motherEdited: true,
  }
  const save = async (m) => {
    setErr(null); setBusy(true)
    try {
      const body = { ...memberPayload(m), version: member.version }
      delete body.relation
      if (CHILD_RELATIONS.has(m.relation) || (isWife(member.relation) && isWife(m.relation))) body.relation = m.relation
      if (isHead) body.surname = m.surname || ''
      const u = await api.updatePerson(member.id, body)
      onSaved()
      onClose()
      if (u.standing_suspended)
        await dlg.alert({ title: 'عُلّق الاعتماد الدائم', body: 'عُدّلت هوية رب الأسرة — عُلّق الاعتماد الدائم بانتظار تأكيد المدير المسؤول.' })
    } catch (e) { setErr(e.code === 'NO_CHANGES' ? 'ما تغيّر شي' : e.message) } finally { setBusy(false) }
  }
  const remove = async () => {
    const reason = await dlg.prompt({
      title: `حذف ${member.name}`,
      body: 'للفرد اللي انضاف بالغلط بس. ما بينحذف إذا كان مستفيد من طلب أو داخل بدراسة. اكتبي السبب — بيتسجّل بسجل الملف.',
      placeholder: 'مثلاً: مكرّر، انكتب بالغلط', confirmLabel: 'حذف الفرد', danger: true, required: true,
    })
    if (!reason || !reason.trim()) return
    try { await api.deletePerson(member.id, reason.trim()); onSaved(); onClose() }
    catch (e) { await dlg.alert({ title: 'ما انحذف', body: e.message }) }
  }
  const toggleHist = async () => {
    if (hist && hist !== 'loading') { setHist(null); return }
    setHist('loading')
    try { setHist((await api.person(member.id)).edit_history || []) } catch (e) { setHist({ error: e.message }) }
  }
  const open = hist && hist !== 'loading'
  const extra = (
    <section className="md-sec md-extra">
      <div className="md-extra-row">
        {member.requests_count > 0 && <Link className="plain" to={`/persons/${member.id}`}>طلباته ({member.requests_count}) ←</Link>}
        <button type="button" className="md-more" onClick={toggleHist} aria-expanded={!!open}>
          {hist === 'loading' ? 'جارٍ التحميل…' : open ? 'خبّي سجل التعديلات' : 'سجل التعديلات'}
        </button>
      </div>
      {hist?.error && <p className="error">{hist.error}</p>}
      {Array.isArray(hist) && (hist.length === 0 ? <p className="md-muted md-hist-empty">ما انعدّل شي على هالفرد.</p> : (
        <ul className="md-hist">
          {hist.map((x) => (
            <li key={x.id}>
              <span>{fieldLabel(x.field)}: <span className="ff-old">{showVal(x.field, x.old_value)}</span> ← <b>{showVal(x.field, x.new_value)}</b></span>
              <span className="md-hist-when">{x.changed_by_name || '—'} · {fmtDateTime(x.changed_at)}</span>
            </li>
          ))}
        </ul>
      ))}
    </section>
  )
  return (
    <MemberDrawer initial={initial} mode="edit"
      familyLabel={`عائلة ${family.head_name} · ملف ${family.file_number}`}
      parents={{ father: headParts.first, mother: firstName(wife1?.name) }} surname={surname} surnameGuessed={!family.surname && !!surname}
      motherOptions={wifeNames}
      relations={CHILD_RELATIONS.has(member.relation) ? [['son', 'ابن'], ['daughter', 'ابنة']] : isWife(member.relation) ? WIFE_ORDERS : []}
      wifeHolders={Object.fromEntries(members.filter((x) => isWife(x.relation) && x.id !== member.id).map((x) => [x.relation, firstName(x.name)]))}
      extra={extra}
      onSave={save} onCancel={onClose} busy={busy} error={err}
      onRemove={role === 'officer' && !isHead ? remove : undefined} />
  )
}

// ═══ رأس الملف — عرض وتعديل (نافذة) ═══
const HEADER_FIELDS = [
  ['file_number', 'رقم الملف', { dir: 'ltr' }], ['serial_no', 'المسلسل', { dir: 'ltr' }],
  ['surname', 'الكنية', {}], ['opened_at', 'تاريخ فتح الملف', { type: 'date' }], ['family_card_no', 'رقم البطاقة العائلية', { dir: 'ltr' }],
  ['family_card_date', 'تاريخ البطاقة', { type: 'date' }], ['civil_registry', 'مكان ورقم القيد', {}],
  ['current_address', 'العنوان الحالي', { wide: true }], ['previous_address', 'العنوان في داريا سابقاً', { wide: true }],
  ['mobile', 'الموبايل (واتساب)', { dir: 'ltr' }], ['phone', 'الهاتف الأرضي', { dir: 'ltr' }],
  ['other_phone', 'رقم آخر', { dir: 'ltr' }], ['other_phone_name', 'رقم مين؟', {}],
  ['applicant_name', 'مقدّم الطلب', {}], ['applicant_phone', 'هاتف مقدّم الطلب', { dir: 'ltr' }],
  ['father_status', 'وضع الأب', { type: 'father' }], ['father_status_year', 'من سنة', { dir: 'ltr' }],
  ['father_status_notes', 'ملاحظة عن الأب', { wide: true }],
  ['notes', 'ملاحظات', { wide: true }],
]
const isFatherDetail = (k) => k === 'father_status_year' || k === 'father_status_notes'
const headerValue = (h, k) => (k === 'opened_at' ? h.opened_ymd : k === 'family_card_date' ? h.family_card_ymd : h[k]) ?? ''

export const headerDraft = (h) => Object.fromEntries(HEADER_FIELDS.map(([k]) => [k, headerValue(h, k)]))
function HeaderCard({ h, canEdit, onSaved, editing, setEditing, modalOnly = false }) {
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    // نرسل ما تغيّر وحده — رقمٌ قديم معطوب من الأرشيف لا يمنع تصحيح العنوان
    const changed = Object.fromEntries(HEADER_FIELDS.map(([k]) => k)
      .filter((k) => String(editing[k] ?? '') !== String(headerValue(h, k)))
      .map((k) => [k, k === 'mobile' ? cleanMobile(editing[k]) : editing[k]]))
    if (Object.keys(changed).length === 0) { setEditing(null); return }
    setErr(null); setBusy(true)
    try {
      await api.updateFamily(h.id, { ...changed, version: h.version })
      setEditing(null)
      onSaved()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const show = (k) => {
    const v = headerValue(h, k)
    if (!v) return <span className="ff-muted">—</span>
    if (k === 'opened_at' || k === 'family_card_date') return <span dir="ltr">{fmtYmd(v)}</span>
    if (k === 'father_status') return <span className={v !== 'present' ? 'ff-father' : undefined}>{FATHER_STATUS[v] || v}</span>
    return <span dir={['mobile', 'phone', 'applicant_phone', 'other_phone', 'file_number', 'serial_no', 'family_card_no'].includes(k) ? 'ltr' : undefined}>{v}</span>
  }
  const modal = (
    editing && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setEditing(null) }}>
          <div className="modal-card ff-modal" role="dialog" aria-modal="true" aria-labelledby="ff-edit-h">
            <h3 id="ff-edit-h">تعديل بيانات الملف</h3>
            <p className="ff-note">اسم رب الأسرة بيتعدّل من سطره بالأفراد، ورأس الملف بيتبعه.</p>
            <div className="ff-grid2">
              {HEADER_FIELDS.filter(([k]) => !isFatherDetail(k) || (editing.father_status && editing.father_status !== 'present')).map(([k, label, o]) => (
                <div key={k} className={`field${o.wide ? ' ff-span2' : ''}`}>
                  <label htmlFor={`fe-${k}`}>{label}</label>
                  {o.type === 'father'
                    ? <Combobox id={`fe-${k}`} search={false} placeholder="— مو محدّد —" value={editing[k] ?? ''}
                                onChange={(v) => setEditing((x) => ({ ...x, [k]: v }))}
                                options={Object.entries(FATHER_STATUS).map(([v, t]) => ({ value: v, label: t }))} />
                    : <input id={`fe-${k}`} type={o.type || 'text'} dir={o.dir} max={o.type === 'date' ? todayLocal() : undefined}
                             value={editing[k] ?? ''} onChange={(e) => setEditing((x) => ({ ...x, [k]: e.target.value }))} />}
                </div>
              ))}
            </div>
            {err && <p className="error" role="alert">{err}</p>}
            <div className="dialog-actions">
              <button type="button" disabled={busy} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
              <button type="button" className="ghost" disabled={busy} onClick={() => setEditing(null)}>إلغاء</button>
            </div>
          </div>
        </div>
    )
  )
  if (modalOnly) return modal
  // المعبّى بس — الفاضي سطر واحد تحت، وبيتعبّى من «تعديل» (family-simple: «بسيط»)
  const filled = HEADER_FIELDS.filter(([k]) => headerValue(h, k) !== '' && !(k === 'father_status' && h[k] === 'present'))
  const empty = HEADER_FIELDS.filter(([k]) => headerValue(h, k) === '' && !isFatherDetail(k) && !(k === 'other_phone_name' && !h.other_phone))
  return (
    <section aria-label="بيانات الملف">
      <dl className="ff-info">
        {filled.map(([k, label, o]) => (
          <div key={k} className={o.wide ? 'ff-span2' : ''}><dt>{label}</dt><dd>{show(k)}</dd></div>
        ))}
      </dl>
      {empty.length > 0 && <p className="fx-empty">ما انكتب بعد: {empty.map(([, l]) => l).join('، ')}</p>}
      {modal}
    </section>
  )
}

// ═══ موارد الأسرة — عرض، وإضافة وتعديل وحذف للموظفة ═══
// ═══ المساعدات والأملاك — من آخر دراسة، للقراءة (study-assets: تُكتب بالدراسة) ═══
function AssetsCard({ familyId, resources, properties, latest, canEdit }) {
  return (
    <section className="card" aria-labelledby="ff-assets-h">
      <div className="ff-sec-row">
        <h3 id="ff-assets-h" className="ff-sec-h" style={{ margin: 0 }}>المساعدات والأملاك</h3>
        {latest
          ? <span className="ff-note">حسب آخر دراسة: <Link to={`/social-studies/${latest.id}`}>{fmtYmd(latest.study_ymd)}</Link></span>
          : canEdit && <Link className="ff-btn-soft" to={`/families/${familyId}/study/new`}>+ دراسة جديدة</Link>}
      </div>
      {latest ? (
        <>
          <AssetsTables resources={resources} properties={properties} />
          {canEdit && <p className="ff-note" style={{ marginTop: 12 }}>لتعديلها اعملي <b>دراسة جديدة</b> — بتطلع فيها هالقوائم جاهزة، وبتعدّلي اللي تغيّر.</p>}
        </>
      ) : (
        <p className="ff-empty">ما في دراسة لهالعائلة بعد. المساعدات والأملاك بتنكتب بالدراسة الاجتماعية لما ترجع ورقة اللجنة.</p>
      )}
    </section>
  )
}

// ═══ الدراسات الاجتماعية — الأحدث أولاً ═══
function StudiesCard({ familyId, studies, canEdit }) {
  return (
    <section className="card" aria-labelledby="ff-st-h">
      <div className="ff-sec-row">
        <h3 id="ff-st-h" className="ff-sec-h" style={{ margin: 0 }}>الدراسة الاجتماعية</h3>
        {canEdit && <Link className="ff-btn-soft" to={`/families/${familyId}/study/new`}>+ دراسة جديدة</Link>}
      </div>
      {studies.length === 0
        ? (
          <div className="st-empty">
            <div className="st-empty-ic" aria-hidden="true">📋</div>
            <div>
              <p><b>ما في دراسة لهالعائلة بعد.</b> لما ترجع ورقة اللجنة، كل شي بينكتب بمكان واحد جوّا الدراسة:</p>
              <div className="st-chips"><span>السكن والإيجار</span><span>الأولاد الكبار وإذا بيساعدوا أهلهم</span><span>المساعدات من برّا</span><span>الأملاك</span><span>اقتراح اللجنة</span></div>
            </div>
          </div>)
        : (
          <table className="rtable" style={{ marginTop: 10 }}>
            <thead><tr><th>التاريخ</th><th>السكن</th><th>الأولاد اللي بيساعدوا أهلهم</th></tr></thead>
            <tbody>
              {studies.map((s, i) => (
                <tr key={s.id}>
                  <td data-label="التاريخ"><Link to={`/social-studies/${s.id}`}>{fmtYmd(s.study_ymd)}</Link>{i === 0 && <span className="badge blue" style={{ marginInlineStart: 6 }}>الأحدث</span>}{s.locked_at && <span className="badge" style={{ marginInlineStart: 6 }}>مقفلة</span>}{s.created_by_name && <small className="ff-by">كتبها: {s.created_by_name}</small>}</td>
                  <td data-label="السكن">{HOUSING_OWNERSHIP[s.housing_ownership] || '—'}{s.rent_amount != null && ` · ${fmtAmount(s.rent_amount)}`}</td>
                  <td data-label="بيساعدوا أهلهم">{s.helpers_text ? s.helpers_text : Number(s.members_support) > 0 ? fmtAmount(s.members_support) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>)}
    </section>
  )
}

// ═══ سجلّ التعديلات — كل تغيير على الملف وأفراده وموارده وأملاكه ودراساته ═══
const ENTITY_LABEL = { family: 'بيانات الملف', resource: 'مورد', property: 'ملك', study: '', person: '', document: '' }
const FIELD_LABEL = {
  file_number: 'رقم الملف', serial_no: 'المسلسل', opened_at: 'تاريخ الفتح', applicant_name: 'مقدّم الطلب',
  applicant_phone: 'هاتف مقدّم الطلب', current_address: 'العنوان الحالي', previous_address: 'العنوان السابق',
  phone: 'الهاتف الأرضي', mobile: 'الموبايل', other_phone: 'رقم آخر', other_phone_name: 'رقم مين', family_card_no: 'رقم البطاقة', family_card_date: 'تاريخ البطاقة',
  civil_registry: 'مكان ورقم القيد', notes: 'ملاحظات', surname: 'الكنية',
  father_status: 'وضع الأب', father_status_year: 'سنة وضع الأب', father_status_notes: 'ملاحظة عن الأب',
  has_chronic: 'مرض', chronic_notes: 'وصف المرض', medication_cost: 'كلفة الدوا', has_disability: 'إعاقة',
  disability_notes: 'وصف الإعاقة', education_level: 'الدراسة', education_notes: 'تفاصيل الدراسة',
  source_kind: 'من', name: 'الاسم', relation: 'القرابة', monthly_amount: 'المبلغ', kind: 'النوع', ownership: 'الملكية',
  monthly_rent: 'الإيجار', study_date: 'تاريخ الدراسة', housing_ownership: 'السكن', rent_amount: 'الإيجار',
  rooms_count: 'الغرف', families_count: 'العائلات بالبيت', house_condition: 'حالة البيت', facilities_condition: 'المنتفعات',
  furniture_condition: 'الأثاث', house_notes: 'ملاحظة البيت', other_notes: 'إضافات', patient_needs: 'بحاجة إلى',
  committee_proposal: 'اقتراح اللجنة', proposed_percentage: 'النسبة المقترحة', committee_member_1: 'عضو اللجنة',
  committee_member_2: 'عضو اللجنة', smoker_ids: 'المدخّنون', father_name: 'اسم الأب', mother_name: 'اسم الأم',
  birth_year: 'التولّد', marital_status: 'الوضع الاجتماعي', occupation: 'المهنة', monthly_wage: 'الراتب',
  workplace: 'مكان العمل', national_id: 'الرقم الوطني', daughters_count: 'عدد البنات', sons_count: 'عدد الصبيان',
  lives_separately: 'ساكن لحاله', employment_status: 'الشغل', previous_occupation: 'كان يعمل',
  not_working_reason: 'سبب عدم العمل', pension_amount: 'الراتب التقاعدي',
  is_deceased: 'متوفى', death_cause: 'سبب الوفاة',
  data_issue: 'ملاحظة الأرشيف',
}
const fieldLabel = (f) => {
  if (!f) return ''
  const [k, who] = f.split(':')
  if (who) return `${{ monthly_support: 'مساعدة', helps_parents: 'بيساعد أهله', help_percent: 'نسبة مساعدة' }[k] || 'سكن'} ${who}`
  return FIELD_LABEL[k] || k
}
const showVal = (field, v) => {
  if (v == null || v === '') return '—'
  const k = (field || '').split(':')[0]
  if (k === 'helps_parents') return { yes: 'بيساعد', no: 'ما بيساعد أبداً' }[v] || v
  if (k === 'help_percent') return `${v}%`
  if (v === 'true') return k === 'lives_separately' ? 'منفصل' : 'نعم'
  if (v === 'false') return k === 'lives_separately' ? 'معهم' : 'لا'
  const maps = { housing_ownership: HOUSING_OWNERSHIP, ownership: PROPERTY_OWNERSHIP, source_kind: RESOURCE_KINDS,
    employment_status: EMPLOYMENT, relation: RELATIONS, father_status: FATHER_STATUS, education_level: EDUCATION_LEVELS,
    has_chronic: { true: 'نعم', false: 'لا' }, has_disability: { true: 'نعم', false: 'لا' }, house_condition: CONDITIONS, facilities_condition: CONDITIONS,
    furniture_condition: CONDITIONS }
  if (maps[k]?.[v]) return maps[k][v]
  if (k === 'marital_status') return MARITAL_STATUS[v]?.m || v
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtYmd(v)
  if (/^\d+(\.\d+)?$/.test(v) && !['birth_year', 'file_number', 'serial_no', 'national_id', 'mobile', 'phone', 'applicant_phone', 'other_phone', 'family_card_no'].includes(k)) return fmtAmount(v)
  return v
}
// تبويب «السجل»: أثر الملف نفسه (بياناته، الدراسات، الوثائق، حذف ودمج) — تعديلات كل فرد بنافذته
function HistoryCard({ history }) {
  if (history.length === 0) return <p className="ff-empty">ما انعدّل شي على الملف.</p>
  return (
    <section aria-label="سجل الملف">
      <p className="fx-line">مين عدّل شو وإمتى على الملف — تعديلات كل فرد بتلاقيها لمّا تفتحيه.</p>
      <div>
        <ul className="ff-hist">
          {history.map((x, i) => (
            <li key={i}>
              <span className="ff-hist-when">{fmtDateTime(x.changed_at)} · {x.changed_by_name || '—'}</span>
              <span className="ff-hist-what">
                {x.action === 'create' && (x.entity === 'family' ? <b>فتح الملف</b>
                  : <><b>إضافة</b> {ENTITY_LABEL[x.entity] || (x.entity === 'person' ? 'فرد:' : '')} {x.subject}{x.new_value ? ` (${x.new_value})` : ''}</>)}
                {x.action === 'delete' && <><b className="ff-bad">حذف</b> {ENTITY_LABEL[x.entity] || (x.entity === 'person' ? 'فرد:' : '')} {x.subject}{x.old_value ? ` (${x.old_value})` : ''}{x.reason && <> — السبب: {x.reason}</>}</>}
                {x.action === 'update' && <>
                  {x.subject && <b>{x.subject} · </b>}{x.entity === 'family' && <b>بيانات الملف · </b>}
                  {fieldLabel(x.field)}: <span className="ff-old">{showVal(x.field, x.old_value)}</span> ← <b>{showVal(x.field, x.new_value)}</b>
                  {x.reason && <> — {x.reason}</>}
                </>}
                {x.action === 'merge' && <>
                  <b className="fm-hist">دمج</b>{' '}
                  {x.entity === 'person'
                    ? <>{x.subject}{x.field === 'relation'
                        ? <> نُقل: <span className="ff-old">{showVal('relation', x.old_value)}</span> ← <b>{showVal('relation', x.new_value)}</b></>
                        : <>: <span className="ff-old">{x.old_value}</span> ← <b>{x.new_value}</b></>}</>
                    : x.field === 'request_no'
                      ? <><span className="ff-old">{x.old_value}</span> ← <b>{x.new_value}</b></>
                      : <>{x.subject}: {x.new_value}{x.reason && <> — السبب: {x.reason}</>}</>}
                </>}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

const maritalOf = (m) => (m.marital_status ? MARITAL_STATUS[m.marital_status]?.[isFemale(m.relation) ? 'f' : 'm'] : null)

export default function FamilyDetail() {
  const dlg = useDialogs()
  const { id } = useParams()
  const [h, setH] = useState(null)
  const { role, isChairman } = useRole()
  const navigate = useNavigate()

  const [standing, setStanding] = useState([])
  const [headChange, setHeadChange] = useState(null)   // آخر تعديل هوية رب الأسرة (للتعليق)
  const [revoking, setRevoking] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [adding, setAdding] = useState(false)
  const [hdrEdit, setHdrEdit] = useState(null)    // نافذة «تعديل بيانات الملف» (من الرأس أو من التبويب)

  const [params, setParams] = useSearchParams()
  // ?member=ID: نافذة تعديل الفرد مفتوحة (من «تعديل» بصفحة الفرد، أو كبسة على الكرت)
  const editingId = params.get('member')
  const openMember = (mid) => setParams((p) => { const n = new URLSearchParams(p); if (mid) n.set('member', mid); else n.delete('member'); return n }, { replace: true })
  const load = useCallback(() => api.family(id).then(setH), [id])
  const loadStanding = useCallback(
    () => api.standingApprovals(id).then((r) => {
      setStanding(r.approvals || [])
      setHeadChange(r.head_identity_change || null)
    }).catch(() => {}), [id])
  useEffect(() => { load(); loadStanding() }, [load, loadStanding])

  // ملفٌ مدموج: يحوّل إلى الملف الباقي، ويقول من أين جاء (family-merge)
  useEffect(() => {
    if (h?.merged_into) navigate(`/families/${h.merged_into}?from=${encodeURIComponent(h.file_number)}`, { replace: true })
  }, [h?.merged_into]) // eslint-disable-line
  if (!h || h.merged_into) return <p className="empty">جارٍ التحميل…</p>

  // الاعتماد الفعّال واحد بحكم الفهرس الفريد الجزئي؛ الباقي تاريخ.
  // المعلّق فعّال لكنه ينتظر تأكيد المدير المسؤول.
  const active = standing.find((x) => !x.revoked_at)
  const suspended = active && active.suspended_at
  const history = standing.filter((x) => x.revoked_at)

  const revoke = async (sa) => {
    const reason = await dlg.prompt({
      title: 'سحب الاعتماد الدائم',
      body: 'سبب السحب (إلزامي) — يُسجَّل في أثر الاعتماد.',
      placeholder: 'مثلاً: تغيّر وضع الأسرة',
      confirmLabel: 'سحب الاعتماد', danger: true, required: true,
    })
    if (!reason || !reason.trim()) return
    setRevoking(sa.id)
    try {
      await api.revokeStandingApproval(sa.id, reason.trim())
      await loadStanding()
    } catch (e) { await dlg.alert({ title: 'تعذّر التنفيذ', body: e.message }) }
    finally { setRevoking(null) }
  }

  const reconfirm = async (sa) => {
    const ok = await dlg.confirm({
      title: 'رفع تعليق الاعتماد',
      body: 'تأكيد أن هوية رب الأسرة الجديدة صحيحة، ورفع تعليق الاعتماد الدائم؟',
      confirmLabel: 'أؤكّد ورفع التعليق',
    })
    if (!ok) return
    setConfirming(true)
    try {
      await api.reconfirmStandingApproval(sa.id)
      await loadStanding()
    } catch (e) { await dlg.alert({ title: 'تعذّر التنفيذ', body: e.message }) }
    finally { setConfirming(false) }
  }

  const canEdit = role === 'officer'

  const alive = h.members.filter((m) => !m.is_deceased)
  const home = alive.filter((m) => !m.lives_separately).length
  const earners = alive.filter((m) => !m.lives_separately && (m.employment_status === 'working' || (m.employment_status !== 'not_working' && Number(m.monthly_wage) > 0))).length
  const TABS = [
    ['members', 'الأفراد', alive.length],
    ['requests', 'الطلبات', h.requests.length],
    ['study', 'الدراسة الاجتماعية', (h.studies || []).length || null],
    ['docs', 'الوثائق', null],
    ['info', 'بيانات الملف', null],
    ['log', 'السجل', null],
  ]
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'members'
  const setTab = (k) => setParams((p) => { const n = new URLSearchParams(p); if (k === 'members') n.delete('tab'); else n.set('tab', k); return n }, { replace: true })
  const contacts = [
    h.mobile && ['📱', h.mobile, 'واتساب'],
    h.phone && ['☎', h.phone, 'أرضي'],
    h.other_phone && ['📞', h.other_phone, h.other_phone_name || 'رقم آخر'],
  ].filter(Boolean)

  return (
    <div className="ff-page fx-page">
      {/* ═══ الرأس: مين العيلة وكيف منوصلها — والباقي بالتبويبات (family-simple 2026-12-10) ═══ */}
      <header className="card fx-head">
        <div className="fx-head-top">
          <div>
            <h2 className="fx-title">عائلة {h.head_name}</h2>
            <div className="fx-sub">
              <span>ملف <b dir="ltr">{h.file_number}</b></span>
              {h.opened_ymd && <span>فُتح {fmtYmd(h.opened_ymd)}</span>}
              {active && (suspended
                ? <span className="standing-badge suspended">اعتماد معلّق</span>
                : <span className="standing-badge">معتمدة دائماً</span>)}
              {h.father_status && h.father_status !== 'present' && <span className="ff-father">{FATHER_STATUS[h.father_status]}{h.father_status_notes ? ` — ${h.father_status_notes}` : ''}</span>}
            </div>
          </div>
          {canEdit && (
            <div className="fx-actions">
              <button type="button" className="ff-btn-soft" onClick={() => setHdrEdit(headerDraft(h))}>تعديل بيانات الملف</button>
              <button type="button" onClick={() => navigate(`/requests/new?family=${id}`)}>+ طلب جديد</button>
            </div>
          )}
        </div>
        <div className="fx-contact">
          {contacts.length
            ? contacts.map(([ic, n, l]) => <span key={n + l} className="fx-ph"><span aria-hidden="true">{ic}</span><b dir="ltr">{n}</b><small>{l}</small></span>)
            : <span className="ff-muted">ما في رقم تلفون</span>}
          <span className="fx-adr">📍 {h.current_address || <span className="ff-muted">بلا عنوان</span>}</span>
        </div>
      </header>

      {params.get('merged') && (
        <p className="fm-banner" role="status">✓ اندمج ملف {params.get('merged')} بهاد الملف. رقمه صار يوصل لهون.</p>)}
      {params.get('from') && (
        <p className="fm-banner" role="status">ملف {params.get('from')} مدموج بهاد الملف — وصلتِ لهون منه.</p>)}

      <ArchiveIssues h={h} canEdit={canEdit} onChanged={load} />

      <section className="card fx-body">
      <div className="rx-tabs fx-tabs" role="tablist">
        {TABS.map(([k, l, n]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} id={`fx-tab-${k}`}
                  className={`rx-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{l}{n != null && <i>{n}</i>}</button>
        ))}
      </div>
      <div className="fx-pane" role="tabpanel" aria-labelledby={`fx-tab-${tab}`}>

      {tab === 'info' && <>
      <HeaderCard h={h} canEdit={canEdit} onSaved={load} editing={hdrEdit} setEditing={setHdrEdit} />
      {(active || history.length > 0) && (
        <div className="fx-block">
          <h3 className="ff-sec-h">الاعتماد الدائم</h3>
          {active ? (
            <>
              <p>
                <strong>{DECISION_TYPES[active.decision_type] || active.decision_type}</strong>
                {active.decision_type === 'percentage' && active.decision_value != null &&
                  <> — {Number(active.decision_value)}%</>}
                {' · الحد الأعلى لكل طلب: '}<strong>{fmtMoney(active.per_request_cap)}</strong>
                {active.review_date && <> · صالح لحد {fmtDate(active.review_date)}</>}
              </p>
              <p className="hint">
                مُنح من الطلب رقم{' '}
                <Link to={`/requests/${active.source_request_id}`}>{active.source_request_id}</Link>
                {' '}بواسطة {active.granted_by_name || '—'} في {fmtDate(active.granted_at)}.
              </p>
              <p className="hint">
                يمرّ الطلب تلقائياً إذا: التزامه ضمن الحد الأعلى، ولم تنتهِ مدّة الاعتماد،
                ولا يتضمن عملية، ولا في ملف العائلة مشكلة بيانات حاجبة.
              </p>
              {/* ═══ معلّق: عُدّلت هوية رب الأسرة، بانتظار تأكيد المدير المسؤول ═══ */}
              {suspended && (
                <div className="warn-box" style={{ marginTop: 10 }}>
                  <strong>الاعتماد معلّق</strong> — {active.suspend_reason}
                  {headChange && (
                    <div style={{ marginTop: 6, fontSize: 13 }}>
                      {headChange.field === 'national_id' ? 'الرقم الوطني' : 'الاسم'}:{' '}
                      <span className="muted" style={{ textDecoration: 'line-through' }}>{headChange.old_value || '—'}</span>
                      {' ← '}<strong>{headChange.new_value || '—'}</strong>
                    </div>
                  )}
                  {isChairman
                    ? <button disabled={confirming} onClick={() => reconfirm(active)} style={{ marginTop: 8 }}>
                        {confirming ? 'جارٍ التأكيد…' : 'تأكيد الاعتماد'}
                      </button>
                    : <p className="hint" style={{ marginBottom: 0 }}>التأكيد من صلاحية المدير المسؤول.</p>}
                </div>
              )}
              {isChairman && (
                <button className="danger" disabled={revoking === active.id}
                        onClick={() => revoke(active)} style={{ marginTop: 10 }}>
                  {revoking === active.id ? 'جارٍ السحب…' : 'سحب الاعتماد'}
                </button>
              )}
            </>
          ) : <p className="empty">لا اعتماد فعّال — طلبات العائلة بتنطرح بجلسة المجلس</p>}

          {history.length > 0 && (
            <details style={{ marginTop: 12, fontSize: 13 }}>
              <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>
                اعتمادات سابقة مسحوبة ({history.length})
              </summary>
              <div style={{ marginTop: 8 }}>
                {history.map((x) => (
                  <div key={x.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                    <strong>{DECISION_TYPES[x.decision_type] || x.decision_type}</strong>
                    {' · سقف '}{fmtMoney(x.per_request_cap)}
                    <div className="when">
                      مُنح {fmtDate(x.granted_at)} · سُحب {fmtDate(x.revoked_at)}
                      {x.revoked_by_name && <> بواسطة {x.revoked_by_name}</>}
                    </div>
                    <div className="rec">السبب: {x.revoke_reason}</div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {h.merged_from?.length > 0 && (
        <div className="fx-block" aria-labelledby="fm-from-h">
          <h3 id="fm-from-h" className="ff-sec-h">ملفات مدموجة بهاد الملف</h3>
          <ul className="fm-from">
            {h.merged_from.map((m) => (
              <li key={m.id}><b>ملف {m.file_number}</b> · {fmtDateTime(m.merged_at)} · {m.merged_by_name || '—'}
                {m.reason && <span className="ff-note"> — {m.reason}</span>}</li>
            ))}
          </ul>
        </div>)}
      </>}

      {tab === 'members' && <>
        <p className="fx-line">{`${alive.length} ${alive.length >= 3 && alive.length <= 10 ? 'أفراد' : 'فرد'} · ${home} بالبيت · ${earners} ${earners === 1 ? 'شغّال' : 'شغّالين'}`}{canEdit && ' — كبسي على الفرد لتعدّليه'}</p>
        <div className="mc-grid">
          {/* رب الأسرة ⇐ الزوجات ⇐ الشباب ⇐ البنات ⇐ الباقي (12-11)، والمتوفون آخر شي */}
          {sortMembers(h.members).sort((a, b) => Number(!!a.is_deceased) - Number(!!b.is_deceased)).map((m) => (
            <MemberCard key={m.id} m={m} onClick={() => (canEdit ? openMember(String(m.id)) : navigate(`/persons/${m.id}`))} />
          ))}
          {canEdit && (
            <button type="button" className="mc mc-add" onClick={() => setAdding(true)}>
              <span className="mc-add-t">+ إضافة فرد</span><span className="mc-add-s">ابن، ابنة، زوجة، أب، أم…</span>
            </button>
          )}
        </div>
        {adding && <AddMember familyId={id} family={h} members={h.members}
          onCreated={() => load().then(() => {})} onClose={() => setAdding(false)} />}
        {canEdit && editingId && (() => {
          const mem = h.members.find((x) => String(x.id) === editingId)
          return mem ? <EditMember key={`${mem.id}-${mem.version}`} member={mem} family={h} members={h.members}
            onSaved={() => { load(); loadStanding() }} onClose={() => openMember(null)} /> : null
        })()}
      </>}

      {tab === 'docs' && <FamilyDocuments familyId={id} members={h.members} canEdit={canEdit} />}

      {tab === 'study' && <>
        <StudiesCard familyId={id} studies={h.studies || []} canEdit={canEdit} />
        {(h.studies || []).length > 0 && <AssetsCard familyId={id} resources={h.resources || []} properties={h.properties || []} latest={h.studies?.[0]} canEdit={canEdit} />}
      </>}

      {tab === 'log' && <HistoryCard history={h.history || []} />}

      {tab === 'requests' && <>
        <table>
          <thead>
            <tr><th>رقم الطلب</th><th>النوع</th><th>المستفيدون</th><th>التاريخ</th><th>الحالة</th><th>المصروف</th></tr>
          </thead>
          <tbody>
            {h.requests.map((r) => (
              <Fragment key={r.id}>
              <tr className={`clickable${r.source_ref ? ' rq-archive' : ''}${r.decisions?.length ? ' ar-head' : ''}`} onClick={() => navigate(`/requests/${r.id}`)}>
                <td className="num">طلب {r.id}{r.source_ref && <span className="rq-arch-chip">أرشيف</span>}</td>
                <td>{AID_TYPES[r.aid_type]}</td>
                <td>
                  {r.beneficiaries.map((b, i) => (
                    <span key={b.id}>
                      {i > 0 && '، '}
                      <Link className="plain" to={`/persons/${b.id}`} onClick={(e) => e.stopPropagation()}>{b.name}</Link>
                    </span>
                  ))}
                </td>
                <td>{fmtDate(r.requested_at)}</td>
                <td>{statusBadge(r)}</td>
                {paidUnknown(r) ? <td className="rx-unknown">غير مسجّل</td> : <td className="num">{fmtMoney(r.disbursed_total)}</td>}
              </tr>
              {r.decisions?.length > 0 && <tr className="ar-body"><td colSpan={6}><ArchiveDecisions r={r} /></td></tr>}
              </Fragment>
            ))}
            {h.requests.length === 0 && <tr><td colSpan={6} className="empty">لا طلبات على هذا الملف</td></tr>}
          </tbody>
        </table>
        {(Number(h.disbursed_total) > 0 || h.requests.some(paidUnknown)) && <div className="rx-sum"><PaidTotal total={h.disbursed_total} requests={h.requests} /></div>}
      </>}
      </div>
      </section>

      {hdrEdit && !(tab === 'info') && <HeaderCard h={h} canEdit={canEdit} onSaved={load} editing={hdrEdit} setEditing={setHdrEdit} modalOnly />}
    </div>
  )
}
