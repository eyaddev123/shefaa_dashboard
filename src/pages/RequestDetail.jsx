import { useCallback, useEffect, useState } from 'react'
import { useDialogs } from '../dialogs.jsx'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, PARTY_KINDS, PAYMENT_METHODS, REFERABLE_DECISIONS, STATUSES, committedFromDecision, costSplit, fmtDate, fmtDateTime, fmtMoney } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { canReferRequest } from '../permissions.js'
import Combobox, { byNameAr } from '../components/Combobox.jsx'
import PartyDialog from '../components/PartyDialog.jsx'
import ReferralLetter, { printLetter } from '../components/ReferralLetter.jsx'
import { AssetsPane, CaseFlags, CaseGlance, CaseTabs, HistoryPane, PeoplePane, RequestPane, SnapshotBar, StudyPane, asOfYmd, VoteChips, VotesPane } from '../components/request/CaseFile.jsx'
import { aidDecisionMessage } from '../aid-messages.js'
import DiscountInput from '../components/DiscountInput.jsx'
import PhoneCapture from '../components/PhoneCapture.jsx'
import CostSplit, { SplitBar, SplitLines, splitLines } from '../components/CostSplit.jsx'

// 09XXXXXXXX → 9639XXXXXXXX لرابط واتساب
const waNumber = (mobile) => {
  const digits = (mobile || '').replace(/\D/g, '')
  if (digits.startsWith('09')) return '963' + digits.slice(1)
  if (digits.startsWith('963')) return digits
  return digits
}

// ═══ رأي العضو — بعمود القرار، بزرّين بدل قائمة ═══
function ReviewForm({ request, onSaved, nextLabel }) {
  const { member } = useRole()
  const mine = member ? request.reviews.find((r) => r.board_member_id === member.id) : null
  const [approved, setApproved] = useState(mine ? mine.approved : null)
  const [recommendation, setRecommendation] = useState(mine?.recommendation || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  if (!member) return null

  const submit = async (e) => {
    e.preventDefault()
    if (approved == null) { setErr('اختار موافق أو مو موافق'); return }
    setErr(null); setBusy(true)
    try {
      await api.addReview(request.id, { board_member_id: member.id, approved, recommendation })
      onSaved()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <form id="review-form" className="rx-form" onSubmit={submit}>
      <span className="ff-lbl">رأيك ({member.name})</span>
      <div className="rx-yesno" role="radiogroup" aria-label="رأيك">
        <label className={approved === true ? 'on yes' : ''}>
          <input type="radio" name="approved" checked={approved === true} onChange={() => setApproved(true)} />✓ موافق</label>
        <label className={approved === false ? 'on no' : ''}>
          <input type="radio" name="approved" checked={approved === false} onChange={() => setApproved(false)} />✗ مو موافق</label>
      </div>
      <div className="field">
        <label htmlFor="rev-rec">ملاحظة <span className="muted">(اختياري)</span></label>
        <textarea id="rev-rec" rows={2} value={recommendation} onChange={(e) => setRecommendation(e.target.value)}
                  placeholder="إذا بدك تشرح رأيك — مثلاً: أقترح 50%" />
      </div>
      <button type="submit" disabled={busy}>
        {mine ? 'تحديث رأيي' : 'حفظ رأيي'}{nextLabel ? ` ← ${nextLabel}` : ''}
      </button>
      {err && <p className="error">{err}</p>}
    </form>
  )
}

// أسماء قصيرة لأزرار نوع القرار (العمود ضيّق)
const DECISION_SHORT = { full_approval: 'موافقة كاملة', percentage: 'بنسبة %', fixed_amount: 'مبلغ مقطوع' }

function DecisionForm({ request, onSaved, nextLabel }) {
  const [form, setForm] = useState({ decision_type: 'percentage', decision_value: '', decision_text: '', session_no: '' })
  // حسم الطبيب: يبدأ بما كتبته الموظفة، والمجلس يضيفه أو يعدّله أو يشيله
  const [discount, setDiscount] = useState(request.provider_discount != null ? String(Number(request.provider_discount)) : '')
  // أساس النسبة مع الحسم: full = من الكاملة والحسم من ضمنها (الافتراضي)، net = من المبلغ بعد الحسم
  const [basis, setBasis] = useState('full')
  // الاعتماد الدائم: خيار يُضاف للقرار نفسه لا شاشة منفصلة — القرار ومنحُه فعل واحد
  const [standing, setStanding] = useState({ on: false, cap: '', review_date: '' })
  const [treasury, setTreasury] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const { member } = useRole()

  useEffect(() => { api.treasury().then(setTreasury).catch(() => {}) }, [])

  const type = form.decision_type
  const cost = Number(request.expected_cost) || 0
  const disc = Number(discount) || 0
  const discBad = disc > 0 && (!cost || disc > cost)
  const pays = ['full_approval', 'percentage', 'fixed_amount'].includes(type)
  const needsValue = type === 'percentage' || type === 'fixed_amount'
  const value = Number(form.decision_value) || 0
  // الأساس يهمّ فقط مع نسبة وحسم؛ غير هيك الحساب نفسه
  const showBasis = type === 'percentage' && disc > 0 && cost > 0 && !discBad
  const effBasis = showBasis ? basis : 'full'

  const committed = committedFromDecision(type, form.decision_value, cost, discBad ? 0 : disc, effBasis)
  const exceeds = treasury && committed > treasury.available
  const share = (cost * value) / 100
  // الحسم لحاله أكبر من حصّة النسبة (بالأساس أ) ⇒ الجمعية ما بتدفع شي
  const discSwallows = type === 'percentage' && effBasis === 'full' && disc > 0 && cost > 0 && value > 0 && disc >= share
  // الاعتماد الدائم متاح فقط مع الموافقة الكاملة أو النسبة — نفس شرط الخادم حرفياً.
  const standingAllowed = ['full_approval', 'percentage'].includes(type)
  const sp = pays && !discBad && (!needsValue || value > 0)
    ? costSplit(type, form.decision_value, cost, disc, effBasis) : null

  const submit = async (e) => {
    e.preventDefault()
    setErr(null); setBusy(true)
    try {
      await api.addDecision(request.id, {
        ...form,
        decision_value: needsValue && form.decision_value ? Number(form.decision_value) : null,
        board_member_id: member.id,
        provider_discount: disc > 0 ? disc : null,
        percentage_basis: effBasis,
        ...(standingAllowed && standing.on ? {
          grant_standing_approval: true,
          standing_per_request_cap: Number(standing.cap),
          standing_review_date: standing.review_date || null,
        } : {}),
      })
      onSaved()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const pctTxt = `${value || '؟'}%`

  return (
    <form id="decision-form" className="rx-form" onSubmit={submit}>
      <div className="rx-seg" role="radiogroup" aria-label="نوع القرار">
        {Object.entries(DECISION_TYPES).map(([k, v]) => (
          <label key={k} className={type === k ? 'on' : ''}>
            <input type="radio" name="decision_type" value={k} checked={type === k}
                   onChange={() => setForm((f) => ({ ...f, decision_type: k }))} />
            {DECISION_SHORT[k] || v}
          </label>
        ))}
      </div>

      <div className="rx-row">
        {needsValue && (
          <div className="field">
            <label htmlFor="dec-value">{type === 'percentage' ? 'النسبة %' : 'المبلغ (ل.س)'}</label>
            <input id="dec-value" type="number" min="0" max={type === 'percentage' ? 100 : undefined} step="any"
                   required value={form.decision_value} onChange={set('decision_value')} />
          </div>
        )}
        <div className="field">
          <label htmlFor="dec-session">رقم الجلسة</label>
          <input id="dec-session" value={form.session_no} onChange={set('session_no')} />
        </div>
      </div>

      {pays && (
        <div className="dec-disc">
          <DiscountInput id="dec-disc" cost={cost} value={discount} onChange={setDiscount} compact
            hint={cost ? 'إذا الطبيب حسم شي للجمعية وما كان مكتوب، ضيفه هون.' : null} />
          {request.provider_discount != null && disc !== Number(request.provider_discount) && (
            <div className="disc-msg muted">الموظفة كانت كاتبة {fmtMoney(request.provider_discount)} — تعديلك بينسجّل باسمك.</div>
          )}
        </div>
      )}

      {showBasis && value > 0 && (
        <div className="rx-basis" role="radiogroup" aria-label="النسبة من شو؟">
          <span className="ff-lbl">النسبة من شو؟</span>
          <label className={basis === 'full' ? 'on' : ''}>
            <input type="radio" name="basis" checked={basis === 'full'} onChange={() => setBasis('full')} />
            {pctTxt} من الكلفة الكاملة والحسم من ضمنها
          </label>
          <label className={basis === 'net' ? 'on' : ''}>
            <input type="radio" name="basis" checked={basis === 'net'} onChange={() => setBasis('net')} />
            {pctTxt} من المبلغ بعد الحسم
          </label>
        </div>
      )}

      {sp && (
        <div className="rx-split">
          <SplitBar sp={sp} />
          <SplitLines rows={splitLines(type, form.decision_value, sp, effBasis)} />
          {treasury && <span className="cs-note">المتاح بالخزينة {fmtMoney(treasury.available)}</span>}
        </div>
      )}
      {pays && !cost && <div className="disc-msg muted">الطلب بلا كلفة — ما فينا نحسب حصّة الجمعية والمريض.</div>}
      {discSwallows && (
        <div className="warn-box">
          ⚠️ حسم الطبيب لحاله ({fmtMoney(disc)}) أكبر من {pctTxt} من الكلفة ({fmtMoney(share)}) ⇐ الجمعية ما بتدفع شي،
          والمريض بيدفع {fmtMoney(cost - disc)}. إذا بدكم الجمعية تساعد، اختاروا «من المبلغ بعد الحسم» أو نسبة أعلى.
        </div>
      )}
      {exceeds && (
        <div className="warn-box">
          ⚠️ التزام هالقرار ({fmtMoney(committed)}) أكبر من المتاح بالخزينة ({fmtMoney(treasury.available)})
          بـ {fmtMoney(committed - treasury.available)}.
        </div>
      )}

      {standingAllowed && (
        <div className="standing-grant">
          <label className="standing-toggle">
            <input type="checkbox" checked={standing.on}
                   onChange={(e) => setStanding((v) => ({ ...v, on: e.target.checked }))} />
            <span>اعتماد العائلة كحالة دائمة</span>
          </label>
          <p className="hint">
            طلبات هالعيلة بعد اليوم بتنعتمد تلقائياً بنفس القرار بلا مجلس — ضمن السقف، وبلا عمليات، وبلا مشاكل بيانات حاجبة.
            {type === 'percentage' && ' والحسم بالطلبات الجاية بينحسب من ضمن النسبة.'}
          </p>
          {standing.on && (
            <div className="rx-row">
              <div className="field">
                <label>السقف لكل طلب</label>
                <input type="number" min="1" required value={standing.cap}
                       onChange={(e) => setStanding((v) => ({ ...v, cap: e.target.value }))} />
              </div>
              <div className="field">
                <label>إعادة النظر</label>
                <input type="date" value={standing.review_date}
                       onChange={(e) => setStanding((v) => ({ ...v, review_date: e.target.value }))} />
              </div>
            </div>
          )}
        </div>
      )}

      <div className="field">
        <label htmlFor="dec-text">ملاحظة على القرار <span className="muted">(اختياري)</span></label>
        <textarea id="dec-text" rows={2} value={form.decision_text} onChange={set('decision_text')}
                  placeholder="القرار نفسه محسوب فوق — هون بس إذا في شي بدكن تضيفوه" />
      </div>
      <button type="submit" disabled={busy || (pays && discBad)}>
        اعتماد القرار{nextLabel ? ` ← ${nextLabel}` : ''}
      </button>
      {err && <p className="error">{err}</p>}
    </form>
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
  const navigate = useNavigate()
  const { id } = useParams()
  const [r, setR] = useState(null)
  const [err, setErr] = useState(null)
  const [tab, setTab] = useState('req')
  const [capturing, setCapturing] = useState(false)   // نافذة QR «صوّري بالموبايل»
  const { role, isChairman, member } = useRole()

  const load = useCallback(() => api.request(id).then(setR).catch((e) => setErr(e.message)), [id])
  // طلب جديد (التالي/السابق) ⇒ من أوّل تبويب
  useEffect(() => { setErr(null); setTab('req'); load() }, [load])

  // ملف العيلة + أحدث دراسة كاملة (السكن والمدخّنين ومساعدة الساكنين لحالهم)
  // الطلب المقرَّر بلقطة: وضع العيلة يوم القرار، مش اليوم (case-details)
  const [fam, setFam] = useState(null)
  const [study, setStudy] = useState(null)
  const [famReady, setFamReady] = useState(false)
  const loadNow = useCallback(async (familyId) => {
    const h = await api.family(familyId)
    const sid = h.studies?.[0]?.id
    const st = sid ? await api.socialStudy(sid).catch(() => null) : null
    return { fam: h, study: st }
  }, [])
  const snapKey = r?.decision_snapshot?.taken_at || ''
  useEffect(() => {
    if (!r?.family_id) return undefined
    let live = true
    setFamReady(false)
    const snap = r.decision_snapshot
    if (snap?.family) {
      setFam({ ...snap.family, id: r.family_id }); setStudy(snap.study || null); setFamReady(true)
      return () => { live = false }
    }
    loadNow(r.family_id).then(({ fam: h, study: st }) => { if (live) { setFam(h); setStudy(st); setFamReady(true) } })
      .catch(() => { if (live) { setFam(null); setStudy(null); setFamReady(true) } })
    return () => { live = false }
  }, [r?.family_id, snapKey])

  // طابور عضو المجلس: «3 من 7» والسابق/التالي
  const [queue, setQueue] = useState(null)
  const loadQueue = useCallback(() => (role === 'board'
    ? api.boardQueue().then(setQueue).catch(() => setQueue(null)) : Promise.resolve()), [role])
  useEffect(() => { loadQueue() }, [loadQueue, id])

  if (err) return <p className="error">{err}</p>
  if (!r || String(r.id) !== String(id)) return <p className="empty">جارٍ التحميل…</p>

  const totalMembers = r.board.length
  const approvals = r.reviews.filter((x) => x.approved).length
  // نفس شرط الخادم حرفياً: **لا عضو نشط بلا مراجعة**، لا مجرّد عدّ.
  const pendingMembers = r.board.filter((m) => !r.reviews.some((x) => x.board_member_id === m.id))
  const allReviewed = pendingMembers.length === 0
  const decided = !!r.decision_type
  // طلب مُغلق بلا قرار (أرشيف الاستيراد: كل طلبات الإنتاج closed) — لا تصويت ولا خطوة «الآن»؛
  // الخادم يرفض الرأي عليه أصلاً (REVIEW_LOCKED)
  const archived = !decided && !['submitted', 'under_review'].includes(r.status)
  const cancelled = r.status === 'cancelled'
  // تصحيح الطلب (تعديل/إلغاء/مسح مرفق): للموظفة، ما دام ما صوّت أحد — الخادم يقرّر (edit_lock)
  const canFix = role === 'officer' && !r.edit_lock
  const referable = REFERABLE_DECISIONS.includes(r.decision_type)

  const ids = queue?.ids || []
  const pos = ids.indexOf(String(r.id))
  const needsMyReview = (queue?.needs_review || []).includes(String(r.id))
  // بعد ما يخلص من هالطلب: اللي بعده، وإلا أوّل واحد باقي غيره
  const afterThis = pos >= 0 ? (ids[pos + 1] || ids.find((x) => x !== String(r.id))) : null
  const goNext = async () => {
    if (afterThis) navigate(`/requests/${afterThis}`)
    else { await load(); await loadQueue() }
  }
  const reloadAll = async () => { await load(); await loadQueue() }

  const notifyWhatsApp = async () => {
    try {
      await api.notify(r.id)
      const msg = aidDecisionMessage(r)
      window.open(`https://wa.me/${waNumber(r.mobile || r.family_mobile || '')}?text=${encodeURIComponent(msg)}`, '_blank')
      load()
    } catch (e) { await dlg.alert({ title: 'تعذّر التنفيذ', body: e.message }) }
  }
  // المرفقات تُعرض بالعارض داخل الصفحة (AttachmentViewer) — هنا الرفع وحده
  const uploadFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    try { await api.uploadAttachment(r.id, file); load() } catch (ex) { await dlg.alert({ title: 'تعذّر التنفيذ', body: ex.message }) }
    e.target.value = ''
  }

  const cancelRequest = async () => {
    const reason = await dlg.prompt({
      title: `إلغاء الطلب ${r.request_no}؟`,
      body: 'الطلب ما بينحذف: بيصير «ملغى» وبيطلع من دور المجلس ومن الحسابات، وبيضل بسجلّ العيلة. اكتبي السبب:',
      placeholder: 'مثلاً: انقدّم مرتين بالغلط / صاحب الطلب سحبه',
      required: true, danger: true, confirmLabel: 'إلغاء الطلب', cancelLabel: 'رجوع',
    })
    if (!reason) return
    try { await api.cancelRequest(r.id, reason); load() } catch (e) { await dlg.alert({ title: 'ما انلغى', body: e.message }) }
  }
  // مسح مرفق غلط: من العارض، بعد ما تشوف الورقة. يرجّع true إذا انمسح
  const deleteAttachment = async (a) => {
    const reason = await dlg.prompt({
      title: `مسح «${a.original_name}»؟`,
      body: 'الورقة بتختفي من الطلب وبينكتب بالسجلّ مين مسحها وليش. اكتبي السبب:',
      placeholder: 'مثلاً: صورة مغبّشة / ورقة عيلة تانية',
      required: true, danger: true, confirmLabel: 'مسح', cancelLabel: 'رجوع',
    })
    if (!reason) return false
    try { await api.deleteAttachment(a.id, reason); load(); return true }
    catch (e) { await dlg.alert({ title: 'ما انمسحت', body: e.message }); return false }
  }

  // مؤشر خطوات دورة الحياة
  const flowSteps = [
    { key: 'submitted', label: 'مُقدّم', done: true },
    { key: 'review', label: `مراجعة المجلس ${r.reviews.length}/${totalMembers}`, done: allReviewed, now: !allReviewed && !decided && !archived },
    { key: 'decided', label: 'القرار النهائي', done: decided, now: allReviewed && !decided && !archived },
    ...(referable || !decided ? [{ key: 'referred', label: r.referred_at ? `وُجِّه إلى ${r.party_name}` : 'التوجيه لجهة', done: !!r.referred_at, now: referable && !r.referred_at && !archived }] : []),
    { key: 'notified', label: 'إبلاغ المستفيد', done: !!r.notified_at, now: decided && !r.notified_at && (!referable || !!r.referred_at) },
    { key: 'fulfilled', label: 'استفاد (مطابقة الأمين)', done: !!r.fulfilled_at, now: !!r.notified_at && !r.fulfilled_at && !archived },
  ]

  const ready = famReady
  const pane = {
    req: <RequestPane r={r} fam={fam} canUpload={role === 'officer' && !cancelled} onUpload={uploadFile}
      onPhoneCapture={() => setCapturing(true)} onDeleteAttachment={canFix ? deleteAttachment : null}
      lockNote={role === 'officer' && !archived ? r.edit_lock : null} />,
    people: <PeoplePane r={r} fam={ready ? fam : null} study={study} />,
    study: <StudyPane fam={ready ? fam : null} study={study} asOf={asOfYmd(r)} />,
    assets: <AssetsPane fam={ready ? fam : null} study={study} />,
    hist: <HistoryPane r={r} fam={fam} />,
    votes: <VotesPane r={r} />,
  }[tab]

  const isBoard = role === 'board' && !!member
  const nextLabel = afterThis ? 'الطلب التالي' : null
  const vouchersBox = (
    <div className="rx-dec">
      <h3>سندات الصرف</h3>
      <table className="rx-table">
        <thead><tr><th>السند</th><th>المبلغ</th><th>التاريخ</th></tr></thead>
        <tbody>
          {r.vouchers.map((v) => (
            <tr key={v.id}>
              <td className="num" dir="ltr">{v.voucher_no}</td>
              <td className="num">{fmtMoney(v.amount)}<div className="rx-sub2">{PAYMENT_METHODS[v.payment_method]}{v.source === 'ameen_import' ? ' · كشف الأمين' : ''}</div></td>
              <td>{fmtDate(v.disbursed_at)}</td>
            </tr>
          ))}
          {r.vouchers.length === 0 && <tr><td colSpan={3} className="empty">لا صرف بعد — بانتظار مطابقة كشف الأمين</td></tr>}
        </tbody>
      </table>
    </div>
  )
  const side = cancelled ? (
    <div className="rx-dec er-cancelled">
      <h3>طلب ملغى</h3>
      <p className="er-why">{r.cancel_reason}</p>
      <p className="rx-hint">ألغته {r.cancelled_by_name || 'الموظفة'} · {fmtDateTime(r.cancelled_at)} — ما في تصويت ولا قرار عليه، وما بينحسب بالأرقام.</p>
    </div>
  ) : archived ? (
    <>
      <div className="rx-dec">
        <h3>طلب من الأرشيف</h3>
        <p className="rx-hint">مُغلق بالأرشيف بلا قرار مسجّل بالنظام — ما في تصويت ولا قرار عليه.</p>
        {r.reviews.length > 0 && <VoteChips r={r} />}
      </div>
      {r.vouchers.length > 0 && vouchersBox}
    </>
  ) : decided ? (
    <>
      <div className="rx-dec">
        <h3>القرار</h3>
        <div className={`decision-box ${r.decision_type === 'rejected' ? 'rejected' : ''}`}>
          <strong>{DECISION_TYPES[r.decision_type]}</strong>
          {r.decision_value != null && (
            <> — {r.decision_type === 'percentage' ? `${Number(r.decision_value)}%` : fmtMoney(r.decision_value)}</>
          )}
          <CostSplit r={r} />
          {r.decision_text && <p style={{ fontSize: 13, marginTop: 6 }}>{r.decision_text}</p>}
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
      </div>
      {/* الأرشيف المقفل بلا توجيه لا بطاقة له؛ المقفل بعد توجيهٍ يبقى يعرض جهته وكتابه */}
      {referable && (r.status !== 'closed' || r.referred_at) && <ReferralCard r={r} onChanged={load} />}
      {vouchersBox}
    </>
  ) : (
    <div className="rx-dec">
      <h3>{isBoard && isChairman && allReviewed ? 'القرار' : isBoard ? 'رأيك' : 'بانتظار المجلس'}
        <small>{approvals} موافقة من {totalMembers}</small></h3>
      <VoteChips r={r} />
      {isBoard && isChairman && allReviewed && <DecisionForm request={r} onSaved={goNext} nextLabel={nextLabel} />}
      {isBoard && !(isChairman && allReviewed) && (
        <>
          <ReviewForm key={r.id} request={r} onSaved={isChairman ? reloadAll : goNext} nextLabel={isChairman ? null : nextLabel} />
          {isChairman && <p className="rx-hint">القرار بيطلعلك هون لمّا يراجع كل الأعضاء — بقي {pendingMembers.length}: {pendingMembers.map((m) => m.name).join('، ')}</p>}
        </>
      )}
      {!isBoard && (
        <p className="rx-hint">
          {allReviewed ? 'راجع كل الأعضاء — القرار بيد المدير المسؤول.'
            : `لا قرار قبل ما يراجع كل الأعضاء — بقي ${pendingMembers.length} من ${totalMembers}: ${pendingMembers.map((m) => m.name).join('، ')}`}
        </p>
      )}
    </div>
  )

  return (
    <div className="rx-page">
      <div className="rx-top">
        <div>
          {pos >= 0 && (
            <div className="rx-crumb">{needsMyReview ? 'طلبات بانتظار رأيك' : 'طلبات بانتظار قرارك'} · <b>{pos + 1} من {ids.length}</b></div>
          )}
          {pos < 0 && ids.length > 0 && (
            <div className="rx-crumb"><Link className="plain" to={`/requests/${ids[0]}`}>عندك {ids.length} {ids.length === 1 ? 'طلب' : 'طلبات'} بانتظارك ←</Link></div>
          )}
          <h2>{AID_TYPES[r.aid_type]} — {r.beneficiaries.map((b) => b.name).join('، ')}</h2>
          <div className="rx-sub">
            طلب {r.request_no} · ملف <Link className="plain" to={`/families/${r.family_id}`}>{r.file_number}</Link>
            {!r.beneficiaries.some((b) => b.relation === 'head') && <> · رب الأسرة {r.head_name}</>}
            {' '}· قُدّم {fmtDate(r.requested_at)} · <span className="badge blue">{STATUSES[r.status]}</span>
            {r.notified_at && <> <span className="badge good">أُبلغ ✓</span></>}
            {r.fulfilled_at && <> <span className="badge good">استفاد ✓</span></>}
          </div>
        </div>
        {canFix && (
          <div className="rx-nav er-actions">
            <button type="button" className="ghost" onClick={() => navigate(`/requests/${r.id}/edit`)}>✏️ تعديل الطلب</button>
            <button type="button" className="ghost er-cancel" onClick={cancelRequest}>إلغاء الطلب</button>
          </div>
        )}
        {pos >= 0 && (
          <div className="rx-nav">
            <button type="button" className="ghost" disabled={pos === 0} onClick={() => navigate(`/requests/${ids[pos - 1]}`)}>→ السابق</button>
            <button type="button" className="ghost" disabled={pos >= ids.length - 1} onClick={() => navigate(`/requests/${ids[pos + 1]}`)}>التالي ←</button>
          </div>
        )}
      </div>

      <div className="flow-steps rx-steps">
        {flowSteps.map((s, i) => (
          <span key={s.key} style={{ display: 'inline-flex', gap: 6 }}>
            {i > 0 && <span className="arrow">←</span>}
            <span className={`step ${s.done ? 'done' : ''} ${s.now ? 'now' : ''}`}>{s.done ? '✓' : ''} {s.label}</span>
          </span>
        ))}
      </div>

      <SnapshotBar r={r} onLoadNow={() => loadNow(r.family_id)} />
      {ready ? <CaseGlance r={r} fam={fam} study={study} /> : <div className="rx-glance-ph" />}
      {ready && <CaseFlags r={r} fam={fam} study={study} />}

      <div className="rx-grid">
        <div className="rx-col">
          <CaseTabs tab={tab} setTab={setTab} r={r} fam={fam} study={study} />
          <div className="rx-pane" role="tabpanel" aria-labelledby={`rx-tab-${tab}`}>{pane}</div>
        </div>
        <aside className="rx-side">{side}</aside>
      </div>
      {capturing && <PhoneCapture requestId={r.id} onChange={() => load()} onClose={() => { setCapturing(false); load() }} />}
    </div>
  )
}
