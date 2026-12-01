import { useCallback, useEffect, useState } from 'react'
import { useDialogs } from '../dialogs.jsx'
import { Link, useParams } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, PARTY_KINDS, PAYMENT_METHODS, REFERABLE_DECISIONS, RELATIONS, SERVICE_UNITS, STATUSES, committedFromDecision, fmtDate, fmtDateTime, fmtMoney } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { canReferRequest } from '../permissions.js'
import Combobox, { byNameAr } from '../components/Combobox.jsx'
import PartyDialog from '../components/PartyDialog.jsx'
import ReferralLetter, { printLetter } from '../components/ReferralLetter.jsx'

// 09XXXXXXXX → 9639XXXXXXXX لرابط واتساب
const waNumber = (mobile) => {
  const digits = (mobile || '').replace(/\D/g, '')
  if (digits.startsWith('09')) return '963' + digits.slice(1)
  if (digits.startsWith('963')) return digits
  return digits
}

function ReviewForm({ request, onSaved }) {
  const { member } = useRole()
  const [approved, setApproved] = useState('true')
  const [recommendation, setRecommendation] = useState('')
  const [err, setErr] = useState(null)
  if (!member) return null
  const mine = request.reviews.find((r) => r.board_member_id === member.id)

  const submit = async (e) => {
    e.preventDefault()
    setErr(null)
    try {
      await api.addReview(request.id, {
        board_member_id: member.id,
        approved: approved === 'true',
        recommendation,
      })
      setRecommendation('')
      onSaved()
    } catch (e) { setErr(e.message) }
  }

  return (
    <form className="inline" onSubmit={submit} style={{ marginTop: 14 }}>
      <div className="field">
        <label>رأيك ({member.name})</label>
        <select value={approved} onChange={(e) => setApproved(e.target.value)}>
          <option value="true">موافق</option>
          <option value="false">غير موافق</option>
        </select>
      </div>
      <div className="field" style={{ flex: 1 }}>
        <label>التوصية</label>
        <textarea rows={2} value={recommendation} onChange={(e) => setRecommendation(e.target.value)} required />
      </div>
      <button type="submit">{mine ? 'تحديث مراجعتي' : 'تسجيل مراجعتي'}</button>
      {err && <p className="error">{err}</p>}
    </form>
  )
}

function DecisionForm({ request, onSaved }) {
  const { member } = useRole()
  const [form, setForm] = useState({ decision_type: 'percentage', decision_value: '', decision_text: '', session_no: '' })
  // الاعتماد الدائم: خيار يُضاف للقرار نفسه لا شاشة منفصلة — القرار ومنحُه فعل واحد
  const [standing, setStanding] = useState({ on: false, cap: '', review_date: '' })
  const [treasury, setTreasury] = useState(null)
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  useEffect(() => { api.treasury().then(setTreasury).catch(() => {}) }, [])

  // معاينة حية للالتزام الناتج عن القرار المُدخل
  const committed = committedFromDecision(form.decision_type, form.decision_value, request.expected_cost)
  const exceeds = treasury && committed > treasury.available
  // الاعتماد الدائم متاح فقط مع الموافقة الكاملة أو النسبة — نفس شرط الخادم حرفياً.
  // المبلغ المقطوع يخصّ كلفة هذا الطلب وحده فلا معنى لتعميمه، والرفض لا اعتماد فيه.
  const standingAllowed = ['full_approval', 'percentage'].includes(form.decision_type)

  const submit = async (e) => {
    e.preventDefault()
    setErr(null)
    try {
      await api.addDecision(request.id, {
        ...form,
        decision_value: form.decision_value ? Number(form.decision_value) : null,
        board_member_id: member.id,
        ...(standingAllowed && standing.on ? {
          grant_standing_approval: true,
          standing_per_request_cap: Number(standing.cap),
          standing_review_date: standing.review_date || null,
        } : {}),
      })
      onSaved()
    } catch (e) { setErr(e.message) }
  }

  return (
    <>
      {treasury && (
        <div className="finance-mini" style={{ marginTop: 14 }}>
          <span>الكلفة المتوقعة لهذا الطلب: <strong>{fmtMoney(request.expected_cost)}</strong></span>
          <span>المتاح بالخزينة حالياً: <strong style={{ color: treasury.available < 0 ? 'var(--status-bad)' : 'var(--status-good)' }}>{fmtMoney(treasury.available)}</strong></span>
          {committed > 0 && (
            <span>التزام هذا القرار: <strong>{fmtMoney(committed)}</strong></span>
          )}
        </div>
      )}
      {exceeds && (
        <div className="warn-box" style={{ marginTop: 10 }}>
          ⚠️ الالتزام الناتج عن هذا القرار ({fmtMoney(committed)}) يتجاوز المتاح بالخزينة ({fmtMoney(treasury.available)})
          بمقدار {fmtMoney(committed - treasury.available)}. القرار بيدك — لكن يُنصح بتدبير إيرادات إضافية قبل الصرف.
        </div>
      )}
      <form id="decision-form" className="inline" onSubmit={submit} style={{ marginTop: 14 }}>
        <div className="field">
          <label>نوع القرار</label>
          <select value={form.decision_type} onChange={set('decision_type')}>
            {Object.entries(DECISION_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div className="field"><label>القيمة (نسبة أو مبلغ)</label><input type="number" value={form.decision_value} onChange={set('decision_value')} /></div>
        <div className="field"><label>رقم الجلسة</label><input value={form.session_no} onChange={set('session_no')} /></div>
        <div className="field" style={{ flex: 1 }}><label>نص القرار</label><textarea rows={2} value={form.decision_text} onChange={set('decision_text')} required /></div>
      </form>

      {/* ═══ الاعتماد الدائم ═══
          يخفى تماماً مع أنواع القرار التي لا تقبله بدل أن يظهر معطَّلاً بلا تفسير. */}
      {standingAllowed && (
        <div className="standing-grant">
          <label className="standing-toggle">
            <input type="checkbox" checked={standing.on}
                   onChange={(e) => setStanding((v) => ({ ...v, on: e.target.checked }))} />
            <span>اعتماد العائلة كحالة دائمة</span>
          </label>
          <p className="hint">
            طلبات هذه العائلة بعد اليوم تُعتمد تلقائياً بنفس القرار بلا مراجعة مجلس — ما دامت
            ضمن السقف، ولا تتضمن عملية، ولا في ملفها مشكلة بيانات حاجبة.
          </p>
          {standing.on && (
            <div className="inline" style={{ marginTop: 10 }}>
              <div className="field">
                <label>السقف لكل طلب (إلزامي)</label>
                <input type="number" min="1" required value={standing.cap}
                       onChange={(e) => setStanding((v) => ({ ...v, cap: e.target.value }))} />
              </div>
              <div className="field">
                <label>تاريخ إعادة النظر (اختياري)</label>
                <input type="date" value={standing.review_date}
                       onChange={(e) => setStanding((v) => ({ ...v, review_date: e.target.value }))} />
              </div>
            </div>
          )}
        </div>
      )}
      {/* الزر خارج الوسم <form> ومربوط به بـ form= كي يقع **بعد** خيار الاعتماد
          الدائم بصرياً: من يضغط «اعتماد القرار» يكون قد رأى الخيار قبله لا بعده. */}
      <div style={{ marginTop: 14 }}>
        <button type="submit" form="decision-form">اعتماد القرار النهائي</button>
        {err && <p className="error">{err}</p>}
      </div>
    </>
  )
}

// «مرّة واحدة»، «مرّتين»، «٣ مرّات»… «١١ مرّة»
const timesAr = (n) => (n === 1 ? 'مرّة واحدة' : n === 2 ? 'مرّتين'
  : `${n.toLocaleString('ar-SY-u-nu-latn')} ${n >= 3 && n <= 10 ? 'مرّات' : 'مرّة'}`)

// ═══ التوجيه إلى الجهة الخارجية — بعد القرار ═══
// القرار رجع لموظف الإدخال: يثبّت الجهة (المقترحة مع الطلب غالباً)، ويطبع كتاب التحويل، ويُبلغ المستفيد.
function ReferralCard({ r, onChanged }) {
  const dlg = useDialogs()
  const { role, user } = useRole()
  const canRefer = canReferRequest(role)
  const [parties, setParties] = useState([])
  const [editing, setEditing] = useState(!r.referred_at)
  const [partyId, setPartyId] = useState(r.party_id ? String(r.party_id) : '')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const loadParties = useCallback(() => api.parties().then((d) => setParties(d.parties)).catch(() => {}), [])
  useEffect(() => { if (canRefer) loadParties() }, [canRefer, loadParties])
  useEffect(() => { setEditing(!r.referred_at); setPartyId(r.party_id ? String(r.party_id) : '') }, [r.referred_at, r.party_id])

  const options = parties
    .filter((p) => p.is_active || String(p.id) === partyId)
    .sort(byNameAr)
    .map((p) => ({ value: String(p.id), label: p.name, meta: PARTY_KINDS[p.kind] }))

  const run = async (fn) => {
    setBusy(true)
    try { await fn() } catch (ex) { await dlg.alert({ title: 'تعذّر التنفيذ', body: ex.message }) } finally { setBusy(false) }
  }
  const refer = () => run(async () => {
    const changing = r.referred_at && String(r.party_id) !== partyId
    if (changing && r.letter_printed_at) {
      const ok = await dlg.confirm({ title: 'تغيير الجهة', confirmLabel: 'تغيير الجهة',
        body: `طُبع كتاب تحويل إلى «${r.party_name}». بعد التغيير يُطبع كتابٌ جديد للجهة الجديدة، والقديم لا يُعتمد.` })
      if (!ok) return
    }
    await api.referRequest(r.id, Number(partyId))
    await onChanged()
  })
  const print = () => run(async () => {
    await api.letterPrinted(r.id)
    printLetter()
    await onChanged()
  })

  return (
    <div className="card ap-refer">
      <h3>التوجيه إلى الجهة</h3>
      {r.referred_at && !editing ? (
        <>
          <div className="ap-refer-to">
            <span className="ap-refer-label">وُجِّه إلى</span>
            <Link className="ap-refer-name plain" to={`/parties/${r.party_id}`}>{r.party_name}</Link>
            <span className="ap-refer-meta">
              {PARTY_KINDS[r.party_kind]}{r.party_phone && <> · <bdi dir="ltr">{r.party_phone}</bdi></>}
            </span>
          </div>
          <p className="ap-refer-line">ثبّته {r.referred_by_name || '—'} في {fmtDateTime(r.referred_at)}</p>
          <p className="ap-refer-line">
            {r.letter_printed_at
              ? <>طُبع كتاب التحويل {timesAr(r.letter_print_count)} — أوّلها في {fmtDateTime(r.letter_printed_at)}{r.letter_printed_by_name && ` (${r.letter_printed_by_name})`}</>
              : <strong>لم يُطبع كتاب التحويل بعد</strong>}
          </p>
          {canRefer && (
            <div className="ap-refer-actions">
              <button type="button" disabled={busy} onClick={print}>
                {r.letter_printed_at ? 'إعادة طباعة كتاب التحويل' : 'طباعة كتاب التحويل'}
              </button>
              {r.vouchers.length === 0 && (
                <button type="button" className="ghost" disabled={busy} onClick={() => setEditing(true)}>تغيير الجهة</button>
              )}
            </div>
          )}
          <ReferralLetter r={r} signer={user?.display_name} />
        </>
      ) : canRefer ? (
        <>
          <p className="ap-refer-hint">
            {r.referred_at ? 'اختر الجهة الجديدة.'
              : r.party_id ? <>صدر القرار. الجهة المقترحة مع الطلب: <strong>{r.party_name}</strong> — ثبّتها أو اختر غيرها.</>
              : 'صدر القرار. اختر الجهة التي سيُحوَّل إليها المستفيد.'}
          </p>
          <div className="ap-refer-pick">
            <Combobox id="refer-party" options={options} value={partyId} onChange={setPartyId}
              placeholder="اختر الجهة…" emptyText="لا جهات بعد — أضف واحدة" />
            <button type="button" className="ghost" onClick={() => setAdding(true)}>＋ جهة جديدة</button>
          </div>
          <div className="ap-refer-actions">
            <button type="button" disabled={busy || !partyId} onClick={refer}>تثبيت التوجيه</button>
            {r.referred_at && <button type="button" className="ghost" disabled={busy} onClick={() => { setEditing(false); setPartyId(String(r.party_id)) }}>إلغاء</button>}
          </div>
          {adding && (
            <PartyDialog onClose={() => setAdding(false)}
              onSaved={async (p) => { setAdding(false); await loadParties(); setPartyId(String(p.id)) }} />
          )}
        </>
      ) : (
        <p className="empty">
          بانتظار موظف الإدخال لتثبيت الجهة{r.party_name && <> — المقترحة: <strong>{r.party_name}</strong></>}
        </p>
      )}
    </div>
  )
}

export default function RequestDetail() {
  const dlg = useDialogs()
  const { id } = useParams()
  const [r, setR] = useState(null)
  const [err, setErr] = useState(null)
  const { role, isChairman } = useRole()

  const load = useCallback(() => api.request(id).then(setR).catch((e) => setErr(e.message)), [id])
  useEffect(() => { load() }, [load])

  if (err) return <p className="error">{err}</p>
  if (!r) return <p className="empty">جارٍ التحميل…</p>

  const totalMembers = r.board.length
  const approvals = r.reviews.filter((x) => x.approved).length
  // نفس شرط الخادم حرفياً: **لا عضو نشط بلا مراجعة**، لا مجرّد عدّ.
  // (r.reviews قد تحوي مراجعات أعضاء أُوقفوا لاحقاً، فيبلغ العدد النِّصاب زوراً
  //  بينما عضو نشط لم يراجع — فتَعِد الواجهة بقرار يرفضه الخادم بـ 409.)
  const pendingMembers = r.board.filter((m) => !r.reviews.some((x) => x.board_member_id === m.id))
  const allReviewed = pendingMembers.length === 0
  const decided = !!r.decision_type

  const referable = REFERABLE_DECISIONS.includes(r.decision_type)
  const notifyWhatsApp = async () => {
    try {
      await api.notify(r.id)
      const head = `السلام عليكم، جمعية الشفاء الخيرية.\n`
      const ref = `طلبكم رقم ${r.request_no} (ملف ${r.file_number})`
      const msg = r.decision_type === 'rejected'
        ? head + `نعتذر، لم تتمّ الموافقة على ${ref}.`
        : r.decision_type === 'postponed'
          ? head + `أُجِّل النظر في ${ref}، وسنتواصل معكم.`
          : head + `تمت الموافقة على ${ref} — ${DECISION_TYPES[r.decision_type]}` +
            (r.decision_value ? ` (${r.decision_type === 'percentage' ? Number(r.decision_value) + '%' : fmtMoney(r.decision_value)})` : '') +
            (r.referred_at
              ? `.\nالرجاء الحضور إلى مقرّ الجمعية لاستلام كتاب التحويل إلى ${r.party_name}.`
              : `.\nالرجاء الحضور إلى مقرّ الجمعية.`)
      window.open(`https://wa.me/${waNumber(r.mobile || r.family_mobile || '')}?text=${encodeURIComponent(msg)}`, '_blank')
      load()
    } catch (e) { await dlg.alert({ title: 'تعذّر التنفيذ', body: e.message }) }
  }

  // المرفقات لم تعد روابط مباشرة: مجلد uploads مغلق، والملف يُجلب بالتوكن ثم يُفتح
  const openAttachment = async (attachmentId) => {
    try { await api.openAttachment(attachmentId) } catch (ex) { await dlg.alert({ title: 'تعذّر التنفيذ', body: ex.message }) }
  }

  const uploadFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    try { await api.uploadAttachment(r.id, file); load() } catch (ex) { await dlg.alert({ title: 'تعذّر التنفيذ', body: ex.message }) }
    e.target.value = ''
  }

  // مؤشر خطوات دورة الحياة
  const flowSteps = [
    { key: 'submitted', label: 'مُقدّم', done: true },
    { key: 'review', label: `مراجعة المجلس ${r.reviews.length}/${totalMembers}`, done: allReviewed, now: !allReviewed && !decided },
    { key: 'decided', label: 'القرار النهائي', done: decided, now: allReviewed && !decided },
    ...(referable || !decided ? [{ key: 'referred', label: r.referred_at ? `وُجِّه إلى ${r.party_name}` : 'التوجيه لجهة', done: !!r.referred_at, now: referable && !r.referred_at }] : []),
    { key: 'notified', label: 'إبلاغ المستفيد', done: !!r.notified_at, now: decided && !r.notified_at && (!referable || !!r.referred_at) },
    { key: 'fulfilled', label: 'استفاد (مطابقة الأمين)', done: !!r.fulfilled_at, now: !!r.notified_at && !r.fulfilled_at },
  ]

  return (
    <>
      <h2>طلب رقم {r.request_no} — ملف {r.file_number}</h2>
      <p className="subtitle" style={{ marginBottom: 10 }}>
        {AID_TYPES[r.aid_type]} · قُدّم في {fmtDate(r.requested_at)} ·{' '}
        <span className="badge blue">{STATUSES[r.status]}</span>
        {r.notified_at && <> · <span className="badge good">أُبلغ المستفيد ✓</span></>}
        {r.fulfilled_at && <> · <span className="badge good">استفاد فعلاً ✓</span></>}
      </p>
      {/* تنبيه: عُدّل أحد أفراد العائلة بعد تقديم الطلب وقبل قراره — للشفافية لا المنع */}
      {r.family_edited_after_submit && (
        <div className="warn-box" style={{ marginBottom: 14 }}>
          ⚠️ عُدّلت بيانات أحد أفراد العائلة <strong>بعد</strong> تقديم هذا الطلب.
          راجع الملف قبل القرار — <Link to={`/families/${r.family_id}`}>سجل تعديلات العائلة</Link>.
        </div>
      )}
      <div className="flow-steps" style={{ marginBottom: 20 }}>
        {flowSteps.map((s, i) => (
          <span key={s.key} style={{ display: 'inline-flex', gap: 6 }}>
            {i > 0 && <span className="arrow">←</span>}
            <span className={`step ${s.done ? 'done' : ''} ${s.now ? 'now' : ''}`}>
              {s.done ? '✓' : ''} {s.label}
            </span>
          </span>
        ))}
      </div>

      <div className="card">
        <h3>تفاصيل الطلب</h3>
        <p style={{ fontSize: 14, lineHeight: 1.8 }}>{r.description}</p>
        {(r.expected_cost || r.service_name) && (
          <p style={{ marginTop: 10, fontSize: 13 }}>
            💰 الكلفة المتوقعة: <strong>{fmtMoney(r.expected_cost)}</strong>
            {r.service_name && (
              <span style={{ color: 'var(--text-secondary)' }}>
                {' '}— {r.service_name}
                {r.quantity > 1 && ` × ${r.quantity} ${SERVICE_UNITS[r.service_unit] === 'شهرياً' ? 'شهر' : 'جلسة/وحدة'}`}
              </span>
            )}
          </p>
        )}
        <p style={{ marginTop: 10, fontSize: 13 }}>
          🏥 الجهة:{' '}
          {r.party_id
            ? <><Link className="plain" to={`/parties/${r.party_id}`}><strong>{r.party_name}</strong></Link>{' '}
                <span style={{ color: 'var(--text-secondary)' }}>({PARTY_KINDS[r.party_kind]}{r.referred_at ? ' — وُجِّه إليها' : ' — مقترحة، تُثبَّت بعد القرار'})</span></>
            : <span style={{ color: 'var(--text-secondary)' }}>لم تُحدَّد بعد — تُحدَّد بعد القرار</span>}
        </p>
        <p style={{ marginTop: 10, fontSize: 13, color: 'var(--text-secondary)' }}>
          المستفيدون:{' '}
          {r.beneficiaries.map((b, i) => (
            <span key={b.id}>
              {i > 0 && '، '}
              <Link className="plain" to={`/persons/${b.id}`}>{b.name}</Link> ({RELATIONS[b.relation]})
            </span>
          ))}
        </p>
        <div style={{ marginTop: 12 }}>
          <strong style={{ fontSize: 13 }}>المرفقات:</strong>{' '}
          {r.attachments.length === 0 && <span className="empty">لا مرفقات</span>}
          {r.attachments.map((a) => (
            <button key={a.id} type="button" className="plain"
                    style={{ marginInlineStart: 10, fontSize: 13, background: 'none', border: 'none',
                             padding: 0, cursor: 'pointer', color: 'var(--primary)' }}
                    onClick={() => openAttachment(a.id)}>
              📎 {a.original_name}
            </button>
          ))}
          {role === 'officer' && (
            <label style={{ display: 'inline-block', marginInlineStart: 14, fontSize: 13, cursor: 'pointer', color: 'var(--primary)' }}>
              + إرفاق صورة/ملف
              <input type="file" style={{ display: 'none' }} onChange={uploadFile} />
            </label>
          )}
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <h3>
            مراجعات مجلس الإدارة — {r.reviews.length}/{totalMembers}{' '}
            <span className="progress5">
              {r.board.map((m) => {
                const rev = r.reviews.find((x) => x.board_member_id === m.id)
                const initial = m.name.replace(/^(د|أ|م)\. /, '').trim()[0]
                return (
                  <span key={m.id} className={rev ? (rev.approved ? 'ok' : 'no') : ''}
                        title={`${m.name} — ${rev ? (rev.approved ? 'موافق' : 'غير موافق') : 'لم يراجع بعد'}`}>
                    {initial}
                  </span>
                )
              })}
            </span>
          </h3>
          {r.reviews.map((rev) => (
            <div className="review" key={rev.id}>
              <div className="who">
                <div className="name">{rev.member_name}</div>
                <div className="title">{rev.member_title}</div>
                <span className={`badge ${rev.approved ? 'good' : 'bad'}`}>{rev.approved ? 'موافق' : 'غير موافق'}</span>
              </div>
              <div className="rec">{rev.recommendation}</div>
              <div className="when">{fmtDate(rev.reviewed_at)}</div>
            </div>
          ))}
          {/* طلب اعتُمد تلقائياً: غياب المراجعات هنا **صحيح** لا نقص — نقول ذلك
              صراحةً وإلا قُرئت الشاشة كأن المجلس أهمل الطلب. */}
          {r.reviews.length === 0 && r.standing_approval && (
            <div className="auto-approved-note">
              اعتُمد تلقائياً بموجب الاعتماد الدائم للعائلة
              {r.standing_approval.source_request_no != null && (
                <> (الطلب رقم {r.standing_approval.source_request_no}
                  {r.standing_approval.source_decided_at && <>، بتاريخ {fmtDate(r.standing_approval.source_decided_at)}</>})
                </>
              )}
              {' — بلا مراجعة مجلس.'}
            </div>
          )}
          {r.reviews.length === 0 && !r.standing_approval && <p className="empty">لم يراجع أحد بعد</p>}
          {/* لماذا لم يُعتمد تلقائياً رغم وجود اعتماد دائم للعائلة */}
          {r.auto_skip_reason && (
            <div className="warn-box" style={{ marginTop: 10 }}>
              لم يُعتمد تلقائياً: {r.auto_skip_reason} — فمشى بمسار مراجعة المجلس.
            </div>
          )}
          {/* سجلّ تعديلات المراجعات — الخادم لا يرسله إلا للرئيس، فلا يظهر لغيره */}
          {r.review_history?.length > 0 && (
            <details style={{ marginTop: 12, fontSize: 13 }}>
              <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>
                سجلّ التعديلات على المراجعات ({r.review_history.length})
              </summary>
              <div style={{ marginTop: 8 }}>
                {r.review_history.map((h) => (
                  <div key={h.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                    <strong>{h.member_name}</strong>
                    {' — كان: '}
                    <span className={`badge ${h.decision ? 'good' : 'bad'}`}>
                      {h.decision ? 'موافق' : 'غير موافق'}
                    </span>
                    {h.recommendation && <div className="rec">{h.recommendation}</div>}
                    <div className="when">عُدِّل في {fmtDate(h.changed_at)}</div>
                  </div>
                ))}
              </div>
            </details>
          )}
          {role === 'board' && !decided && <ReviewForm request={r} onSaved={load} />}
        </div>

        <div>
          <div className="card">
            <h3>القرار النهائي</h3>
            {decided ? (
              <div className={`decision-box ${r.decision_type === 'rejected' ? 'rejected' : ''}`}>
                <strong>{DECISION_TYPES[r.decision_type]}</strong>
                {r.decision_value != null && (
                  <> — {r.decision_type === 'percentage' ? `${Number(r.decision_value)}%` : fmtMoney(r.decision_value)}</>
                )}
                <p style={{ fontSize: 13, marginTop: 6 }}>{r.decision_text}</p>
                <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>
                  جلسة {r.session_no || '—'} · {fmtDate(r.decided_at)}
                </p>
                <button className="whatsapp" style={{ marginTop: 12 }} onClick={notifyWhatsApp}>
                  {r.notified_at ? 'إعادة إرسال إشعار واتساب' : '📱 إبلاغ المستفيد عبر واتساب'}
                </button>
                {referable && !r.referred_at && (
                  <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>ثبّت الجهة أوّلاً كي يذكرها الإشعار.</p>
                )}
                {r.notified_at && <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>أُبلغ في {fmtDateTime(r.notified_at)}</p>}
              </div>
            ) : allReviewed ? (
              isChairman
                ? <><p className="empty">اكتملت مراجعات الأعضاء — بانتظار قرارك</p><DecisionForm request={r} onSaved={load} /></>
                : <p className="empty">اكتملت المراجعات ({approvals} موافقة) — القرار النهائي بيد المدير المسؤول</p>
            ) : (
              <p className="empty">
                لا يُتخذ القرار قبل مراجعة كل الأعضاء النشطين — بقي {pendingMembers.length} من {totalMembers}
                {pendingMembers.length > 0 && `: ${pendingMembers.map((m) => m.name).join('، ')}`}
              </p>
            )}
          </div>

          {/* الأرشيف المقفل بلا توجيه لا بطاقة له؛ المقفل بعد توجيهٍ يبقى يعرض جهته وكتابه */}
          {referable && (r.status !== 'closed' || r.referred_at) && <ReferralCard r={r} onChanged={load} />}

          <div className="card">
            <h3>سندات الصرف على هذا الطلب</h3>
            <table>
              <thead><tr><th>رقم السند</th><th>المبلغ</th><th>التاريخ</th><th>الطريقة</th><th>المصدر</th></tr></thead>
              <tbody>
                {r.vouchers.map((v) => (
                  <tr key={v.id}>
                    <td className="num" dir="ltr">{v.voucher_no}</td>
                    <td className="num">{fmtMoney(v.amount)}</td>
                    <td>{fmtDate(v.disbursed_at)}</td>
                    <td>{PAYMENT_METHODS[v.payment_method]}</td>
                    <td>{v.source === 'ameen_import' ? <span className="badge blue">كشف الأمين</span> : 'يدوي'}</td>
                  </tr>
                ))}
                {r.vouchers.length === 0 && <tr><td colSpan={5} className="empty">لا صرف بعد — بانتظار مطابقة كشف الأمين</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>القصة الكاملة للعائلة — {r.head_name} <Link className="plain" style={{ fontSize: 13 }} to={`/families/${r.family_id}`}>فتح الملف</Link></h3>
        <p className="subtitle" style={{ marginBottom: 12 }}>
          إجمالي ما صُرف لهذه العائلة عبر كل الطلبات: <strong>{fmtMoney(r.family_disbursed_total)}</strong>
        </p>
        <div className="grid2">
          <table>
            <thead><tr><th>الفرد</th><th>القرابة</th><th>التولّد</th><th>المهنة</th></tr></thead>
            <tbody>
              {r.family_members.map((m) => (
                <tr key={m.id}>
                  <td><Link className="plain" to={`/persons/${m.id}`}>{m.name}</Link></td>
                  <td>{RELATIONS[m.relation]}</td>
                  <td className="num">{m.birth_year || '—'}</td><td>{m.occupation || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table>
            <thead><tr><th>طلب</th><th>النوع</th><th>الحالة</th><th>المصروف</th></tr></thead>
            <tbody>
              {r.family_requests.map((q) => (
                <tr key={q.id} style={q.id === r.id ? { background: 'rgba(42,120,214,.06)' } : undefined}>
                  <td className="num">
                    {q.id === r.id ? <strong>#{q.request_no} (هذا الطلب)</strong> : <Link className="plain" to={`/requests/${q.id}`}>#{q.request_no}</Link>}
                  </td>
                  <td>{AID_TYPES[q.aid_type]}</td>
                  <td><span className="badge">{STATUSES[q.status]}</span></td>
                  <td className="num">{fmtMoney(q.disbursed_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
