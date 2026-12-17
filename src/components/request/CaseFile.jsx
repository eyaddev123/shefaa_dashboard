import FamilyDocuments from '../family/FamilyDocuments.jsx'
import { ArchiveDecisions, PaidTotal, decisionsCount } from './ArchiveResult.jsx'
import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'
import { AID_TYPES, ARCHIVE_TONES, DECISION_TYPES, MARITAL_STATUS, PARTY_KINDS, RELATIONS, SERVICE_UNITS, isArchiveResult, paidUnknown, statusLabel, fmtDate, fmtDateTime, fmtMoney, NUM_LOCALE, todayLocal } from '../../api.js'
import { CONDITIONS, FURNITURE, HOUSING_OWNERSHIP, familyNumbers, fmtYmd, isFemale, isStudying, educationText, fatherText, sortMembers, byFamilyOrder, memberRank, isWife, CHILD_RELATIONS, firstName } from '../../family-file.js'
import { normalizeAr } from '../../arabic-search.js'
import { relationLabel } from '../family/WhoBadge.jsx'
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

// ─── خلاصة بنظرة: أربع بطاقات ───
export function CaseGlance({ r, fam, study }) {
  const n = fam ? familyNumbers({ members: fam.members || [], resources: fam.resources || [], properties: fam.properties || [], study }) : null
  const cost = num(r.expected_cost), disc = num(r.provider_discount) || 0
  const alive = (fam?.members || []).filter((m) => !m.is_deceased)
  const living = alive.filter((m) => !m.lives_separately)
  const away = alive.filter((m) => m.lives_separately)
  const retired = living.filter((m) => num(m.pension_amount) > 0).length
  // اللي قبل هالطلب بس — الطلب القديم ما بيعدّ اللي إجا بعده
  const others = r.family_requests.filter((q) => Number(q.request_no) < Number(r.request_no))
  const disbursedBefore = others.reduce((t, q) => t + (Number(q.disbursed_total) || 0), 0)
  const helped = others.filter((q) => isArchiveResult(q) ? ['archive_approved', 'archive_mixed'].includes(q.status_key) : ['full_approval', 'percentage', 'fixed_amount'].includes(q.decision_type))
  const last = [...others].sort((a, b) => String(b.requested_ymd).localeCompare(String(a.requested_ymd)))[0]
  return (
    <div className="rx-glance">
      <div className="rx-tile main">
        <span>{disc > 0 ? 'الكلفة بعد حسم الجمعية' : 'الكلفة المتوقعة'}</span>
        <b>{cost ? amt(cost - Math.min(disc, cost)) : 'غير محدّدة'}</b>
        <small>{disc > 0 && cost ? `الكاملة ${amt(cost)} · الحسم ${amt(disc)}` : cost ? AID_TYPES[r.aid_type] : 'الطلب بلا كلفة مكتوبة'}</small>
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
        <small>{last ? `${!disbursedBefore && others.some(paidUnknown) ? 'المبالغ غير مسجّلة' : `انصرف ${amt(disbursedBefore)}`} · آخره ${fmtYmd(last.requested_ymd)}` : 'ما في طلبات قبل'}</small>
      </div>
    </div>
  )
}

// ─── شارات التنبيه ───
// 12-11 (المستخدم: «ما كتير مهمّة… ما بدي هالقصص كلها»): بس وضع العيلة بلون حسب وضع الأب،
// وتنبيه الدراسة (ما في / قديمة). انشالت: «انعدّلت بيانات العيلة بعد التقديم»، المرفقات،
// «ملاحظات بالبيانات»، و«ما مرّ تلقائياً» (هي ظاهرة أصلاً فوق بصفحة الطلب).
export function CaseFlags({ r, fam, study }) {
  const flags = []
  if (fatherText(fam)) flags.push([`fam fs-${fam.father_status}`, fatherText(fam)])
  if (!study) flags.push(['warn', '⚠ ما في دراسة اجتماعية لهالعيلة'])
  else {
    const m = monthsSince(study.study_ymd, asOfYmd(r))
    if (m != null && m >= STUDY_STALE_MONTHS) flags.push(['warn', `⚠ الدراسة الاجتماعية عمرها ${monthsText(m)}`])
  }
  if (!flags.length) return null
  return <div className="rx-flags">{flags.map(([c, t], i) => <span key={i} className={`rx-flag ${c}`}>{t}</span>)}</div>
}

// ─── التبويبات ───
// أقسام صفحة الطلب — تحت بعضها (board-open 2026-12-11: «تطلع تحت بعضها، حافظ عالشكل، ولمّا ينزل
// يتلوّن القسم كأني كبست عليه»). الشريط ثابت فوق، والكبسة بتنزل لقسمها.
export function caseSections(r, fam, study) {
  const others = r.family_requests.filter((q) => String(q.id) !== String(r.id))
  const stale = !study || (monthsSince(study.study_ymd, asOfYmd(r)) ?? 0) >= STUDY_STALE_MONTHS
  return [
    ['people', 'الأفراد والطلب', fam?.members?.filter((m) => !m.is_deceased).length],
    ['files', 'المرفقات', r.attachments.length],
    ['study', 'الدراسة الاجتماعية', null, stale],
    ['assets', 'الأملاك والموارد', fam ? (fam.resources?.length || 0) + (fam.properties?.length || 0) : null],
    ['hist', 'مساعداتنا السابقة', others.length],
  ]
}

export function CaseTabs({ tab, onPick, r, fam, study, navRef }) {
  return (
    <nav className="rx-tabs" aria-label="أقسام الطلب" ref={navRef}>
      {caseSections(r, fam, study).map(([k, l, n, dot]) => (
        <button key={k} type="button" aria-current={tab === k ? 'true' : undefined} id={`rx-tab-${k}`}
                className={`rx-tab ${tab === k ? 'on' : ''} ${dot ? 'dot' : ''}`} onClick={() => onPick(k)}>
          {l}{n != null && <i>{n}</i>}
        </button>
      ))}
    </nav>
  )
}

// ═══ الطلب نفسه: شو طالب، النوع والجهة والكلفة ═══
// بيطلع بجدول الأفراد تحت سطر المريض فوراً (2026-12-13، طلب المدير: «اسم المريض وفوراً تحته الطلب»)
function RequestBox({ r, fam }) {
  const cost = num(r.expected_cost), disc = num(r.provider_discount) || 0
  const byId = new Map((fam?.members || r.family_members).map((m) => [String(m.id), m]))
  return (
    <div className="rx-rq">
      <div className="rx-rq-h">الطلب</div>
      <div className="rx-desc">{r.description?.trim() || <span className="muted">بلا وصف</span>}</div>
      <div className="rx-facts">
        {r.beneficiaries.length > 1 && <div className="rx-fact"><span>المستفيدين</span>
          <b>{r.beneficiaries.map((b) => {
            const m = byId.get(String(b.id)) || b
            const age = ageOf(m)
            return `${b.name} — ${RELATIONS[b.relation]}${age != null ? `، ${age} سنة` : ''}`
          }).join(' · ')}</b></div>}
        <div className="rx-fact"><span>نوع المساعدة</span><b>{AID_TYPES[r.aid_type]}</b></div>
        <div className="rx-fact"><span>الجهة</span>
          <b>{r.party_id ? <Link className="plain" to={`/parties/${r.party_id}`}>{r.party_name}</Link> : 'لسا ما تحدّدت'}</b>
          {r.party_id && <small>{PARTY_KINDS[r.party_kind]}{r.referred_at ? ' · وُجِّه إليها' : r.party_decided_by ? ' · حدّدها المجلس' : ' · مقترحة'}</small>}</div>
        {r.service_name && <div className="rx-fact"><span>الخدمة</span>
          <b>{r.service_name}{r.quantity > 1 && ` × ${r.quantity} ${SERVICE_UNITS[r.service_unit] === 'شهرياً' ? 'شهر' : 'جلسة'}`}</b></div>}
        {!(cost && disc > 0) && <div className="rx-fact"><span>الكلفة</span>
          <b>{cost ? fmtMoney(cost) : <span className="badge warn">بلا كلفة</span>}</b></div>}
        <div className="rx-fact"><span>تاريخ التقديم</span><b>{fmtDate(r.requested_at)}</b></div>
        {/* قبل 12-13 ما كان الاسم ينحفظ ⇒ «مو مسجّل»؛ والأرشيف بلا الخانة */}
        {!r.source_ref && <div className="rx-fact"><span>أضاف الطلب</span>
          <b>{r.created_by_name || <span className="muted">مو مسجّل</span>}</b></div>}
      </div>
      {cost && disc > 0 ? (
          <>
            <div className="rx-cells" id="disc-break">
              <div className="rx-cell"><span>الكلفة الكاملة</span><b>{amt(cost)}</b></div>
              <div className="rx-cell doc"><span>حسم الجمعية</span><b>{amt(disc)}</b>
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
      ) : null}
      {Number(r.cost_before_board) > 0 && (
        <p className="disc-src">المجلس عدّل الكلفة — الموظفة كانت كاتبة {fmtMoney(r.cost_before_board)}.</p>
      )}
      {r.provider_discount == null && r.provider_discount_stage === 'decision' && r.provider_discount_requested != null && (
        <p className="disc-src">المجلس شال الحسم اللي كانت كاتبته الموظفة ({fmtMoney(r.provider_discount_requested)}).</p>
      )}
    </div>
  )
}

// ═══ تبويب المرفقات: أوراق الطلب ووثائق العيلة ═══
export function FilesPane({ r, canUpload, onUpload, onPhoneCapture, onDeleteAttachment, lockNote }) {
  // الورقة المفتوحة بالعارض (فوق الصفحة، بلا تاب جديد)
  const [viewing, setViewing] = useState(null)
  return (
    <>
      <div className="rx-files" style={{ marginTop: 0 }}>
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
      {/* وثائق العيلة (هوية، دفتر عائلة…) — مرفوعة على الملف، بتبيّن مع كل طلب */}
      <FamilyDocuments familyId={r.family_id} compact />
      {viewing != null && <AttachmentViewer items={r.attachments} index={viewing} onClose={() => setViewing(null)}
        onDelete={onDeleteAttachment ? async (a) => { if (await onDeleteAttachment(a)) setViewing(null) } : null} />}
      {lockNote && <p className="er-lock small">🔒 {lockNote}</p>}
    </>
  )
}

// ─── سجلّ تصحيحات الطلب: مين عدّل أيمتى، قبل وبعد، وليش ───
// ما بيطلع بصفحة الطلب (board-open: «ما بيهم كتير… ما يطلع بالطلب تبع المجلس») — زرّ «✎» بقائمة الطلبات وبحثها بيفتحه بنافذة
const EDIT_ACTIONS = { edit: 'عدّلت الطلب', cancel: 'ألغت الطلب', delete_attachment: 'مسحت مرفق' }
export function EditHistory({ items }) {
  if (!items?.length) return null
  return (
    <div className="er-hist">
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

// ═══ تبويب الأفراد: جدول، سطر لكل فرد (2026-12-13، طلب المدير: «نازلين ورا بعضهم») ═══
// الترتيب بهالجدول: الأب ⇐ الزوجات ⇐ الأولاد الأكبر فالأصغر (صبيان وبنات سوا) ⇐ الباقي.
// ملف العيلة والدراسة بيضلّوا على byFamilyOrder.
const tableRank = (m) => { const k = memberRank(m); return k === 3 ? 2 : k }
const byTableOrder = (a, b) => (tableRank(a) - tableRank(b)) || (tableRank(a) === 2
  ? (Number(a.birth_year) || 9999) - (Number(b.birth_year) || 9999) || (Number(a.id) || 0) - (Number(b.id) || 0)
  : byFamilyOrder(a, b))

const Dash = () => <span className="muted">—</span>
const Lines = ({ items }) => (items.length ? items.map((x, i) => <div key={i}>{x}</div>) : <Dash />)

// الأولاد مجموعين حسب أمّهم إذا بالملف أكتر من زوجة (المستخدم 12-13: القرار بيختلف حسب الأم).
// المطابقة باسم الأم المكتوب: الاسم كامل أو الاسم الأول لزوجة وحدة بس؛ غير هيك مجموعة باسمها المكتوب — بلا تخمين.
function kidsByMother(kids, wives) {
  const groups = wives.map((w) => ({ key: `w${w.id}`, wife: w, kids: [] }))
  for (const k of kids) {
    const mom = normalizeAr(String(k.mother_name || '').trim())
    const full = groups.filter((g) => g.wife && mom && normalizeAr(g.wife.name) === mom)
    const first = groups.filter((g) => g.wife && mom && normalizeAr(firstName(g.wife.name)) === normalizeAr(firstName(mom)))
    let g = full.length === 1 ? full[0] : first.length === 1 ? first[0] : groups.find((x) => x.key === `n${mom}`)
    if (!g) { g = { key: `n${mom}`, name: String(k.mother_name || '').trim(), kids: [] }; groups.push(g) }
    g.kids.push(k)
  }
  // «الأم مو مكتوبة» آخر شي
  return groups.filter((g) => g.kids.length).sort((a, b) => (a.key === 'n') - (b.key === 'n'))
}

// أم الولد (المستخدم 12-13: «كل ابن لأمه مين، خاصة وقت يكون في زوجتين») — من اسم الأم المكتوب، بلا تخمين.
// بالملف أكتر من زوجة والأم مو مكتوبة ⇒ منقولها؛ زوجة وحدة ⇒ ما في داعي
function MotherOf({ m, wives }) {
  if (!CHILD_RELATIONS.has(m.relation)) return null
  const name = String(m.mother_name || '').trim()
  if (!name) return wives > 1 ? <span className="mom none">الأم مو مكتوبة</span> : null
  return <span className="mom">{isFemale(m.relation) ? 'أمّها' : 'أمّه'} <b>{name}</b></span>
}

function PersonRow({ m, r, study, patient, wives }) {
  const f = isFemale(m.relation), dead = !!m.is_deceased
  const sm = (study?.members || []).find((x) => String(x.person_id) === String(m.id))
  const smoker = (study?.smoker_ids || []).map(String).includes(String(m.id))
  const kids = kidsText(m.sons_count, m.daughters_count)
  const married = m.marital_status === 'married'
  const reqs = r.family_requests.filter((q) => String(q.id) !== String(r.id) && (q.beneficiary_ids || []).map(String).includes(String(m.id)))

  // الحالة
  const state = []
  if (!(isChild(m) && m.marital_status === 'single')) {
    if (maritalOf(m)) state.push(maritalOf(m))
    if (kids && m.marital_status !== 'single') state.push(kids)
  }
  if (m.lives_separately && !dead && (kids != null || married))
    state.push(`عيلت${ofWord(m)} ${1 + (married ? 1 : 0) + (num(m.sons_count) || 0) + (num(m.daughters_count) || 0)} أنفار`)

  // الشغل والدراسة
  const work = []
  const idle = dead ? null : idleKind(m)
  const notWork = f ? 'ما بتشتغل' : 'ما بيشتغل'
  if (dead) {
    // الأرشيف كاتب «متوفي» مكان الشغل أحياناً — ما منطلّعه «كان يشتغل متوفي»
    if (m.occupation && !/^متوف/.test(m.occupation.trim())) work.push(`${f ? 'كانت تشتغل' : 'كان يشتغل'} ${m.occupation}`)
  } else if (idle === 'study') { if (!educationText(m)) work.push(f ? 'بتدرس' : 'بيدرس') }
  else if (idle === 'home') work.push(HOMEMAKER)
  else if (idle) work.push(<><span className={idle === 'idle' ? 'no' : undefined}>{notWork}</span>{m.not_working_reason && ` — ${m.not_working_reason}`}</>)
  else if (m.occupation || m.employment_status === 'working') {
    work.push(<>{[m.occupation || 'بيشتغل', m.workplace].filter(Boolean).join(' · ')}{num(m.monthly_wage) > 0 && <> · <b>{amt(m.monthly_wage)}</b></>}</>)
  } else if (m.not_working_reason) work.push(m.not_working_reason)
  if (m.previous_occupation && !dead) work.push(`قبل: ${m.previous_occupation}`)
  if (educationText(m) && !dead) work.push(educationText(m))
  if (num(m.pension_amount) > 0) work.push(<>{dead ? 'الراتب التقاعدي' : 'تقاعد'} <b>{amt(m.pension_amount)}</b></>)
  if (sm?.helps_parents) work.push(sm.helps_parents === 'yes'
    ? `${f ? 'بتساعد أهلها' : 'بيساعد أهله'}${sm.help_percent != null ? ` — تقريباً ${sm.help_percent}%` : ''}`
    : <span className="no">{f ? 'ما بتساعد أهلها أبداً' : 'ما بيساعد أهله أبداً'}</span>)
  if (m.lives_separately && num(sm?.monthly_support) > 0) work.push(<>بيساعدهم <b>{amt(sm.monthly_support)}</b> بالشهر</>)

  // الصحة والملاحظات
  const health = []
  if (m.has_chronic) health.push(<><span className="no">{m.chronic_notes || 'مرض'}</span>{num(m.medication_cost) > 0 && <> · دوا <b>{amt(m.medication_cost)}</b> بالشهر</>}</>)
  if (m.has_disability) health.push(<span className="no">إعاقة{m.disability_notes && `: ${m.disability_notes}`}</span>)
  if (dead && m.death_cause) health.push(`سبب الوفاة: ${m.death_cause}`)
  if (smoker) health.push(`🚬 ${f ? 'مدخّنة' : 'مدخّن'}`)
  // «حالة رب الأسرة: متوفى» من الأرشيف تكرار لشارة «متوفى»
  if (m.notes && !(dead && /^حالة رب الأسرة\s*:\s*متوف\S*$/.test(m.notes.trim()))) health.push(m.notes)
  if (reqs.length) health.push(<span className="muted">طلبات{ofWord(m)} السابقة: {reqs.length}</span>)

  const age = ageOf(m)
  return (
    <tr className={`${patient ? 'pat' : ''} ${dead ? 'dead' : ''}`}>
      <td className="rt-title">
        <Link className="plain" to={`/persons/${m.id}`}><b>{m.name}</b></Link>
        <small>{relationLabel(m)}
          <MotherOf m={m} wives={wives} />
          {patient && <span className="rx-t pat">المريض</span>}
          {dead && <span className="rx-t dead">{f ? 'متوفاة' : 'متوفى'}</span>}
          {m.lives_separately && !dead && <span className="rx-t sep">{f ? 'ساكنة لحالها' : 'ساكن لحاله'}</span>}
        </small>
      </td>
      <td data-label="العمر" className="age">{dead ? (m.birth_year ? <small>مواليد {m.birth_year}</small> : <Dash />) : age == null ? <Dash /> : age < 1 ? <small>أقل من سنة</small> : age}</td>
      <td data-label="الحالة"><Lines items={state} /></td>
      <td data-label="الشغل والدراسة"><Lines items={work} /></td>
      <td data-label="الصحة وملاحظات"><Lines items={health} /></td>
    </tr>
  )
}

export function PeoplePane({ r, fam, study }) {
  if (!fam) return <p className="empty">جارٍ تحميل الأفراد…</p>
  // المتوفون خارج العدّ والدخل — بالجدول بمكانهم، بلون باهت وعليهم «متوفى»
  const all = sortMembers(fam.members)
  const members = all.filter((m) => !m.is_deceased)
  const living = members.filter((m) => !m.lives_separately)
  const away = members.filter((m) => m.lives_separately)
  const n = familyNumbers({ members, resources: fam.resources || [], properties: fam.properties || [], study })
  const patients = new Set(r.beneficiaries.map((b) => String(b.id)))
  const wives = all.filter((m) => isWife(m.relation))
  const ordered = [...all].sort(byTableOrder)
  const isKid = (m) => CHILD_RELATIONS.has(m.relation)
  const groups = wives.length > 1 ? kidsByMother(ordered.filter(isKid), wives) : null
  const sequence = groups
    ? [...ordered.filter((m) => tableRank(m) < 2), ...groups.flatMap((g) => [{ group: g }, ...g.kids]), ...ordered.filter((m) => tableRank(m) > 2)]
    : ordered
  // الطلب تحت آخر مستفيد بالجدول؛ والمستفيد مو بالملف (انتقل أو انحذف) ⇒ فوق الجدول
  const lastPatient = sequence.filter((x) => !x.group && patients.has(String(x.id))).pop()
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
    // الطالب اللي بيشتغل كمان (members-drawer: «بيدرس» و«بيشتغل» مع بعض)
    ['بيدرسوا', living.filter((m) => idleKind(m) === 'study' || (m.employment_status === 'working' && isStudying(m))).length],
    ['مرض', members.filter((m) => m.has_chronic).length],
    ['إعاقة', members.filter((m) => m.has_disability).length],
    study && ['مدخّنين', (study.smoker_ids || []).length],
    away.length > 0 && ['ساكنين لحالهم', away.length, awaySize ? ` (عيلهن ${awaySize})` : ''],
  ].filter((c) => c && (c[0] === 'بالبيت' || c[0] === 'الأفراد' || c[1] > 0))
  return (
    <>
      <div className="rx-fsum">{chips.map(([k, v, x]) => <span key={k}>{k} <b>{v}</b>{x}</span>)}</div>
      {!lastPatient && <RequestBox r={r} fam={fam} />}
      <table className="rx-mt rtable">
        <colgroup><col style={{ width: '30%' }} /><col style={{ width: '10%' }} /><col style={{ width: '14%' }} /><col style={{ width: '23%' }} /><col style={{ width: '23%' }} /></colgroup>
        <thead><tr><th>الاسم</th><th>العمر</th><th>الحالة</th><th>الشغل والدراسة</th><th>الصحة وملاحظات</th></tr></thead>
        <tbody>{sequence.map((m) => (m.group ? (
          <tr key={m.group.key} className="rx-mg"><td colSpan={5} className="rt-full">
            {m.group.wife ? <>أولاد <b>{m.group.wife.name}</b> <span>{[relationLabel(m.group.wife), m.group.wife.is_deceased ? 'متوفاة' : maritalOf(m.group.wife)].filter(Boolean).join(' · ')}</span></>
              : m.group.name ? <>أولاد <b>{m.group.name}</b></> : <>أولاد أمّهم مو مكتوبة</>}
            <i>{m.group.kids.length}</i>
          </td></tr>
        ) : (
          <Fragment key={m.id}>
            <PersonRow m={m} r={r} study={study} wives={wives.length} patient={patients.has(String(m.id))} />
            {m === lastPatient && <tr className="rx-rq-row"><td colSpan={5} className="rt-full"><RequestBox r={r} fam={fam} /></td></tr>}
          </Fragment>
        )))}</tbody>
      </table>
      {!study && <p className="disc-src">مين مدخّن وقديش بيساعد الساكن لحاله بينكتبوا بالدراسة الاجتماعية — وهالعيلة ما إلها دراسة.</p>}
    </>
  )
}

// ═══ تبويب الدراسة الاجتماعية ═══
// الأولاد الكبار ومساعدتهم لأهلهم — من الدراسة (children-help). المستخدم: «كتير مهمة» بتبويب الدراسة بالطلب
function ChildrenHelp({ study, members }) {
  const byId = new Map(members.map((m) => [String(m.id), m]))
  // البنات مش مطالبات بالمصروف (12-11): البنت بتطلع بس إذا انكتب إنها بتساعد — الفاضي إلها مش «ما منعرف»
  const rows = sortMembers((study.members || []).map((x) => ({ ...byId.get(String(x.person_id)), ...x })))
    .filter((x) => !isFemale(x.relation) || x.helps_parents)
  const yes = rows.filter((x) => x.helps_parents === 'yes').length
  const no = rows.filter((x) => x.helps_parents === 'no').length
  const sum = [yes && `${yes} ${yes === 1 ? 'بيساعد' : 'بيساعدوا'}`, no && `${no} ${no === 1 ? 'ما بيساعد' : 'ما بيساعدوا'}`].filter(Boolean).join(' · ')
  return (
    <div className="rx-box rx-kids-help"><h5>الأولاد الكبار — بيساعدوا أهلهم؟{sum && <span className="muted"> {sum}</span>}</h5>
      {rows.length === 0
        ? <p className="muted" style={{ margin: 0 }}>ما في شباب كبار بالدراسة، ولا بنت انكتب إنها بتساعد.</p>
        : (
          <div className="rx-cond">
            {rows.map((x) => {
              const f = isFemale(x.relation)
              const age = ageOf(x)
              return (
                <Fragment key={x.person_id}>
                  <span>{x.name}<small className="muted">{[age != null && ` · ${age} سنة`, x.lives_separately && (f ? ' · ساكنة لحالها' : ' · ساكن لحاله')].filter(Boolean).join('')}</small></span>
                  <span>{x.helps_parents === 'yes'
                    ? <b>{f ? 'بتساعد' : 'بيساعد'}{x.help_percent != null && ` — تقريباً ${x.help_percent}%`}</b>
                    : x.helps_parents === 'no'
                      ? <span className="no">{f ? 'ما بتساعد أبداً' : 'ما بيساعد أبداً'}</span>
                      : <span className="muted">ما منعرف</span>}</span>
                </Fragment>
              )
            })}
          </div>)}
    </div>
  )
}

export function StudyPane({ fam, study, asOf, full = false }) {
  if (!fam) return <p className="empty">جارٍ التحميل…</p>
  if (!study) return (
    <div className="rx-none">
      <b>ما في دراسة اجتماعية لهالعيلة.</b>
      <Link className="plain" to={`/families/${fam.id}`}>فتح ملف العيلة ←</Link>
    </div>
  )
  const members = fam.members || []
  const months = monthsSince(study.study_ymd, asOf || todayLocal())
  const smokers = members.filter((m) => (study.smoker_ids || []).map(String).includes(String(m.id))).map((m) => m.name)
  const cond = (map, v) => (v ? <span className={`rx-chip ${v}`}>{map[v]}</span> : '—')
  return (
    <>
      <div className="rx-study-h">
        <span><b>دراسة {fmtYmd(study.study_ymd)}</b>{study.created_by_name && <span className="st-author">كتب الدراسة: <b>{study.created_by_name}</b></span>}</span>
        {months != null && (months >= STUDY_STALE_MONTHS
          ? <span className="rx-flag warn">عمرها {monthsText(months)} — يمكن الوضع تغيّر</span>
          : <span className="rx-flag ok">عمرها {monthsText(months)}</span>)}
      </div>
      <div className="rx-box"><h5>السكن</h5>
          <div className="rx-cond rx-cond-2">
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
      <ChildrenHelp study={study} members={members} />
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
      {!full && <p className="disc-src"><Link className="plain" to={`/social-studies/${study.id}`}>فتح الدراسة كاملة ←</Link></p>}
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

// طلب أرشيف مو مربوط بفرد: الاسم أوّل الوصف «الاسم — الحالة — المطلوب»
const archiveWho = (q) => {
  const p = q.source_ref ? (q.description || '').split(' — ') : []
  return p.length === 3 ? p[0].trim() : ''
}

// ═══ تبويب مساعداتنا السابقة ═══
export function HistoryPane({ r, fam }) {
  const others = r.family_requests.filter((q) => String(q.id) !== String(r.id))
    // الأحدث أوّلاً (12-11) — بتاريخ التقديم، مش برقم الطلب (العيلة المدموجة أرقامها بتتلخبط)
    .sort((a, b) => String(b.requested_ymd).localeCompare(String(a.requested_ymd)) || Number(b.id) - Number(a.id))
  const byId = new Map((fam?.members || r.family_members).map((m) => [String(m.id), m.name]))
  if (others.length === 0) return <p className="empty">هاد أول طلب لهالعيلة.</p>
  const dec = (q) => !q.decision_type || q.status_key === 'archive_mixed' ? '—'
    : `${DECISION_TYPES[q.decision_type]}${q.decision_type === 'percentage' && q.decision_value != null ? ` ${Number(q.decision_value)}%` : q.decision_type === 'fixed_amount' ? ` ${amt(q.decision_value)}` : ''}`
  return (
    <>
      <table className="rx-table rx-hist">
        <thead><tr><th>الطلب</th><th>التاريخ</th><th>النوع</th><th>لمين</th><th>القرار</th><th>انصرف</th><th>الحالة</th></tr></thead>
        <tbody>
          {others.map((q) => (
            <Fragment key={q.id}>
            <tr className={q.decisions?.length ? 'ar-head' : undefined}>
              <td className="rx-nw"><Link className="plain" to={`/requests/${q.id}`}>طلب {q.id}</Link></td>
              <td>{fmtYmd(q.requested_ymd)}</td>
              <td className="rx-type">{AID_TYPES[q.aid_type]}<div className="rx-sub2">{q.description?.slice(0, 60)}{q.description?.length > 60 ? '…' : ''}</div></td>
              <td>{(q.beneficiary_ids || []).map((x) => byId.get(String(x))).filter(Boolean).join('، ') || archiveWho(q) || '—'}</td>
              <td className="rx-nw">{q.decisions?.length ? decisionsCount(q) : dec(q)}</td>
              {paidUnknown(q) ? <td className="rx-unknown">غير مسجّل</td> : <td className="num">{amt(q.disbursed_total)}</td>}
              <td><span className={`badge ${ARCHIVE_TONES[q.status_key] || ''}`}>{statusLabel(q)}</span></td>
            </tr>
            {q.decisions?.length > 0 && <tr className="ar-body"><td colSpan={7}><ArchiveDecisions r={q} /></td></tr>}
            </Fragment>
          ))}
        </tbody>
      </table>
      <div className="rx-sum"><PaidTotal total={r.family_disbursed_total} requests={others} /></div>
    </>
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
    if (!!a.has_chronic !== !!b.has_chronic) out.push(b.has_chronic ? `${b.name}: صار عند${f ? 'ها' : 'ه'} مرض${b.chronic_notes ? ` (${b.chronic_notes})` : ''}` : `${b.name}: ما عاد مسجّل عند${f ? 'ها' : 'ه'} مرض`)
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
  return { items: out }
}

export function SnapshotBar({ r, onLoadNow }) {
  const snap = r.decision_snapshot
  const [diff, setDiff] = useState(null)       // null | 'loading' | {items} | {error}
  if (!r.decision_type || r.awaiting_decision) return null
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
          {d.items.length ? <ul>{d.items.map((t, i) => <li key={i}>{t}</li>)}</ul>
            : <p className="muted">ما تغيّر شي بملف العيلة من يوم القرار.</p>}
        </div>
      )}
    </div>
  )
}
