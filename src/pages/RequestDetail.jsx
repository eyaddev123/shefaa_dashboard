import { useCallback, useEffect, useRef, useState } from 'react'
import { useDialogs } from '../dialogs.jsx'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, AID_TYPES, DECISION_TYPES, PARTY_KINDS, PAYMENT_METHODS, REFERABLE_DECISIONS, ARCHIVE_TONES, isArchiveResult, statusLabel, committedFromDecision, costSplit, fmtDate, fmtDateTime, fmtMoney, todayLocal } from '../api.js'
import { fmtYmd } from '../family-file.js'
import { useRole } from '../RoleContext.jsx'
import { canReferRequest } from '../permissions.js'
import Combobox, { byNameAr } from '../components/Combobox.jsx'
import PartyDialog from '../components/PartyDialog.jsx'
import { PriceCompare, PriceLink, usePriceOffers } from '../components/prices/offers.jsx'
import ArchiveResult, { ArchiveDecisions, ArchiveSet } from '../components/request/ArchiveResult.jsx'
import ReferralLetter, { printLetter } from '../components/ReferralLetter.jsx'
import { AssetsPane, CaseFlags, CaseGlance, CaseTabs, caseSections, HistoryPane, PeoplePane, FilesPane, SnapshotBar, StudyPane, asOfYmd } from '../components/request/CaseFile.jsx'
import { aidDecisionMessage } from '../aid-messages.js'
import DiscountInput, { digitsOnly } from '../components/DiscountInput.jsx'
import MoneyHint from '../components/MoneyHint.jsx'
import PhoneCapture from '../components/PhoneCapture.jsx'
import CostSplit, { SplitBar, SplitLines, splitLines } from '../components/CostSplit.jsx'
import { Modal } from '../components/inventory/shared.jsx'
import SessionBar, { agendaName, committedOf, decisionLong, nextUndecided, sessionAgenda, toneOf } from '../components/board/SessionBar.jsx'
import { atScrollEnd, onPageScroll } from '../scroll.js'

// 09XXXXXXXX → 9639XXXXXXXX لرابط واتساب
const waNumber = (mobile) => {
  const digits = (mobile || '').replace(/\D/g, '')
  if (digits.startsWith('09')) return '963' + digits.slice(1)
  if (digits.startsWith('963')) return digits
  return digits
}

// ═══ الجلسة اللي عم ينأخذ فيها القرار — فوق نموذج القرار ═══
function SessionLine({ s }) {
  return (
    <div className="bs-line">
      <b>الجلسة رقم {s.session_no}</b> · {fmtDate(s.held_on)}
      <div className="bs-line-who">الحاضرون ({s.attendees.length}): {s.attendees.map((a) => a.member_name).join('، ')}</div>
    </div>
  )
}

// أسماء قصيرة لأزرار نوع القرار (العمود ضيّق)
const DECISION_SHORT = { full_approval: 'موافقة كاملة', percentage: 'بنسبة %', fixed_amount: 'مبلغ مقطوع', discount_only: 'حسم الجمعية فقط' }
// «إعفاء» شيل من شباك القرار (2026-12-05، طلب المستخدم): ما انستعمل أبداً، ولا معنى محدّد له، ولا يُصرف عليه
// فكان يعلق للأبد بـ«بانتظار التنفيذ». يبقى بـ DECISION_TYPES ليُعرض أيّ قرارٍ قديم أو مستورد به.
const DECISION_CHOICES = Object.entries(DECISION_TYPES).filter(([k]) => k !== 'exemption')

// مدّة الاعتماد الدائم بالشهور (المستخدم 12-13: «ما بدي يكون تاريخ، حط لي شهور») — بتنحفظ review_date:
// آخر يوم صالح، وبعده طلبات العيلة بترجع للمجلس لحالها (evaluateStandingApproval)
export function addMonths(ymd, n) {
  const [y, m, d] = ymd.split('-').map(Number)
  const t = y * 12 + (m - 1) + n, yy = Math.floor(t / 12), mm = (t % 12) + 1
  const dd = Math.min(d, new Date(Date.UTC(yy, mm, 0)).getUTCDate())   // 31/1 + شهر ⇒ آخر شباط
  return `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}
const monthsUntil = (ymd, from) => { for (let n = 1; n <= 99; n++) if (addMonths(from, n) >= ymd) return n; return 99 }
const monthWord = (n) => (n === 1 ? 'شهر واحد' : n === 2 ? 'شهرين' : n <= 10 ? `${n} شهور` : `${n} شهر`)

function DecisionForm({ request, onSaved, editing, onCancel }) {
  // تعديل قرار بنفس الجلسة: يبدأ بالقرار المحفوظ
  const [form, setForm] = useState(() => (editing ? {
    decision_type: request.decision_type,
    decision_value: request.decision_value != null ? String(Number(request.decision_value)) : '',
    decision_text: request.decision_text || '',
  } : { decision_type: 'percentage', decision_value: '', decision_text: '' }))
  // حسم الطبيب: يبدأ بما كتبته الموظفة، والمجلس يضيفه أو يعدّله أو يشيله
  const [discount, setDiscount] = useState(request.provider_discount != null ? String(Number(request.provider_discount)) : '')
  // الاعتماد الدائم: خيار يُضاف للقرار نفسه لا شاشة منفصلة — القرار ومنحُه فعل واحد
  const g = editing ? request.granted_standing : null
  const [standing, setStanding] = useState(g ? { on: true, cap: String(Number(g.per_request_cap)), months: g.review_date ? monthsUntil(g.review_date, todayLocal()) : 1 }
    : { on: false, cap: '', months: 1 })
  const [treasury, setTreasury] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  useEffect(() => { api.treasury().then(setTreasury).catch(() => {}) }, [])

  const type = form.decision_type
  // الكلفة بتطلع متل ما كتبتها الموظفة والمجلس بيعدّلها (12-13: «المريض جايب مشفى غالي ونحنا عنا أرخص»)
  const curCost = Number(request.expected_cost) || 0
  const noCost = !curCost
  const [costIn, setCostIn] = useState(curCost ? String(curCost) : '')
  const cost = Number(costIn) || 0
  // كلفة الموظفة: 0 = كانت فاضية وكتبها المجلس (راجع cost_before_board)
  const officerCost = request.cost_before_board != null ? Number(request.cost_before_board) : curCost
  // الجهة: بتبدأ باللي اقترحته الموظفة، والمجلس بيحدّد غيرها أو بيضيف جهة جديدة
  const [partyId, setPartyId] = useState(request.party_id ? String(request.party_id) : '')
  const [parties, setParties] = useState([])
  const [addingParty, setAddingParty] = useState(false)
  const loadParties = useCallback(() => api.parties().then((d) => setParties(d.parties)).catch(() => {}), [])
  useEffect(() => { loadParties() }, [loadParties])
  // الأسعار المسجّلة بنافذة «مقارنة الأسعار»؛ الكلفة والجهة والحسم خانات عادية ظاهرة دايماً (12-16)
  const [serviceId, setServiceId] = useState(request.service_id ? String(request.service_id) : '')
  const po = usePriceOffers({ serviceId, setServiceId, partyId, setPartyId, cost: costIn, setCost: setCostIn, disc: discount, setDisc: setDiscount,
    currentService: request.service_id ? { id: request.service_id, name: request.service_name } : null })
  const disc = Number(discount) || 0
  const discBad = disc > 0 && (!cost || disc > cost)
  // التوفير = الفرق بالمبلغ بعد الحسم، مو بالكلفة الكاملة: 8,000−800 ⇐ 6,000−3,000 يعني 4,200 مو 2,000 (12-16)
  const officerDisc = Number(request.provider_discount_requested ?? (request.provider_discount_stage === 'decision' ? 0 : request.provider_discount)) || 0
  const officerNet = officerCost - officerDisc
  const netDiff = officerCost > 0 && cost > 0 && !discBad ? officerNet - (cost - disc) : 0
  // سعر مسجّل أقل لنفس الخدمة عند جهة تانية ⇒ شريط، وكبسة وحدة بتختاره (12-16: «حبيت شكل اختيار الجهة الأرخص»)
  const top = serviceId ? po.offersOf(serviceId)[0] : null
  const best = top && String(top.party_id) !== partyId && (!cost || top.net < cost - disc) ? top : null
  const pays = ['full_approval', 'percentage', 'fixed_amount'].includes(type)
  // «حسم الجمعية فقط»: الجمعية ما بتدفع — مساعدتها الحسم اللي أخدته من الطبيب، فالحسم إجباري
  const discOnly = type === 'discount_only'
  const withDisc = pays || discOnly
  const discMissing = discOnly && !(disc > 0)
  // الكلفة إجبارية للموافقة الكاملة وبالنسبة (قرار المستخدم 12-11) — نفس شرط الخادم (COST_REQUIRED)
  const costRequired = ['full_approval', 'percentage'].includes(type) || !noCost
  const costMissing = withDisc && costRequired && !(cost > 0)
  const needsValue = type === 'percentage' || type === 'fixed_amount'
  const value = Number(form.decision_value) || 0
  // النسبة دايماً من الكلفة الكاملة والحسم من ضمنها (قرار المستخدم 12-16 بالأرقام: 50% من 750,000 = 375,000،
  // منها 225,000 حسم، والجمعية بتكمّل 150,000) — فما في سؤال «النسبة من شو؟»
  const effBasis = 'full'

  const committed = committedFromDecision(type, form.decision_value, cost, discBad ? 0 : disc, effBasis)
  const exceeds = treasury && committed > treasury.available
  // الحسم لحاله بيغطّي حصّة النسبة ⇒ الجمعية ما بتدفع شي
  const share = (cost * value) / 100
  const discSwallows = type === 'percentage' && disc > 0 && cost > 0 && !discBad && value > 0 && disc >= share
  // الاعتماد الدائم متاح فقط مع الموافقة الكاملة أو النسبة — نفس شرط الخادم حرفياً.
  const standingAllowed = ['full_approval', 'percentage'].includes(type)
  const sp = (pays && !discBad && (!needsValue || value > 0)) || (discOnly && disc > 0 && !discBad)
    ? costSplit(type, form.decision_value, cost, disc, effBasis) : null

  const submit = async (e) => {
    e.preventDefault()
    setErr(null); setBusy(true)
    try {
      await api.addDecision(request.id, {
        ...form,
        decision_value: needsValue && form.decision_value ? Number(form.decision_value) : null,
        provider_discount: disc > 0 ? disc : null,
        percentage_basis: effBasis,
        ...(withDisc && cost > 0 && cost !== curCost ? { expected_cost: cost } : {}),
        ...(withDisc ? { party_id: partyId ? Number(partyId) : null, service_id: serviceId ? Number(serviceId) : null } : {}),
        ...(standingAllowed && standing.on ? {
          grant_standing_approval: true,
          standing_per_request_cap: Number(standing.cap),
          standing_review_date: addMonths(todayLocal(), standing.months),
        } : {}),
      })
      onSaved()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <>
    <form id="decision-form" className="rx-form" onSubmit={submit}>
      <div className="rx-seg" role="radiogroup" aria-label="نوع القرار">
        {(form.decision_type === 'exemption' ? Object.entries(DECISION_TYPES) : DECISION_CHOICES).map(([k, v]) => (
          <label key={k} className={type === k ? 'on' : ''}>
            <input type="radio" name="decision_type" value={k} checked={type === k}
                   onChange={() => setForm((f) => ({ ...f, decision_type: k }))} />
            {DECISION_SHORT[k] || v}
          </label>
        ))}
      </div>

      {/* الخيارات فوق والزرّ تحت ثابتين؛ يلّي بيتمرّر هو هالجسم بس */}
      <div className="rx-form-body">
      {withDisc && best && (
        <div className="dec-best">
          <div>
            <b>{cost ? 'سعر أقل' : 'سعر مسجّل'}: {fmtMoney(best.net)}</b>
            <small>{best.party_name}{cost > 0 && <> · توفير {fmtMoney(cost - disc - best.net)}</>}</small>
          </div>
          <button type="button" onClick={() => po.pick(serviceId, best)}>اختياره</button>
        </div>
      )}
      {/* الرقم أوّل (12-16): أغلب الطلبات — متل الأدوية الدائمة — ما إلها سعر مسجّل */}
      {withDisc && (
        <div className="rx-row dec-cost">
          <div className="field money-field">
            <label htmlFor="dec-cost">كلفة الطلب{costRequired && ' *'} {noCost && <span className="badge warn">الطلب وصل بلا كلفة</span>}</label>
            <MoneyHint value={costIn} />
            <input id="dec-cost" type="text" inputMode="numeric" dir="ltr" autoComplete="off" value={costIn} required={costRequired}
                   onChange={(e) => setCostIn(digitsOnly(e.target.value))} placeholder="الكلفة الكاملة من ورقة المشفى" />
            {officerCost > 0 && cost !== officerCost && <div className="disc-msg muted">الموظفة كانت كاتبة {fmtMoney(officerCost)}.</div>}
          </div>
        </div>
      )}
      {withDisc && (
        <div className="field dec-party">
          <label htmlFor="dec-party">الجهة</label>
          <div className="dec-party-row">
            <Combobox id="dec-party" value={partyId} onChange={po.chooseParty} placeholder="غير محدّدة"
              emptyText="لا توجد جهات"
              options={[{ value: '', label: 'غير محدّدة' },
                ...parties.filter((p) => p.is_active || String(p.id) === partyId).sort(byNameAr)
                  .map((p) => ({ value: String(p.id), label: p.name, meta: PARTY_KINDS[p.kind] }))]} />
            <button type="button" className="ghost" onClick={() => setAddingParty(true)}>＋ جهة جديدة</button>
          </div>
          <PriceLink po={po} partyId={partyId} />
          {!partyId && <div className="disc-msg muted">إن لم تُحدَّد، تختارها الموظفة بعد القرار.</div>}
        </div>
      )}
      {needsValue && (
        <div className="rx-row">
          <div className={`field ${type === 'percentage' ? '' : 'money-field'}`}>
            <label htmlFor="dec-value">{type === 'percentage' ? 'النسبة %' : 'المبلغ (ل.س)'}</label>
            {type !== 'percentage' && <MoneyHint value={form.decision_value} />}
            {/* بلا أسهم العدّاد (12-11): نصّ أرقام — النسبة بتقبل فاصلة عشرية */}
            <input id="dec-value" type="text" inputMode={type === 'percentage' ? 'decimal' : 'numeric'} dir="ltr" autoComplete="off"
                   required value={form.decision_value}
                   onChange={(e) => setForm((f) => ({ ...f, decision_value: type === 'percentage'
                     ? e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1') : digitsOnly(e.target.value) }))} />
          </div>
        </div>
      )}

      {withDisc && (
        <div className="dec-disc">
          <DiscountInput id="dec-disc" cost={cost} value={discount} onChange={setDiscount} compact
            hint={!cost ? null : discOnly ? 'قدّيش حسم الجمعية؟ (من الطبيب أو المركز أو المشفى) الجمعية ما بتدفع شي — بس بتوجّه المريض بكتاب فيه الحسم.'
              : 'إذا الجهة (طبيب، مركز، مشفى…) حسمت شي للجمعية وما كان مكتوب، ضيفه هون.'} />
          {request.provider_discount != null && disc !== Number(request.provider_discount) && (
            <div className="disc-msg muted">الموظفة كانت كاتبة {fmtMoney(request.provider_discount)} — تعديلك بينسجّل باسمك.</div>
          )}
        </div>
      )}

      {withDisc && netDiff !== 0 && (
        <div className={`dec-save${netDiff < 0 ? ' more' : ''}`}>
          <b>{netDiff > 0 ? 'التوفير' : 'الزيادة'}: {fmtMoney(Math.abs(netDiff))}</b>
          <small>{officerDisc || disc ? 'بعد الحسم: ' : ''}كانت {fmtMoney(officerNet)} وصارت {fmtMoney(cost - disc)}</small>
        </div>
      )}

      {sp && (
        <div className="rx-split">
          <SplitBar sp={sp} />
          <SplitLines rows={splitLines(type, form.decision_value, sp, effBasis)} />
          {treasury && <span className="cs-note">المتاح بالخزينة {fmtMoney(treasury.available)}</span>}
        </div>
      )}
      {costMissing && <div className="warn-box">⚠️ الموافقة الكاملة أو بنسبة بدها كلفة الطلب — اكتبوها فوق.</div>}
      {pays && !costRequired && !cost && <div className="disc-msg muted">اكتبوا كلفة الطلب فوق لتنحسب حصّة الجمعية والمريض.</div>}
      {discOnly && !cost && <div className="warn-box">⚠️ «حسم الجمعية فقط» بدّه الكلفة الكاملة لينحسب الحسم منها — اكتبوها فوق.</div>}
      {discSwallows && (
        <div className="warn-box">
          ⚠️ الحسم ({fmtMoney(disc)}) يغطّي نسبة {value}% من الكلفة ({fmtMoney(share)})، فالجمعية لا تدفع شيئاً
          والمريض يدفع {fmtMoney(cost - disc)}. لتدفع الجمعية، اختاروا نسبة أعلى.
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
            طلبات هالعيلة بعد اليوم بتنعتمد تلقائياً بنفس القرار بلا مجلس — ضمن الحد الأعلى والمدّة، وبلا عمليات، وبلا مشاكل بيانات حاجبة.
            {type === 'percentage' && ' والحسم بالطلبات الجاية بينحسب من ضمن النسبة.'}
          </p>
          {standing.on && (
            <div className="rx-row">
              <div className="field money-field">
                <label htmlFor="st-cap">الحد الأعلى</label>
                <MoneyHint value={standing.cap} />
                <input id="st-cap" type="text" inputMode="numeric" dir="ltr" autoComplete="off" required value={standing.cap}
                       onChange={(e) => setStanding((v) => ({ ...v, cap: digitsOnly(e.target.value) }))} />
              </div>
              <div className="field">
                <span className="st-lbl" id="st-months-l">صالح كم شهر؟</span>
                <div className="st-step" role="group" aria-labelledby="st-months-l">
                  <button type="button" aria-label="شهر أقل" disabled={standing.months <= 1}
                          onClick={() => setStanding((v) => ({ ...v, months: Math.max(1, v.months - 1) }))}>−</button>
                  <output aria-live="polite">{monthWord(standing.months)}</output>
                  <button type="button" aria-label="شهر زيادة" disabled={standing.months >= 99}
                          onClick={() => setStanding((v) => ({ ...v, months: Math.min(99, v.months + 1) }))}>+</button>
                </div>
              </div>
            </div>
          )}
          {standing.on && (
            <p className="st-until">صالح <b>{monthWord(standing.months)}</b>، لحد <b>{fmtYmd(addMonths(todayLocal(), standing.months))}</b>.
              {Number(standing.cap) > 0 && <> كل طلب على الجمعية منه <b>{fmtMoney(Number(standing.cap))}</b> أو أقل بينعتمد لحاله.</>} بعدها بترجع الطلبات للمجلس.</p>
          )}
        </div>
      )}

      <div className="field">
        <label htmlFor="dec-text">ملاحظة على القرار <span className="muted">(اختياري)</span></label>
        <textarea id="dec-text" rows={2} value={form.decision_text} onChange={set('decision_text')}
                  placeholder="القرار نفسه محسوب فوق — هون بس إذا في شي بدكن تضيفوه" />
      </div>
      </div>
      {err && <p className="error">{err}</p>}
      <div className="dec-submit">
        <button type="submit" disabled={busy || (withDisc && discBad) || discMissing || costMissing}>{editing ? 'حفظ التعديل' : 'اعتماد القرار'}</button>
        {editing && <button type="button" className="ghost" disabled={busy} onClick={onCancel}>إلغاء التعديل</button>}
      </div>
    </form>
    {/* برّا الفورم: نافذة الجهة فورم لحالها */}
    {po.comparing && <PriceCompare po={po} serviceId={serviceId} partyId={partyId} />}
    {addingParty && (
      <PartyDialog onClose={() => setAddingParty(false)}
        onSaved={async (p) => { setAddingParty(false); await loadParties(); po.chooseParty(String(p.id)) }} />
    )}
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
    // المجلس حدّد الجهة (غالباً لأن سعرها أرخص) ⇒ تغييرها بدّه تأكيد، وبينكتب بسجلّ الطلب
    if (r.party_decided_by && String(r.party_id) !== partyId) {
      const ok = await dlg.confirm({ title: 'المجلس حدّد الجهة', confirmLabel: 'غيّر الجهة',
        body: `المجلس قرّر يبعته على «${r.party_name}»، والكلفة محسوبة على هالأساس. إذا غيّرتها بينكتب التغيير باسمك بسجلّ الطلب.` })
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
              : r.party_decided_by ? <>صدر القرار، والمجلس حدّد الجهة: <strong>{r.party_name}</strong>. ثبّت التوجيه واطبع الكتاب.</>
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
          بانتظار موظف الإدخال لتثبيت الجهة{r.party_name && <> — {r.party_decided_by ? 'حدّدها المجلس' : 'المقترحة'}: <strong>{r.party_name}</strong></>}
        </p>
      )}
    </div>
  )
}

// ═══ بعد «اعتماد القرار» بالجلسة: تأكيد واضح بدل ما تنطّ الصفحة لحالها ═══
// التالي بكبسة، والتعديل مسموح لحدّ ما تنتهي الجلسة (وقبل التوجيه والإبلاغ والصرف).
function DecidedInSession({ r, next, allDone, onEdit, onNext, onEnd }) {
  const t = toneOf(r.decision_type)
  const charity = committedOf(r)
  return (
    <div className={`rx-dec sb-done ${t}`}>
      <div className="sb-done-tick" aria-hidden="true">{{ bad: '✕', warn: '‖', neu: '–' }[t] || '✓'}</div>
      <h3>تمّ تسجيل القرار</h3>
      <div className="sb-done-what">{decisionLong(r)}</div>
      {charity > 0 && <div className="sb-done-sub">على الجمعية {fmtMoney(charity)}</div>}
      {r.decision_text && <p className="sb-done-note">«{r.decision_text}»</p>}
      <DecisionMeta r={r} />
      {next ? (
        <div className="sb-done-next">
          <small>الطلب التالي</small>
          <button type="button" onClick={onNext}>{agendaName(next)} ←</button>
        </div>
      ) : allDone ? (
        <div className="sb-done-next">
          <p className="sb-done-all">✓ تقرّرت كل طلبات الجلسة</p>
          <button type="button" className="sb-good" onClick={onEnd}>إنهاء الجلسة</button>
        </div>
      ) : null}
      <p className="sb-done-edit"><button type="button" className="link-btn" onClick={onEdit}>تعديل القرار</button> · مسموح لحدّ ما تنتهي الجلسة</p>
    </div>
  )
}

// ═══ تحت القرار: بأي جلسة، مين حضر، ومين أدخله ═══
function DecisionMeta({ r }) {
  const att = Array.isArray(r.decision_attendees) ? r.decision_attendees : null
  if (r.standing_approval && !r.board_session_id) {
    const sa = r.standing_approval
    return (
      <p className="rx-hint" style={{ marginTop: 6 }}>
        انعتمد تلقائياً بموجب الاعتماد الدائم للعيلة
        {sa.source_request_no != null && <> (الطلب رقم {sa.source_request_id}{sa.source_decided_at && <>، {fmtDate(sa.source_decided_at)}</>})</>} — بلا جلسة.
      </p>
    )
  }
  return (
    <div className="dec-meta">
      <div>{r.session_no ? <>جلسة رقم <b>{r.session_no}</b></> : 'جلسة —'} · {fmtDate(r.board_session_held_on || r.decided_at)}</div>
      {att && <div>الحاضرون ({att.length}): {att.map((a) => a.name).join('، ')}</div>}
      {r.decided_by_name && <div>أدخله: {r.decided_by_name}</div>}
    </div>
  )
}

export default function RequestDetail() {
  const dlg = useDialogs()
  const navigate = useNavigate()
  const { id } = useParams()
  const [r, setR] = useState(null)
  const [err, setErr] = useState(null)
  const [tab, setTab] = useState('people')
  const [capturing, setCapturing] = useState(false)   // نافذة QR «صوّري بالموبايل»
  const { role, isDecider, member } = useRole()

  const load = useCallback(() => api.request(id).then(setR).catch((e) => setErr(e.message)), [id])
  // طلب جديد (التالي/السابق) ⇒ من أوّل قسم
  useEffect(() => { setErr(null); setTab('people'); load() }, [load])

  // الأقسام تحت بعضها والشريط ثابت فوق: القسم اللي وصلنا له بيتلوّن بالشريط (متل الكبسة عليه)
  const tabsRef = useRef(null)
  const spyLock = useRef(0)   // بعد الكبسة: التمرير الناعم ما بيلوّن الأقسام اللي بيمرق عليها
  const hasR = !!r
  useEffect(() => {
    if (!hasR) return undefined
    const onScroll = () => {
      if (Date.now() < spyLock.current || !tabsRef.current) return
      const secs = [...document.querySelectorAll('.rx-sec')]
      if (!secs.length) return
      // القسم بيصير «الحالي» لمّا يوصل راسه لخمس الشاشة تحت الشريط
      const line = tabsRef.current.getBoundingClientRect().bottom + Math.min(120, window.innerHeight * 0.2)
      let cur = secs[0].dataset.sec
      for (const s of secs) if (s.getBoundingClientRect().top <= line) cur = s.dataset.sec
      // آخر الصفحة: آخر قسم (قصير ما بيوصل للخط)
      if (atScrollEnd()) cur = secs[secs.length - 1].dataset.sec
      setTab((t) => (t === cur ? t : cur))
    }
    const off = onPageScroll(onScroll)
    window.addEventListener('resize', onScroll)
    return () => { off(); window.removeEventListener('resize', onScroll) }
  }, [hasR])
  // عالموبايل الشريط أعرض من الشاشة: القسم الملوّن بيضل ظاهر بالشريط
  useEffect(() => {
    const nav = tabsRef.current, b = nav?.querySelector('.rx-tab.on')
    if (!nav || !b) return
    const nr = nav.getBoundingClientRect(), br = b.getBoundingClientRect()
    if (br.left < nr.left) nav.scrollLeft -= nr.left - br.left + 12
    else if (br.right > nr.right) nav.scrollLeft += br.right - nr.right + 12
  }, [tab])
  const pickSection = (k) => {
    spyLock.current = Date.now() + 900
    setTab(k)
    document.getElementById(`rx-sec-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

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

  // المجلس: شريط الجلسة فوق الصفحة (جدول الأعمال، البدء، الإنهاء) — بيانات /board-sessions
  const [bs, setBs] = useState(null)
  const [editingDec, setEditingDec] = useState(false)
  const [ending, setEnding] = useState(false)
  // بعد «اعتماد القرار» (قرار جديد لا تعديل): سؤال «ننتقل للطلب التالي؟»
  const [askNext, setAskNext] = useState(false)
  const loadBs = useCallback(() => (role === 'board'
    ? api.boardSessions().then(setBs).catch(() => setBs(null)) : Promise.resolve()), [role])
  useEffect(() => { loadBs(); setEditingDec(false); setAskNext(false) }, [loadBs, id])

  if (err) return <p className="error">{err}</p>
  if (!r || String(r.id) !== String(id)) return <p className="empty">جارٍ التحميل…</p>

  // المؤجّل بعد ما تتسكّر جلسته بيرجع ناطر قرار (awaiting_decision من الخادم) — مو «صدر القرار»
  const back = r.decision_type === 'postponed' && r.awaiting_decision
  const decided = !!r.decision_type && !back
  // طلب مُغلق بلا قرار (أرشيف الاستيراد: كل طلبات الإنتاج closed) — لا تصويت ولا خطوة «الآن»؛
  // الخادم يرفض الرأي عليه أصلاً (REVIEW_LOCKED)
  const archived = !decided && !['submitted', 'under_review'].includes(r.status)
  const cancelled = r.status === 'cancelled'
  // تصحيح الطلب (تعديل/إلغاء/مسح مرفق): للموظفة، لحدّ ما ينزل القرار — الخادم يقرّر (edit_lock)
  const canFix = role === 'officer' && !r.edit_lock
  const referable = REFERABLE_DECISIONS.includes(r.decision_type)

  const agenda = sessionAgenda(bs)
  const inAgenda = agenda.some((a) => String(a.id) === String(r.id))
  const next = nextUndecided(agenda, r.id)
  // بعد الحفظ: نبقى على نفس الطلب (التأكيد بيطلع مكان النموذج)، ونحدّث الشريط
  const afterSave = async () => { await Promise.all([load(), loadBs()]); setEditingDec(false) }
  const afterNew = async () => { await afterSave(); if (role === 'board') setAskNext(true) }
  const allDone = agenda.length > 0 && agenda.every((a) => a.decided)
  const nextPos = next ? agenda.findIndex((a) => String(a.id) === String(next.id)) + 1 : 0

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
      title: `إلغاء الطلب ${r.id}؟`,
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
    { key: 'decided', label: decided && r.board_session_no ? `قرار المجلس — جلسة ${r.board_session_no}` : 'قرار المجلس بجلسة',
      done: decided, now: !decided && !archived && !cancelled },
    ...(referable || !decided ? [{ key: 'referred', label: r.referred_at ? `وُجِّه إلى ${r.party_name}` : 'التوجيه لجهة', done: !!r.referred_at, now: referable && !r.referred_at && !archived }] : []),
    { key: 'notified', label: 'إبلاغ المستفيد', done: decided && !!r.notified_at, now: decided && !r.notified_at && (!referable || !!r.referred_at) },
    { key: 'fulfilled', label: 'استفاد (مطابقة الأمين)', done: !!r.fulfilled_at, now: decided && !!r.notified_at && !r.fulfilled_at && !archived },
  ]

  const ready = famReady
  const panes = {
    files: <FilesPane r={r} canUpload={role === 'officer' && !cancelled} onUpload={uploadFile}
      onPhoneCapture={() => setCapturing(true)} onDeleteAttachment={canFix ? deleteAttachment : null}
      lockNote={role === 'officer' && !archived ? r.edit_lock : null} />,
    people: <PeoplePane r={r} fam={ready ? fam : null} study={study} />,
    study: <StudyPane fam={ready ? fam : null} study={study} asOf={asOfYmd(r)} />,
    assets: <AssetsPane fam={ready ? fam : null} study={study} />,
    hist: <HistoryPane r={r} fam={fam} />,
  }

  const isBoard = role === 'board' && !!member
  // القرار: أيّ عضو، بجلسة مفتوحة اليوم وهو من حاضريها — نفس بوابة الخادم
  const sess = r.current_board_session
  const canDecideHere = isBoard && isDecider && !!sess && sess.is_today
    && sess.attendees.some((a) => String(a.board_member_id) === String(member.id))
  const selfId = member ? String(member.id) : null
  const showBar = isBoard && !!bs && (inAgenda || (!!bs.current && String(r.board_session_id) === String(bs.current.id)))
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
      <p className="rx-hint">ألغته {r.cancelled_by_name || 'الموظفة'} · {fmtDateTime(r.cancelled_at)} — ما في قرار عليه، وما بينحسب بالأرقام.</p>
    </div>
  ) : archived ? (
    <>
      <div className="rx-dec">
        <h3>طلب من الأرشيف</h3>
        {isArchiveResult(r) ? <ArchiveResult r={r} canSet={role === 'officer'} onSaved={load} />
          : <p className="rx-hint">طلب مغلق بلا قرار مسجّل.</p>}
      </div>
      {r.vouchers.length > 0 && vouchersBox}
    </>
  ) : decided && canDecideHere && r.decision_editable ? (
    editingDec ? (
      <div className="rx-dec rx-dec-form">
        <h3>تعديل القرار</h3>
        <SessionLine s={sess} />
        <DecisionForm key={`edit-${r.id}`} request={r} editing onSaved={afterSave} onCancel={() => setEditingDec(false)} />
      </div>
    ) : (
      <DecidedInSession r={r} next={next} allDone={allDone}
        onEdit={() => setEditingDec(true)} onNext={() => navigate(`/requests/${next.id}`)} onEnd={() => setEnding(true)} />
    )
  ) : decided ? (
    <>
      <div className="rx-dec">
        <h3>القرار</h3>
        <div className={`decision-box ${(isArchiveResult(r) ? r.status_key === 'archive_refused' : r.decision_type === 'rejected') ? 'rejected' : ''}`}>
          <strong>{isArchiveResult(r) ? statusLabel(r) : DECISION_TYPES[r.decision_type]}</strong>
          {r.decision_value != null && r.status_key !== 'archive_mixed' && (
            <> — {r.decision_type === 'percentage' ? `${Number(r.decision_value)}%` : fmtMoney(r.decision_value)}</>
          )}
          <CostSplit r={r} />
          {isArchiveResult(r) ? <ArchiveDecisions r={r} /> : r.decision_text && <p style={{ fontSize: 13, marginTop: 6 }}>{r.decision_text}</p>}
          {(r.status_key === 'archive_unclear' || r.archive_result) && <ArchiveSet r={r} canSet={role === 'officer'} onSaved={load} />}
          <DecisionMeta r={r} />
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
      {/* «حسم الجمعية فقط»: ما في صرف — بس بيتوجّه وبيتسكّر */}
      {r.decision_type === 'discount_only' ? (
        <div className="rx-dec"><p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {r.fulfilled_at ? `✓ تمّ — توجّه المريض بكتاب الحسم ${fmtDate(r.fulfilled_at)}. الجمعية ما دفعت شي.`
            : 'الجمعية ما بتدفع شي على هالطلب. بس يتوجّه للطبيب بكتاب الحسم بيتسكّر لحاله.'}
        </p></div>
      ) : vouchersBox}
    </>
  ) : (
    <div className={`rx-dec ${canDecideHere ? 'rx-dec-form' : ''}`}>
      <h3>{canDecideHere ? 'القرار' : 'بانتظار قرار المجلس'}</h3>
      {/* تأجّل بجلسة تسكّرت: الموظفة لسّا لازم تبلّغ العيلة بالتأجيل (لوحتها بتدلّها لهون) */}
      {back && role === 'officer' && (
        <button type="button" className="whatsapp" style={{ marginBottom: 10 }} onClick={notifyWhatsApp}>
          {r.notified_at ? 'إعادة إرسال إشعار واتساب' : '📱 إبلاغ المستفيد عبر واتساب'}
        </button>
      )}
      {r.auto_skip_reason && <div className="warn-box">ما انعتمد تلقائياً: {r.auto_skip_reason} — فمشي لجلسة المجلس.</div>}
      {canDecideHere ? (
        <>
          <SessionLine s={sess} />
          <DecisionForm key={`new-${r.id}`} request={r} onSaved={afterNew} />
        </>
      ) : isBoard && isDecider ? (
        <div className="bs-wait">
          {!sess ? <p className="rx-hint">ما في جلسة منعقدة. لمّا يجتمع المجلس اكبس «ابدأ الجلسة» بالشريط فوق وعلّم مين حضر، بعدين بيطلع نموذج القرار هون.</p>
            : !sess.is_today ? <p className="rx-hint">الجلسة رقم {sess.session_no} مفتوحة من {fmtDate(sess.held_on)} — أنهِها من الشريط فوق وابدأ جلسة اليوم.</p>
            : <p className="rx-hint">إنت مو معلَّم حاضر بالجلسة رقم {sess.session_no} — اكبس «تعديل» جنب الحاضرين بالشريط فوق.</p>}
        </div>
      ) : (
        <p className="rx-hint">
          {sess && sess.is_today
            ? <>الجلسة رقم {sess.session_no} مفتوحة هلّق — القرار بيدخله عضو حاضر.</>
            : 'بينطرح بجلسة المجلس الجاية.'}
        </p>
      )}
    </div>
  )

  return (
    <div className="rx-page">
      {/* لوحة القرار جنب الصفحة من أوّلها: بحجم الشاشة الثابت، وزرّ القرار ظاهر من أوّل لحظة */}
      <div className="rx-grid">
        {/* على الشاشة العريضة هالعمود وحده بيتمرّر ولوحة القرار برّاه ما بتتحرّك أبداً (scroll.js بيعرفه) */}
        <div className="rx-col" data-page-scroll>
          {showBar && (
            <SessionBar data={bs} requestId={r.id} selfId={selfId} canDecide={isDecider && !!selfId}
              ending={ending} setEnding={setEnding} onChanged={() => Promise.all([load(), loadBs()])} />
          )}
          {askNext && decided && (next || allDone) && (
            <Modal title="✓ تمّ اعتماد القرار" subtitle={`${r.head_name || ''}: ${decisionLong(r)}`} onClose={() => setAskNext(false)}>
              {next ? (
                <p className="sb-ask">بدّك تنتقل للطلب التالي؟<br /><b>{agendaName(next)}</b> <span className="muted">({nextPos} من {agenda.length})</span></p>
              ) : (
                <p className="sb-ask">✓ تقرّرت كل طلبات الجلسة.<br />بدّك تنهي الجلسة هلّق؟</p>
              )}
              <div className="sb-dlg-foot">
                <span />
                <span className="sb-dlg-acts">
                  <button type="button" className="ghost" onClick={() => setAskNext(false)}>لا، خلّيني هون</button>
                  {next ? (
                    <button type="button" autoFocus onClick={() => { setAskNext(false); navigate(`/requests/${next.id}`) }}>نعم، الطلب التالي ←</button>
                  ) : (
                    <button type="button" autoFocus className="sb-good" onClick={() => { setAskNext(false); setEnding(true) }}>إنهاء الجلسة</button>
                  )}
                </span>
              </div>
            </Modal>
          )}
          <div className="rx-top">
            <div>
              {isBoard && bs && !showBar && bs.pending.length > 0 && (
                <div className="rx-crumb"><Link className="plain" to={`/requests/${bs.pending[0].id}`}>{bs.pending.length} {bs.pending.length === 1 ? 'طلب' : 'طلبات'} بانتظار قرار المجلس ←</Link></div>
              )}
              <h2>{AID_TYPES[r.aid_type]} — {r.beneficiaries.map((b) => b.name).join('، ')}</h2>
              {/* شو الطلب من أوّل نظرة — التفاصيل تحت سطر المريض بالجدول */}
              {r.description?.trim() && <p className="rx-ask">{r.description.trim()}</p>}
              <div className="rx-sub">
                طلب {r.id} · ملف <Link className="plain" to={`/families/${r.family_id}`}>{r.file_number}</Link>
                {!r.beneficiaries.some((b) => b.relation === 'head') && <> · رب الأسرة {r.head_name}</>}
                {' '}· قُدّم {fmtDate(r.requested_at)} · <span className={`badge ${isArchiveResult(r) ? ARCHIVE_TONES[r.status_key] : 'blue'}`}>{statusLabel(r)}</span>
                {decided && r.notified_at && <> <span className="badge good">أُبلغ ✓</span></>}
                {r.fulfilled_at && <> <span className="badge good">استفاد ✓</span></>}
              </div>
            </div>
            {canFix && (
              <div className="rx-nav er-actions">
                <button type="button" className="ghost" onClick={() => navigate(`/requests/${r.id}/edit`)}>✏️ تعديل الطلب</button>
                <button type="button" className="ghost er-cancel" onClick={cancelRequest}>إلغاء الطلب</button>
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

          <CaseTabs tab={tab} onPick={pickSection} r={r} fam={fam} study={study} navRef={tabsRef} />
          <div className="rx-pane rx-stack">
            {caseSections(r, fam, study).map(([k, l]) => (
              <section key={k} id={`rx-sec-${k}`} data-sec={k} className="rx-sec" aria-labelledby={`rx-sec-h-${k}`}>
                <h3 className="rx-sec-h" id={`rx-sec-h-${k}`}>{l}</h3>
                {panes[k]}
              </section>
            ))}
          </div>
        </div>
        <aside className="rx-side">{side}</aside>
      </div>
      {capturing && <PhoneCapture requestId={r.id} onChange={() => load()} onClose={() => { setCapturing(false); load() }} />}
    </div>
  )
}
