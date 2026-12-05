import { useEffect, useMemo, useRef, useState } from 'react'
import FamilyCombobox from '../components/FamilyCombobox.jsx'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, AID_TYPES, PARTY_KINDS, RELATIONS, SERVICE_UNITS, fmtMoney } from '../api.js'
import Combobox, { byNameAr } from '../components/Combobox.jsx'
import PartyDialog from '../components/PartyDialog.jsx'
import DiscountInput from '../components/DiscountInput.jsx'
import PhoneCapture from '../components/PhoneCapture.jsx'
import { useRole } from '../RoleContext.jsx'
import useDraft, { fmtDraftTime } from '../useDraft.js'

// صفحة تقديم طلب مساعدة جديد — يدعم ?family=<id> للقدوم من صفحة العائلة
// ونفسها «تعديل الطلب» على /requests/:id/edit: معبّاة من الطلب، العيلة مقفلة، بلا مسودة،
// والسبب إجباري (request-edit.js) — مفتوح لحدّ ما ينزل القرار (جلسات المجلس 2026-12-04).
export default function NewRequest() {
  const { role } = useRole()
  const navigate = useNavigate()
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
  const [files, setFiles] = useState([])
  // صور الموبايل (QR): الجلسة تبقى طول النموذج، وصورها تصير مرفقات لما ينحفظ الطلب
  const [capture, setCapture] = useState(null)        // { id }
  const [captured, setCaptured] = useState([])
  const [capturing, setCapturing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const fileInput = useRef(null)
  // الكلفة المتوقعة من الكتالوج
  const [catalog, setCatalog] = useState({ diseases: [], services: [] })
  const [diseaseId, setDiseaseId] = useState('')
  const [serviceId, setServiceId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [expectedCost, setExpectedCost] = useState('')
  const [costTouched, setCostTouched] = useState(false)
  // حسم الطبيب (اختياري): من ورقة التسعيرة — المجلس يقدر يضيفه أو يعدّله عند القرار
  const [discount, setDiscount] = useState('')
  // الجهة المقترحة: المريض غالباً جاء من المشفى ومعه السعر — تُثبَّت بعد القرار
  const [parties, setParties] = useState([])
  const [partyId, setPartyId] = useState('')
  const [addingParty, setAddingParty] = useState(false)
  const loadParties = () => api.parties().then((d) => setParties(d.parties)).catch(() => {})

  useEffect(() => { api.catalog().then(setCatalog); loadParties() }, [])
  // تعديل: نعبّي النموذج من الطلب. الكلفة «ملموسة» كي لا يكتب فوقها سعر الكتالوج.
  useEffect(() => {
    if (!editing) return
    api.request(editId).then((r) => {
      setOrig(r)
      setFamilyObj({ id: r.family_id, file_number: r.file_number, head_name: r.head_name })
      setFamilyId(String(r.family_id))
      setSelected(r.beneficiaries.map((b) => b.id))
      setAidType(r.aid_type)
      setDescription(r.description || '')
      setServiceId(r.service_id ? String(r.service_id) : '')
      setQuantity(r.quantity || 1)
      setExpectedCost(r.expected_cost != null ? String(Number(r.expected_cost)) : '')
      setCostTouched(true)
      setPartyId(r.party_id ? String(r.party_id) : '')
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

  // حفظ تلقائي للمسودة (الملفات لا تُحفظ — يعاد إرفاقها عند الاستعادة)
  const draftState = useMemo(
    () => ({ familyId, selected, aidType, description, diseaseId, serviceId, quantity, expectedCost, costTouched, partyId, discount }),
    [familyId, selected, aidType, description, diseaseId, serviceId, quantity, expectedCost, costTouched, partyId, discount])
  const { savedAt, restored, clearDraft } = useDraft(
    editing ? null : 'draft:new-request',
    draftState,
    (d) => {
      setFamilyId(d.familyId || '')
      setSelected(d.selected || [])
      setAidType(d.aidType || 'treatment')
      setDescription(d.description || '')
      setDiseaseId(d.diseaseId || '')
      setServiceId(d.serviceId || '')
      setQuantity(d.quantity || 1)
      setExpectedCost(d.expectedCost || '')
      setCostTouched(d.costTouched || false)
      setPartyId(d.partyId || '')
      setDiscount(d.discount || '')
    },
    (s) => !s.familyId && !s.description.trim() && s.selected.length === 0,
  )

  // اختيار عائلة مختلفة يُفرغ المستفيدين المحددين (وليس عند استعادة المسودة)
  const prevFamily = useRef(familyId)
  useEffect(() => {
    if (prevFamily.current && familyId !== prevFamily.current) setSelected([])
    prevFamily.current = familyId
  }, [familyId])

  const visibleServices = useMemo(
    () => catalog.services.filter((s) => (s.is_active || String(s.id) === serviceId) && (!diseaseId || String(s.disease_id) === diseaseId)),
    [catalog.services, diseaseId, serviceId])
  const service = catalog.services.find((s) => String(s.id) === serviceId)

  // سعر × كمية تلقائياً ما لم يعدّل الموظف الكلفة يدوياً
  useEffect(() => {
    if (!costTouched)
      setExpectedCost(service ? String(Number(service.unit_price) * (Number(quantity) || 1)) : '')
  }, [service, quantity, costTouched])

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

  const addFiles = (e) => {
    // نلتقط الملفات فوراً: FileList حيّ ومرتبط بالحقل، وتفريغ الحقل أدناه
    // يُفرغه قبل أن تنفّذ React دالة التحديث المؤجّلة
    const picked = Array.from(e.target.files || [])
    setFiles((f) => [...f, ...picked])
    e.target.value = ''
  }
  const removeFile = (i) => setFiles((f) => f.filter((_, idx) => idx !== i))

  const submit = async (e) => {
    e.preventDefault()
    setErr(null); setBusy(true)
    if (editing) {
      try {
        await api.updateRequest(editId, {
          aid_type: aidType, description, beneficiary_ids: selected,
          service_id: serviceId ? Number(serviceId) : null,
          quantity: Number(quantity) || 1,
          expected_cost: expectedCost === '' ? null : Number(expectedCost),
          party_id: partyId ? Number(partyId) : null,
          provider_discount: Number(discount) > 0 ? Number(discount) : null,
          reason,
        })
        navigate(`/requests/${editId}`)
      } catch (e) { setErr(e.message); setBusy(false) }
      return
    }
    try {
      const created = await api.addRequest({
        family_id: Number(familyId),
        aid_type: aidType,
        description,
        beneficiary_ids: selected,
        ...(serviceId ? { service_id: Number(serviceId) } : {}),
        quantity: Number(quantity) || 1,
        ...(expectedCost ? { expected_cost: Number(expectedCost) } : {}),
        ...(partyId ? { party_id: Number(partyId) } : {}),
        ...(Number(discount) > 0 ? { provider_discount: Number(discount) } : {}),
        ...(capture?.id && captured.length ? { capture_session_id: capture.id } : {}),
      }, files)
      clearDraft()
      navigate(`/requests/${created.id}`)
    } catch (e) { setErr(e.message); setBusy(false) }
  }

  return (
    <>
      {editing ? (
        <>
          <h2>تعديل الطلب {orig.id} — ملف {orig.file_number}</h2>
          <p className="subtitle">
            <Link className="plain" to={`/requests/${editId}`}>← رجوع للطلب بلا حفظ</Link>
            {' · '}صحّحي اللي غلط واكتبي السبب تحت — كل تعديل بينكتب بسجلّ الطلب
          </p>
        </>
      ) : (
        <>
          <h2>تقديم طلب مساعدة جديد</h2>
          <p className="subtitle">
            <Link className="plain" to="/requests">← عودة إلى الطلبات</Link>
            {' · '}يُحفظ النموذج تلقائياً كمسودة — الرجوع بالخطأ لا يُضيع شيئاً
          </p>
        </>
      )}

      {restored && (
        <div className="draft-bar">
          📝 استُعيدت مسودة محفوظة تلقائياً {savedAt && `(آخر حفظ ${fmtDraftTime(savedAt)})`} — لم يضِع شيء.
          {files.length === 0 && ' أعد إرفاق الملفات إن وُجدت (لا تُحفظ في المسودة).'}
          <button type="button" onClick={() => { clearDraft(); navigate(0) }}>تجاهل المسودة والبدء من جديد</button>
        </div>
      )}

      <form onSubmit={submit}>
        {/* 1 — بيانات الطلب */}
        <div className="card">
          <h3 style={{ justifyContent: 'space-between' }}>
            1 · بيانات الطلب
            {savedAt && !restored && <span className="draft-saved">يُحفظ تلقائياً ✓ {fmtDraftTime(savedAt)}</span>}
          </h3>
          <div className="inline" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <div className="field" style={{ minWidth: 280 }}>
              <label>العائلة (الملف)</label>
              {editing ? (
                <div className="er-family" title="العيلة ما بتتغيّر بالتعديل — إذا الطلب على ملف غلط، ألغيه وقدّميه عالملف الصح">
                  ملف {orig.file_number} — {orig.head_name} <span>🔒</span>
                </div>
              ) : (
                <FamilyCombobox value={familyObj} autoFocus
                  onChange={(fam) => { setFamilyObj(fam); setFamilyId(fam ? String(fam.id) : ''); setSelected([]) }} />
              )}
            </div>
            <div className="field">
              <label>نوع المساعدة</label>
              <select value={aidType} onChange={(e) => setAidType(e.target.value)}>
                {Object.entries(AID_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="field" style={{ flex: 1, minWidth: 280 }}>
              <label>وصف الطلب</label>
              <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)}
                        placeholder="المريض مصاب بـ… / أرجو مساعدتي في…" required />
            </div>
          </div>
        </div>

        {/* 2 — المستفيدون */}
        <div className="card">
          <h3>2 · المستفيدون — فرد أو أكثر</h3>
          {!familyId && <p className="empty">اختر العائلة أولاً لعرض أفرادها</p>}
          {familyId && membersFor !== String(familyId) && <p className="empty">جارٍ تحميل الأفراد…</p>}
          {familyId && membersFor === String(familyId) && members.length === 0 && <p className="empty">لا أفراد مسجّلين على هذا الملف</p>}
          {members.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              {members.map((m) => (
                <label key={m.id}
                       style={{
                         display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 600,
                         padding: '8px 14px', borderRadius: 10, cursor: 'pointer',
                         border: `1.5px solid ${selected.includes(m.id) ? 'var(--brand-500)' : 'var(--grid)'}`,
                         background: selected.includes(m.id) ? 'var(--primary-soft)' : 'transparent',
                       }}>
                  <input type="checkbox" style={{ minWidth: 'auto' }}
                         checked={selected.includes(m.id)} onChange={() => toggle(m.id)} />
                  {m.name}
                  <span style={{ color: 'var(--muted)', fontWeight: 500 }}>({RELATIONS[m.relation]})</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* 3 — الجهة والكلفة المتوقعة */}
        <div className="card">
          <h3>3 · الجهة والكلفة المتوقعة <span style={{ fontWeight: 500, fontSize: 12, color: 'var(--muted)' }}>(الكلفة أساس قرار المجلس وحسابات الخزينة)</span></h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', marginBottom: 12 }}>
            <div className="field" style={{ minWidth: 280 }}>
              <label htmlFor="np-party">الجهة التي سيُحوَّل إليها (إن كانت معروفة)</label>
              <Combobox id="np-party" value={partyId} onChange={setPartyId} placeholder="— لم تُحدَّد بعد —"
                emptyText="لا جهات بعد — أضف واحدة"
                options={[{ value: '', label: '— لم تُحدَّد بعد —' },
                  ...parties.filter((p) => p.is_active).sort(byNameAr)
                    .map((p) => ({ value: String(p.id), label: p.name, meta: PARTY_KINDS[p.kind] }))]} />
            </div>
            <button type="button" className="ghost" style={{ marginBottom: 2 }} onClick={() => setAddingParty(true)}>＋ جهة جديدة</button>
            <span style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
              مقترحة — يثبّتها موظف الإدخال بعد قرار المجلس، ويمكن تغييرها حينها.
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div className="field">
              <label>المرض</label>
              <select value={diseaseId} onChange={(e) => { setDiseaseId(e.target.value); setServiceId(''); setCostTouched(false) }}>
                <option value="">— الكل —</option>
                {catalog.diseases.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label>الخدمة (عملية / دواء / جلسة)</label>
              <select value={serviceId} onChange={(e) => { setServiceId(e.target.value); setCostTouched(false) }}>
                <option value="">— بدون خدمة من الكتالوج —</option>
                {visibleServices.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} — {fmtMoney(s.unit_price)} / {SERVICE_UNITS[s.unit]}</option>
                ))}
              </select>
            </div>
            {service && service.unit !== 'once' && (
              <div className="field">
                <label>{service.unit === 'month' ? 'عدد الأشهر' : 'عدد الجلسات'}</label>
                <input type="number" min="1" style={{ width: 110, minWidth: 0 }} value={quantity}
                       onChange={(e) => { setQuantity(e.target.value); setCostTouched(false) }} />
              </div>
            )}
            <div className="field">
              <label>الكلفة المتوقعة (ل.س) — قابلة للتعديل</label>
              <input type="number" min="0" value={expectedCost}
                     onChange={(e) => { setExpectedCost(e.target.value); setCostTouched(true) }} />
            </div>
            {expectedCost && <span className="badge blue" style={{ marginBottom: 8 }}>≈ {fmtMoney(expectedCost)}</span>}
          </div>
          {/* حسم الطبيب: الكلفة فوق هي الكاملة قبل الحسم */}
          <DiscountInput id="np-disc" cost={expectedCost} value={discount} onChange={setDiscount}
            hint="إذا الطبيب أو المشفى حسم شي للجمعية، اكتبيه هون. إذا ما بتعرفي، اتركيه — المجلس بيقدر يضيفه." />
        </div>

        {/* 4 — المرفقات (بالتعديل: من صفحة الطلب) */}
        {editing ? (
          <div className="card">
            <h3>4 · المرفقات</h3>
            <p className="er-note">المرفقات بتنزاد أو بتنمسح من صفحة الطلب: افتحي الورقة الغلط واكبسي «🗑 مسح».</p>
          </div>
        ) : (
        <div className="card">
          <h3>4 · المرفقات — تقارير طبية، وصفات، فواتير</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <button type="button" className="ghost" style={{ padding: '8px 16px', fontSize: 13 }}
                    onClick={() => fileInput.current?.click()}>
              📎 إضافة ملفات…
            </button>
            <input ref={fileInput} type="file" multiple accept="image/*,.pdf"
                   style={{ display: 'none' }} onChange={addFiles} />
            <button type="button" className="ghost" style={{ padding: '8px 16px', fontSize: 13 }}
                    disabled={!familyId} title={familyId ? undefined : 'اختاري العائلة أوّلاً'}
                    onClick={() => setCapturing(true)}>
              📱 صوّري بالموبايل
            </button>
            {captured.map((f, i) => (
              <span key={`c${f.id}`} className="file-chip">📷 صورة {i + 1} من الموبايل</span>
            ))}
            {files.map((f, i) => (
              <span key={i} className="file-chip">
                {f.name}
                <button type="button" onClick={() => removeFile(i)} title="إزالة">×</button>
              </span>
            ))}
            {files.length === 0 && captured.length === 0 && <span style={{ fontSize: 12, color: 'var(--muted)' }}>لم تُضف ملفات بعد — تُرفع مع الطلب بعملية واحدة</span>}
          </div>
        </div>
        )}

        {editing && (
          <div className="card er-reason">
            <h3>5 · ليش عم تعدّلي؟ <span className="er-req">إجباري</span></h3>
            <textarea id="er-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required
              placeholder="مثلاً: كتبت الكلفة غلط — بورقة المشفى 450,000 مش 540,000" />
          </div>
        )}

        {/* التقديم */}
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 30 }}>
          <button type="submit" disabled={busy || !familyId || selected.length === 0 || (Number(discount) > 0 && !(Number(discount) <= Number(expectedCost))) || (editing && !reason.trim())} style={{ padding: '12px 32px', fontSize: 15 }}>
            {editing ? (busy ? 'جارٍ الحفظ…' : '✓ حفظ التعديل') : (busy ? 'جارٍ التقديم…' : '✓ تقديم الطلب')}
          </button>
          <button type="button" className="ghost" onClick={() => navigate(editing ? `/requests/${editId}` : '/requests')}>{editing ? 'رجوع بلا حفظ' : 'إلغاء'}</button>
          {editing && !reason.trim() && <span style={{ fontSize: 12.5, color: 'var(--status-pending)' }}>اكتبي سبب التعديل</span>}
          {!familyId && <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>اختر العائلة للمتابعة</span>}
          {familyId && selected.length === 0 && <span style={{ fontSize: 12.5, color: 'var(--status-pending)' }}>حدّد مستفيداً واحداً على الأقل</span>}
          {err && <span className="error" style={{ margin: 0 }}>{err}</span>}
        </div>
      </form>
      {addingParty && (
        <PartyDialog onClose={() => setAddingParty(false)}
          onSaved={async (p) => { setAddingParty(false); await loadParties(); setPartyId(String(p.id)) }} />
      )}
      {capturing && (
        <PhoneCapture familyId={familyId} session={capture} onSession={setCapture}
          onChange={setCaptured} onClose={(f) => { setCaptured(f); setCapturing(false) }} />
      )}
    </>
  )
}
