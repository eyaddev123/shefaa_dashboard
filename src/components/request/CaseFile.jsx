import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AID_TYPES, DECISION_TYPES, MARITAL_STATUS, PARTY_KINDS, RELATIONS, SERVICE_UNITS, STATUSES, fmtDate, fmtDateTime, fmtMoney, NUM_LOCALE, todayLocal } from '../../api.js'
import { CONDITIONS, FURNITURE, HOUSING_OWNERSHIP, familyNumbers, fmtYmd, isFemale, isStudying, educationText, fatherText } from '../../family-file.js'
import { AssetsTables } from '../family/StudyAssets.jsx'
import AttachmentViewer, { Thumb } from '../AttachmentViewer.jsx'

// ═══ صفحة الطلب كملف قضية (فرع request-review، 2026-12-03) ═══
// طلب المستخدم: عضو المجلس ما عنده وقت يفوت على ملف العيلة والأبناء — بدّو يشوف كل شي
// ويقرّر من نفس الصفحة. الترتيب: خلاصة بنظرة ← تبويبات (الطلب أوّلاً) ← القرار ثابت جنبها.

const num = (v) => (v == null || v === '' ? null : Number(v))
const amt = (v) => (num(v) == null ? '—' : Number(v).toLocaleString('ar-SY-u-nu-latn'))
const thisYear = () => Number(todayLocal().slice(0, 4))
const ageOf = (m) => (m.birth_year ? thisYear() - Number(m.birth_year) : null)
const maritalOf = (m) => (m.marital_status ? MARITAL_STATUS[m.marital_status]?.[isFemale(m.relation) ? 'f' : 'm'] : null)

// عمر الدراسة بالأشهر من «YYYY-MM-DD» لليوم (نصّاً، بلا Date)
// اليوم — أو يوم القرار إذا الطلب معروض من لقطته (عمر الدراسة ساعة القرار، مش اليوم)
export const asOfYmd = (r) => (r?.decision_snapshot && r.decided_ymd ? r.decided_ymd : todayLocal())
export function monthsSince(ymd, to = todayLocal()) {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd || ''))
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(to)
  if (!a || !b) return null
  let m = (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2]))
  if (Number(b[3]) < Number(a[3])) m -= 1
  return Math.max(m, 0)
}
const monthsText = (n) => (n === 0 ? 'أقل من شهر' : n === 1 ? 'شهر' : n === 2 ? 'شهرين' : `${n} ${n <= 10 ? 'أشهر' : 'شهر'}`)
// دراسة أقدم من هيك بتطلع تنبيه: الوضع يمكن تغيّر
export const STUDY_STALE_MONTHS = 12

// «2 صبيان وبنت» · «صبي وبنتين» · «بلا أولاد»
export function kidsText(sons, daughters) {
  const s = num(sons), d = num(daughters)
  if (s == null && d == null) return null
  const parts = []
  if (s === 1) parts.push('صبي'); else if (s === 2) parts.push('صبيين'); else if (s > 2) parts.push(`${s} صبيان`)
  if (d === 1) parts.push('بنت'); else if (d === 2) parts.push('بنتين'); else if (d > 2) parts.push(`${d} بنات`)
  return parts.length ? parts.join(' و') : 'بلا أولاد'
}
const ofWord = (m) => (isFemale(m.relation) ? 'ها' : 'ه')
// «ما بيشتغل» بسبب الدراسة أو البيت مو بطالة — ما منلوّنه أحمر ولا منعدّه مع العاطلين
const STUDYING = 'دراسة', HOMEMAKER = 'ربّة منزل'
// كبير بالسن (60+) أو متقاعد بمعاش: ما بيشتغل بس مو عاطل
const idleKind = (m) => (m.employment_status !== 'not_working' ? null
  : m.not_working_reason === STUDYING || isStudying(m) ? 'study' : m.not_working_reason === HOMEMAKER ? 'home'
  : (ageOf(m) ?? 0) >= 60 || num(m.pension_amount) > 0 ? 'old' : 'idle')
const isChild = (m) => ageOf(m) != null && ageOf(m) < 15

// ─── خلاصة بنظرة: خمس بطاقات ───
export function CaseGlance({ r, fam, study }) {
  const n = fam ? familyNumbers({ members: fam.members || [], resources: fam.resources || [], properties: fam.properties || [], study }) : null
  const cost = num(r.expected_cost), disc = num(r.provider_discount) || 0
  const living = (fam?.members || []).filter((m) => !m.lives_separately)
  const away = (fam?.members || []).filter((m) => m.lives_separately)
  const retired = living.filter((m) => num(m.pension_amount) > 0).length
  // اللي قبل هالطلب بس — الطلب القديم ما بيعدّ اللي إجا بعده
  const others = r.family_requests.filter((q) => Number(q.request_no) < Number(r.request_no))
  const disbursedBefore = others.reduce((t, q) => t + (Number(q.disbursed_total) || 0), 0)
  const helped = others.filter((q) => ['full_approval', 'percentage', 'fixed_amount'].includes(q.decision_type))
  const last = [...others].sort((a, b) => String(b.requested_ymd).localeCompare(String(a.requested_ymd)))[0]
  return (
    <div className="rx-glance">
      <div className="rx-tile main">
        <span>{disc > 0 ? 'الكلفة بعد حسم الطبيب' : 'الكلفة المتوقعة'}</span>
        <b>{cost ? amt(cost - Math.min(disc, cost)) : 'غير محدّدة'}</b>
        <small>{disc > 0 && cost ? `الكاملة ${amt(cost)} · الحسم ${amt(disc)}` : cost ? AID_TYPES[r.aid_type] : 'الطلب بلا كلفة مكتوبة'}</small>
      </div>
      <div className="rx-tile">
        <span>يبقى للفرد بالشهر</span>
        <b>{n?.perPerson != null ? amt(n.perPerson) : '—'}</b>
        <small>{study ? (n?.rent ? 'بعد الإيجار' : 'دخل ومساعدات ÷ الأفراد') : 'بلا دراسة — من الأجور وحدها'}</small>
      </div>
      <div className="rx-tile">
        <span>العائلة</span>
        <b>{fam ? `${living.length + away.length} أفراد` : '—'}</b>
        <small>{fam ? [`${living.length} بالبيت`, away.length && `${away.length} لحال${away.length === 1 ? 'ه' : 'هن'}`, `${n.earners} ${n.earners === 1 ? 'شغّال' : 'شغّالين'}`].filter(Boolean).join(' · ') : ''}</small>
      </div>
      <div className="rx-tile">
        <span>السكن</span>
        <b>{study?.housing_ownership ? HOUSING_OWNERSHIP[study.housing_ownership] : '—'}</b>
        <small>{study ? [study.housing_ownership === 'rent' && num(study.rent_amount) != null && `${amt(study.rent_amount)} بالشهر`,
          study.rooms_count != null && (Number(study.rooms_count) === 1 ? 'غرفة وحدة' : Number(study.rooms_count) === 2 ? 'غرفتين' : `${study.rooms_count} غرف`)].filter(Boolean).join(' · ') || '—' : 'ما في دراسة'}</small>
      </div>
      <div className="rx-tile">
        <span>ساعدناهم قبل</span>
        <b>{!others.length ? 'أول طلب' : helped.length ? `${helped.length} من ${others.length} ${others.length === 1 ? 'طلب' : 'طلبات'}` : `لا — ${others.length} ${others.length === 1 ? 'طلب' : 'طلبات'}`}</b>
        <small>{last ? `انصرف ${amt(disbursedBefore)} · آخره ${fmtYmd(last.requested_ymd)}` : 'ما في طلبات قبل'}</small>
      </div>
    </div>
  )
}

// ─── شارات التنبيه ───
export function CaseFlags({ r, fam, study }) {
  const flags = []
  if (!study) flags.push(['warn', '⚠ ما في دراسة اجتماعية لهالعيلة'])
  else {
    const m = monthsSince(study.study_ymd, asOfYmd(r))
    if (m != null && m >= STUDY_STALE_MONTHS) flags.push(['warn', `⚠ الدراسة الاجتماعية عمرها ${monthsText(m)}`])
  }
  if (fatherText(fam)) flags.push(['info', fatherText(fam)])
  if (r.family_edited_after_submit) flags.push(['warn', '⚠ انعدّلت بيانات العيلة بعد تقديم الطلب'])
  flags.push(r.attachments.length ? ['', `📎 ${r.attachments.length} ${r.attachments.length === 1 ? 'مرفق' : 'مرفقات'}`] : ['warn', '⚠ ما في مرفقات'])
  if (fam) {
    const issues = (fam.data_issues || []).length + (fam.members || []).reduce((s, p) => s + (p.data_issues || []).length, 0)
    flags.push(issues ? ['warn', `⚠ ${issues} ملاحظات بالبيانات`] : ['ok', '✓ ما في مشاكل بالبيانات'])
  }
  if (r.auto_skip_reason) flags.push(['', `ما مرّ تلقائياً: ${r.auto_skip_reason}`])
  return <div className="rx-flags">{flags.map(([c, t], i) => <span key={i} className={`rx-flag ${c}`}>{t}</span>)}</div>
}

// ─── التبويبات ───
export function CaseTabs({ tab, setTab, r, fam, study }) {
  const others = r.family_requests.filter((q) => String(q.id) !== String(r.id))
  const stale = !study || (monthsSince(study.study_ymd, asOfYmd(r)) ?? 0) >= STUDY_STALE_MONTHS
  const T = [
    ['req', 'الطلب'],
    ['people', 'الأفراد', fam?.members?.length],
    ['study', 'الدراسة الاجتماعية', null, stale],
    ['assets', 'الأملاك والموارد', fam ? (fam.resources?.length || 0) + (fam.properties?.length || 0) : null],
    ['hist', 'مساعداتنا السابقة', others.length],
    ['votes', 'آراء الأعضاء', `${r.reviews.length}/${r.board.length}`],
  ]
  return (
    <div className="rx-tabs" role="tablist">
      {T.map(([k, l, n, dot]) => (
        <button key={k} type="button" role="tab" aria-selected={tab === k} id={`rx-tab-${k}`}
                className={`rx-tab ${tab === k ? 'on' : ''} ${dot ? 'dot' : ''}`} onClick={() => setTab(k)}>
          {l}{n != null && <i>{n}</i>}
        </button>
      ))}
    </div>
  )
}

// ═══ تبويب الطلب ═══
export function RequestPane({ r, fam, canUpload, onUpload, onPhoneCapture, onDeleteAttachment, lockNote }) {
  // الورقة المفتوحة بالعارض (فوق الصفحة، بلا تاب جديد)
  const [viewing, setViewing] = useState(null)
  const cost = num(r.expected_cost), disc = num(r.provider_discount) || 0
  const byId = new Map((fam?.members || r.family_members).map((m) => [String(m.id), m]))
  return (
    <>
      <div className="rx-desc">{r.description}</div>
      <div className="rx-facts">
        <div className="rx-fact"><span>{r.beneficiaries.length > 1 ? 'المستفيدين' : 'المستفيد'}</span>
          <b>{r.beneficiaries.map((b) => {
            const m = byId.get(String(b.id)) || b
            const age = ageOf(m)
            return `${b.name} — ${RELATIONS[b.relation]}${age != null ? `، ${age} سنة` : ''}`
          }).join(' · ')}</b></div>
        <div className="rx-fact"><span>نوع المساعدة</span><b>{AID_TYPES[r.aid_type]}</b></div>
        <div className="rx-fact"><span>الجهة</span>
          <b>{r.party_id ? <Link className="plain" to={`/parties/${r.party_id}`}>{r.party_name}</Link> : 'لسا ما تحدّدت'}</b>
          {r.party_id && <small>{PARTY_KINDS[r.party_kind]}{r.referred_at ? ' · وُجِّه إليها' : ' · مقترحة'}</small>}</div>
        {r.service_name && <div className="rx-fact"><span>الخدمة</span>
          <b>{r.service_name}{r.quantity > 1 && ` × ${r.quantity} ${SERVICE_UNITS[r.service_unit] === 'شهرياً' ? 'شهر' : 'جلسة'}`}</b></div>}
        <div className="rx-fact"><span>تاريخ التقديم</span><b>{fmtDate(r.requested_at)}</b></div>
      </div>
      {cost ? (
        disc > 0 ? (
          <>
            <div className="rx-cells" id="disc-break">
              <div className="rx-cell"><span>الكلفة الكاملة</span><b>{amt(cost)}</b></div>
              <div className="rx-cell doc"><span>حسم الطبيب للجمعية</span><b>{amt(disc)}</b>
                <small>يعني {(Math.round((disc / cost) * 1000) / 10).toLocaleString('ar-SY-u-nu-latn')}%</small></div>
              <div className="rx-cell net"><span>بعد الحسم</span><b>{amt(cost - Math.min(disc, cost))}</b></div>
            </div>
            <p className="disc-src">
              {r.provider_discount_stage === 'decision'
                ? <>أضافه المجلس عند القرار{r.provider_discount_by_name && <> ({r.provider_discount_by_name})</>}
                    {r.provider_discount_requested != null && Number(r.provider_discount_requested) !== Number(r.provider_discount)
                      && <> — الموظفة كانت كاتبة {fmtMoney(r.provider_discount_requested)}</>}.</>
                : <>دخّلته {r.provider_discount_by_name || 'الموظفة'} مع الطلب.</>}
            </p>
          </>
        ) : (
          <div className="rx-cells one"><div className="rx-cell net"><span>الكلفة المتوقعة</span><b>{amt(cost)}</b></div></div>
        )
      ) : <p className="disc-src">ما في كلفة مكتوبة على هالطلب.</p>}
      {r.provider_discount == null && r.provider_discount_stage === 'decision' && r.provider_discount_requested != null && (
        <p className="disc-src">المجلس شال الحسم اللي كانت كاتبته الموظفة ({fmtMoney(r.provider_discount_requested)}).</p>
      )}
      <div className="rx-files">
        {r.attachments.map((a, k) => (
          <button key={a.id} type="button" className="rx-att" onClick={() => setViewing(k)} title={a.original_name}>
            <Thumb a={a} />
            <span className="rx-att-name">{a.original_name}</span>
            <small>{fmtDate(a.uploaded_at)}</small>
          </button>
        ))}
        {r.attachments.length === 0 && <span className="ff-empty">ما في مرفقات.</span>}
        {canUpload && onPhoneCapture && (
          <button type="button" className="rx-file add pc-open" onClick={onPhoneCapture}>📱 صوّري الأوراق بالموبايل</button>
        )}
        {canUpload && (
          <label className="rx-file add">＋ إرفاق ملف من اللابتوب
            <input type="file" style={{ display: 'none' }} onChange={onUpload} />
          </label>
        )}
      </div>
      {viewing != null && <AttachmentViewer items={r.attachments} index={viewing} onClose={() => setViewing(null)}
        onDelete={onDeleteAttachment ? async (a) => { if (await onDeleteAttachment(a)) setViewing(null) } : null} />}
      {lockNote && <p className="er-lock small">🔒 {lockNote}</p>}
      <EditHistory items={r.edit_history} />
    </>
  )
}

// ─── سجلّ تصحيحات الطلب: مين عدّل أيمتى، قبل وبعد، وليش ───
const EDIT_ACTIONS = { edit: 'عدّلت الطلب', cancel: 'ألغت الطلب', delete_attachment: 'مسحت مرفق' }
function EditHistory({ items }) {
  if (!items?.length) return null
  return (
    <div className="er-hist">
      <h4>سجلّ التصحيحات <small>{items.length}</small></h4>
      <ol>
        {items.map((h) => (
          <li key={h.id}>
            <div className="er-hist-head">
              <b>{h.changed_by_name || 'الموظفة'}</b> {EDIT_ACTIONS[h.action] || h.action}
              <span>{fmtDateTime(h.changed_at)}</span>
            </div>
            {h.action === 'edit' && (
              <ul className="er-changes">
                {(h.changes || []).map((c, k) => (
                  <li key={k} className={c.field === 'description' ? 'long' : undefined}><span className="er-f">{c.label}</span>
                    {c.field === 'description'
                      ? <><del>{c.old}</del><ins>{c.new}</ins></>
                      : <><del>{c.old}</del> ← <ins>{c.new}</ins></>}
                  </li>
                ))}
              </ul>
            )}
            {h.action === 'delete_attachment' && <div className="er-changes"><del>{h.changes?.[0]?.name}</del></div>}
            <div className="er-why">ليش: {h.reason}</div>
          </li>
        ))}
      </ol>
    </div>
  )
}

// ═══ تبويب الأفراد: كرت لكل فرد ═══
function PersonCard({ m, r, study, patient }) {
  const smoker = (study?.smoker_ids || []).map(String).includes(String(m.id))
  const support = (study?.members || []).find((x) => String(x.person_id) === String(m.id))?.monthly_support
  const notWorking = m.employment_status === 'not_working'
  const pension = num(m.pension_amount)
  const kids = kidsText(m.sons_count, m.daughters_count)
  const married = m.marital_status === 'married'
  const reqs = r.family_requests.filter((q) => (q.beneficiary_ids || []).map(String).includes(String(m.id)))
  const age = ageOf(m)
  const lines = []
  const marital = maritalOf(m)
  if ((marital || kids) && !(isChild(m) && m.marital_status === 'single')) lines.push(['الحالة', [marital, kids && m.marital_status !== 'single' ? kids : null].filter(Boolean).join(' · ')])
  const idle = idleKind(m)
  if (idle === 'study') lines.push(['الشغل', isFemale(m.relation) ? 'ما بتشتغل — بتدرس' : 'ما بيشتغل — بيدرس'])
  else if (idle === 'home') lines.push(['الشغل', HOMEMAKER])
  else if (idle === 'old') {
    lines.push(['الشغل', isFemale(m.relation) ? 'ما بتشتغل' : 'ما بيشتغل'])
    if (m.not_working_reason) lines.push(['السبب', m.not_working_reason])
  } else if (notWorking) {
    lines.push(['الشغل', <span className="no">{isFemale(m.relation) ? 'ما بتشتغل' : 'ما بيشتغل'}</span>])
    if (m.not_working_reason) lines.push(['السبب', m.not_working_reason])
  } else if (m.occupation || m.employment_status === 'working') {
    lines.push(['الشغل', <>{[m.occupation || 'بيشتغل', m.workplace].filter(Boolean).join(' · ')}
      {num(m.monthly_wage) > 0 && <> · <span className="money">{amt(m.monthly_wage)}</span></>}</>])
  } else if (!isChild(m)) lines.push(['الشغل', <span className="muted">مو مكتوب</span>])
  if (m.previous_occupation) lines.push(['قبل', m.previous_occupation])
  if (educationText(m)) lines.push(['الدراسة', educationText(m)])
  if (m.has_chronic) lines.push(['المرض', <>{m.chronic_notes || 'مرض مزمن'}{num(m.medication_cost) > 0 && <> · دوا <span className="money">{amt(m.medication_cost)}</span> بالشهر</>}</>])
  if (m.has_disability) lines.push(['الإعاقة', m.disability_notes || 'إعاقة'])
  if (pension > 0) lines.push(['التقاعد', <span className="money">{amt(pension)} بالشهر</span>])
  if (m.lives_separately) {
    if (num(support) > 0) lines.push(['بيساعدهم', <span className="money">{amt(support)} بالشهر</span>])
    if (kids != null || married) lines.push([`عيلت${ofWord(m)}`, `${1 + (married ? 1 : 0) + (num(m.sons_count) || 0) + (num(m.daughters_count) || 0)} أنفار`])
  }
  if (reqs.length) lines.push([isFemale(m.relation) ? 'طلباتها' : 'طلباته',
    `${reqs.length}${reqs.some((q) => String(q.id) === String(r.id)) ? ' (هاد منهن)' : ''}`])
  if (m.notes) lines.push(['ملاحظة', m.notes])
  return (
    <div className={`rx-p ${patient ? 'pat' : ''} ${m.lives_separately ? 'away' : ''}`}>
      <div className="rx-p-h">
        <Link className="plain" to={`/persons/${m.id}`}><b>{m.name}</b></Link>
        <small>{RELATIONS[m.relation]}{age != null && ` · ${age} سنة`}</small>
      </div>
      {(patient || pension > 0 || smoker || m.lives_separately || m.has_chronic || m.has_disability) && (
        <div className="rx-p-tags">
          {patient && <span className="rx-t pat">المريض</span>}
          {m.has_chronic && <span className="rx-t sick">مرض مزمن</span>}
          {m.has_disability && <span className="rx-t dis">إعاقة</span>}
          {pension > 0 && <span className="rx-t ret">متقاعد</span>}
          {smoker && <span className="rx-t smk">🚬 {isFemale(m.relation) ? 'مدخّنة' : 'مدخّن'}</span>}
          {m.lives_separately && <span className="rx-t sep">{isFemale(m.relation) ? 'ساكنة لحالها' : 'ساكن لحاله'}</span>}
        </div>
      )}
      <div className="rx-p-l">{lines.map(([k, v], i) => <span key={i} className="rx-p-row"><span>{k}</span><span>{v}</span></span>)}</div>
    </div>
  )
}

export function PeoplePane({ r, fam, study }) {
  if (!fam) return <p className="empty">جارٍ تحميل الأفراد…</p>
  const members = fam.members || []
  const living = members.filter((m) => !m.lives_separately)
  const away = members.filter((m) => m.lives_separately)
  const n = familyNumbers({ members, resources: fam.resources || [], properties: fam.properties || [], study })
  const patients = new Set(r.beneficiaries.map((b) => String(b.id)))
  const awaySize = away.reduce((s, m) => s + 1 + (m.marital_status === 'married' ? 1 : 0) + (num(m.sons_count) || 0) + (num(m.daughters_count) || 0), 0)
  const kidsOf = (rel) => {
    const all = members.filter((m) => m.relation === rel), home = all.filter((m) => !m.lives_separately).length
    return [all.length, all.length > home ? ` (${home} بالبيت)` : '']
  }
  const chips = [
    ['الأفراد', members.length],
    ['بالبيت', living.length],
    study?.families_count != null && ['عائلات بالبيت', study.families_count],
    ['صبيان', ...kidsOf('son')],
    ['بنات', ...kidsOf('daughter')],
    ['شغّالين', n.earners],
    ['متقاعد', living.filter((m) => num(m.pension_amount) > 0).length],
    ['ما بيشتغل', living.filter((m) => idleKind(m) === 'idle').length],
    ['بيدرسوا', living.filter((m) => idleKind(m) === 'study').length],
    ['مرض مزمن', members.filter((m) => m.has_chronic).length],
    ['إعاقة', members.filter((m) => m.has_disability).length],
    study && ['مدخّنين', (study.smoker_ids || []).length],
    away.length > 0 && ['ساكنين لحالهم', away.length, awaySize ? ` (عيلهن ${awaySize})` : ''],
  ].filter((c) => c && (c[0] === 'بالبيت' || c[0] === 'الأفراد' || c[1] > 0))
  return (
    <>
      <div className="rx-fsum">{chips.map(([k, v, x]) => <span key={k}>{k} <b>{v}</b>{x}</span>)}</div>
      <div className="rx-grp">ساكنين بالبيت</div>
      <div className="rx-people">{living.map((m) => <PersonCard key={m.id} m={m} r={r} study={study} patient={patients.has(String(m.id))} />)}</div>
      {away.length > 0 && <>
        <div className="rx-grp">ساكنين لحالهم</div>
        <div className="rx-people">{away.map((m) => <PersonCard key={m.id} m={m} r={r} study={study} patient={patients.has(String(m.id))} />)}</div>
      </>}
      {!study && <p className="disc-src">مين مدخّن وقديش بيساعد الساكن لحاله بينكتبوا بالدراسة الاجتماعية — وهالعيلة ما إلها دراسة.</p>}
    </>
  )
}

// ═══ تبويب الدراسة الاجتماعية ═══
export function StudyPane({ fam, study, asOf }) {
  if (!fam) return <p className="empty">جارٍ التحميل…</p>
  if (!study) return (
    <div className="rx-none">
      <b>ما في دراسة اجتماعية لهالعيلة.</b>
      <span>الأرقام فوق محسوبة من أجور الأفراد وحدها — بلا إيجار ولا مساعدات ولا أملاك.</span>
      <Link className="plain" to={`/families/${fam.id}`}>فتح ملف العيلة ←</Link>
    </div>
  )
  const members = fam.members || []
  const n = familyNumbers({ members, resources: fam.resources || [], properties: fam.properties || [], study })
  const fromResources = (fam.resources || []).reduce((s, x) => s + (num(x.monthly_amount) || 0), 0)
  const fromChildren = n.outside - fromResources
  const months = monthsSince(study.study_ymd, asOf || todayLocal())
  const smokers = members.filter((m) => (study.smoker_ids || []).map(String).includes(String(m.id))).map((m) => m.name)
  const cond = (map, v) => (v ? <span className={`rx-chip ${v}`}>{map[v]}</span> : '—')
  const L = [
    ['أجور الساكنين بالبيت', n.wages],
    ['تقاعد ومعونات', n.pensions],
    ['من الأولاد الساكنين لحالهم', fromChildren],
    ['إيجار من أملاكهم', n.propertyRent],
    ['مساعدات من برّا', fromResources],
  ].filter(([, v]) => v > 0)
  return (
    <>
      <div className="rx-study-h">
        <span><b>دراسة {fmtYmd(study.study_ymd)}</b>{study.created_by_name && <span className="muted"> · كتبتها {study.created_by_name}</span>}</span>
        {months != null && (months >= STUDY_STALE_MONTHS
          ? <span className="rx-flag warn">عمرها {monthsText(months)} — يمكن الوضع تغيّر</span>
          : <span className="rx-flag ok">عمرها {monthsText(months)}</span>)}
      </div>
      <div className="rx-two">
        <div className="rx-box"><h5>السكن</h5>
          <div className="rx-cond">
            <span>البيت</span><span>{HOUSING_OWNERSHIP[study.housing_ownership] || '—'}{study.housing_ownership === 'rent' && num(study.rent_amount) != null && ` · ${amt(study.rent_amount)} بالشهر`}</span>
            <span>الغرف</span><span>{study.rooms_count ?? '—'}</span>
            <span>عائلات بالبيت</span><span>{study.families_count ?? '—'}</span>
            <span>حالة البيت</span><span>{cond(CONDITIONS, study.house_condition)}</span>
            <span>المرافق</span><span>{cond(CONDITIONS, study.facilities_condition)}</span>
            <span>الأثاث</span><span>{cond(FURNITURE, study.furniture_condition)}</span>
            <span>مدخّنين</span><span>{smokers.length ? `${smokers.length} — ${smokers.join('، ')}` : 'ما في'}</span>
          </div>
          {study.house_notes && <div className="rx-note">{study.house_notes}</div>}
        </div>
        <div className="rx-box"><h5>حساب الشهر</h5>
          <div className="rx-ledger">
            {L.map(([k, v]) => <span key={k} className="rx-led"><span>{k}</span><b>{amt(v)}</b></span>)}
            {n.rent > 0 && <span className="rx-led neg"><span>الإيجار اللي بيدفعوه</span><b>− {amt(n.rent)}</b></span>}
            <span className="rx-led tot"><span>يبقى للعيلة</span><b>{amt(n.income + n.outside - n.rent)}</b></span>
            <span className="rx-led res"><span>÷ {n.living} بالبيت = للفرد</span><b>{n.perPerson != null ? amt(n.perPerson) : '—'}</b></span>
          </div>
        </div>
      </div>
      {study.other_notes && <div className="rx-note">ملاحظات الدراسة: {study.other_notes}</div>}
      {(study.patient_needs || study.committee_proposal || num(study.proposed_percentage) != null) && (
        <div className="rx-box rx-committee"><h5>رأي لجنة الدراسة
          {num(study.proposed_percentage) != null && <span className="rx-prop">بتقترح {Number(study.proposed_percentage).toLocaleString(NUM_LOCALE)}%</span>}</h5>
          <div className="rx-cond rx-kv">
            {study.patient_needs && <><span>حاجة المريض</span><span>{study.patient_needs}</span></>}
            {study.committee_proposal && <><span>الاقتراح</span><span>{study.committee_proposal}</span></>}
            {(study.committee_member_1 || study.committee_member_2) && <><span>اللجنة</span><span>{[study.committee_member_1, study.committee_member_2].filter(Boolean).join('، ')}</span></>}
          </div>
        </div>
      )}
      <p className="disc-src"><Link className="plain" to={`/social-studies/${study.id}`}>فتح الدراسة كاملة ←</Link></p>
    </>
  )
}

export function AssetsPane({ fam, study }) {
  if (!fam) return <p className="empty">جارٍ التحميل…</p>
  return (
    <>
      {study ? <p className="disc-src" style={{ marginTop: 0 }}>حسب دراسة {fmtYmd(study.study_ymd)}.</p>
        : <p className="disc-src" style={{ marginTop: 0 }}>الأملاك والمساعدات بتنكتب بالدراسة الاجتماعية — وهالعيلة ما إلها دراسة.</p>}
      <AssetsTables resources={fam.resources || []} properties={fam.properties || []} />
    </>
  )
}

// ═══ تبويب مساعداتنا السابقة ═══
export function HistoryPane({ r, fam }) {
  const others = r.family_requests.filter((q) => String(q.id) !== String(r.id))
    .sort((a, b) => b.request_no - a.request_no)
  const byId = new Map((fam?.members || r.family_members).map((m) => [String(m.id), m.name]))
  if (others.length === 0) return <p className="empty">هاد أول طلب لهالعيلة.</p>
  const dec = (q) => !q.decision_type ? '—'
    : `${DECISION_TYPES[q.decision_type]}${q.decision_type === 'percentage' && q.decision_value != null ? ` ${Number(q.decision_value)}%` : q.decision_type === 'fixed_amount' ? ` ${amt(q.decision_value)}` : ''}`
  return (
    <>
      <table className="rx-table">
        <thead><tr><th>الطلب</th><th>التاريخ</th><th>النوع</th><th>لمين</th><th>القرار</th><th title="يبقى للفرد بالشهر يوم القرار — من لقطة القرار">للفرد وقتها</th><th>انصرف</th><th>الحالة</th></tr></thead>
        <tbody>
          {others.map((q) => (
            <tr key={q.id}>
              <td><Link className="plain" to={`/requests/${q.id}`}>#{q.request_no}</Link></td>
              <td>{fmtYmd(q.requested_ymd)}</td>
              <td>{AID_TYPES[q.aid_type]}<div className="rx-sub2">{q.description?.slice(0, 60)}{q.description?.length > 60 ? '…' : ''}</div></td>
              <td>{(q.beneficiary_ids || []).map((x) => byId.get(String(x))).filter(Boolean).join('، ') || '—'}</td>
              <td>{dec(q)}</td>
              <td className="num">{q.snap_per_person != null ? amt(q.snap_per_person) : <span className="muted" title="ما في لقطة يوم القرار">—</span>}</td>
              <td className="num">{amt(q.disbursed_total)}</td>
              <td><span className="badge">{STATUSES[q.status]}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="rx-sum"><span>كل اللي انصرف لهالعيلة <b>{fmtMoney(r.family_disbursed_total)}</b></span></div>
    </>
  )
}

// ═══ تبويب آراء الأعضاء ═══
export function VotesPane({ r }) {
  return (
    <>
      {r.board.map((m) => {
        const rev = r.reviews.find((x) => x.board_member_id === m.id)
        return (
          <div className="review" key={m.id}>
            <div className="who">
              <div className="name">{m.name}</div>
              <div className="title">{m.title}</div>
              {rev ? <span className={`badge ${rev.approved ? 'good' : 'bad'}`}>{rev.approved ? 'موافق' : 'غير موافق'}</span>
                : <span className="badge">لسا ما راجع</span>}
            </div>
            <div className="rec">{rev?.recommendation || ''}</div>
            <div className="when">{rev ? fmtDate(rev.reviewed_at) : ''}</div>
          </div>
        )
      })}
      {r.reviews.length === 0 && r.standing_approval && (
        <div className="auto-approved-note">
          اعتُمد تلقائياً بموجب الاعتماد الدائم للعائلة
          {r.standing_approval.source_request_no != null && (
            <> (الطلب رقم {r.standing_approval.source_request_no}
              {r.standing_approval.source_decided_at && <>، بتاريخ {fmtDate(r.standing_approval.source_decided_at)}</>})</>
          )}
          {' — بلا مراجعة مجلس.'}
        </div>
      )}
      {r.auto_skip_reason && (
        <div className="warn-box" style={{ marginTop: 10 }}>لم يُعتمد تلقائياً: {r.auto_skip_reason} — فمشى بمسار مراجعة المجلس.</div>
      )}
      {r.review_history?.length > 0 && (
        <details style={{ marginTop: 12, fontSize: 13 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>سجلّ التعديلات على المراجعات ({r.review_history.length})</summary>
          <div style={{ marginTop: 8 }}>
            {r.review_history.map((h) => (
              <div key={h.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <strong>{h.member_name}</strong>{' — كان: '}
                <span className={`badge ${h.decision ? 'good' : 'bad'}`}>{h.decision ? 'موافق' : 'غير موافق'}</span>
                {h.recommendation && <div className="rec">{h.recommendation}</div>}
                <div className="when">عُدِّل في {fmtDate(h.changed_at)}</div>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  )
}

// ─── أصوات الأعضاء بحبّات صغيرة (عمود القرار) ───
export function VoteChips({ r }) {
  return (
    <div className="rx-votes">
      {r.board.map((m) => {
        const rev = r.reviews.find((x) => x.board_member_id === m.id)
        return <span key={m.id} className={`rx-vote ${rev ? (rev.approved ? '' : 'no') : 'wait'}`}
                     title={rev?.recommendation || ''}>{rev ? (rev.approved ? '✓' : '✗') : '…'} {m.name}</span>
      })}
    </div>
  )
}

// ═══ لقطة يوم القرار: «هيك كان وضع العيلة يوم القرار» + «شو تغيّر لليوم؟» ═══
// then/now: { fam, study } — fam بشكل GET /families/:id (الأفراد + مساعدات وأملاك الدراسة)
const MARITAL_M = { single: 'أعزب', married: 'متزوج', divorced: 'مطلّق', widowed: 'أرمل' }
const MARITAL_F = { single: 'عزباء', married: 'متزوجة', divorced: 'مطلّقة', widowed: 'أرملة' }
const jobOf = (m) => {
  if (m.employment_status === 'not_working') return `ما ${isFemale(m.relation) ? 'بتشتغل' : 'بيشتغل'}${m.not_working_reason ? ` (${m.not_working_reason})` : ''}`
  if (m.employment_status === 'working' || m.occupation || num(m.monthly_wage) > 0)
    return [m.occupation || 'بيشتغل', num(m.monthly_wage) > 0 ? amt(m.monthly_wage) : null].filter(Boolean).join(' ')
  return 'مو مكتوب'
}
export function snapshotDiff(then, now) {
  const out = []
  const tm = new Map((then.fam.members || []).map((m) => [String(m.id), m]))
  const nm = new Map((now.fam.members || []).map((m) => [String(m.id), m]))
  for (const [k, m] of nm) if (!tm.has(k)) out.push(`انضاف للملف: ${m.name}`)
  for (const [k, m] of tm) if (!nm.has(k)) out.push(`${m.name} ما عاد بالملف`)
  for (const [k, a] of tm) {
    const b = nm.get(k); if (!b) continue
    const f = isFemale(b.relation)
    if (jobOf(a) !== jobOf(b)) out.push(`${b.name}: كان ${jobOf(a)} ← هلّق ${jobOf(b)}`)
    if (num(a.pension_amount) !== num(b.pension_amount)) out.push(`${b.name}: التقاعد ${amt(a.pension_amount)} ← ${amt(b.pension_amount)}`)
    if (a.marital_status !== b.marital_status && b.marital_status)
      out.push(`${b.name}: ${(f ? MARITAL_F : MARITAL_M)[a.marital_status] || 'مو محدّد'} ← ${(f ? MARITAL_F : MARITAL_M)[b.marital_status]}`)
    if (!!a.lives_separately !== !!b.lives_separately)
      out.push(b.lives_separately ? `${b.name} صار ${f ? 'ساكنة لحالها' : 'ساكن لحاله'}` : `${b.name} رجع${f ? 'ت' : ''} عالبيت`)
    if (!!a.has_chronic !== !!b.has_chronic) out.push(b.has_chronic ? `${b.name}: صار عند${f ? 'ها' : 'ه'} مرض مزمن${b.chronic_notes ? ` (${b.chronic_notes})` : ''}` : `${b.name}: ما عاد مسجّل عند${f ? 'ها' : 'ه'} مرض مزمن`)
    if (!!a.has_disability !== !!b.has_disability) out.push(b.has_disability ? `${b.name}: انسجّلت إعاقة` : `${b.name}: انشالت الإعاقة`)
    if ((a.education_level || '') !== (b.education_level || '') && b.education_level)
      out.push(`${b.name}: الدراسة ${educationText(a) || 'مو محدّدة'} ← ${educationText(b) || 'ما بيدرس'}`)
  }
  if ((then.fam.father_status || '') !== (now.fam.father_status || '') && now.fam.father_status)
    out.push(fatherText(now.fam) || 'الأب صار موجود')
  const ts = then.study, ns = now.study
  if (ns && String(ns.id) !== String(ts?.id)) out.push(`في دراسة اجتماعية أحدث: ${fmtYmd(ns.study_ymd)}`)
  if (ts && ns && ts.housing_ownership !== ns.housing_ownership)
    out.push(`السكن: ${HOUSING_OWNERSHIP[ts.housing_ownership] || '—'} ← ${HOUSING_OWNERSHIP[ns.housing_ownership] || '—'}`)
  else if (ts && ns && ns.housing_ownership === 'rent' && num(ts.rent_amount) !== num(ns.rent_amount))
    out.push(`الإيجار: ${amt(ts.rent_amount)} ← ${amt(ns.rent_amount)}`)
  const n1 = familyNumbers({ members: then.fam.members || [], resources: then.fam.resources || [], properties: then.fam.properties || [], study: ts })
  const n2 = familyNumbers({ members: now.fam.members || [], resources: now.fam.resources || [], properties: now.fam.properties || [], study: ns })
  if (n1.outside !== n2.outside) out.push(`المساعدات من برّا: ${amt(n1.outside)} ← ${amt(n2.outside)}`)
  if (n1.living !== n2.living) out.push(`الساكنين بالبيت: ${n1.living} ← ${n2.living}`)
  return { items: out, perThen: n1.perPerson, perNow: n2.perPerson }
}

export function SnapshotBar({ r, onLoadNow }) {
  const snap = r.decision_snapshot
  const [diff, setDiff] = useState(null)       // null | 'loading' | {items, perThen, perNow} | {error}
  if (!r.decision_type) return null
  if (!snap) return (
    <div className="rx-snap none">ما في لقطة يوم القرار لهالطلب (انقرّر قبل هالميزة) — اللي تحت هو وضع العيلة اليوم.</div>
  )
  const show = async () => {
    if (diff && diff !== 'loading') { setDiff(null); return }
    setDiff('loading')
    try {
      const now = await onLoadNow()
      setDiff(snapshotDiff({ fam: snap.family, study: snap.study }, now))
    } catch (e) { setDiff({ error: e.message }) }
  }
  const d = diff && diff !== 'loading' && !diff.error ? diff : null
  return (
    <div className="rx-snap">
      <div className="rx-snap-h">
        <span>📌 هيك كان وضع العيلة <b>يوم القرار {fmtYmd(r.decided_ymd || String(r.decided_at || '').slice(0, 10))}</b>
          {snap.study ? <> · حسب دراسة {fmtYmd(snap.study.study_ymd)}</> : <> · بلا دراسة اجتماعية</>}</span>
        <button type="button" className="ghost rx-snap-btn" onClick={show} aria-expanded={!!d}>
          {diff === 'loading' ? 'جارٍ المقارنة…' : d ? 'خبّي المقارنة' : 'شو تغيّر لليوم؟'}
        </button>
      </div>
      {diff?.error && <p className="error">{diff.error}</p>}
      {d && (
        <div className="rx-snap-diff">
          {d.perThen !== d.perNow && d.perThen != null && d.perNow != null && (
            <div className="rx-snap-num">يبقى للفرد بالشهر: <b>{amt(d.perThen)}</b> يوم القرار ← <b>{amt(d.perNow)}</b> اليوم</div>
          )}
          {d.items.length ? <ul>{d.items.map((t, i) => <li key={i}>{t}</li>)}</ul>
            : <p className="muted">ما تغيّر شي بملف العيلة من يوم القرار.</p>}
        </div>
      )}
    </div>
  )
}
