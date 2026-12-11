import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, committedFromDecision, fmtDate, fmtMoney } from '../../api.js'
import { Modal } from '../inventory/shared.jsx'

// ═══ شريط جلسة المجلس — فوق صفحة الطلب (2026-12-04) ═══
// الصفحة نفسها ما بتتغيّر: العيلة والقرار متل ما هنّ. الشريط بيقول كم طلب بانتظار المجلس،
// منه بتبدأ الجلسة، وخلالها بيتنقّل بين طلبات جدول الأعمال (دوائر مرقّمة بتصير ✓ بعد القرار).

const PAYS = ['full_approval', 'percentage', 'fixed_amount']
export const toneOf = (t) => (t === 'rejected' ? 'bad' : t === 'postponed' ? 'warn' : t === 'exemption' ? 'neu' : 'good')
const markOf = (t) => ({ bad: '✕', warn: '‖', neu: '–' }[toneOf(t)] || '✓')
export const decisionShort = (d) => (d.decision_type === 'percentage' ? `${Number(d.decision_value)}%`
  : d.decision_type === 'full_approval' ? 'كاملة'
  : d.decision_type === 'fixed_amount' ? fmtMoney(d.decision_value)
  : DECISION_TYPES[d.decision_type])
export const decisionLong = (d) => (d.decision_type === 'percentage' ? `موافقة ${Number(d.decision_value)}%`
  : d.decision_type === 'discount_only' && Number(d.provider_discount) > 0 ? `حسم الجمعية فقط ${fmtMoney(d.provider_discount)}`
  : d.decision_type === 'fixed_amount' ? `مبلغ مقطوع ${fmtMoney(d.decision_value)}`
  : DECISION_TYPES[d.decision_type])
export const committedOf = (d) => (PAYS.includes(d.decision_type)
  ? committedFromDecision(d.decision_type, d.decision_value, d.expected_cost, d.provider_discount, d.percentage_basis || 'full') : 0)
export const agendaName = (a) => a.beneficiaries || a.head_name

// جدول أعمال الجلسة: اللي انأخذ قراره فيها + اللي لسّا بانتظار — الأحدث تقديماً أوّلاً (12-11: بكل النظام)، فالدوائر ما بتتحرّك
export function sessionAgenda(data) {
  if (!data) return []
  const decided = (data.current?.decisions || []).map((d) => ({ ...d, decided: true }))
  const pending = (data.pending || []).map((p) => ({ ...p, decided: false }))
  return [...decided, ...pending].sort((a, b) =>
    (new Date(b.requested_at) - new Date(a.requested_at)) || (Number(b.id) - Number(a.id)))
}
// أوّل طلب بلا قرار بعد هالطلب (ولفّة للأوّل)
export function nextUndecided(agenda, id) {
  const i = agenda.findIndex((a) => String(a.id) === String(id))
  for (let k = 1; k <= agenda.length; k++) {
    const a = agenda[(i + k) % agenda.length]
    if (!a.decided && String(a.id) !== String(id)) return a
  }
  return null
}
const daysSince = (iso, today) => Math.max(0, Math.round((new Date(today) - new Date(String(iso).slice(0, 10))) / 86400000))

// اختيار الحاضرين: زرّ لكل عضو — اللي عم يدير الجلسة معلَّم ومقفول
export function AttendeePicker({ members, picked, setPicked, selfId, min }) {
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  return (
    <>
      <div className="bs-pick" role="group" aria-label="مين حضر">
        {members.map((m) => {
          const id = String(m.id)
          const on = picked.includes(id)
          const self = id === selfId
          return (
            <button key={id} type="button" className={`bs-member ${on ? 'on' : ''}`} aria-pressed={on}
                    disabled={self} onClick={() => toggle(id)}>
              <span className="bs-tick">{on ? '✓' : ''}</span>
              <span className="bs-name">{m.name}</span>
              <span className="bs-role">{m.is_chairman ? 'المدير المسؤول' : m.title || 'عضو'}{self ? ' · إنت' : ''}</span>
            </button>
          )
        })}
      </div>
      <p className={`bs-count ${picked.length < min ? 'short' : 'ok'}`}>
        {picked.length >= min ? '✓ ' : ''}حاضرين: <b>{picked.length}</b> من {members.length}
        {picked.length < min && <> — لازم {min} على الأقل</>}
      </p>
    </>
  )
}

export function StartSessionDialog({ data, selfId, onClose, onStarted }) {
  const [no, setNo] = useState(String(data.next_no))
  const [editNo, setEditNo] = useState(false)
  const [picked, setPicked] = useState(selfId ? [selfId] : [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const start = async () => {
    setBusy(true); setErr(null)
    try { await api.openBoardSession({ session_no: no, attendee_ids: picked }); await onStarted() }
    catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal title="بدء جلسة المجلس" subtitle={`علّم مين حضر اليوم — لازم ${data.min_attendees} على الأقل.`} wide sheet busy={busy} onClose={onClose}>
      <AttendeePicker members={data.members} picked={picked} setPicked={setPicked} selfId={selfId} min={data.min_attendees} />
      <div className="sb-dlg-foot">
        <span className="sb-dlg-no">
          الجلسة رقم {editNo
            ? <input type="number" min="1" value={no} onChange={(e) => setNo(e.target.value)} aria-label="رقم الجلسة" autoFocus />
            : <><b>{no}</b> <button type="button" className="link-btn" onClick={() => setEditNo(true)}>تغيير</button></>}
          {' '}· {fmtDate(data.today)}
        </span>
        <span className="sb-dlg-acts">
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>إلغاء</button>
          <button type="button" disabled={busy || picked.length < data.min_attendees || !no} onClick={start}>ابدأ الجلسة</button>
        </span>
      </div>
      {err && <p className="error">{err}</p>}
    </Modal>
  )
}

function AttendeesDialog({ data, selfId, onClose, onSaved }) {
  const s = data.current
  const [picked, setPicked] = useState(() => [...new Set([...s.attendees.map((a) => String(a.board_member_id)), ...(selfId ? [selfId] : [])])])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const save = async () => {
    setBusy(true); setErr(null)
    try { await api.setSessionAttendees(s.id, picked); await onSaved() } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal title={`الحاضرون بالجلسة رقم ${s.session_no}`} subtitle="القرارات اللي انأخذت قبل التعديل بتضل بحاضريها وقتها." wide sheet busy={busy} onClose={onClose}>
      <AttendeePicker members={data.members} picked={picked} setPicked={setPicked} selfId={selfId} min={data.min_attendees} />
      <div className="sb-dlg-foot">
        <span />
        <span className="sb-dlg-acts">
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>رجوع</button>
          <button type="button" disabled={busy || picked.length < data.min_attendees} onClick={save}>حفظ الحاضرين</button>
        </span>
      </div>
      {err && <p className="error">{err}</p>}
    </Modal>
  )
}

// إنهاء الجلسة: ملخّص القرارات قبل التسكير — بعده ما بيتعدّل شي
export function EndSessionDialog({ data, onClose, onEnded }) {
  const s = data.current
  const ds = s.decisions
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const count = (fn) => ds.filter(fn).length
  const total = ds.reduce((a, d) => a + committedOf(d), 0)
  const left = data.pending
  const end = async () => {
    setBusy(true); setErr(null)
    try { await api.closeBoardSession(s.id); await onEnded() } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <Modal title={`إنهاء الجلسة رقم ${s.session_no}`} subtitle="راجع القرارات قبل الإنهاء — بعد الإنهاء ما بتتعدّل." wide sheet busy={busy} onClose={onClose}>
      <div className="sb-sum">
        <div className="good"><b>{count((d) => PAYS.includes(d.decision_type))}</b><small>موافقة</small></div>
        <div className="bad"><b>{count((d) => d.decision_type === 'rejected')}</b><small>رفض</small></div>
        <div className="warn"><b>{count((d) => d.decision_type === 'postponed')}</b><small>تأجيل</small></div>
        <div className="neu"><b>{left.length}</b><small>بلا قرار</small></div>
      </div>
      {ds.length > 0 ? (
        <>
          <div className="sb-sum-list">
            {ds.map((d) => (
              <div key={d.id}>
                <span>{agendaName(d)} — {AID_TYPES[d.aid_type]}</span>
                <b className={toneOf(d.decision_type)}>{decisionLong(d)}{committedOf(d) > 0 && ` · ${fmtMoney(committedOf(d))}`}</b>
              </div>
            ))}
          </div>
          <div className="sb-sum-total"><span>مجموع اللي بتتحمّله الجمعية</span><b>{fmtMoney(total)}</b></div>
        </>
      ) : <p className="empty">ما انأخذ ولا قرار بهالجلسة.</p>}
      {left.length > 0 && (
        <p className="sb-sum-left">
          {left.length === 1 ? 'طلب واحد' : `${left.length} طلبات`} بلا قرار ({left.map(agendaName).join('، ')}) — {left.length === 1 ? 'بيضل' : 'بيضلّوا'} للجلسة الجاية.
        </p>
      )}
      <div className="sb-dlg-foot">
        <span />
        <span className="sb-dlg-acts">
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>رجوع للجلسة</button>
          <button type="button" className="sb-good" disabled={busy} onClick={end}>إنهاء الجلسة</button>
        </span>
      </div>
      {err && <p className="error">{err}</p>}
    </Modal>
  )
}

export default function SessionBar({ data, requestId, selfId, canDecide, ending, setEnding, onChanged }) {
  const navigate = useNavigate()
  const [dlg, setDlg] = useState(null)        // 'start' | 'attendees'
  const [listOpen, setListOpen] = useState(false)
  const listRef = useRef(null)
  useEffect(() => {
    if (!listOpen) return undefined
    const off = (e) => { if (listRef.current && !listRef.current.contains(e.target)) setListOpen(false) }
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [listOpen])
  useEffect(() => { setListOpen(false) }, [requestId])

  const s = data.current
  const agenda = sessionAgenda(data)
  const go = (id) => navigate(`/requests/${id}`)
  const after = async () => { setDlg(null); setEnding?.(false); await onChanged() }
  const dialogs = (
    <>
      {dlg === 'start' && <StartSessionDialog data={data} selfId={selfId} onClose={() => setDlg(null)} onStarted={after} />}
      {dlg === 'attendees' && <AttendeesDialog data={data} selfId={selfId} onClose={() => setDlg(null)} onSaved={after} />}
      {ending && s && <EndSessionDialog data={data} onClose={() => setEnding(false)} onEnded={after} />}
    </>
  )

  // ── ما في جلسة: كم طلب بانتظار المجلس، ومنه بتبدأ ──
  if (!s) {
    const pend = data.pending
    const total = pend.reduce((a, p) => a + (Number(p.expected_cost) || 0), 0)
    const oldest = pend.length ? daysSince(pend[0].requested_at, data.today) : 0
    const tooFew = data.members.length < data.min_attendees
    return (
      <div className="sb idle">
        <div className="sb-title"><b>جلسة المجلس</b><small>ما في جلسة منعقدة هلّق</small></div>
        <div className="sb-stats">
          <div><small>بانتظار قرار المجلس</small><b>{pend.length} {pend.length === 1 ? 'طلب' : 'طلبات'}</b></div>
          <div><small>مجموع كلفتها</small><b>{fmtMoney(total)}</b></div>
          {pend.length > 0 && <div><small>أقدمها ناطر</small><b>{oldest === 0 ? 'من اليوم' : oldest === 1 ? 'يوم' : `${oldest} أيام`}</b></div>}
        </div>
        {canDecide && (
          <div className="sb-go">
            {tooFew
              ? <span className="sb-note">بالمجلس {data.members.length} أعضاء بس — لازم {data.min_attendees}. ضيفهم من «الموظفون والصلاحيات».</span>
              : <button type="button" className="sb-start" onClick={() => setDlg('start')}>ابدأ الجلسة</button>}
          </div>
        )}
        {dialogs}
      </div>
    )
  }

  // ── جلسة منسيّة من يوم سابق: ما بينفع قرار فيها ──
  const stale = s.held_on !== data.today
  if (stale) {
    return (
      <div className="sb stale">
        <div className="sb-title"><b>الجلسة رقم {s.session_no} لسّا مفتوحة من {fmtDate(s.held_on)}</b>
          <small>ما بينفع ينأخذ فيها قرار اليوم — أنهِها وابدأ جلسة اليوم.</small></div>
        {canDecide && <div className="sb-go"><button type="button" className="ghost" onClick={() => setEnding(true)}>إنهاء الجلسة</button></div>}
        {dialogs}
      </div>
    )
  }

  const done = agenda.filter((a) => a.decided).length
  const i = agenda.findIndex((a) => String(a.id) === String(requestId))
  const attending = !selfId || s.attendees.some((a) => String(a.board_member_id) === selfId)
  return (
    <div className="sb live">
      <div className="sb-title">
        <b><span className="sb-live"><i />منعقدة</span>الجلسة {s.session_no}</b>
        <small>
          {s.attendees.length} حاضرين
          {canDecide && <> · <button type="button" className="link-btn" onClick={() => setDlg('attendees')}>تعديل</button></>}
          {canDecide && !attending && <span className="sb-warn"> · إنت مو معلَّم حاضر</span>}
        </small>
      </div>
      <div className="sb-steps" ref={listRef}>
        <button type="button" className="sb-arrow" aria-label="الطلب السابق" disabled={i <= 0} onClick={() => go(agenda[i - 1].id)}>→</button>
        <div className="sb-dots">
          {agenda.map((a, k) => (
            <button key={a.id} type="button" title={`${agendaName(a)}${a.decided ? ` — ${decisionShort(a)}` : ''}`}
                    className={`sb-dot ${a.decided ? toneOf(a.decision_type) : ''} ${k === i ? 'cur' : ''}`}
                    aria-current={k === i ? 'page' : undefined} onClick={() => go(a.id)}>
              {a.decided ? markOf(a.decision_type) : k + 1}
            </button>
          ))}
        </div>
        <button type="button" className="sb-arrow" aria-label="الطلب التالي" disabled={i < 0 || i >= agenda.length - 1} onClick={() => go(agenda[i + 1].id)}>←</button>
        <button type="button" className="link-btn sb-count" aria-expanded={listOpen} onClick={() => setListOpen((o) => !o)}>
          تقرّر {done} من {agenda.length} ▾
        </button>
        {listOpen && (
          <div className="sb-list" role="menu">
            {agenda.map((a, k) => (
              <button key={a.id} type="button" role="menuitem" className={`sb-item ${k === i ? 'cur' : ''}`} onClick={() => { setListOpen(false); go(a.id) }}>
                <span className={`sb-dot ${a.decided ? toneOf(a.decision_type) : ''}`}>{a.decided ? markOf(a.decision_type) : k + 1}</span>
                <span className="sb-item-tx"><b>{agendaName(a)}</b><small>{AID_TYPES[a.aid_type]}{Number(a.expected_cost) > 0 ? ` · ${fmtMoney(a.expected_cost)}` : <> · <span className="badge warn">بلا كلفة</span></>}</small></span>
                {a.decided && <span className={`badge ${toneOf(a.decision_type) === 'neu' ? '' : toneOf(a.decision_type)}`}>{decisionShort(a)}</span>}
              </button>
            ))}
          </div>
        )}
      </div>
      {canDecide && (
        <div className="sb-go">
          <button type="button" className={done === agenda.length ? 'sb-good' : 'ghost'} onClick={() => setEnding(true)}>إنهاء الجلسة</button>
        </div>
      )}
      {dialogs}
    </div>
  )
}
