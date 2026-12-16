import { useEffect, useMemo, useRef, useState } from 'react'
import FamilyCombobox from '../components/FamilyCombobox.jsx'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, AID_TYPES, PARTY_KINDS, RELATIONS, fmtMoney } from '../api.js'
import Combobox, { byNameAr } from '../components/Combobox.jsx'
import PartyDialog from '../components/PartyDialog.jsx'
import { PriceCompare, PriceLink, usePriceOffers } from '../components/prices/offers.jsx'
import DiscountInput, { digitsOnly } from '../components/DiscountInput.jsx'
import MoneyHint from '../components/MoneyHint.jsx'
import PhoneCapture from '../components/PhoneCapture.jsx'
import { useRole } from '../RoleContext.jsx'
import { fmtDraftTime } from '../useDraft.js'
import useServerDraft from '../useServerDraft.js'

// صفحة تقديم طلب مساعدة جديد — يدعم ?family=<id> للقدوم من صفحة العائلة
// ونفسها «تعديل الطلب» على /requests/:id/edit: معبّاة من الطلب، العيلة مقفلة، بلا مسودة،
// والسبب إجباري (request-edit.js) — مفتوح لحدّ ما ينزل القرار (جلسات المجلس 2026-12-04).
export default function NewRequest() {
  const { role } = useRole()
  const navigate = useNavigate()
  // الخروج بلا تقديم: لمطرح ما إجت منه (ملف العيلة أو الطلبات) — مش دايماً «الطلبات» (request-back 2026-12-11)
  const leave = (fallback) => (window.history.state?.idx > 0 ? navigate(-1) : navigate(fallback))
  const [params] = useSearchParams()
  const { id: editId } = useParams()
  const editing = !!editId
  const [orig, setOrig] = useState(null)        // الطلب كما هو قبل التعديل
  const [reason, setReason] = useState('')

  const [familyId, setFamilyId] = useState(params.get('family') || '')
  const [familyObj, setFamilyObj] = useState(null)   // العائلة المختارة (للعرض بالـ combobox)
  const [members, setMembers] = useState([])
  const [membersFor, setMembersFor] = useState('')   // أفراد أيّ عيلة محمّلين (كي لا تظهر «لا أفراد» قبل التحميل)
  const [selected, setSelected] = useState([])
  const [aidType, setAidType] = useState('treatment')
  const [description, setDescription] = useState('')
  // ملفات الطلب (كمبيوتر أو موبايل) بتنرفع فوراً لسلّة المسودة على الخادم — ما عاد تستنّى التقديم
  const [capturing, setCapturing] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const fileInput = useRef(null)
  // الكلفة المتوقعة: بتنكتب باليد من ورقة المشفى. المرض والكمية انشالوا من النموذج
  // (2026-12-09، ما حدا كان يعبّيهن) — الطلبات القديمة بتحتفظ بقيمها.
  const [expectedCost, setExpectedCost] = useState('')
  // حسم الطبيب (اختياري): من ورقة التسعيرة — المجلس يقدر يضيفه أو يعدّله عند القرار
  const [discount, setDiscount] = useState('')
  // الجهة المقترحة: المريض غالباً جاء من المشفى ومعه السعر — تُثبَّت بعد القرار
  const [parties, setParties] = useState([])
  const [partyId, setPartyId] = useState('')
  const [addingParty, setAddingParty] = useState(false)
  // الخدمة من قائمة الأسعار (اختياري): الجهة بتعبّي الكلفة والحسم، ويلّي مو بالقائمة بتنكتب كلفته باليد
  const [serviceId, setServiceId] = useState('')
  const po = usePriceOffers({ serviceId, setServiceId, partyId, setPartyId, cost: expectedCost, setCost: setExpectedCost, disc: discount, setDisc: setDiscount,
    currentService: orig?.service_id ? { id: orig.service_id, name: orig.service_name } : null })
  const offered = po.partyServices(partyId)
  const loadParties = () => api.parties().then((d) => setParties(d.parties)).catch(() => {})

  useEffect(() => { loadParties() }, [])
  // تعديل: نعبّي النموذج من الطلب
  useEffect(() => {
    if (!editing) return
    api.request(editId).then((r) => {
      setOrig(r)
      setFamilyObj({ id: r.family_id, file_number: r.file_number, head_name: r.head_name })
      setFamilyId(String(r.family_id))
      setSelected(r.beneficiaries.map((b) => b.id))
      setAidType(r.aid_type)
      setDescription(r.description || '')
      setExpectedCost(r.expected_cost != null ? String(Number(r.expected_cost)) : '')
      setPartyId(r.party_id ? String(r.party_id) : '')
      setServiceId(r.service_id ? String(r.service_id) : '')
      setDiscount(r.provider_discount != null ? String(Number(r.provider_discount)) : '')
    }).catch((e) => setErr(e.message))
  }, [editing, editId])
  useEffect(() => {
    if (familyId) api.family(familyId).then((h) => {
      setMembers(h.members.filter((m) => !m.is_deceased)); setMembersFor(String(familyId))   // المتوفى ما بيصير مستفيد
      // نضبط كائن العرض إن لم يكن مضبوطاً (قدوم عبر ?family= أو استعادة مسودة)
      setFamilyObj((cur) => cur && String(cur.id) === String(familyId)
        ? cur : { id: h.id, file_number: h.file_number, head_name: h.head_name })
    })
    else { setMembers([]); setFamilyObj(null) }
  }, [familyId])

  // مسودة على الخادم (request-drafts، 2026-12-09): بتنحفظ أوّل بأوّل مع ملفاتها، لصاحبتها بس،
  // وبتلاقيها بقائمة الطلبات تحت «مسوداتي». كانت بالمتصفح وبلا ملفات فراحت أوراق 2026-12-07.
  const draftState = useMemo(
    () => ({ familyId, selected, aidType, description, expectedCost, partyId, discount, serviceId }),
    [familyId, selected, aidType, description, expectedCost, partyId, discount, serviceId])
  const draft = useServerDraft({
    enabled: !editing && role === 'officer',
    draftId: params.get('draft'),
    state: draftState,
    familyId,
    apply: (d) => {
      setFamilyId(d.familyId ? String(d.familyId) : '')
      setSelected(d.selected || [])
      setAidType(d.aidType || 'treatment')
      setDescription(d.description || '')
      setExpectedCost(d.expectedCost || '')
      setPartyId(d.partyId || '')
      setDiscount(d.discount || '')
      setServiceId(d.serviceId || '')
    },
    // العيلة لحالها ما بتعمل مسودة (فتح «طلب جديد» من صفحة العيلة وتركه) — الوصف أو مستفيد أو ملف بيعمل
    isEmpty: (st, n) => !st.description.trim() && st.selected.length === 0 && n === 0,
    onUrl: (id) => navigate(id ? `/requests/new?draft=${id}` : '/requests/new', { replace: true }),
  })
  const draftFiles = draft.files

  // اختيار عائلة مختلفة يُفرغ المستفيدين المحددين (وليس عند استعادة المسودة)
  const prevFamily = useRef(familyId)
  useEffect(() => {
    if (prevFamily.current && familyId !== prevFamily.current) setSelected([])
    prevFamily.current = familyId
  }, [familyId])


  if (role !== 'officer') {
    return (
      <>
        <h2>{editing ? 'تعديل الطلب' : 'تقديم طلب جديد'}</h2>
        <div className="card"><p className="empty">{editing ? 'تعديل الطلبات' : 'تقديم الطلبات'} من صلاحية موظف الإدخال فقط.</p></div>
      </>
    )
  }
  if (editing && !orig) return err ? <p className="error">{err}</p> : <p className="empty">جارٍ التحميل…</p>
  if (editing && orig.edit_lock) {
    return (
      <>
        <h2>تعديل الطلب {orig.id} — ملف {orig.file_number}</h2>
        <div className="card">
          <p className="er-lock">🔒 {orig.edit_lock}</p>
          <Link className="plain" to={`/requests/${editId}`}>← رجوع للطلب</Link>
        </div>
      </>
    )
  }

  const toggle = (id) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  const addFiles = async (e) => {
    // نلتقط الملفات فوراً: FileList حيّ ومرتبط بالحقل، وتفريغ الحقل أدناه يُفرغه
    const picked = Array.from(e.target.files || [])
    e.target.value = ''
    if (!picked.length) return
    setErr(null); setUploading(true)
    try { await draft.upload(picked) } catch (x) { setErr(x.message) } finally { setUploading(false) }
  }
  const removeFile = async (f) => {
    setErr(null)
    try { await draft.removeFile(f) } catch (x) { setErr(x.message) }
  }

  const submit = async (e) => {
    e.preventDefault()
    setErr(null); setBusy(true)
    if (editing) {
      try {
        await api.updateRequest(editId, {
          aid_type: aidType, description, beneficiary_ids: selected,
          service_id: serviceId ? Number(serviceId) : null,
          // الكمية ما عاد بالنموذج: منرجّع القديمة متل ما هي كي ما تنمسح
          quantity: orig?.quantity || 1,
          expected_cost: expectedCost === '' ? null : Number(expectedCost),
          party_id: partyId ? Number(partyId) : null,
          provider_discount: Number(discount) > 0 ? Number(discount) : null,
          reason,
        })
        // التعديل بينفتح من صفحة الطلب ⇒ منرجع لها (بتنقرا من جديد)، فـ«رجوع» بعدها ما بيلاقي نموذج التعديل
        leave(`/requests/${editId}`)
      } catch (e) { setErr(e.message); setBusy(false) }
      return
    }
    try {
      draft.pause()
      const draftId = await draft.flush()
      const created = await api.addRequest({
        family_id: Number(familyId),
        aid_type: aidType,
        description,
        beneficiary_ids: selected,
        ...(expectedCost ? { expected_cost: Number(expectedCost) } : {}),
        ...(partyId ? { party_id: Number(partyId) } : {}),
        ...(serviceId ? { service_id: Number(serviceId) } : {}),
        ...(Number(discount) > 0 ? { provider_discount: Number(discount) } : {}),
        ...(draftId ? { draft_id: draftId } : {}),
      }, [])
      draft.forget()
      // replace: «رجوع» من الطلب الجديد بيرجّع لملف العيلة (أو الطلبات)، مش لصفحة الإضافة
      navigate(`/requests/${created.id}`, { replace: true })
    } catch (e) { draft.resume(); setErr(e.message); setBusy(false) }
  }

  // الخطوات: مكتملة ⇒ ✓ بدل الرقم، والملخّص الجانبي بيقول شو ناقص قبل التقديم
  const people = members.filter((m) => selected.includes(m.id))
  const discountBad = Number(discount) > 0 && !(Number(discount) <= Number(expectedCost))
  const steps = {
    who: !!familyId && selected.length > 0,
    what: !!description.trim(),
    cost: Number(expectedCost) > 0,
    files: !editing && draftFiles.length > 0,
  }
  const missing = [
    !familyId && 'اختيار العائلة',
    familyId && selected.length === 0 && 'مستفيد واحد على الأقل',
    !description.trim() && 'وصف الطلب',
    discountBad && 'الحسم أكبر من الكلفة',
    editing && !reason.trim() && 'سبب التعديل',
  ].filter(Boolean)
  const canSubmit = !busy && missing.length === 0
  const net = Number(expectedCost) > 0 ? Number(expectedCost) - (Number(discount) > 0 ? Number(discount) : 0) : null

  return (
    <>
      <div className="nr-head">
        <div>
          <Link className="nr-back" to={editing ? `/requests/${editId}` : '/requests'}>→ {editing ? `الطلب ${orig.id}` : 'الطلبات'}</Link>
          <h2>{editing ? <>تعديل الطلب <span className="num">{orig.id}</span></> : 'طلب مساعدة جديد'}</h2>
          <p className="subtitle">
            {editing ? 'صحّحي ما يلزم واكتبي سبب التعديل — كل تعديل يُسجَّل في سجلّ الطلب'
              : 'يُحفظ تلقائياً كمسودة مع أوراقه — إن خرجتِ تجدينه في «مسوداتي» بصفحة الطلبات'}
          </p>
        </div>
        {!editing && <DraftStatus draft={draft} />}
      </div>

      {draft.missing && (
        <div className="draft-bar rd-missing">
          هذه المسودة غير موجودة — ربّما قُدِّمت أو حُذفت.
          <button type="button" onClick={() => navigate('/requests')}>العودة إلى الطلبات</button>
        </div>
      )}
      {draft.restored && (
        <div className="draft-bar">
          📝 أكملي من حيث توقّفتِ — المسودة محفوظة {draft.savedAt && `(آخر حفظ ${fmtDraftTime(draft.savedAt)})`}
          {draftFiles.length > 0 && ` ومعها ${draftFiles.length} ${draftFiles.length === 1 ? 'ملف' : 'ملفات'}`}.
        </div>
      )}

      <form onSubmit={submit} className="nr-grid">
        <div className="nr-main">
          {/* 1 — العائلة والمستفيدون */}
          <Step n={1} done={steps.who} title="العائلة والمستفيدون" hint={editing ? 'العائلة ثابتة بالتعديل — يمكن تغيير المستفيدين' : 'اختاري ملف العائلة، ثمّ من يخصّه الطلب من أفرادها'}>
            <div className="field nr-family">
              <label>العائلة</label>
              {editing ? (
                <div className="er-family" title="العائلة لا تتغيّر بالتعديل — إن كان الطلب على ملف خاطئ فألغيه وقدّميه على الملف الصحيح">
                  ملف {orig.file_number} — {orig.head_name} <span>🔒</span>
                </div>
              ) : (
                <FamilyCombobox value={familyObj} autoFocus
                  onChange={(fam) => { setFamilyObj(fam); setFamilyId(fam ? String(fam.id) : ''); setSelected([]) }} />
              )}
            </div>
            {familyId && membersFor !== String(familyId) && <p className="nr-empty">جارٍ تحميل الأفراد…</p>}
            {familyId && membersFor === String(familyId) && members.length === 0 && <p className="nr-empty">لا أفراد مسجّلين على هذا الملف</p>}
            {members.length > 0 && (
              <>
                <div className="nr-label">المستفيدون <small>— فرد أو أكثر</small></div>
                <div className="nr-people" role="group" aria-label="المستفيدون">
                  {members.map((m) => {
                    const on = selected.includes(m.id)
                    return (
                      <label key={m.id} className={`nr-person${on ? ' on' : ''}`}>
                        <input type="checkbox" checked={on} onChange={() => toggle(m.id)} />
                        <span className="nr-tick" aria-hidden="true">{on ? '✓' : ''}</span>
                        <span className="nr-pname">{m.name}</span>
                        <small>{RELATIONS[m.relation] || m.relation}</small>
                      </label>
                    )
                  })}
                </div>
              </>
            )}
          </Step>

          {/* 2 — الطلب */}
          <Step n={2} done={steps.what} title="ما المطلوب؟" hint="اكتبي الحالة كما في الورقة: المرض، وما يحتاجه المريض">
            <div className="nr-what">
              <div className="field">
                <label htmlFor="np-type">نوع المساعدة</label>
                <Combobox id="np-type" search={false} value={aidType} onChange={(v) => setAidType(v || 'treatment')}
                  options={Object.entries(AID_TYPES).map(([k, v]) => ({ value: k, label: v }))} />
              </div>
              <div className="field nr-desc">
                <label htmlFor="np-desc">وصف الطلب</label>
                <textarea id="np-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)}
                          placeholder="مثلاً: فتق إربي يحتاج عملية حسب تقرير الجراح" required />
              </div>
            </div>
          </Step>

          {/* 3 — الجهة والخدمة والكلفة */}
          <Step n={3} done={steps.cost} title="الجهة والكلفة" hint="الكلفة الكاملة من ورقة المشفى — عليها يُبنى قرار المجلس">
            <div className="nr-party">
              <div className="field">
                <label htmlFor="np-party">الجهة التي سيُحوَّل إليها <small>— إن كانت معروفة</small></label>
                <div className="nr-party-row">
                  <Combobox id="np-party" value={partyId} onChange={po.switchParty} placeholder="لم تُحدَّد بعد"
                    emptyText="لا جهات بعد — أضيفي واحدة"
                    options={[{ value: '', label: 'لم تُحدَّد بعد' },
                      ...parties.filter((p) => p.is_active).sort(byNameAr)
                        .map((p) => ({ value: String(p.id), label: p.name, meta: PARTY_KINDS[p.kind] }))]} />
                  <button type="button" className="ghost" onClick={() => setAddingParty(true)}>＋ جهة جديدة</button>
                </div>
                <small className="nr-help">مقترحة — تُثبَّت بعد قرار المجلس، ويمكن تغييرها حينها.</small>
              </div>
              {/* خدمات هالجهة بأسعارها: الاختيار بينزّل الكلفة والحسم فوراً */}
              {partyId && po.ready && (offered.length > 0 ? (
                <div className="field">
                  <label htmlFor="np-service">الخدمة</label>
                  <div className="nr-party-row">
                    <Combobox id="np-service" value={serviceId} onChange={po.chooseService} placeholder="اختيار الخدمة"
                      options={serviceId ? [{ value: '', label: 'بلا تحديد' }, ...offered] : offered} />
                  </div>
                  {!serviceId && <small className="nr-help">إن لم تكن الخدمة في القائمة فاكتبي كلفتها أدناه.</small>}
                </div>
              ) : <p className="nr-noprice">لا توجد أسعار مسجّلة لهذه الجهة — اكتبي الكلفة أدناه.</p>)}
              <PriceLink po={po} partyId={partyId} named={offered.length > 0} />
            </div>
            <div className="nr-cost">
              <div className="field money-field">
                <label htmlFor="np-cost">الكلفة المتوقعة</label>
                <MoneyHint value={expectedCost} />
                <div className="nr-money">
                  <input id="np-cost" type="text" inputMode="numeric" dir="ltr" autoComplete="off" value={expectedCost} placeholder="0"
                         onChange={(e) => setExpectedCost(digitsOnly(e.target.value))} />
                  <span>ل.س</span>
                </div>
              </div>
              {/* حسم الطبيب: الكلفة فوق هي الكاملة قبل الحسم */}
              <DiscountInput id="np-disc" cost={expectedCost} value={discount} onChange={setDiscount}
                hint="إن حسمت الجهة (طبيب، مركز، مشفى…) مبلغاً للجمعية فاكتبيه هنا، وإلا فاتركيه — يستطيع المجلس إضافته." />
            </div>
          </Step>

          {/* 4 — الأوراق (بالتعديل: من صفحة الطلب) */}
          {editing ? (
            <Step n={4} title="الأوراق">
              <p className="er-note">الأوراق تُضاف أو تُحذف من صفحة الطلب: افتحي الورقة واضغطي «🗑 مسح».</p>
            </Step>
          ) : (
            <Step n={4} done={steps.files} optional title="الأوراق" hint="تقارير طبية، وصفات، فواتير — كل ورقة تُحفظ مع المسودة لحظة إضافتها">
              <div className="nr-drop">
                <button type="button" className="nr-src" disabled={uploading} onClick={() => fileInput.current?.click()}>
                  <span className="nr-src-ico" aria-hidden="true">📎</span>
                  <b>{uploading ? 'جارٍ الرفع…' : 'من الكمبيوتر'}</b>
                  <small>صور أو PDF</small>
                </button>
                <input ref={fileInput} type="file" multiple accept="image/*,.pdf" hidden onChange={addFiles} />
                <button type="button" className="nr-src" disabled={!familyId}
                        title={familyId ? undefined : 'اختاري العائلة أوّلاً'}
                        onClick={async () => {
                          setErr(null)
                          try { await draft.ensure(); setCapturing(true) } catch (x) { setErr(x.message) }
                        }}>
                  <span className="nr-src-ico" aria-hidden="true">📱</span>
                  <b>تصوير بالموبايل</b>
                  <small>{familyId ? 'امسحي الرمز بكاميرا الموبايل' : 'بعد اختيار العائلة'}</small>
                </button>
              </div>
              {draftFiles.length > 0 && (
                <ul className="nr-files">
                  {draftFiles.map((f) => (
                    <li key={f.id}>
                      <span aria-hidden="true">{/\.pdf$/i.test(f.original_name || '') ? '📄' : '🖼'}</span>
                      <span className="nr-fname" title={f.original_name}>{f.original_name}</span>
                      <button type="button" onClick={() => removeFile(f)} title="إزالة" aria-label={`إزالة ${f.original_name}`}>×</button>
                    </li>
                  ))}
                </ul>
              )}
            </Step>
          )}

          {editing && (
            <Step n={5} done={!!reason.trim()} title={<>سبب التعديل <span className="er-req">إجباري</span></>} className="er-reason">
              <textarea id="er-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required
                placeholder="مثلاً: كُتبت الكلفة خطأً — في ورقة المشفى 450,000 لا 540,000" />
            </Step>
          )}
        </div>

        {/* الملخّص: ثابت جنب النموذج، فيه زر التقديم وما ينقص */}
        <aside className="nr-side">
          <div className="card nr-sum">
            <h3>ملخّص الطلب</h3>
            <dl>
              <dt>العائلة</dt>
              <dd>{familyObj ? <>{familyObj.head_name} <small>ملف <span className="num">{familyObj.file_number}</span></small></> : <i>لم تُختر</i>}</dd>
              <dt>المستفيدون</dt>
              <dd>{people.length ? people.map((m) => m.name).join('، ') : <i>لم يُحدَّد أحد</i>}</dd>
              <dt>النوع</dt>
              <dd>{AID_TYPES[aidType]}</dd>
              {partyId && <><dt>الجهة</dt><dd>{parties.find((p) => String(p.id) === String(partyId))?.name}</dd></>}
              {po.serviceName && <><dt>الخدمة</dt><dd>{po.serviceName}</dd></>}
              <dt>الكلفة</dt>
              <dd className="num">{Number(expectedCost) > 0 ? fmtMoney(expectedCost) : <i>لم تُكتب</i>}</dd>
              {Number(discount) > 0 && <><dt>حسم الجمعية</dt><dd className="num nr-minus">− {fmtMoney(discount)}</dd></>}
              {net != null && Number(discount) > 0 && !discountBad && <><dt>بعد الحسم</dt><dd className="num nr-net">{fmtMoney(net)}</dd></>}
              {!editing && <><dt>الأوراق</dt><dd>{draftFiles.length ? `${draftFiles.length} ${draftFiles.length === 1 ? 'ورقة' : draftFiles.length === 2 ? 'ورقتان' : 'أوراق'}` : <i>لا شيء بعد</i>}</dd></>}
            </dl>
            {missing.length > 0 && (
              <div className="nr-missing">
                <b>{editing ? 'ينقص للحفظ:' : 'ينقص للتقديم:'}</b>
                <ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul>
              </div>
            )}
            {err && <p className="error nr-err">{err}</p>}
            <button type="submit" className="nr-submit" disabled={!canSubmit}>
              {editing ? (busy ? 'جارٍ الحفظ…' : '✓ حفظ التعديل') : (busy ? 'جارٍ التقديم…' : '✓ تقديم الطلب')}
            </button>
            <button type="button" className="ghost nr-leave" onClick={() => leave(editing ? `/requests/${editId}` : '/requests')}>
              {editing ? 'رجوع بلا حفظ' : draft.id ? 'خروج — المسودة محفوظة' : 'إلغاء'}
            </button>
            {!editing && draft.id && <div className="nr-del"><DeleteDraft draft={draft} onDone={() => leave('/requests')} /></div>}
          </div>
        </aside>
      </form>
      {po.comparing && <PriceCompare po={po} serviceId={serviceId} partyId={partyId} />}
      {addingParty && (
        <PartyDialog onClose={() => setAddingParty(false)}
          onSaved={async (p) => { setAddingParty(false); await loadParties(); po.switchParty(String(p.id)) }} />
      )}
      {capturing && draft.id && (
        <PhoneCapture draftId={draft.id}
          onChange={() => draft.reloadFiles()} onClose={() => { draft.reloadFiles(); setCapturing(false) }} />
      )}
    </>
  )
}

// قسم مرقّم: الرقم بيصير ✓ لما يكتمل. برّا المكوّن كي ما تنعاد تركيب الخانات مع كل حرف
const Step = ({ n, done, title, hint, optional, children, className = '' }) => (
  <section className={`card nr-sec ${className}`}>
    <header className="nr-sec-head">
      <span className={`nr-step${done ? ' done' : ''}`} aria-hidden="true">{done ? '✓' : n}</span>
      <div>
        <h3>{title}{optional && <span className="nr-opt">اختياري</span>}</h3>
        {hint && <p>{hint}</p>}
      </div>
    </header>
    {children}
  </section>
)


// حالة الحفظ جنب عنوان النموذج: «محفوظ كمسودة ✓ 13:05» / «جارٍ الحفظ…» / «ما انحفظ»
function DraftStatus({ draft }) {
  if (draft.state === 'error') return <span className="nr-saved err">⚠ لم يُحفظ — تحقّقي من الإنترنت، سنعيد المحاولة</span>
  if (draft.state === 'saving') return <span className="nr-saved busy">جارٍ الحفظ…</span>
  if (draft.savedAt) return <span className="nr-saved">✓ محفوظ كمسودة · {fmtDraftTime(draft.savedAt)}</span>
  return null
}

function DeleteDraft({ draft, onDone }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!asking) return <button type="button" className="ghost danger-text" onClick={() => setAsking(true)}>🗑 حذف المسودة</button>
  return (
    <span className="rd-confirm">
      تُحذف مع أوراقها؟
      <button type="button" className="danger" disabled={busy}
        onClick={async () => { setBusy(true); try { await draft.remove(); onDone() } finally { setBusy(false) } }}>نعم، احذفيها</button>
      <button type="button" className="ghost" onClick={() => setAsking(false)}>لا</button>
    </span>
  )
}
