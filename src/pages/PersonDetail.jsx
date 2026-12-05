import { useEffect, useState } from 'react'
import { useDialogs } from '../dialogs.jsx'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, RELATIONS, STATUSES, MARITAL_STATUS, maritalLabel, fmtDate, fmtDateTime, fmtMoney } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { isReadOnly } from '../permissions.js'
import { EMPLOYMENT, NOT_WORKING_REASONS, workText, fmtAmount, EDUCATION_LEVELS, educationText } from '../family-file.js'
import { CaseDetailFields, caseDetailPayload } from '../components/family/MemberFields.jsx'
import Combobox from '../components/Combobox.jsx'

function statusBadge(status) {
  const cls =
    status === 'rejected' ? 'bad'
    : ['decided', 'disbursing', 'disbursed', 'closed'].includes(status) ? 'good'
    : ['submitted', 'under_review'].includes(status) ? 'warn'
    : ''
  return <span className={`badge ${cls}`}>{STATUSES[status] || status}</span>
}

// الابن/الابنة وحدهما تُفرض عليهما الحالة الاجتماعية
const isChild = (relation) => relation === 'son' || relation === 'daughter'
const WITH_CHILDREN = new Set(['married', 'divorced', 'widowed'])

function EditForm({ person, onSaved, onCancel }) {
  const blank = {
    name: person.name || '', father_name: person.father_name || '', mother_name: person.mother_name || '',
    birth_year: person.birth_year || '', relation: person.relation,
    marital_status: person.marital_status || '', daughters_count: person.daughters_count ?? '',
    sons_count: person.sons_count ?? '', occupation: person.occupation || '',
    monthly_wage: person.monthly_wage ?? '', national_id: person.national_id || '', notes: person.notes || '',
    workplace: person.workplace || '', lives_separately: !!person.lives_separately,
    employment_status: person.employment_status || null, previous_occupation: person.previous_occupation || '',
    not_working_reason: person.not_working_reason || '',
    pension_amount: person.pension_amount == null ? '' : String(Number(person.pension_amount)),
    education_level: person.education_level || '', education_notes: person.education_notes || '',
    has_chronic: !!person.has_chronic, chronic_notes: person.chronic_notes || '',
    medication_cost: person.medication_cost == null ? '' : String(Number(person.medication_cost)),
    has_disability: !!person.has_disability, disability_notes: person.disability_notes || '',
    is_deceased: !!person.is_deceased, death_cause: person.death_cause || '',
  }
  const [form, setForm] = useState(blank)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const child = isChild(form.relation)
  const showCounts = child && WITH_CHILDREN.has(form.marital_status)

  const submit = async (e) => {
    e.preventDefault()
    setErr(null); setBusy(true)
    try {
      const body = {
        version: person.version,
        name: form.name, father_name: form.father_name || null, mother_name: form.mother_name || null,
        birth_year: form.birth_year ? Number(form.birth_year) : null,
        relation: form.relation,
        marital_status: form.marital_status || null,
        daughters_count: showCounts && form.daughters_count !== '' ? Number(form.daughters_count) : null,
        sons_count: showCounts && form.sons_count !== '' ? Number(form.sons_count) : null,
        occupation: form.occupation || null,
        monthly_wage: form.monthly_wage !== '' ? Number(form.monthly_wage) : null,
        national_id: form.national_id || null, notes: form.notes || null,
        workplace: form.workplace || null,
        employment_status: form.employment_status || null,
        previous_occupation: form.previous_occupation || null,
        not_working_reason: form.not_working_reason || null,
        pension_amount: form.pension_amount !== '' ? Number(String(form.pension_amount).replace(/[,\s]/g, '')) : null,
        lives_separately: child ? !!form.lives_separately : false,
        ...caseDetailPayload(form),
      }
      const updated = await api.updatePerson(person.id, body)
      onSaved(updated)
    } catch (ex) { setErr(ex.message) }
    finally { setBusy(false) }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h3>تعديل بيانات {person.name.split(' ')[0]}</h3>
      <div className="inline">
        <div className="field"><label>الاسم</label><input value={form.name} onChange={set('name')} required /></div>
        <div className="field"><label>اسم الأب</label><input value={form.father_name} onChange={set('father_name')} /></div>
        <div className="field"><label>اسم الأم</label><input value={form.mother_name} onChange={set('mother_name')} /></div>
        <div className="field"><label>سنة الميلاد</label><input type="number" value={form.birth_year} onChange={set('birth_year')} /></div>
      </div>
      <div className="inline">
        {/* العلاقة: تبديل ابن↔ابنة فقط لتصحيح الجنس. غيرهما معطّل (تغييره خارج النطاق). */}
        <div className="field">
          <label htmlFor="pe-rel">العلاقة</label>
          {isChild(person.relation) ? (
            <Combobox id="pe-rel" search={false} value={form.relation} onChange={(v) => setForm((f) => ({ ...f, relation: v }))}
                      options={[{ value: 'son', label: 'ابن' }, { value: 'daughter', label: 'ابنة' }]} />
          ) : (
            <input value={RELATIONS[form.relation] || form.relation} disabled title="لا يمكن تغيير العلاقة من هنا" />
          )}
        </div>
        {/* الوضع الاجتماعي لكل الأفراد (ورقة «عائلة المريض»)؛ الإلزام للأبناء البالغين وحدهم بالخادم */}
        {(
          <div className="field">
            <label htmlFor="pe-ms">الحالة الاجتماعية</label>
            <Combobox id="pe-ms" search={false} placeholder="— غير محدَّدة —" value={form.marital_status}
                      onChange={(v) => setForm((f) => ({ ...f, marital_status: v }))}
                      options={Object.keys(MARITAL_STATUS).map((k) =>
                        ({ value: k, label: MARITAL_STATUS[k][/^wife_|^daughter$|^mother$/.test(form.relation) ? 'f' : 'm'] }))} />
          </div>
        )}
        {showCounts && (
          <>
            <div className="field"><label>عدد البنات</label><input type="number" min="0" value={form.daughters_count} onChange={set('daughters_count')} /></div>
            <div className="field"><label>عدد الصبيان</label><input type="number" min="0" value={form.sons_count} onChange={set('sons_count')} /></div>
          </>
        )}
      </div>
      <div className="inline">
        {/* الشغل: يعمل ⇒ المهنة والراتب ومكان العمل · لا يعمل ⇒ شو كان يعمل وليش والتقاعد */}
        <div className="field">
          <span className="ff-lbl" id="pe-emp">الشغل</span>
          <div className="ff-seg ff-seg-sm" role="group" aria-labelledby="pe-emp">
            {Object.entries(EMPLOYMENT).map(([k, v]) => (
              <button key={k} type="button" aria-pressed={form.employment_status === k} className={form.employment_status === k ? 'on' : ''}
                      onClick={() => setForm((f) => ({ ...f, employment_status: f.employment_status === k ? null : k }))}>{v}</button>
            ))}
          </div>
        </div>
        {form.employment_status === 'not_working' ? (
          <>
            <div className="field"><label htmlFor="pe-prev">شو كان يعمل</label><input id="pe-prev" value={form.previous_occupation} onChange={set('previous_occupation')} /></div>
            <div className="field">
              <label htmlFor="pe-why">ليش ما بيعمل</label>
              <Combobox id="pe-why" search={false} custom="سبب آخر…" placeholder="— اختاري —" value={form.not_working_reason}
                        onChange={(v) => setForm((f) => ({ ...f, not_working_reason: v }))}
                        options={NOT_WORKING_REASONS.map((r) => ({ value: r, label: r }))} />
            </div>
          </>
        ) : (
          <>
            <div className="field"><label htmlFor="pe-occ">المهنة</label><input id="pe-occ" value={form.occupation} onChange={set('occupation')} /></div>
            <div className="field"><label htmlFor="pe-wage">الراتب الشهري</label><input id="pe-wage" type="number" value={form.monthly_wage} onChange={set('monthly_wage')} /></div>
            <div className="field"><label htmlFor="pe-wp">مكان العمل</label><input id="pe-wp" value={form.workplace} onChange={set('workplace')} maxLength={200} /></div>
          </>
        )}
        <div className="field"><label htmlFor="pe-pen">راتب تقاعدي / معونة</label><input id="pe-pen" value={form.pension_amount} onChange={set('pension_amount')} dir="ltr" inputMode="numeric" /></div>
        <div className="field"><label>الرقم الوطني</label><input value={form.national_id} onChange={set('national_id')} dir="ltr" /></div>
      </div>
      <div className="pe-case">
        <CaseDetailFields m={form} id={(k) => `pe-${k}`} onChange={(k, v) => setForm((f) => ({ ...f, [k]: v }))} />
      </div>
      {child && (
        <label className="ff-check" style={{ marginBottom: 8 }}>
          <input type="checkbox" checked={form.lives_separately}
                 onChange={(e) => setForm((f) => ({ ...f, lives_separately: e.target.checked }))} />
          ساكن لحاله — أجره ما بينحسب على دخل البيت
        </label>
      )}
      <div className="field"><label>ملاحظات (500 حرف كحدّ أقصى)</label>
        <textarea rows={2} maxLength={500} value={form.notes} onChange={set('notes')} /></div>
      {err && <p className="error">{err}</p>}
      <div className="inline" style={{ marginTop: 8 }}>
        <button type="submit" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ التعديل'}</button>
        <button type="button" className="ghost" onClick={onCancel}>إلغاء</button>
      </div>
    </form>
  )
}

export default function PersonDetail() {
  const dlg = useDialogs()
  const { id } = useParams()
  const [p, setP] = useState(null)
  const [err, setErr] = useState(null)
  const [editing, setEditing] = useState(false)
  const navigate = useNavigate()
  const { role } = useRole()
  const readOnly = isReadOnly(role)

  const load = () => api.person(id).then(setP).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [id])

  if (err) return <p className="error">{err}</p>
  if (!p) return <p className="empty">جارٍ التحميل…</p>

  return (
    <>
      <div className="inline" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h2>{p.name}</h2>
        {/* التعديل للموظف فقط — المدير والمشرف العام اطّلاع */}
        {!readOnly && !editing && (
          <span style={{ display: 'inline-flex', gap: 8 }}>
            <button className="ghost" onClick={() => setEditing(true)}>تعديل البيانات</button>
            {role === 'officer' && !p.is_head && (
              <button className="ghost" style={{ color: 'var(--status-bad)' }} onClick={async () => {
                const reason = await dlg.prompt({
                  title: `حذف ${p.name}`,
                  body: 'للفرد اللي انضاف بالغلط بس. ما بينحذف إذا كان مستفيد من طلب أو داخل بدراسة. اكتبي السبب — بيتسجّل بسجل تعديلات الملف.',
                  placeholder: 'مثلاً: مكرّر، انكتب بالغلط', confirmLabel: 'حذف الفرد', danger: true, required: true,
                })
                if (!reason || !reason.trim()) return
                try { await api.deletePerson(p.id, reason.trim()); navigate(`/families/${p.family_id}`) }
                catch (e) { await dlg.alert({ title: 'ما انحذف', body: e.message }) }
              }}>حذف الفرد</button>
            )}
          </span>
        )}
      </div>
      <p className="subtitle">
        {p.is_deceased && <><span className="badge dead">{/^wife_|^mother$|^daughter$/.test(p.relation) ? 'متوفاة' : 'متوفى'}{p.death_cause ? ` — ${p.death_cause}` : ''}</span>{' '}</>}
        {RELATIONS[p.relation]} في عائلة{' '}
        <Link className="plain" to={`/families/${p.family_id}`}>{p.head_name} (ملف {p.file_number})</Link>
        {p.birth_year && <> · مواليد {p.birth_year}</>}
        {workText(p) !== '—' && <> · {workText(p)}</>}
        {p.employment_status !== 'not_working' && p.workplace && <> ({p.workplace})</>}
        {p.pension_amount != null && Number(p.pension_amount) > 0 && <> · تقاعد {fmtAmount(p.pension_amount)}</>}
        {!isChild(p.relation) && p.marital_status && <> · {MARITAL_STATUS[p.marital_status]?.[/^wife_|^mother$/.test(p.relation) ? 'f' : 'm']}</>}
        {p.lives_separately && <> · <span className="badge">ساكن لحاله</span></>}
        {/* الحالة الاجتماعية بجنس الفرد */}
        {isChild(p.relation) && (
          <> · {p.marital_status
            ? maritalLabel(p.marital_status, p.relation)
            : <span className="badge">غير محدَّد</span>}
            {WITH_CHILDREN.has(p.marital_status) && (p.daughters_count != null || p.sons_count != null) &&
              <> — {p.daughters_count ?? 0} بنات، {p.sons_count ?? 0} صبيان</>}
          </>
        )}
        {p.is_head && <> · <span className="badge blue">رب العائلة</span></>}
      </p>
      {(p.has_chronic || p.has_disability || educationText(p)) && (
        <p className="pe-facts">
          {p.has_chronic && <span className="badge warn">مرض{p.chronic_notes && `: ${p.chronic_notes}`}{Number(p.medication_cost) > 0 && ` · دوا ${fmtAmount(p.medication_cost)} بالشهر`}</span>}
          {p.has_disability && <span className="badge warn">إعاقة{p.disability_notes && `: ${p.disability_notes}`}</span>}
          {educationText(p) && <span className="badge">🎓 {educationText(p)}</span>}
        </p>
      )}
      {p.notes && <p className="note-line">📝 {p.notes}</p>}

      {editing && (
        <EditForm person={p} onCancel={() => setEditing(false)}
          onSaved={async (u) => {
            setEditing(false)
            load()
            if (u.standing_suspended) {
              await dlg.alert({
                title: 'عُلّق الاعتماد الدائم',
                body: 'عُدّلت هوية رب الأسرة — عُلّق الاعتماد الدائم بانتظار تأكيد المدير المسؤول.',
              })
            }
          }} />
      )}

      <div className="tiles">
        <div className="tile">
          <div className="label">طلبات هذا الفرد</div>
          <div className="value">{p.requests.length}</div>
          <div className="hint">كمستفيد — وحده أو مع آخرين</div>
        </div>
        <div className="tile">
          <div className="label">طلبات معتمدة له</div>
          <div className="value">{p.approved_count}</div>
        </div>
        <div className="tile">
          <div className="label">إجمالي المصروف على طلباته</div>
          <div className="value" style={{ fontSize: 22 }}>{fmtMoney(p.total_disbursed)}</div>
          <div className="hint">مجموع سندات الصرف على طلبات هو مستفيد منها</div>
        </div>
      </div>

      <div className="card">
        <h3>سجل المساعدات — كيف ساعدنا {p.name.split(' ')[0]}؟</h3>
        <table>
          <thead>
            <tr>
              <th>الطلب</th><th>النوع</th><th>الوصف</th><th>التاريخ</th>
              <th>الجلسة</th><th>القرار</th><th>الحالة</th><th>المصروف</th>
            </tr>
          </thead>
          <tbody>
            {p.requests.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => navigate(`/requests/${r.id}`)}>
                <td className="num">
                  طلب {r.id}
                  {r.beneficiaries_count > 1 && (
                    <span className="badge" style={{ marginInlineStart: 6 }}>مشترك ({r.beneficiaries_count})</span>
                  )}
                </td>
                <td>{AID_TYPES[r.aid_type]}</td>
                <td style={{ maxWidth: 260, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.description}</td>
                <td>{fmtDate(r.requested_at)}</td>
                <td className="num">{r.session_no ? `جلسة ${r.session_no}` : '—'}</td>
                <td>
                  {r.decision_type
                    ? <>{DECISION_TYPES[r.decision_type]}{r.decision_value != null && ` — ${r.decision_type === 'percentage' ? Number(r.decision_value) + '%' : fmtMoney(r.decision_value)}`}</>
                    : '—'}
                </td>
                <td>{statusBadge(r.status)}</td>
                <td className="num">{fmtMoney(r.disbursed_total)}</td>
              </tr>
            ))}
            {p.requests.length === 0 && <tr><td colSpan={8} className="empty">لا طلبات لهذا الفرد بعد</td></tr>}
          </tbody>
        </table>
      </div>

      {/* سجل التعديلات على بيانات هذا الفرد — أثر لا منع */}
      {p.edit_history?.length > 0 && (
        <div className="card">
          <h3>سجل التعديلات ({p.edit_history.length})</h3>
          <table>
            <thead><tr><th>الحقل</th><th>القيمة السابقة</th><th>القيمة الجديدة</th><th>مَن</th><th>متى</th></tr></thead>
            <tbody>
              {p.edit_history.map((h) => (
                <tr key={h.id}>
                  <td>{FIELD_LABELS[h.field] || h.field}</td>
                  <td className="muted">{histVal(h.field, h.old_value)}</td>
                  <td>{histVal(h.field, h.new_value)}</td>
                  <td>{h.changed_by_name || '—'}</td>
                  <td>{fmtDateTime(h.changed_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

// أسماء الحقول العربية لسجل التعديلات
const FIELD_LABELS = {
  name: 'الاسم', father_name: 'اسم الأب', mother_name: 'اسم الأم', birth_year: 'سنة الميلاد',
  relation: 'العلاقة', marital_status: 'الحالة الاجتماعية', daughters_count: 'عدد البنات',
  sons_count: 'عدد الصبيان', occupation: 'المهنة', monthly_wage: 'الدخل الشهري',
  national_id: 'الرقم الوطني', notes: 'ملاحظات',
  workplace: 'مكان العمل', lives_separately: 'ساكن لحاله', employment_status: 'الشغل',
  previous_occupation: 'كان يعمل', not_working_reason: 'سبب عدم العمل', pension_amount: 'الراتب التقاعدي',
  has_chronic: 'مرض', chronic_notes: 'وصف المرض', medication_cost: 'كلفة الدوا', has_disability: 'إعاقة',
  disability_notes: 'وصف الإعاقة', education_level: 'الدراسة', education_notes: 'تفاصيل الدراسة',
  is_deceased: 'متوفى', death_cause: 'سبب الوفاة',
}
const histVal = (f, v) => {
  if (v == null || v === '') return '—'
  if (f === 'education_level') return EDUCATION_LEVELS[v] || v
  if (v === 'true') return 'نعم'
  if (v === 'false') return 'لا'
  return v
}
