import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, INCOME_KINDS, REFERABLE_DECISIONS, ROLE_LABELS, SESSION_STATUSES, STATUSES, fmtDate, fmtMoney, fmtTime } from '../api.js'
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

function Tiles({ d }) {
  return (
    <div className="tiles">
      <div className="tile"><div className="label">العائلات (الملفات)</div><div className="value">{d.families}</div></div>
      <div className="tile"><div className="label">الأفراد المسجّلون</div><div className="value">{d.persons}</div></div>
      <div className="tile"><div className="label">إجمالي الطلبات</div><div className="value">{d.requests}</div></div>
      <div className="tile">
        <div className="label">إجمالي المصروف</div>
        <div className="value" style={{ fontSize: 22 }}>{fmtMoney(d.vouchersTotal)}</div>
        <div className="hint">{d.vouchersCount} سند صرف</div>
      </div>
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
        <tr><th>الملف</th><th>رب العائلة</th><th>النوع</th><th>التاريخ</th>{extra && <th>{extra.header}</th>}</tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="clickable" onClick={() => navigate(`/requests/${r.id}`)}>
            <td className="num">{r.file_number} / طلب {r.request_no}</td>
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
function DecisionsInbox({ rows }) {
  const navigate = useNavigate()
  const decisionText = (r) => DECISION_TYPES[r.decision_type] + (r.decision_value != null && r.decision_type !== 'full_approval'
    ? ` ${r.decision_type === 'percentage' ? Number(r.decision_value).toLocaleString('ar-SY-u-nu-latn') + '%' : fmtMoney(r.decision_value)}` : '')
  return (
    <div className="card ap-inbox">
      <h3>قرارات صدرت — بانتظارك <span className="ap-inbox-n">{rows.length.toLocaleString('ar-SY-u-nu-latn')}</span></h3>
      <p className="subtitle" style={{ marginTop: -4, marginBottom: 10 }}>
        وجّه كلّ طلبٍ موافَقٍ عليه إلى جهته واطبع له كتاب التحويل، وأبلغ أصحاب الطلبات المرفوضة أو المؤجّلة.
      </p>
      {rows.length === 0 ? <p className="empty">لا شيء ينتظرك — كلّ القرارات وُجّهت أو أُبلغت.</p> : (
        <ul className="ap-inbox-list">
          {rows.map((r) => {
            const refer = REFERABLE_DECISIONS.includes(r.decision_type)
            return (
              <li key={r.id} className="clickable" onClick={() => navigate(`/requests/${r.id}`)}>
                <div className="ap-inbox-who">
                  <strong>{r.beneficiaries.join('، ') || r.head_name}</strong>
                  <span>ملف {r.file_number} / طلب {r.request_no} · {AID_TYPES[r.aid_type]}</span>
                </div>
                <div className="ap-inbox-dec">
                  {decisionText(r)}
                  <span>{fmtDate(r.decided_at)}</span>
                </div>
                <div className="ap-inbox-todo">
                  {refer
                    ? (r.party_name ? <>ثبّت التوجيه إلى <strong>{r.party_name}</strong></> : 'اختر الجهة ووجّه')
                    : 'أبلغ صاحب الطلب'}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function AidDashboard() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  const { user, role, isChairman } = useRole()

  useEffect(() => { api.dashboard().then(setD).catch((e) => setErr(e.message)) }, [])

  if (err) return <p className="error">تعذّر تحميل اللوحة: {err}</p>
  if (!d) return <p className="empty">جارٍ التحميل…</p>

  // ═══ لوحة موظف الإدخال ═══
  if (d.view === 'officer') {
    return (
      <>
        <h2>لوحة القيادة — موظف الإدخال</h2>
        <p className="subtitle">أهلاً {user.display_name}</p>
        <DecisionsInbox rows={d.decisionsInbox || []} />
        <Tiles d={d} />
        <div className="tiles">
          <div className="tile alert">
            <div className="label">طلبات بلا مرفقات</div>
            <div className="value">{d.missingAttachments}</div>
            <div className="hint">أكمل صور التقارير والوصفات</div>
          </div>
          <div className="tile alert">
            <div className="label">معتمدة لم تُطابَق مع الأمين</div>
            <div className="value">{d.awaitingFulfillment}</div>
            <div className="hint"><Link className="plain" to="/reconciliation">صفحة المطابقة</Link></div>
          </div>
        </div>
        <div className="grid2">
          <div className="card">
            <h3>آخر الطلبات المُدخلة</h3>
            <RequestRows rows={d.recentRequests} extra={{ header: 'الحالة', cell: (r) => <span className="badge">{STATUSES[r.status]}</span> }} />
          </div>
          <StatusChart byStatus={d.byStatus} />
        </div>
      </>
    )
  }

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

  // ═══ لوحة عضو المجلس / المدير المسؤول ═══
  return (
    <>
      <h2>لوحة القيادة — {isChairman ? 'المدير المسؤول' : ROLE_LABELS[role]}</h2>
      <p className="subtitle">أهلاً {user.display_name} — سجّلت حتى الآن {d.myReviewsCount} مراجعة</p>
      <Tiles d={d} />
      {d.treasury && <TreasuryTiles treasury={d.treasury} />}

      <div className="card highlight">
        <h3>🔔 بانتظار مراجعتك — {d.myQueue.length} طلب</h3>
        <RequestRows rows={d.myQueue}
          extra={{ header: 'تقدّم المراجعات', cell: (r) => <span className="num">{r.reviews_count} / 5</span> }} />
      </div>

      {isChairman && (
        <div className="card highlight chairman">
          <h3>⚖️ جاهزة لقرارك النهائي — اكتملت المراجعات الخمس</h3>
          <RequestRows rows={d.readyForDecision || []}
            extra={{ header: 'الموافقات', cell: (r) => <span className="num">{r.approvals_count} / {r.reviews_count} موافق</span> }} />
        </div>
      )}

      {/* نبذة العيادات — المجلس يطالع فقط، والتفاصيل في لوحة العيادات اليومية */}
      <div className="card">
        <h3>🏥 العيادات اليوم — {d.todaySessions?.length || 0} جلسة / {d.doctorsCount || 0} طبيب فعّال</h3>
        <table>
          <thead><tr><th>الطبيب</th><th>البداية</th><th>الحالة</th><th>بالانتظار</th></tr></thead>
          <tbody>
            {(d.todaySessions || []).map((s) => (
              <tr key={s.id}>
                <td>{s.doctor_name}</td>
                <td>{s.start_time}</td>
                <td>{s.status}</td>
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

// ═══ أيّ لوحة تفتح ═══
// موظف العيادات: لوحة القيادة وحدها، بلا طلب /dashboard (عدّادات المساعدات لا تعنيه).
// من له قسمان (المدير، المشرف العام، المدير المسؤول): تبويبان — لوحته في المساعدات لا تضيع، وتُجلب
// حين تُفتح. المدير والمشرف العام يبدآن بالعيادات، والمدير المسؤول بالمساعدات: فيها ما ينتظر قراره.
const SECTION_KEY = 'dashboard-section'
const readSection = () => { try { return localStorage.getItem(SECTION_KEY) } catch { return null } }

function DualDashboard({ initial }) {
  const [section, setSection] = useState(() => {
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
        {[['clinic', 'العيادات'], ['aid', 'المساعدات']].map(([k, label]) => (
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
  if (hasClinicAndAidDashboards(role, clinicRole)) return <DualDashboard initial={isChairman ? 'aid' : 'clinic'} />
  if (canSeeClinicCommand(clinicRole)) return <ClinicCommand />
  return <AidDashboard />
}
