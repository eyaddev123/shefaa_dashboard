import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, INCOME_KINDS, ROLE_LABELS, SESSION_STATUSES, STATUSES, fmtDate, fmtMoney, fmtTime } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import FinanceBar from '../components/FinanceBar.jsx'
import ClinicCommand from '../components/ClinicCommand.jsx'
import { canSeeClinicCommand, hasClinicAndAidDashboards } from '../permissions.js'

function TreasuryTiles({ treasury }) {
  return (
    <div className="tiles">
      <div className="tile"><div className="label">الرصيد النقدي</div><div className="value" style={{ fontSize: 20 }}>{fmtMoney(treasury.cashBalance)}</div></div>
      <div className="tile"><div className="label">الالتزامات المعلقة</div><div className="value" style={{ fontSize: 20 }}>{fmtMoney(treasury.committedTotal)}</div><div className="hint">قرارات معتمدة لم تُصرف</div></div>
      <div className="tile">
        <div className="label">المتاح للقرارات الجديدة</div>
        <div className="value" style={{ fontSize: 20, color: treasury.available < 0 ? 'var(--status-bad)' : 'var(--status-good)' }}>
          {fmtMoney(treasury.available)}
        </div>
        <div className="hint"><Link className="plain" to="/treasury">تفاصيل الخزينة</Link></div>
      </div>
    </div>
  )
}

// money=false: بلا «إجمالي المصروف» — لوحة موظف الإدخال (المال للمحاسب، 2026-12-09)
function Tiles({ d, money = true }) {
  return (
    <div className="tiles">
      <div className="tile"><div className="label">العائلات (الملفات)</div><div className="value">{d.families}</div></div>
      <div className="tile"><div className="label">الأفراد المسجّلون</div><div className="value">{d.persons}</div></div>
      <div className="tile"><div className="label">إجمالي الطلبات</div><div className="value">{d.requests}</div></div>
      {money && <div className="tile">
        <div className="label">إجمالي المصروف</div>
        <div className="value" style={{ fontSize: 22 }}>{fmtMoney(d.vouchersTotal)}</div>
        <div className="hint">{d.vouchersCount} سند صرف</div>
      </div>}
    </div>
  )
}

function StatusChart({ byStatus }) {
  const maxStatus = Math.max(1, ...byStatus.map((s) => s.n))
  return (
    <div className="card">
      <h3>الطلبات حسب حالة سير العمل</h3>
      <div className="barlist">
        {byStatus.map((s) => (
          <div className="row" key={s.status}>
            <span className="name">{STATUSES[s.status] || s.status}</span>
            <div className="track"><div className="fill" style={{ width: `${(s.n / maxStatus) * 100}%` }} /></div>
            <span className="num">{s.n}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function RequestRows({ rows, extra }) {
  const navigate = useNavigate()
  return (
    <table>
      <thead>
        <tr><th>الطلب</th><th>رب العائلة</th><th>النوع</th><th>التاريخ</th>{extra && <th>{extra.header}</th>}</tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="clickable" onClick={() => navigate(`/requests/${r.id}`)}>
            <td className="num">طلب {r.id}</td>
            <td>{r.head_name}</td>
            <td>{AID_TYPES[r.aid_type]}</td>
            <td>{fmtDate(r.requested_at)}</td>
            {extra && <td>{extra.cell(r)}</td>}
          </tr>
        ))}
        {rows.length === 0 && <tr><td colSpan={extra ? 5 : 4} className="empty">لا شيء بانتظارك 🎉</td></tr>}
      </tbody>
    </table>
  )
}

// ═══ «القرار رجع لعندي» — لموظف الإدخال ═══
// قرار صرف لم تُثبَّت جهته، أو رفض/تأجيل لم يُبلَّغ صاحبه. السطر يفتح الطلب حيث بطاقة التوجيه.
// ═══ لوحة موظف الإدخال: «مهامّك» ═══
// (12-11، طلب المستخدم: «ركّز لوحة القيادة للإدخال — الطلبات يلّي صدر قرارها وبدها تبليغ وتحويل للجهة»)
// سؤال الموظفة أوّل ما تفتح: شو لازم أعمل هلّق؟ ⇒ خطوتين بعد القرار، كل وحدة قائمة، والأحدث فوق.
// كل سطر: مين، شو القرار، من قدّيش ناطر، وزرّ الخطوة (بيفتح صفحة الطلب — لوحة القرار جنبها فيها التوجيه والإبلاغ).
const daysSince = (d) => {
  if (!d) return null
  const a = new Date(d); const t = new Date()
  return Math.max(0, Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000))
}
const waitText = (n) => (n == null ? '' : n === 0 ? 'اليوم' : n === 1 ? 'منذ يوم' : n === 2 ? 'منذ يومين' : n <= 10 ? `منذ ${n} أيام` : `منذ ${n} يوماً`)
const LATE_DAYS = 3
// «موافقة 50%» · «مبلغ مقطوع 300,000» · «رفض»
const decisionText = (r) => (r.decision_type === 'percentage' ? `موافقة ${Number(r.decision_value)}%`
  : r.decision_type === 'fixed_amount' ? `مبلغ مقطوع ${fmtMoney(r.decision_value)}`
  : DECISION_TYPES[r.decision_type])
const requestsCount = (n) => (n === 1 ? 'طلبٌ واحد' : n === 2 ? 'طلبان' : n <= 10 ? `${n} طلبات` : `${n} طلباً`)

function WorkList({ n, title, hint, rows, empty, action, todo }) {
  const navigate = useNavigate()
  return (
    <section className="card ow-list">
      <header className="ow-head">
        <span className="ow-step">{n}</span>
        <div>
          <h3>{title} <span className={`ow-n ${rows.length ? 'on' : ''}`}>{rows.length}</span></h3>
          <p>{hint}</p>
        </div>
      </header>
      {rows.length === 0 ? <p className="ow-empty">✓ {empty}</p> : (
        <ul>
          {rows.map((r) => {
            const days = daysSince(r.waiting_since)
            return (
              <li key={r.id}>
                <button type="button" className="ow-row" onClick={() => navigate(`/requests/${r.id}`)}>
                  <span className="ow-who">
                    <strong>{r.beneficiaries.join('، ') || r.head_name}</strong>
                    <small>طلب {r.id} · {AID_TYPES[r.aid_type]}</small>
                  </span>
                  <span className="ow-what">
                    <b className={`ow-dec ${r.decision_type}`}>{decisionText(r)}</b>
                    <small>{todo(r)}</small>
                  </span>
                  <span className={`ow-wait ${days >= LATE_DAYS ? 'late' : ''}`}>{waitText(days)}</span>
                  <span className="ow-go">{action} ←</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function OfficerWork({ d }) {
  const toRefer = d.toRefer || [], toNotify = d.toNotify || []
  return (
    <div className="ow">
      <div className="ow-top">
        <div>
          <h2>مهامّك</h2>
          <p className="subtitle">{toRefer.length + toNotify.length
            ? `${requestsCount(toRefer.length + toNotify.length)} صدر قرارها وتنتظر خطوة منك`
            : 'لا شيء ينتظرك الآن — كلّ القرارات وُجّهت وأُبلغ أصحابها.'}</p>
        </div>
        <Link to="/requests" className="ow-board">
          <b>{d.pendingBoard}</b>
          <span>{d.pendingBoard === 1 ? 'طلب' : 'طلبات'} بانتظار قرار المجلس</span>
        </Link>
      </div>
      <div className="ow-cols">
        <WorkList n="1" title="التوجيه إلى جهة" rows={toRefer} action="وجّه"
          hint="اختر الجهة واطبع كتاب التحويل لكلّ طلبٍ وافق عليه المجلس."
          empty="كلّ الموافقات وُجّهت إلى جهاتها."
          todo={(r) => (r.party_name ? <>{r.party_decided_by ? 'المجلس حدّد' : 'الجهة المقترحة'}: {r.party_name}</> : 'الجهة لم تُحدَّد بعد')} />
        <WorkList n="2" title="إبلاغ صاحب الطلب" rows={toNotify} action="أبلغ"
          hint="أرسل له رسالة واتساب بالقرار — بعد التوجيه، أو مباشرةً إن رُفض أو أُجّل."
          empty="كلّ أصحاب الطلبات أُبلغوا."
          todo={(r) => (r.referred_at ? <>وُجّه إلى {r.party_name}</> : `قرار الجلسة ${fmtDate(r.decided_at)}`)} />
      </div>
    </div>
  )
}

function AidDashboard() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  const { user, role, isChairman } = useRole()
  const navigate = useNavigate()

  useEffect(() => { api.dashboard().then(setD).catch((e) => setErr(e.message)) }, [])

  if (err) return <p className="error">تعذّر تحميل اللوحة: {err}</p>
  if (!d) return <p className="empty">جارٍ التحميل…</p>

  // ═══ لوحة موظف الإدخال ═══
  if (d.view === 'officer') return <OfficerWork d={d} />

  // ═══ لوحة المحاسب ═══
  if (d.view === 'accountant') {
    return (
      <>
        <h2>لوحة القيادة — المحاسب</h2>
        <p className="subtitle">أهلاً {user.display_name}</p>

        <div className="card">
          <h3>الوضع المالي</h3>
          <FinanceBar treasury={d.treasury} />
        </div>
        <TreasuryTiles treasury={d.treasury} />

        <div className="tiles">
          <div className="tile"><div className="label">إجمالي الإيرادات</div><div className="value" style={{ fontSize: 20 }}>{fmtMoney(d.treasury.incomeTotal)}</div></div>
          <div className="tile"><div className="label">إجمالي المصروف</div><div className="value" style={{ fontSize: 20 }}>{fmtMoney(d.treasury.spentTotal)}</div><div className="hint">{d.vouchersCount} سند صرف</div></div>
          <div className="tile alert">
            <div className="label">معتمدة لم تُطابَق مع الأمين</div>
            <div className="value">{d.awaitingFulfillment}</div>
            <div className="hint"><Link className="plain" to="/reconciliation">صفحة المطابقة</Link></div>
          </div>
        </div>

        <div className="grid2">
          <div className="card">
            <h3>آخر الإيرادات المسجّلة</h3>
            <table>
              <thead><tr><th>النوع</th><th>الجهة</th><th>المبلغ</th><th>التاريخ</th></tr></thead>
              <tbody>
                {d.recentIncome.map((e) => (
                  <tr key={e.id}>
                    <td><span className="badge blue">{INCOME_KINDS[e.kind] || e.kind}</span></td>
                    <td>{e.source_name}</td>
                    <td className="num">{fmtMoney(e.amount)}</td>
                    <td>{fmtDate(e.received_at)}</td>
                  </tr>
                ))}
                {d.recentIncome.length === 0 && <tr><td colSpan={4} className="empty">لا إيرادات بعد</td></tr>}
              </tbody>
            </table>
          </div>
          <StatusChart byStatus={d.byStatus} />
        </div>
      </>
    )
  }

  // ═══ لوحة الدكتور ═══
  if (d.view === 'doctor') {
    return (
      <>
        <h2>لوحة القيادة — {user.display_name}</h2>
        <p className="subtitle">جلساتك اليوم</p>
        <div className="card">
          <table>
            <thead><tr><th>الوقت</th><th>الحالة</th><th>على الدور الآن</th></tr></thead>
            <tbody>
              {d.mySessions.map((s) => (
                <tr key={s.id}>
                  <td className="num">{fmtTime(s.start_time)} – {fmtTime(s.end_time)}</td>
                  <td>{s.apologized ? <span className="badge bad">معتذر</span>
                    : <span className="badge">{SESSION_STATUSES[s.status] || s.status}</span>}</td>
                  <td className="num">{s.active_count}</td>
                </tr>
              ))}
              {d.mySessions.length === 0 && <tr><td colSpan={3} className="empty">لا جلسات لك اليوم</td></tr>}
            </tbody>
          </table>
          {d.mySessions.length > 0 && (
            <p style={{ marginTop: 14 }}><Link className="plain" to="/clinic/doctor">فتح شاشة الدكتور</Link></p>
          )}
        </div>
      </>
    )
  }

  // ═══ لوحة المشرف العام — نظرة شاملة على القسمين معاً وحالة الحسابات ═══
  // فرع مستقل قبل لوحة المجلس: تلك تفترض طابور مراجعة وعضوية مجلس، والمشرف بلا أيّهما.
  if (d.view === 'super_admin') {
    const u = d.users || {}
    return (
      <>
        <h2>لوحة القيادة — المشرف العام</h2>
        <p className="subtitle">
          أهلاً {user.display_name} — تطالع كل شاشات النظام، وتدير الموظفين وأدوارهم.
        </p>
        <Tiles d={d} />
        {d.treasury && <TreasuryTiles treasury={d.treasury} />}

        <div className="card highlight">
          <h3>👥 الحسابات — {u.active || 0} فعّال من {u.total || 0}</h3>
          <div className="tiles">
            <div className="tile"><div className="label">فعّال</div><div className="value">{u.active || 0}</div></div>
            <div className="tile"><div className="label">موقوف</div><div className="value">{u.suspended || 0}</div></div>
            <div className="tile">
              <div className="label">لم يسجّل دخوله بعد</div>
              <div className="value">{u.never_logged_in || 0}</div>
            </div>
          </div>
          <p style={{ marginTop: 14 }}>
            <Link className="plain" to="/users">إدارة الموظفين والصلاحيات</Link>
          </p>
        </div>

        <div className="card">
          <h3>🏥 العيادات اليوم — {d.todaySessions?.length || 0} جلسة / {d.doctorsCount || 0} طبيب فعّال</h3>
          <table>
            <thead><tr><th>الطبيب</th><th>البداية</th><th>الحالة</th><th>بالانتظار</th></tr></thead>
            <tbody>
              {(d.todaySessions || []).map((s) => (
                <tr key={s.id}>
                  <td>{s.doctor_name}</td>
                  <td>{fmtTime(s.start_time)}</td>
                  <td><span className="badge">{SESSION_STATUSES[s.status] || s.status}</span></td>
                  <td className="num">{s.active_count}</td>
                </tr>
              ))}
              {!d.todaySessions?.length && <tr><td colSpan={4} className="empty">لا جلسات اليوم بعد</td></tr>}
            </tbody>
          </table>
        </div>

        <StatusChart byStatus={d.byStatus} />
      </>
    )
  }

  // ═══ لوحة عضو المجلس / المدير المسؤول (جلسات المجلس 2026-12-04؛ board-open: أيّ عضو بيبدأ جلسة) ═══
  // ما في تصويت فردي: الكل بيشوف شو بانتظار القرار، والجلسة، والخزينة. العضو بلا عيادات.
  const s = d.currentSession
  const decider = role === 'board'
  return (
    <>
      <h2>لوحة القيادة — {isChairman ? 'المدير المسؤول' : ROLE_LABELS[role]}</h2>
      <p className="subtitle">أهلاً {user.display_name}</p>

      <div className={`card highlight ${s ? 'chairman' : ''}`}>
        <h3>⚖️ جلسة المجلس</h3>
        {s ? (
          <p className="bs-meta">
            الجلسة رقم <b>{s.session_no}</b> مفتوحة ({fmtDate(s.held_on)}) — حاضرين {s.attendees.length}: {s.attendees.map((a) => a.member_name).join('، ')}
          </p>
        ) : (
          <p className="bs-meta">
            ما في جلسة مفتوحة.
            {d.recentSessions?.[0] && <> آخر جلسة: رقم {d.recentSessions[0].session_no} بتاريخ {fmtDate(d.recentSessions[0].held_on)} — انأخذ فيها {d.recentSessions[0].decisions_count} {d.recentSessions[0].decisions_count === 1 ? 'قرار' : 'قرارات'}.</>}
          </p>
        )}
        <button type="button" className={decider ? '' : 'ghost'} onClick={() => navigate('/board-sessions')}>
          {decider ? (s ? 'روح للجلسة ←' : 'بدء جلسة ←') : 'جلسات المجلس ←'}
        </button>
      </div>

      <div className="card highlight">
        <h3>🔔 بانتظار قرار المجلس — {d.pendingDecision.length} طلب</h3>
        <RequestRows rows={d.pendingDecision}
          extra={{ header: 'الكلفة', cell: (r) => <span className="num">{r.expected_cost != null ? fmtMoney(r.expected_cost) : '—'}</span> }} />
      </div>

      {d.treasury && <TreasuryTiles treasury={d.treasury} />}
      <Tiles d={d} />
      <StatusChart byStatus={d.byStatus} />
    </>
  )
}

// ═══ أيّ لوحة تفتح ═══
// موظف العيادات: لوحة القيادة وحدها، بلا طلب /dashboard (عدّادات المساعدات لا تعنيه).
// من له قسمان (المدير، المشرف العام، المدير المسؤول): تبويبان — لوحته في المساعدات لا تضيع، وتُجلب
// حين تُفتح. المدير والمشرف العام يبدآن بالعيادات، والمدير المسؤول بالمساعدات: فيها ما ينتظر قراره.
const SECTION_KEY = 'dashboard-section'
const readSection = () => { try { return localStorage.getItem(SECTION_KEY) } catch { return null } }

// المدير المسؤول (aidFirst): المساعدات أوّل تبويب وبتفتح عليها كل مرّة — مش آخر تبويب انفتح
// (12-11، طلب المستخدم: «عند المدير المسؤول يطلع أوّل شي المساعدات مو العيادات»).
function DualDashboard({ initial, aidFirst = false }) {
  const [section, setSection] = useState(() => {
    if (aidFirst) return 'aid'
    const saved = readSection()
    return saved === 'clinic' || saved === 'aid' ? saved : initial
  })
  const pick = (s) => {
    setSection(s)
    try { localStorage.setItem(SECTION_KEY, s) } catch { /* تخزينٌ محجوب: الاختيار لهذه الجلسة فقط */ }
  }
  return (
    <>
      <div className="cc-switch" role="tablist" aria-label="قسم اللوحة">
        {(aidFirst ? [['aid', 'المساعدات'], ['clinic', 'العيادات']] : [['clinic', 'العيادات'], ['aid', 'المساعدات']]).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={section === k}
            className={section === k ? 'active' : ''} onClick={() => pick(k)}>{label}</button>
        ))}
      </div>
      {section === 'clinic' ? <ClinicCommand /> : <AidDashboard />}
    </>
  )
}

export default function Dashboard() {
  const { role, clinicRole, isChairman } = useRole()
  if (hasClinicAndAidDashboards(role, clinicRole)) return <DualDashboard initial={isChairman ? 'aid' : 'clinic'} aidFirst={isChairman} />
  if (canSeeClinicCommand(clinicRole)) return <ClinicCommand />
  return <AidDashboard />
}
