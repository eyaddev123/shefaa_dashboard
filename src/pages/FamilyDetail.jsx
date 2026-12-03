import { useCallback, useEffect, useState } from 'react'
import { useDialogs } from '../dialogs.jsx'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, RELATIONS, STATUSES, MARITAL_STATUS, fmtDate, fmtDateTime, fmtMoney, todayLocal, cleanMobile } from '../api.js'
import MemberFields, { memberPayload } from '../components/family/MemberFields.jsx'
import { CoverCard, NumbersCard } from '../components/family/FamilyAside.jsx'
import PropertyFields from '../components/family/PropertyFields.jsx'
import ArchiveIssues from '../components/family/ArchiveIssues.jsx'
import Combobox from '../components/Combobox.jsx'
import { CHILD_RELATIONS, HOUSING_OWNERSHIP, RESOURCE_KINDS, PROPERTY_OWNERSHIP, DEFAULT_PROPERTY_KINDS, CONDITIONS, EMPLOYMENT,
  coverFrom, familyNumbers, firstName, fmtAmount, fmtYmd, parseAmount, isFemale, isWife, nextWife, workText } from '../family-file.js'
import { useRole } from '../RoleContext.jsx'

function statusBadge(status) {
  const cls =
    status === 'rejected' ? 'bad'
    : ['decided', 'disbursing', 'disbursed', 'closed'].includes(status) ? 'good'
    : ['submitted', 'under_review'].includes(status) ? 'warn'
    : ''
  return <span className={`badge ${cls}`}>{STATUSES[status] || status}</span>
}

// ═══ إضافة فرد لملف قائم — السطر نفسه الذي في «فتح ملف» ═══
// اسم الأب والأم للأولاد من رب الأسرة والزوجة الأولى تلقائياً.
function AddMember({ familyId, members, onCreated }) {
  const [row, setRow] = useState(null)          // null = مغلق
  const [edited, setEdited] = useState({})
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const head = members.find((m) => m.is_head)
  const wife1 = members.find((m) => m.relation === 'wife_1')
  const wifeSlot = nextWife(members)
  const wifeNames = members.filter((m) => isWife(m.relation)).map((m) => firstName(m.name))
  const open = (relation) => {
    setErr(null); setEdited({})
    setRow({ relation, name: '', father_name: '', mother_name: '', birth_year: '',
      marital_status: relation.startsWith('wife') ? 'married' : relation === 'son' || relation === 'daughter' ? 'single' : '', sons_count: '', daughters_count: '',
      occupation: '', monthly_wage: '', workplace: '', lives_separately: false,
      employment_status: null, previous_occupation: '', not_working_reason: '', pension_amount: '' })
  }
  const isChild = row && CHILD_RELATIONS.has(row.relation)
  const eff = row && (isChild ? {
    ...row,
    father_name: edited.father ? row.father_name : firstName(head?.name),
    mother_name: edited.mother ? row.mother_name : firstName(wife1?.name),
  } : row)
  const change = (field, value) => {
    if (field === 'father_name') setEdited((e) => ({ ...e, father: true }))
    if (field === 'mother_name') setEdited((e) => ({ ...e, mother: true }))
    setRow((r) => ({ ...r, [field]: value }))
  }
  const save = async () => {
    setErr(null); setBusy(true)
    try {
      await api.addPerson(familyId, { ...memberPayload(eff), is_head: false })
      setRow(null)
      onCreated()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  if (!row) {
    return (
      <div className="ff-add-row" style={{ marginTop: 14 }}>
        <button type="button" className="ff-btn-soft" onClick={() => open('son')}>+ ابن</button>
        <button type="button" className="ff-btn-soft" onClick={() => open('daughter')}>+ ابنة</button>
        {wifeSlot && <button type="button" className="ff-btn-soft" onClick={() => open(wifeSlot)}>+ زوجة</button>}
        <button type="button" className="ff-btn-soft" onClick={() => open('other')}>+ فرد آخر</button>
      </div>
    )
  }
  return (
    <div style={{ marginTop: 14 }}>
      <MemberFields idx="new" m={eff} onChange={change}
        auto={{ father: isChild && !edited.father && !!head, mother: isChild && !edited.mother && !!wife1 }}
        motherOptions={wifeNames}
        error={err} />
      <div className="ff-add-row" style={{ marginTop: 10 }}>
        <button type="button" disabled={busy || !row.name.trim()} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ الفرد'}</button>
        <button type="button" className="ghost" onClick={() => setRow(null)}>إلغاء</button>
      </div>
    </div>
  )
}

// ═══ رأس الملف — عرض وتعديل (نافذة) ═══
const HEADER_FIELDS = [
  ['file_number', 'رقم الملف', { dir: 'ltr' }], ['serial_no', 'المسلسل', { dir: 'ltr' }],
  ['opened_at', 'تاريخ فتح الملف', { type: 'date' }], ['family_card_no', 'رقم البطاقة العائلية', { dir: 'ltr' }],
  ['family_card_date', 'تاريخ البطاقة', { type: 'date' }], ['civil_registry', 'مكان ورقم القيد', {}],
  ['current_address', 'العنوان الحالي', { wide: true }], ['previous_address', 'العنوان في داريا سابقاً', { wide: true }],
  ['mobile', 'الجوال (واتساب)', { dir: 'ltr' }], ['phone', 'هاتف أرضي', { dir: 'ltr' }],
  ['applicant_name', 'مقدّم الطلب', {}], ['applicant_phone', 'هاتف مقدّم الطلب', { dir: 'ltr' }],
  ['notes', 'ملاحظات', { wide: true }],
]
const headerValue = (h, k) => (k === 'opened_at' ? h.opened_ymd : k === 'family_card_date' ? h.family_card_ymd : h[k]) ?? ''

function HeaderCard({ h, canEdit, onSaved }) {
  const [editing, setEditing] = useState(null)   // نسخة الحقول أثناء التعديل
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const open = () => { setErr(null); setEditing(Object.fromEntries(HEADER_FIELDS.map(([k]) => [k, headerValue(h, k)]))) }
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
    return <span dir={['mobile', 'phone', 'applicant_phone', 'file_number', 'serial_no', 'family_card_no'].includes(k) ? 'ltr' : undefined}>{v}</span>
  }
  return (
    <section className="card" aria-labelledby="ff-hdr">
      <div className="ff-sec-row">
        <h3 id="ff-hdr" className="ff-sec-h" style={{ margin: 0 }}>بيانات الملف</h3>
        {canEdit && <button type="button" className="ff-btn-soft" onClick={open}>تعديل</button>}
      </div>
      <dl className="ff-info">
        {HEADER_FIELDS.filter(([k]) => k !== 'notes' || h.notes).map(([k, label, o]) => (
          <div key={k} className={o.wide ? 'ff-span2' : ''}><dt>{label}</dt><dd>{show(k)}</dd></div>
        ))}
      </dl>
      {editing && (
        <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setEditing(null) }}>
          <div className="modal-card ff-modal" role="dialog" aria-modal="true" aria-labelledby="ff-edit-h">
            <h3 id="ff-edit-h">تعديل بيانات الملف</h3>
            <p className="ff-note">اسم رب الأسرة بيتعدّل من سطره بالأفراد، ورأس الملف بيتبعه.</p>
            <div className="ff-grid2">
              {HEADER_FIELDS.map(([k, label, o]) => (
                <div key={k} className={`field${o.wide ? ' ff-span2' : ''}`}>
                  <label htmlFor={`fe-${k}`}>{label}</label>
                  <input id={`fe-${k}`} type={o.type || 'text'} dir={o.dir} max={o.type === 'date' ? todayLocal() : undefined}
                         value={editing[k] ?? ''} onChange={(e) => setEditing((x) => ({ ...x, [k]: e.target.value }))} />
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
      )}
    </section>
  )
}

// ═══ موارد الأسرة — عرض، وإضافة وتعديل وحذف للموظفة ═══
function ResourcesCard({ familyId, resources, canEdit, onChanged }) {
  const dlg = useDialogs()
  const [editing, setEditing] = useState(null)   // { id|null, ...الحقول }
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const total = resources.reduce((s, r) => s + (Number(r.monthly_amount) || 0), 0)
  const save = async () => {
    setErr(null); setBusy(true)
    const body = { source_kind: editing.source_kind, name: editing.name, relation: editing.relation,
      monthly_amount: parseAmount(editing.monthly_amount), notes: editing.notes }
    try {
      if (editing.id) await api.updateFamilyResource(editing.id, body)
      else await api.addFamilyResource(familyId, body)
      setEditing(null); onChanged()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const remove = async (r) => {
    if (!await dlg.confirm({ title: 'حذف مورد', body: `حذف «${r.name}» من موارد الأسرة؟`, confirmLabel: 'حذف', danger: true })) return
    try { await api.deleteFamilyResource(r.id); onChanged() } catch (e) { await dlg.alert({ title: 'تعذّر الحذف', body: e.message }) }
  }
  const setF = (k) => (e) => setEditing((x) => ({ ...x, [k]: e.target.value }))
  return (
    <section className="card" aria-labelledby="ff-res-h">
      <div className="ff-sec-row">
        <h3 id="ff-res-h" className="ff-sec-h" style={{ margin: 0 }}>موارد الأسرة</h3>
        {canEdit && !editing && (
          <button type="button" className="ff-btn-soft"
                  onClick={() => { setErr(null); setEditing({ id: null, source_kind: 'charity', name: '', relation: '', monthly_amount: '', notes: '' }) }}>+ مورد</button>
        )}
      </div>
      {resources.length === 0 && !editing && <p className="ff-empty">ما في مساعدات ثابتة مسجّلة من جمعيات أو أقارب.</p>}
      {resources.length > 0 && (
        <table className="rtable" style={{ marginTop: 10 }}>
          <thead><tr><th>من</th><th>الاسم</th><th>القرابة</th><th>بالشهر</th><th>ملاحظات</th>{canEdit && <th aria-label="إجراءات" />}</tr></thead>
          <tbody>
            {resources.map((r) => (
              <tr key={r.id}>
                <td data-label="من">{RESOURCE_KINDS[r.source_kind]}</td>
                <td data-label="الاسم">{r.name}</td>
                <td data-label="القرابة">{r.relation || '—'}</td>
                <td data-label="بالشهر" className="num">{fmtAmount(r.monthly_amount)}</td>
                <td data-label="ملاحظات">{r.notes || '—'}</td>
                {canEdit && (
                  <td className="ff-row-actions">
                    <button type="button" className="ghost" onClick={() => { setErr(null); setEditing({ ...r, monthly_amount: r.monthly_amount == null ? '' : String(Number(r.monthly_amount)), relation: r.relation || '', notes: r.notes || '' }) }}>تعديل</button>
                    <button type="button" className="ghost" onClick={() => remove(r)}>حذف</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={3}>المجموع</td><td className="num"><b>{fmtAmount(total)}</b></td><td colSpan={canEdit ? 2 : 1} /></tr></tfoot>
        </table>
      )}
      {editing && (
        <div className="ff-res-row" style={{ marginTop: 12 }}>
          <div className="field">
            <label htmlFor="re-k">من</label>
            <Combobox id="re-k" search={false} value={editing.source_kind} onChange={(v) => setEditing((x) => ({ ...x, source_kind: v }))}
                      options={Object.entries(RESOURCE_KINDS).map(([value, label]) => ({ value, label }))} />
          </div>
          <div className="field"><label htmlFor="re-n">الاسم</label><input id="re-n" value={editing.name} onChange={setF('name')} autoFocus /></div>
          <div className="field">
            <label htmlFor="re-r">القرابة</label>
            <input id="re-r" value={editing.source_kind === 'person' ? editing.relation : ''} disabled={editing.source_kind !== 'person'} onChange={setF('relation')} />
          </div>
          <div className="field"><label htmlFor="re-a">المبلغ الشهري</label><input id="re-a" value={editing.monthly_amount} onChange={setF('monthly_amount')} dir="ltr" inputMode="numeric" /></div>
          <div className="field"><label htmlFor="re-x">ملاحظات</label><input id="re-x" value={editing.notes} onChange={setF('notes')} /></div>
          <span />
          <div className="ff-add-row ff-span-all">
            <button type="button" disabled={busy || !editing.name.trim()} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
            <button type="button" className="ghost" onClick={() => setEditing(null)}>إلغاء</button>
            {err && <span className="error" role="alert" style={{ margin: 0 }}>{err}</span>}
          </div>
        </div>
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
        ? <p className="ff-empty">ما في دراسة اجتماعية لهالعائلة بعد.{canEdit ? ' ضيفيها لما ترجع ورقة اللجنة.' : ''}</p>
        : (
          <table className="rtable" style={{ marginTop: 10 }}>
            <thead><tr><th>التاريخ</th><th>السكن</th><th>المريض بحاجة إلى</th><th>اقتراح اللجنة</th><th>النسبة</th></tr></thead>
            <tbody>
              {studies.map((s, i) => (
                <tr key={s.id}>
                  <td data-label="التاريخ"><Link to={`/social-studies/${s.id}`}>{fmtYmd(s.study_ymd)}</Link>{i === 0 && <span className="badge blue" style={{ marginInlineStart: 6 }}>الأحدث</span>}{s.locked_at && <span className="badge" style={{ marginInlineStart: 6 }}>مقفلة</span>}</td>
                  <td data-label="السكن">{HOUSING_OWNERSHIP[s.housing_ownership] || '—'}{s.rent_amount != null && ` · ${fmtAmount(s.rent_amount)}`}</td>
                  <td data-label="بحاجة إلى">{s.patient_needs || '—'}</td>
                  <td data-label="الاقتراح">{s.committee_proposal || '—'}</td>
                  <td data-label="النسبة" className="num">{s.proposed_percentage != null ? <b>{Number(s.proposed_percentage)}%</b> : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>)}
    </section>
  )
}

// ═══ الأملاك — نمط الموارد: إضافة وتعديل وحذف، وكل تغيير بأثر ═══
function PropertiesCard({ familyId, properties, canEdit, onChanged }) {
  const dlg = useDialogs()
  const [editing, setEditing] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [kinds, setKinds] = useState(DEFAULT_PROPERTY_KINDS)
  useEffect(() => { if (editing) api.propertyKinds().then((r) => setKinds(r.kinds)).catch(() => {}) }, [editing])
  const rentTotal = properties.reduce((s, p) => s + (Number(p.monthly_rent) || 0), 0)
  const save = async () => {
    setErr(null); setBusy(true)
    const body = { kind: editing.kind, ownership: editing.ownership, monthly_rent: parseAmount(editing.monthly_rent), notes: editing.notes }
    try {
      if (editing.id) await api.updateFamilyProperty(editing.id, body)
      else await api.addFamilyProperty(familyId, body)
      setEditing(null); onChanged()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const remove = async (p) => {
    if (!await dlg.confirm({ title: 'حذف ملك', body: `حذف «${p.kind}» من أملاك العائلة؟ بيضل مسجّل بسجل التعديلات.`, confirmLabel: 'حذف', danger: true })) return
    try { await api.deleteFamilyProperty(p.id); onChanged() } catch (e) { await dlg.alert({ title: 'تعذّر الحذف', body: e.message }) }
  }
  return (
    <section className="card" aria-labelledby="ff-prop-h">
      <div className="ff-sec-row">
        <h3 id="ff-prop-h" className="ff-sec-h" style={{ margin: 0 }}>الأملاك</h3>
        {canEdit && !editing && (
          <button type="button" className="ff-btn-soft"
                  onClick={() => { setErr(null); setEditing({ id: null, kind: '', ownership: 'owned', monthly_rent: '', notes: '' }) }}>+ ملك</button>
        )}
      </div>
      {properties.length === 0 && !editing && <p className="ff-empty">ما في أملاك مسجّلة.</p>}
      {properties.length > 0 && (
        <table className="rtable" style={{ marginTop: 10 }}>
          <thead><tr><th>النوع</th><th>الملكية</th><th>مأجّر بالشهر</th><th>ملاحظة</th>{canEdit && <th aria-label="إجراءات" />}</tr></thead>
          <tbody>
            {properties.map((p) => (
              <tr key={p.id}>
                <td data-label="النوع"><b>{p.kind}</b></td>
                <td data-label="الملكية">{PROPERTY_OWNERSHIP[p.ownership]}</td>
                <td data-label="مأجّر" className="num">{p.monthly_rent != null ? fmtAmount(p.monthly_rent) : '—'}</td>
                <td data-label="ملاحظة">{p.notes || '—'}</td>
                {canEdit && (
                  <td className="ff-row-actions">
                    <button type="button" className="ghost" onClick={() => { setErr(null); setEditing({ ...p, monthly_rent: p.monthly_rent == null ? '' : String(Number(p.monthly_rent)), notes: p.notes || '' }) }}>تعديل</button>
                    <button type="button" className="ghost" onClick={() => remove(p)}>حذف</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          {rentTotal > 0 && <tfoot><tr><td colSpan={2}>إيجار الأملاك (داخل بالدخل)</td><td className="num"><b>{fmtAmount(rentTotal)}</b></td><td colSpan={canEdit ? 2 : 1} /></tr></tfoot>}
        </table>
      )}
      {editing && (
        <div style={{ marginTop: 12 }}>
          <PropertyFields idx="e" p={editing} kinds={kinds} set={(k) => (v) => setEditing((x) => ({ ...x, [k]: v?.target ? v.target.value : v }))} />
          <div className="ff-add-row" style={{ marginTop: 10 }}>
            <button type="button" disabled={busy || !editing.kind.trim()} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
            <button type="button" className="ghost" onClick={() => setEditing(null)}>إلغاء</button>
            {err && <span className="error" role="alert" style={{ margin: 0 }}>{err}</span>}
          </div>
        </div>
      )}
    </section>
  )
}

// ═══ سجلّ التعديلات — كل تغيير على الملف وأفراده وموارده وأملاكه ودراساته ═══
const ENTITY_LABEL = { family: 'بيانات الملف', resource: 'مورد', property: 'ملك', study: '', person: '' }
const FIELD_LABEL = {
  file_number: 'رقم الملف', serial_no: 'المسلسل', opened_at: 'تاريخ الفتح', applicant_name: 'مقدّم الطلب',
  applicant_phone: 'هاتف مقدّم الطلب', current_address: 'العنوان الحالي', previous_address: 'العنوان السابق',
  phone: 'الهاتف', mobile: 'الجوال', family_card_no: 'رقم البطاقة', family_card_date: 'تاريخ البطاقة',
  civil_registry: 'مكان ورقم القيد', notes: 'ملاحظات',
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
  data_issue: 'ملاحظة الأرشيف',
}
const fieldLabel = (f) => {
  if (!f) return ''
  const [k, who] = f.split(':')
  if (who) return `${k === 'monthly_support' ? 'مساعدة' : 'سكن'} ${who}`
  return FIELD_LABEL[k] || k
}
const showVal = (field, v) => {
  if (v == null || v === '') return '—'
  const k = (field || '').split(':')[0]
  if (v === 'true') return k === 'lives_separately' ? 'منفصل' : 'نعم'
  if (v === 'false') return k === 'lives_separately' ? 'معهم' : 'لا'
  const maps = { housing_ownership: HOUSING_OWNERSHIP, ownership: PROPERTY_OWNERSHIP, source_kind: RESOURCE_KINDS,
    employment_status: EMPLOYMENT, relation: RELATIONS, house_condition: CONDITIONS, facilities_condition: CONDITIONS,
    furniture_condition: CONDITIONS }
  if (maps[k]?.[v]) return maps[k][v]
  if (k === 'marital_status') return MARITAL_STATUS[v]?.m || v
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtYmd(v)
  if (/^\d+(\.\d+)?$/.test(v) && !['birth_year', 'file_number', 'serial_no', 'national_id', 'mobile', 'phone', 'applicant_phone', 'family_card_no'].includes(k)) return fmtAmount(v)
  return v
}
function HistoryCard({ history }) {
  if (history.length === 0) return null
  return (
    <section className="card" aria-labelledby="ff-hist-h">
      <details>
        <summary className="ff-hist-sum"><h3 id="ff-hist-h" className="ff-sec-h" style={{ display: 'inline', margin: 0 }}>سجل التعديلات</h3>
          <span className="ff-note" style={{ marginInlineStart: 8 }}>({history.length}) — مين عدّل شو وإمتى</span></summary>
        <ul className="ff-hist">
          {history.map((x, i) => (
            <li key={i}>
              <span className="ff-hist-when">{fmtDateTime(x.changed_at)} · {x.changed_by_name || '—'}</span>
              <span className="ff-hist-what">
                {x.action === 'create' && (x.entity === 'family' ? <b>فتح الملف</b>
                  : <><b>إضافة</b> {ENTITY_LABEL[x.entity]} {x.subject}{x.new_value ? ` (${x.new_value})` : ''}</>)}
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
      </details>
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

  const [params] = useSearchParams()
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
  const latest = h.studies?.[0]
  const numbers = familyNumbers({
    members: h.members, resources: h.resources || [], properties: h.properties || [],
    study: latest ? { members: [{ monthly_support: latest.members_support }], housing_ownership: latest.housing_ownership, rent_amount: latest.rent_amount } : null,
  })
  const cover = coverFrom({ members: h.members, file_number: h.file_number, serial_no: h.serial_no, opened_at: h.opened_ymd })

  return (
    <div className="ff-page">
      <h2>
        ملف {h.file_number} — عائلة {h.head_name}
        {active && (suspended
          ? <span className="standing-badge suspended" style={{ marginRight: 10 }}>اعتماد معلّق</span>
          : <span className="standing-badge" style={{ marginRight: 10 }}>معتمدة دائماً</span>)}
      </h2>
      <p className="subtitle">
        فُتح في {fmtYmd(h.opened_ymd)} · {h.current_address || 'بدون عنوان'} ·
        جوال: <span dir="ltr">{h.mobile || '—'}</span>
      </p>

      <div className="ff-layout">
      <div className="ff-main">

      {params.get('merged') && (
        <p className="fm-banner" role="status">✓ اندمج ملف {params.get('merged')} بهاد الملف. رقمه صار يوصل لهون.</p>)}
      {params.get('from') && (
        <p className="fm-banner" role="status">ملف {params.get('from')} مدموج بهاد الملف — وصلتِ لهون منه.</p>)}

      <ArchiveIssues h={h} canEdit={canEdit} onChanged={load} />

      <div className="tiles">
        <div className="tile"><div className="label">أفراد العائلة</div><div className="value">{h.members.length}</div></div>
        <div className="tile"><div className="label">طلبات العائلة</div><div className="value">{h.requests.length}</div></div>
        <div className="tile">
          <div className="label">إجمالي المصروف للعائلة</div>
          <div className="value" style={{ fontSize: 22 }}>{fmtMoney(h.disbursed_total)}</div>
          <div className="hint">عبر كل الطلبات وسندات الصرف</div>
        </div>
      </div>

      <HeaderCard h={h} canEdit={canEdit} onSaved={load} />

      {/* ═══ الاعتماد الدائم: الشروط + الطلب الأصلي + سجلّ المنح والسحب ═══
          الشروط معروضة نصاً لأن الموظف يحتاج أن يعرف **لماذا** مرّ طلب ولم يمرّ غيره. */}
      {(active || history.length > 0) && (
        <div className="card">
          <h3>الاعتماد الدائم</h3>
          {active ? (
            <>
              <p>
                <strong>{DECISION_TYPES[active.decision_type] || active.decision_type}</strong>
                {active.decision_type === 'percentage' && active.decision_value != null &&
                  <> — {Number(active.decision_value)}%</>}
                {' · السقف لكل طلب: '}<strong>{fmtMoney(active.per_request_cap)}</strong>
                {active.review_date && <> · تاريخ إعادة النظر: {fmtDate(active.review_date)}</>}
              </p>
              <p className="hint">
                مُنح من الطلب رقم{' '}
                <Link to={`/requests/${active.source_request_id}`}>{active.source_request_no}</Link>
                {' '}بواسطة {active.granted_by_name || '—'} في {fmtDate(active.granted_at)}.
              </p>
              <p className="hint">
                يمرّ الطلب تلقائياً إذا: التزامه ضمن السقف، ولم يفت تاريخ إعادة النظر،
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
          ) : <p className="empty">لا اعتماد فعّال — طلبات العائلة تمرّ بمراجعة المجلس</p>}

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

      <div className="card">
        <h3>أفراد العائلة — انقر على الفرد لعرض سجل مساعداته وتعديله</h3>
        <table className="rtable">
          <thead>
            <tr><th>الاسم</th><th>القرابة</th><th>الأب</th><th>الأم</th><th>التولّد</th><th>الوضع</th><th style={{ minWidth: 150 }}>الشغل</th><th>الدخل الشهري</th><th>مكان العمل</th><th>طلباته</th></tr>
          </thead>
          <tbody>
            {h.members.map((m) => (
              <tr key={m.id} className="clickable" onClick={() => navigate(`/persons/${m.id}`)}>
                <td>
                  <span className="plain" style={{ fontWeight: 700 }}>{m.name}</span>
                  {m.is_head && <span className="badge blue" style={{ marginInlineStart: 8 }}>رب العائلة</span>}
                </td>
                <td data-label="القرابة">{RELATIONS[m.relation]}</td>
                <td data-label="الأب">{m.father_name || '—'}</td>
                <td data-label="الأم">{m.mother_name || '—'}</td>
                <td data-label="التولّد" className="num">{m.birth_year || '—'}</td>
                <td data-label="الوضع">
                  {maritalOf(m) || '—'}
                  {m.lives_separately && <span className="badge" style={{ marginInlineStart: 6 }}>ساكن لحاله</span>}
                </td>
                <td data-label="الشغل">{workText(m)}</td>
                <td data-label="الدخل" className="num">
                  {m.employment_status === 'not_working' ? (m.pension_amount ? '' : '—') : fmtAmount(m.monthly_wage)}
                  {m.pension_amount != null && Number(m.pension_amount) > 0 && <div className="ff-note">تقاعد {fmtAmount(m.pension_amount)}</div>}
                </td>
                <td data-label="مكان العمل">{m.workplace || '—'}</td>
                <td data-label="طلباته" className="num">
                  {m.requests_count > 0
                    ? <span className="badge good">{m.requests_count} طلب</span>
                    : <span style={{ color: 'var(--muted)' }}>—</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {canEdit && <AddMember familyId={id} members={h.members} onCreated={load} />}
      </div>

      <ResourcesCard familyId={id} resources={h.resources || []} canEdit={canEdit} onChanged={load} />
      <PropertiesCard familyId={id} properties={h.properties || []} canEdit={canEdit} onChanged={load} />
      <StudiesCard familyId={id} studies={h.studies || []} canEdit={canEdit} />
      {h.merged_from?.length > 0 && (
        <section className="card" aria-labelledby="fm-from-h">
          <h3 id="fm-from-h" className="ff-sec-h">ملفات مدموجة بهاد الملف</h3>
          <ul className="fm-from">
            {h.merged_from.map((m) => (
              <li key={m.id}><b>ملف {m.file_number}</b> · {fmtDateTime(m.merged_at)} · {m.merged_by_name || '—'}
                {m.reason && <span className="ff-note"> — {m.reason}</span>}</li>
            ))}
          </ul>
        </section>)}
      <HistoryCard history={h.history || []} />

      <div className="card">
        <h3 style={{ justifyContent: 'space-between' }}>
          طلبات هذه العائلة
          {role === 'officer' && (
            <button style={{ padding: '7px 16px', fontSize: 12.5 }}
                    onClick={() => navigate(`/requests/new?family=${id}`)}>
              ＋ تقديم طلب لهذه العائلة
            </button>
          )}
        </h3>
        <table>
          <thead>
            <tr><th>رقم الطلب</th><th>النوع</th><th>المستفيدون</th><th>التاريخ</th><th>الحالة</th><th>المصروف</th></tr>
          </thead>
          <tbody>
            {h.requests.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => navigate(`/requests/${r.id}`)}>
                <td className="num">طلب {r.request_no}</td>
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
                <td>{statusBadge(r.status)}</td>
                <td className="num">{fmtMoney(r.disbursed_total)}</td>
              </tr>
            ))}
            {h.requests.length === 0 && <tr><td colSpan={6} className="empty">لا طلبات على هذا الملف</td></tr>}
          </tbody>
        </table>
      </div>
      </div>

      <aside className="ff-aside" aria-label="ملخص الملف">
        <CoverCard cover={cover} printTo={`/families/${id}/cover`} />
        <NumbersCard n={numbers} withRent
          note={latest ? `حسب أحدث دراسة (${fmtYmd(latest.study_ymd)}): مساعدة الأبناء الساكنين لحالهم والإيجار` : 'بلا دراسة اجتماعية بعد — بدون إيجار ولا مساعدة الأبناء'} />
        {latest?.proposed_percentage != null && (
          <div className="card ff-side-card ff-good">
            <span>النسبة المقترحة بالدراسة</span><b>{Number(latest.proposed_percentage)}%</b>
          </div>
        )}
      </aside>
      </div>
    </div>
  )
}
