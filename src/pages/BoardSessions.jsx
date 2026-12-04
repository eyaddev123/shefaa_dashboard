import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, fmtDate, fmtDateTime, fmtMoney, todayLocal } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { useDialogs } from '../dialogs.jsx'
import Combobox from '../components/Combobox.jsx'
import { PeriodBar } from './DoctorAccounts.jsx'
import { AttendeePicker, EndSessionDialog, StartSessionDialog, sessionAgenda } from '../components/board/SessionBar.jsx'

// ═══ جلسات المجلس (2026-12-04) ═══
// المجلس بيجتمع حضورياً: المدير المسؤول (أو نائبه) بيفتح جلسة، بيعلّم مين حضر (3 على الأقل)،
// وبيدخل قرار كل طلب من صفحته. العضو بيطالع: الجلسة المفتوحة، جدول الأعمال، والجلسات السابقة.

const decisionText = (r) => {
  const t = DECISION_TYPES[r.decision_type] || '—'
  if (r.decision_value == null || r.decision_type === 'full_approval') return t
  return r.decision_type === 'percentage' ? `موافقة ${Number(r.decision_value)}%` : `${t} ${fmtMoney(r.decision_value)}`
}

// بدء الجلسة: نفس نافذة شريط الجلسة بصفحة الطلب — وبعدها مباشرةً لأوّل طلب بجدول الأعمال
function IdleCard({ data, selfId, onStarted }) {
  const [open, setOpen] = useState(false)
  const total = data.pending.reduce((a, p) => a + (Number(p.expected_cost) || 0), 0)
  return (
    <div className="card highlight bs-idle">
      <div>
        <h3>ما في جلسة منعقدة هلّق</h3>
        <p className="bs-meta">
          {data.pending.length > 0
            ? <>بانتظار قرار المجلس: <b>{data.pending.length}</b> {data.pending.length === 1 ? 'طلب' : 'طلبات'} · مجموع كلفتها <b>{fmtMoney(total)}</b></>
            : 'ما في طلبات بانتظار قرار.'}
        </p>
      </div>
      <button type="button" onClick={() => setOpen(true)}>ابدأ الجلسة</button>
      {open && <StartSessionDialog data={data} selfId={selfId} onClose={() => setOpen(false)} onStarted={onStarted} />}
    </div>
  )
}

function CurrentSession({ data, canDecide, selfId, onChanged }) {
  const dlg = useDialogs()
  const navigate = useNavigate()
  const s = data.current
  const [editing, setEditing] = useState(false)
  // صاحب القرار دايماً من الحاضرين (الخادم بيضيفه لحاله) — النائب اللي كمّل جلسة فتحها المدير مثلاً
  const initial = () => [...new Set([...s.attendees.map((a) => String(a.board_member_id)), ...(canDecide && selfId ? [selfId] : [])])]
  const [picked, setPicked] = useState(initial)
  const [busy, setBusy] = useState(false)
  const stale = s.held_on !== data.today
  const run = async (fn) => {
    setBusy(true)
    try { await fn() } catch (e) { await dlg.alert({ title: 'ما زبط', body: e.message }) } finally { setBusy(false) }
  }
  const saveAttendees = () => run(async () => { await api.setSessionAttendees(s.id, picked); setEditing(false); await onChanged() })
  const [ending, setEnding] = useState(false)
  const agenda = sessionAgenda(data)
  const firstOpen = agenda.find((a) => !a.decided) || agenda[0]

  return (
    <div className="card highlight chairman bs-current">
      <div className="bs-head">
        <div>
          <h3>الجلسة رقم {s.session_no} <span className="badge good">مفتوحة</span></h3>
          <p className="bs-meta">{fmtDate(s.held_on)} · فتحها {s.opened_by_name || '—'} الساعة {fmtDateTime(s.opened_at).split(' ').slice(1).join(' ')}</p>
        </div>
        {canDecide && !editing && (
          <div className="bs-actions">
            <button type="button" className="ghost" disabled={busy} onClick={() => setEditing(true)}>تعديل الحاضرين</button>
            <button type="button" className="ghost" disabled={busy} onClick={() => setEnding(true)}>إنهاء الجلسة</button>
            {firstOpen && !stale && <button type="button" disabled={busy} onClick={() => navigate(`/requests/${firstOpen.id}`)}>متابعة الجلسة ←</button>}
          </div>
        )}
      </div>
      {stale && (
        <div className="warn-box">هالجلسة مفتوحة من {fmtDate(s.held_on)} — ما بينفع ينأخذ فيها قرار اليوم. سكّرها وافتح جلسة جديدة.</div>
      )}
      {editing ? (
        <>
          <AttendeePicker members={data.members} picked={picked} setPicked={setPicked} selfId={selfId} min={data.min_attendees} />
          <p className="rx-hint">القرارات اللي انأخذت قبل التعديل بتضل بحاضريها وقتها.</p>
          <div className="bs-actions">
            <button type="button" disabled={busy || picked.length < data.min_attendees} onClick={saveAttendees}>حفظ الحاضرين</button>
            <button type="button" className="ghost" disabled={busy}
                    onClick={() => { setEditing(false); setPicked(initial()) }}>رجوع</button>
          </div>
        </>
      ) : (
        <div className="bs-attendees">
          <span className="ff-lbl">الحاضرون ({s.attendees.length})</span>
          {s.attendees.map((a) => <span key={a.board_member_id} className="bs-chip">{a.member_name}</span>)}
        </div>
      )}

      <div className="bs-agenda">
        <h4>بانتظار القرار — {data.pending.length}</h4>
        {data.pending.length === 0 ? <p className="empty">ما في طلبات بانتظار قرار 🎉</p> : (
          <table>
            <thead><tr><th>الطلب</th><th>المستفيد</th><th>النوع</th><th>الكلفة</th><th>قُدّم</th></tr></thead>
            <tbody>
              {data.pending.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => navigate(`/requests/${r.id}`)}>
                  <td className="num">طلب {r.id}</td>
                  <td>{r.beneficiaries || r.head_name}</td>
                  <td>{AID_TYPES[r.aid_type]}</td>
                  <td className="num">{r.expected_cost != null ? fmtMoney(r.expected_cost) : '—'}</td>
                  <td>{fmtDate(r.requested_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {canDecide && data.pending.length > 0 && !stale && (
          <p className="rx-hint">اكبس على أي طلب لتفتحه — بصفحة الطلب شريط الجلسة فوق بيتنقّل بين الطلبات.</p>
        )}
      </div>

      {ending && <EndSessionDialog data={data} onClose={() => setEnding(false)} onEnded={async () => { setEnding(false); await onChanged() }} />}
      {s.decisions.length > 0 && (
        <div className="bs-agenda">
          <h4>انأخذ بهالجلسة — {s.decisions.length}</h4>
          <DecisionRows rows={s.decisions} />
        </div>
      )}
    </div>
  )
}

function DecisionRows({ rows }) {
  const navigate = useNavigate()
  return (
    <table>
      <thead><tr><th>الطلب</th><th>المستفيد</th><th>النوع</th><th>القرار</th><th>أدخله</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="clickable" onClick={() => navigate(`/requests/${r.id}`)}>
            <td className="num">طلب {r.id}</td>
            <td>{r.beneficiaries || r.head_name}</td>
            <td>{AID_TYPES[r.aid_type]}</td>
            <td><span className={`badge ${r.decision_type === 'rejected' ? 'bad' : r.decision_type === 'deferred' ? 'warn' : 'good'}`}>{decisionText(r)}</span></td>
            <td>{r.decided_by_name || '—'}{r.decided_as_deputy ? ' (نائب)' : ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function PastSession({ s }) {
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState(null)
  const toggle = () => {
    setOpen((o) => !o)
    if (!detail) api.boardSession(s.id).then(setDetail).catch(() => setDetail({ decisions: [] }))
  }
  return (
    <>
      <tr className="clickable" onClick={toggle} aria-expanded={open}>
        <td className="num">{s.session_no}</td>
        <td>{fmtDate(s.held_on)}</td>
        <td>{s.attendee_names.join('، ')}</td>
        <td className="num">{s.decisions_count}</td>
        <td>{s.closed_at ? 'مسكّرة' : <span className="badge good">مفتوحة</span>} <span className="bs-caret">{open ? '▴' : '▾'}</span></td>
      </tr>
      {open && (
        <tr className="bs-detail"><td colSpan={5}>
          {!detail ? <p className="empty">جارٍ التحميل…</p>
            : detail.decisions.length === 0 ? <p className="empty">ما انأخذ فيها ولا قرار</p>
            : <DecisionRows rows={detail.decisions} />}
        </td></tr>
      )}
    </>
  )
}

// النائب: المدير المسؤول بيعيّن عضو واحد وبيشيله أيمتى بدّه. الباقي بيشوفوا مين.
function DeputyCard({ data, isChairman, onChanged }) {
  const dlg = useDialogs()
  const [busy, setBusy] = useState(false)
  const deputy = data.members.find((m) => m.is_deputy)
  const set = async (m, on) => {
    const ok = await dlg.confirm(on
      ? { title: `تعيين ${m.name} نائباً؟`, confirmLabel: 'تعيين',
          body: `${m.name} بيصير يقدر يفتح جلسة ويدخل القرار بغيابك. كل قرار بيدخله بينكتب عليه «(نائب)».${deputy && deputy.id !== m.id ? ` و${deputy.name} ما عاد نائب.` : ''} فيك تشيلها أيمتى بدّك.` }
      : { title: `شيل النيابة عن ${m.name}؟`, confirmLabel: 'شيل النيابة', body: 'ما عاد يقدر يفتح جلسة ولا يدخل قرار.' })
    if (!ok) return
    setBusy(true)
    try { await api.setDeputy(m.id, on); await onChanged() }
    catch (e) { await dlg.alert({ title: 'ما زبط', body: e.message }) } finally { setBusy(false) }
  }
  const others = data.members.filter((m) => !m.is_chairman)
  const options = [{ value: '', label: 'بلا نائب' }, ...others.map((m) => ({ value: String(m.id), label: m.name }))]
  const pick = (v) => {
    if (v === (deputy ? String(deputy.id) : '')) return
    if (!v) set(deputy, false)
    else set(others.find((m) => String(m.id) === v), true)
  }
  return (
    <div className="card bs-deputy">
      <div className="bs-deputy-line">
        <b>النائب</b>
        {isChairman ? (
          <div className="bs-deputy-pick">
            <Combobox id="bs-deputy" options={options} value={deputy ? String(deputy.id) : ''} onChange={pick}
              placeholder="بلا نائب" search={others.length > 6} />
          </div>
        ) : <span>{deputy ? deputy.name : <span className="muted">ما في نائب</span>}</span>}
        <span className="muted bs-deputy-why">{busy ? 'جارٍ الحفظ…' : 'بيفتح الجلسة وبيدخل القرار لمّا المدير المسؤول غايب'}</span>
      </div>
    </div>
  )
}

// فلترة الجلسات بتاريخ انعقادها: يوم · شهر · سنة · فترة — بأسهم متل «أعمالي» (PeriodBar)
const MODES = [['day', 'يوم'], ['month', 'شهر'], ['year', 'سنة'], ['custom', 'فترة']]
function rangeOf(p) {
  if (p.day) return { mode: 'day', from: p.day, to: p.day }
  if (p.year) return { mode: 'year', from: `${p.year}-01-01`, to: `${p.year}-12-31` }
  if (p.from) return { mode: 'custom', from: p.from, to: p.to }
  return { mode: 'month', from: `${p.month}-01`, to: `${p.month}-31` }
}

const count = (n, one, two, many) => (n === 1 ? one : n === 2 ? two : `${n} ${many}`)

function SessionsList({ sessions }) {
  const today = todayLocal()
  const [p, setP] = useState({ month: today.slice(0, 7) })
  const r = rangeOf(p)
  const shown = useMemo(() => sessions.filter((s) => s.held_on >= r.from && s.held_on <= r.to), [sessions, r.from, r.to])
  const decisions = shown.reduce((n, s) => n + s.decisions_count, 0)
  return (
    <div className="card">
      <div className="bs-list-head">
        <h3>الجلسات</h3>
        <span className="muted">{shown.length === 0 ? 'ما في جلسات' : `${count(shown.length, 'جلسة واحدة', 'جلستين', 'جلسات')} · ${count(decisions, 'قرار واحد', 'قرارين', 'قرارات')}`}</span>
      </div>
      <div className="bs-periods">
        <PeriodBar mode={r.mode} cur={p.month} curDay={p.day} curYear={p.year} from={p.from} to={p.to}
          data={{ today, from: r.from, to: r.from > today ? r.from : today }} modes={MODES}
          set={(np) => setP(Object.keys(np).length ? np : { month: today.slice(0, 7) })} />
      </div>
      <table className="bs-past">
        <thead><tr><th>رقم</th><th>التاريخ</th><th>الحاضرون</th><th>قرارات</th><th></th></tr></thead>
        <tbody>
          {shown.map((s) => <PastSession key={s.id} s={s} />)}
          {shown.length === 0 && <tr><td colSpan={5} className="empty">ما في جلسات بهالفترة</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

export default function BoardSessions() {
  const navigate = useNavigate()
  const { user, isChairman, isDecider } = useRole()
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  const load = useCallback(() => api.boardSessions().then(setData).catch((e) => setErr(e.message)), [])
  useEffect(() => { load() }, [load])

  if (err) return <p className="error">{err}</p>
  if (!data) return <p className="empty">جارٍ التحميل…</p>
  const selfId = user?.board_member_id ? String(user.board_member_id) : null
  const canDecide = isDecider && !!selfId

  return (
    <div className="bs-page">
      <h2>جلسات المجلس</h2>
      <p className="subtitle">
        المجلس بيجتمع، {canDecide ? 'وإنت بتعلّم مين حضر وبتدخل القرار' : 'والمدير المسؤول (أو نائبه) بيعلّم مين حضر وبيدخل القرار'}.
        لازم {data.min_attendees} حاضرين على الأقل.
      </p>

      {data.current
        ? <CurrentSession key={data.current.id + ':' + data.current.attendees.length} data={data} canDecide={canDecide} selfId={selfId} onChanged={load} />
        : canDecide
          ? (data.members.length < data.min_attendees
            ? <div className="card"><p className="empty">بالمجلس {data.members.length} أعضاء بس — لازم {data.min_attendees} على الأقل. ضيف الأعضاء من «الموظفون والصلاحيات».</p></div>
            : <IdleCard data={data} selfId={selfId}
                onStarted={async () => { const d = await api.boardSessions(); setData(d); const a = sessionAgenda(d).find((x) => !x.decided); if (a) navigate(`/requests/${a.id}`) }} />)
          : (
            <div className="card">
              <p className="empty">ما في جلسة مفتوحة هلّق.{data.pending.length > 0 && <> في {data.pending.length} {data.pending.length === 1 ? 'طلب' : 'طلبات'} بانتظار الجلسة الجاية.</>}</p>
              {data.pending.length > 0 && <p className="rx-hint"><Link className="plain" to={`/requests/${data.pending[0].id}`}>افتح أوّل طلب ←</Link></p>}
            </div>
          )}

      <DeputyCard data={data} isChairman={isChairman} onChanged={load} />

      <SessionsList sessions={data.sessions} />
    </div>
  )
}
