import { Fragment, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, RELATIONS, ARCHIVE_TONES, isArchiveResult, paidUnknown, statusLabel, MARITAL_STATUS, maritalLabel, fmtDate, fmtDateTime, fmtMoney } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { ArchiveDecisions, decisionsCount } from '../components/request/ArchiveResult.jsx'
import { isReadOnly } from '../permissions.js'
import { workText, fmtAmount, EDUCATION_LEVELS, educationText } from '../family-file.js'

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

// الابن/الابنة وحدهما تُفرض عليهما الحالة الاجتماعية
const isChild = (relation) => relation === 'son' || relation === 'daughter'
const WITH_CHILDREN = new Set(['married', 'divorced', 'widowed'])

export default function PersonDetail() {
  const { id } = useParams()
  const [p, setP] = useState(null)
  const [err, setErr] = useState(null)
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
        {/* التعديل والحذف والسجل بنافذة الفرد بملف العيلة (family-simple) */}
        {!readOnly && role === 'officer' && (
          <span style={{ display: 'inline-flex', gap: 8 }}>
            <button className="ghost" onClick={() => navigate(`/families/${p.family_id}?member=${p.id}`)}>تعديل البيانات</button>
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
          <div className="value" style={{ fontSize: 22 }}>{!(Number(p.total_disbursed) > 0) && p.requests.some(paidUnknown) ? 'غير مسجّل' : fmtMoney(p.total_disbursed)}</div>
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
              <Fragment key={r.id}>
              <tr className={`clickable${r.decisions?.length ? ' ar-head' : ''}`} onClick={() => navigate(`/requests/${r.id}`)}>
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
                  {r.decisions?.length ? decisionsCount(r) : r.decision_type && r.status_key !== 'archive_mixed'
                    ? <>{DECISION_TYPES[r.decision_type]}{r.decision_value != null && ` — ${r.decision_type === 'percentage' ? Number(r.decision_value) + '%' : fmtMoney(r.decision_value)}`}</>
                    : '—'}
                </td>
                <td>{statusBadge(r)}</td>
                {paidUnknown(r) ? <td className="rx-unknown">غير مسجّل</td> : <td className="num">{fmtMoney(r.disbursed_total)}</td>}
              </tr>
              {r.decisions?.length > 0 && <tr className="ar-body"><td colSpan={8}><ArchiveDecisions r={r} /></td></tr>}
              </Fragment>
            ))}
            {p.requests.length === 0 && <tr><td colSpan={8} className="empty">لا طلبات لهذا الفرد بعد</td></tr>}
          </tbody>
        </table>
      </div>

      {/* سجل التعديلات على بيانات هذا الفرد — مخفي بكبسة (نفس اللي بنافذة الفرد) */}
      {p.edit_history?.length > 0 && (
        <details className="card">
          <summary className="ff-hist-sum"><h3 style={{ display: 'inline', margin: 0 }}>سجل التعديلات</h3> <span className="ff-note">({p.edit_history.length})</span></summary>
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
        </details>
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
