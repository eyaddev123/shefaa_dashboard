import { useEffect, useState } from 'react'
import { useDialogs } from '../dialogs.jsx'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, todayLocal, RELATIONS } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import StudyAssets, { toBody, toDraft } from '../components/family/StudyAssets.jsx'
import {
  HOUSING_OWNERSHIP, CONDITIONS, FURNITURE, CHILD_RELATIONS,
  ageOf, fmtAmount, fmtYmd, parseAmount, workText, firstName, sortMembers,
} from '../family-file.js'
import MoneyHint from '../components/MoneyHint.jsx'

// ═══ الدراسة الاجتماعية — من ورقة لجنة الدراسة ═══
// اللي بالملف أصلاً يظهر جاهزاً (شغل رب الأسرة، الأولاد المنتجون، موارد الأسرة)،
// والموظفة تكتب الجديد فقط. كل دراسة لقطةٌ بتاريخها؛ الجديدة لا تمسح القديمة.
// /families/:id/study/new  ⇒ دراسة جديدة · /social-studies/:sid/edit ⇒ تعديل (العرض صار StudyView على /social-studies/:sid — 12-11)

// NUMERIC من pg يصل «300000.00» — في الخانة يظهر 300000
const asField = (v) => (v == null ? '' : /^\d+\.0+$/.test(String(v)) ? String(Number(v)) : String(v))
const blankStudy = () => ({
  study_date: todayLocal(), housing_ownership: '', rent_amount: '', rooms_count: '', families_count: '1',
  house_condition: '', facilities_condition: '', furniture_condition: '', house_notes: '',
  other_notes: '', patient_needs: '', committee_proposal: '', proposed_percentage: '',
  committee_member_1: '', committee_member_2: '',
})
// «منتج» = ابن/ابنة يعمل: له أجر، أو مهنة وعمره 18 فأكثر (الطالب القاصر ليس منتجاً).
// «لا يعمل» صراحةً ليس منتجاً ولو بقي له أجرٌ قديم.
const isProductive = (m) => CHILD_RELATIONS.has(m.relation) && m.employment_status !== 'not_working' &&
  (Number(m.monthly_wage) > 0 || (!!m.occupation && (ageOf(m.birth_year) ?? 0) >= 18))
// «الأولاد الكبار» (children-help 2026-12-11، قرار المستخدم: «كل الولاد الكبار»): كل ابن/بنت
// عمره 18 فأكثر — ساكن معهم أو لحاله، بيشتغل أو لا — والمنتج ولو ما انعرف عمره. المتوفى لا.
const isGrownChild = (m) => CHILD_RELATIONS.has(m.relation) && !m.is_deceased &&
  ((ageOf(m.birth_year) ?? 0) >= 18 || isProductive(m))
const HELPS = { yes: 'بيساعد', no: 'ما بيساعد أبداً' }
const HELPS_F = { yes: 'بتساعد', no: 'ما بتساعد أبداً' }
const personDraft = (m) => ({
  lives_separately: !!m.lives_separately,
  helps_parents: m.helps_parents || '',
  help_percent: m.help_percent == null ? '' : String(m.help_percent),
})

function Seg({ label, value, options, onChange, name }) {
  return (
    <div className="field">
      <span className="ff-lbl" id={`${name}-l`}>{label}</span>
      <div className="ff-seg" role="group" aria-labelledby={`${name}-l`}>
        {Object.entries(options).map(([k, v]) => (
          <button key={k} type="button" aria-pressed={value === k} className={value === k ? 'on' : ''}
                  onClick={() => onChange(value === k ? '' : k)}>{v}</button>
        ))}
      </div>
    </div>
  )
}

export default function SocialStudy() {
  const { id: familyParam, sid } = useParams()
  // «تصحيح» لدراسة مقفولة (12-11): /families/:id/study/new?from=<sid> ⇒ دراسة جديدة معبّاية بكل شي من القديمة
  const fromSid = useSearchParams()[0].get('from')
  const navigate = useNavigate()
  // بعد الحفظ/الحذف/«بعدين» منرجع لمطرح ما إجت منه (ملف العيلة أو صفحة الطلب) بدل ما نفتح صفحة جديدة،
  // وإلا «رجوع» بالمتصفّح بيرجّع لنموذج الدراسة. بتاب جديد (ما في قبل) منبدّل النموذج بملف العيلة.
  const leave = (fallback) => (window.history.state?.idx > 0 ? navigate(-1) : navigate(fallback, { replace: true }))
  const { role } = useRole()
  const dlg = useDialogs()
  const [family, setFamily] = useState(null)
  const [study, setStudy] = useState(null)          // الدراسة المحفوظة (للتعديل)
  const [fromStudy, setFromStudy] = useState(null)  // الدراسة المقفولة يلّي عم نصحّحها
  const [form, setForm] = useState(blankStudy)
  const [people, setPeople] = useState({})          // person_id ⇒ { lives_separately, helps_parents, help_percent }
  const [smokers, setSmokers] = useState([])
  // «في بنت بتساعد؟»: البنات ما بيبيّنوا لحالهن (12-11) — بتنضاف وحدة وحدة بالزر
  const [shownDaughters, setShownDaughters] = useState([])
  const [pickDaughter, setPickDaughter] = useState(false)
  // المساعدات والأملاك (study-assets): سطور هالدراسة، وسطور الماضية للمقارنة
  const [lists, setLists] = useState({ resources: [], properties: [] })
  const [base, setBase] = useState({ resources: [], properties: [] })
  const [baseLabel, setBaseLabel] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [loadErr, setLoadErr] = useState(null)

  useEffect(() => {
    (async () => {
      try {
        if (sid) {
          const s = await api.socialStudy(sid)
          const f = await api.family(s.family_id)
          setStudy(s); setFamily(f)
          const fill = blankStudy()
          for (const k of Object.keys(fill)) if (s[k] != null) fill[k] = asField(s[k])
          fill.study_date = s.study_ymd
          if (s.proposed_percentage != null) fill.proposed_percentage = String(Number(s.proposed_percentage))
          setForm(fill)
          // اللي بالدراسة بلقطتهم، والكبار اللي ما كانوا فيها (دراسة قبل children-help) بحالهم الحالي
          setPeople({
            ...Object.fromEntries(f.members.filter(isGrownChild).map((m) => [String(m.id), personDraft({ lives_separately: m.lives_separately })])),
            ...Object.fromEntries(s.members.map((m) => [String(m.person_id), personDraft(m)])),
          })
          setSmokers(s.smoker_ids || [])
          setLists({ resources: s.resources.map((r) => toDraft(r, 'resource')), properties: s.properties.map((r) => toDraft(r, 'property')) })
          setBase({ resources: s.base_resources, properties: s.base_properties })
          const i = (f.studies || []).findIndex((x) => String(x.id) === String(s.id))
          setBaseLabel(i >= 0 ? f.studies[i + 1]?.study_ymd || null : null)
        } else if (fromSid) {
          // من «تصحيح» منوصل لنفس المكوّن (React بيعيد استعماله) — الدراسة المقفولة لازم تفضى من الحالة
          setStudy(null)
          const s = await api.socialStudy(fromSid)
          const f = await api.family(familyParam)
          if (String(s.family_id) !== String(f.id)) throw new Error('الدراسة مش لهالعيلة')
          setFamily(f); setFromStudy(s)
          // كل شي من القديمة إلا التاريخ (اليوم)
          const fill = blankStudy()
          for (const k of Object.keys(fill)) if (k !== 'study_date' && s[k] != null) fill[k] = asField(s[k])
          if (s.proposed_percentage != null) fill.proposed_percentage = String(Number(s.proposed_percentage))
          setForm(fill)
          setPeople({
            ...Object.fromEntries(f.members.filter(isGrownChild).map((m) => [String(m.id), personDraft({ lives_separately: m.lives_separately })])),
            ...Object.fromEntries(s.members.filter((m) => f.members.some((x) => String(x.id) === String(m.person_id)))
              .map((m) => [String(m.person_id), personDraft(m)])),
          })
          setSmokers((s.smoker_ids || []).filter((pid) => f.members.some((x) => String(x.id) === String(pid))))
          setLists({ resources: s.resources.map((r) => toDraft(r, 'resource', { copy: true })),
            properties: s.properties.map((r) => toDraft(r, 'property', { copy: true })) })
          setBase({ resources: s.resources, properties: s.properties })
          setBaseLabel(s.study_ymd)
        } else {
          setStudy(null); setFromStudy(null)
          const f = await api.family(familyParam)
          setFamily(f)
          // نسخة عن مساعدات وأملاك آخر دراسة — الموظفة تعدّل ما تغيّر
          setLists({ resources: (f.resources || []).map((r) => toDraft(r, 'resource', { copy: true })),
            properties: (f.properties || []).map((r) => toDraft(r, 'property', { copy: true })) })
          setBase({ resources: f.resources || [], properties: f.properties || [] })
          setBaseLabel(f.studies?.[0]?.study_ymd || null)
          setPeople(Object.fromEntries(f.members.filter(isGrownChild).map((m) => [String(m.id), personDraft({ lives_separately: m.lives_separately })])))
          // الدراسة السابقة تُعبّئ السكن والأملاك — الموظفة تعدّل ما تغيّر
          if (f.studies?.[0]) {
            const prev = await api.socialStudy(f.studies[0].id)
            setForm((x) => ({
              ...x,
              ...Object.fromEntries(['housing_ownership', 'rent_amount', 'rooms_count', 'families_count',
                'house_condition', 'facilities_condition', 'furniture_condition']
                .filter((k) => prev[k] != null).map((k) => [k, asField(prev[k])])),
            }))
          }
        }
      } catch (e) { setLoadErr(e.message) }
    })()
  }, [familyParam, sid, fromSid])

  if (loadErr) return <div className="card"><p className="error">{loadErr}</p></div>
  if (!family) return <p className="empty">جارٍ التحميل…</p>
  // المقفلة (انبنى عليها قرار مجلس) تُقرأ ولا تُعدَّل
  const locked = !!study?.locked_at
  const canEdit = role === 'officer' && !locked

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const setVal = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const setPerson = (pid, k, v) => setPeople((p) => ({ ...p, [pid]: { ...p[pid], [k]: v } }))
  const toggleSmoker = (pid) => setSmokers((s) => (s.includes(pid) ? s.filter((x) => x !== pid) : [...s, pid]))

  const byId = new Map(family.members.map((m) => [String(m.id), m]))
  const head = family.members.find((m) => m.is_head)
  // في التعديل: من كانوا بالدراسة بلقطتهم + الكبار اللي ما كانوا فيها؛ في الجديدة: الكبار الحاليون
  const inStudy = new Set((study?.members || []).map((m) => String(m.person_id)))
  // الشباب قبل البنات، والأكبر أوّل (ترتيب الأفراد 12-11)
  const grown = sortMembers([
    ...(study?.members || []).map((m) => ({ ...byId.get(String(m.person_id)), ...m, id: String(m.person_id) })),
    ...family.members.filter((m) => isGrownChild(m) && !inStudy.has(String(m.id))).map((m) => ({ ...m, id: String(m.id) })),
  ])
  const rentApplies = form.housing_ownership === 'rent'
  // السكن من نافذة الفرد (مش من هون، 12-11) — القيمة الحالية بملف العيلة
  const separate = (m) => !!(byId.get(String(m.id))?.lives_separately ?? m.lives_separately)
  // الشباب بيبيّنوا لحالهن؛ البنت بس إذا مكتوب إنها بتساعد/ما بتساعد، أو انضافت بالزر
  const shownGrown = grown.filter((m) => m.relation !== 'daughter' || people[m.id]?.helps_parents || shownDaughters.includes(m.id))
  const moreDaughters = grown.filter((m) => !shownGrown.includes(m))

  const save = async () => {
    setErr(null); setBusy(true)
    const body = {
      ...form,
      rent_amount: rentApplies ? parseAmount(form.rent_amount) : null,
      members: grown.map((m) => {
        const p = people[m.id] || {}
        return {
          person_id: m.id,
          lives_separately: separate(m),
          // المبلغ القديم (قبل children-help) بيضلّ متل ما هو — ما عاد ينكتب من هون
          monthly_support: m.monthly_support ?? null,
          helps_parents: p.helps_parents || null,
          help_percent: p.helps_parents === 'yes' && String(p.help_percent ?? '').trim() !== '' ? p.help_percent : null,
        }
      }),
      smoker_ids: smokers,
      resources: lists.resources.map((r) => toBody(r, 'resource')),
      properties: lists.properties.map((r) => toBody(r, 'property')),
    }
    try {
      if (study) await api.updateSocialStudy(study.id, { ...body, version: study.version })
      else await api.addSocialStudy(family.id, fromStudy ? { ...body, corrects_study_id: fromStudy.id } : body)
      leave(`/families/${family.id}?tab=study`)
    } catch (e) { setErr(e.message); setBusy(false) }
  }

  const remove = async () => {
    const reason = await dlg.prompt({
      title: `حذف دراسة ${fmtYmd(study.study_ymd)}`,
      body: 'للدراسة اللي انعملت بالغلط. بتختفي من الملف وبتضل محفوظة بسجل التعديلات مع السبب.',
      placeholder: 'مثلاً: انعملت مرتين', confirmLabel: 'حذف الدراسة', danger: true, required: true,
    })
    if (!reason || !reason.trim()) return
    try { await api.deleteSocialStudy(study.id, reason.trim()); leave(`/families/${family.id}?tab=study`) }
    catch (e) { await dlg.alert({ title: 'ما انحذفت', body: e.message }) }
  }

  return (
    <div className="ff-page">
      <div className="ff-head">
        <div>
          <p className="subtitle" style={{ margin: 0 }}>
            <Link className="plain" to="/families">ملفات العائلات</Link> ‹{' '}
            <Link className="plain" to={`/families/${family.id}`}>{family.file_number} — {family.head_name}</Link> ‹{' '}
            {study ? `دراسة ${fmtYmd(study.study_ymd)}` : fromStudy ? `تصحيح دراسة ${fmtYmd(fromStudy.study_ymd)}` : 'دراسة جديدة'}
          </p>
          <h2 style={{ margin: '2px 0 0' }}>الدراسة الاجتماعية</h2>
          <p className="subtitle" style={{ margin: 0 }}>من ورقة لجنة الدراسة — اللي بالملف أصلاً ظاهر جاهز، بتكتبي بس الجديد</p>
        </div>
        {canEdit && (
          <div className="ff-actions">
            {study && <button type="button" className="ghost" style={{ color: 'var(--status-bad)' }} onClick={remove}>حذف الدراسة</button>}
            <button type="button" className="ghost" onClick={() => leave(`/families/${family.id}`)}>{study ? 'رجوع' : 'بعدين'}</button>
            <button type="button" disabled={busy} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ الدراسة'}</button>
          </div>
        )}
      </div>
      {err && <div className="ff-error-bar" role="alert">{err}</div>}
      {locked && (
        <div className="warn-box ss-locked" style={{ marginBottom: 14 }}>
          <span>هالدراسة مقفلة لأنه انبنى عليها قرار مجلس — بتنقرا بس.{role === 'officer' && ' إذا في غلط، «تصحيح» بيفتح دراسة جديدة معبّاية بكل شي منها، وبتغيّري بس الغلط. هي بتضلّ متل ما هي.'}</span>
          {role === 'officer' && (
            <button type="button" onClick={() => navigate(`/families/${family.id}/study/new?from=${study.id}`, { replace: true })}>تصحيح</button>
          )}
        </div>
      )}
      {fromStudy && <div className="ss-fix-note">تصحيح لدراسة {fmtYmd(fromStudy.study_ymd)} المقفولة — كل شي معبّى منها. غيّري بس الغلط واحفظي، وهي بتضلّ متل ما هي.</div>}

      <div className="ff-layout">
        <fieldset className="ff-main ff-fieldset" disabled={!canEdit}>
          <section className="card" aria-labelledby="st-1">
            <h3 id="st-1" className="ff-sec-h"><span className="ff-num">1</span>السكن</h3>
            <p className="ff-sec-sub">وضع البيت كما شافته اللجنة{!study && family.studies?.[0] ? ' — معبّى من الدراسة السابقة، غيّري اللي تغيّر' : ''}</p>
            <div className="ff-stack">
              <Seg name="own" label="البيت" value={form.housing_ownership} options={HOUSING_OWNERSHIP} onChange={setVal('housing_ownership')} />
              <div className="ff-grid3">
                <div className="field money-field">
                  <label htmlFor="st-rent">الإيجار الشهري</label>
                  {rentApplies && <MoneyHint value={form.rent_amount} />}
                  <input id="st-rent" value={rentApplies ? form.rent_amount : ''} disabled={!rentApplies} onChange={set('rent_amount')}
                         dir="ltr" inputMode="numeric" placeholder={rentApplies ? '' : '—'} />
                </div>
                <div className="field">
                  <label htmlFor="st-rooms">عدد الغرف</label>
                  <input id="st-rooms" value={form.rooms_count} onChange={set('rooms_count')} dir="ltr" inputMode="numeric" />
                </div>
                <div className="field">
                  <label htmlFor="st-fams">عائلات ساكنة بالبيت</label>
                  <input id="st-fams" value={form.families_count} onChange={set('families_count')} dir="ltr" inputMode="numeric" />
                </div>
              </div>
              <div className="ff-grid3">
                <Seg name="hc" label="حالة البيت" value={form.house_condition} options={CONDITIONS} onChange={setVal('house_condition')} />
                <Seg name="fc" label="المنتفعات" value={form.facilities_condition} options={CONDITIONS} onChange={setVal('facilities_condition')} />
                <Seg name="fu" label="الأثاث" value={form.furniture_condition} options={FURNITURE} onChange={setVal('furniture_condition')} />
              </div>
              <div className="field">
                <label htmlFor="st-hn">ملاحظة عن البيت</label>
                <input id="st-hn" value={form.house_notes} onChange={set('house_notes')} />
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="st-2">
            <h3 id="st-2" className="ff-sec-h"><span className="ff-num">2</span>الشغل والدخل</h3>
            <p className="ff-sec-sub">من أفراد الملف — بتضيفي بس إذا الابن بيساعد أهله وبأيّ نسبة تقريباً. وين ساكن بيتعدّل من نافذة الفرد بملف العيلة</p>
            <div className="ff-auto-box ff-row-between">
              <div>
                <b>رب الأسرة: {head ? (workText(head) === '—' ? 'الشغل غير محدّد' : workText(head)) : '—'}</b>
                <div className="ff-note">{head?.name} · من سطره بالأفراد{head?.pension_amount != null && Number(head.pension_amount) > 0 ? ` · تقاعد ${fmtAmount(head.pension_amount)}` : ''}</div>
              </div>
              <b dir="ltr" className="ff-big">{head?.employment_status === 'not_working' ? '—' : fmtAmount(head?.monthly_wage)}</b>
            </div>
            <span className="ff-lbl" style={{ display: 'block', marginTop: 14 }}>الأولاد الكبار</span>
            {shownGrown.length === 0
              ? <p className="ff-empty">{grown.length === 0 ? 'ما في ابن أو بنت عمره 18 أو أكتر بالملف.' : 'ما في شب عمره 18 أو أكتر بالملف.'}</p>
              : (
                <div className="ff-prod">
                  <div className="ff-prod-row ff-prod-head" aria-hidden="true">
                    <span>الابن</span><span>شغله</span><span>ساكن</span><span>بيساعد أهله؟</span>
                  </div>
                  {shownGrown.map((m) => {
                    const p = people[m.id] || {}
                    const age = ageOf(m.birth_year)
                    const kids = m.sons_count != null || m.daughters_count != null
                      ? (Number(m.sons_count) || 0) + (Number(m.daughters_count) || 0) : null
                    const work = m.employment_status === 'not_working' ? 'ما بيشتغل' : m.occupation
                    return (
                      <div key={m.id} className="ff-prod-row">
                        <div><b>{m.name}</b><div className="ff-note">{[RELATIONS[m.relation], age != null && `${age} سنة`, kids != null && `${kids} أولاد`].filter(Boolean).join(' · ')}</div></div>
                        <div>{work || <span className="ff-note">—</span>}{Number(m.monthly_wage) > 0 && m.employment_status !== 'not_working' && <div className="ff-note" dir="ltr" style={{ textAlign: 'end' }}>{fmtAmount(m.monthly_wage)}</div>}</div>
                        <div className="ff-sep-ro">{separate(m) ? <b>منفصل</b> : 'معهم'}</div>
                        <div className="ff-help">
                          <div className="ff-seg" role="group" aria-label={`${m.name} بيساعد أهله؟`}>
                            {Object.entries(m.relation === 'daughter' ? HELPS_F : HELPS).map(([k, v]) => (
                              <button key={k} type="button" aria-pressed={p.helps_parents === k} className={p.helps_parents === k ? 'on' : ''}
                                      onClick={() => setPerson(m.id, 'helps_parents', p.helps_parents === k ? '' : k)}>{v}</button>
                            ))}
                          </div>
                          {p.helps_parents === 'yes' && (
                            <div className="ff-pct">
                              <label htmlFor={`hp-${m.id}`} className="sr-only">نسبة مساعدة {m.name} تقريباً</label>
                              <input id={`hp-${m.id}`} value={p.help_percent ?? ''} dir="ltr" inputMode="numeric" placeholder="؟"
                                     onChange={(e) => setPerson(m.id, 'help_percent', e.target.value.replace(/[^\d٠-٩]/g, '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).slice(0, 3))} />
                              <span aria-hidden="true">%</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>)}
            {/* البنات: «في بنت بتساعد؟» ⇒ أسماء بنات الملف (18+) وبتختاري مين */}
            {canEdit && moreDaughters.length > 0 && (
              <div className="ff-more-d">
                {!pickDaughter
                  ? <button type="button" className="md-more" onClick={() => setPickDaughter(true)}>+ في بنت بتساعد أهلها؟</button>
                  : <div className="ff-pick-d">
                    <span className="ff-note">اختاري البنت:</span>
                    {moreDaughters.map((m) => (
                      <button key={m.id} type="button" className="ff-btn-soft"
                              onClick={() => { setShownDaughters((x) => [...x, m.id]); setPerson(m.id, 'helps_parents', 'yes'); setPickDaughter(false) }}>{firstName(m.name)}</button>
                    ))}
                    <button type="button" className="ghost" onClick={() => setPickDaughter(false)}>إلغاء</button>
                  </div>}
              </div>
            )}
          </section>

          <section className="card" aria-labelledby="st-3">
            <h3 id="st-3" className="ff-sec-h"><span className="ff-num">3</span>المساعدات والأملاك</h3>
            <p className="ff-sec-sub">
              بتنكتب هون بالدراسة.{baseLabel && !study && <> <b>جبنالك اللي كان بدراسة {fmtYmd(baseLabel)}</b> — عدّلي اللي تغيّر بس.</>}
              {baseLabel && study && <> العلامات بالمقارنة مع دراسة {fmtYmd(baseLabel)}.</>}
            </p>
            <StudyAssets lists={lists} setLists={setLists} base={base} baseLabel={baseLabel} canEdit={canEdit} />
            <div className="ff-grid2" style={{ marginTop: 18 }}>
              <div className="field">
                <span className="ff-lbl" id="st-smk">المدخّنون بالعائلة</span>
                <div className="ff-seg ff-seg-wrap" role="group" aria-labelledby="st-smk">
                  {family.members.map((m) => {
                    const pid = String(m.id)
                    return (
                      <button key={pid} type="button" aria-pressed={smokers.includes(pid)} className={smokers.includes(pid) ? 'on' : ''}
                              onClick={() => toggleSmoker(pid)}>{m.name.split(/\s+/)[0]}</button>
                    )
                  })}
                </div>
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="st-4">
            <h3 id="st-4" className="ff-sec-h"><span className="ff-num">4</span>ملاحظات</h3>
            <div className="ff-stack">
              <div className="field">
                <label htmlFor="st-more">إضافات أخرى</label>
                <textarea id="st-more" rows={2} value={form.other_notes} onChange={set('other_notes')} placeholder="أي شي شافته اللجنة وما إله خانة" />
              </div>
              <div className="ff-grid3">
                <div className="field">
                  <label htmlFor="st-date">تاريخ الدراسة</label>
                  <input id="st-date" type="date" value={form.study_date} max={todayLocal()} onChange={set('study_date')} />
                </div>
              </div>
            </div>
          </section>
        </fieldset>

        <aside className="ff-aside" aria-label="الدراسات السابقة">
          <div className="card ff-side-card">
            <h3>الدراسات السابقة</h3>
            {(family.studies || []).filter((s) => String(s.id) !== String(study?.id)).length === 0
              ? <p className="ff-note">ما في دراسة غيرها. كل دراسة بتنحفظ بتاريخها، والجديدة ما بتمسح القديمة.</p>
              : (family.studies || []).filter((s) => String(s.id) !== String(study?.id)).map((s) => (
                <div key={s.id} className="ff-row-between">
                  <Link to={`/social-studies/${s.id}`}>{fmtYmd(s.study_ymd)}</Link>
                  <span>{HOUSING_OWNERSHIP[s.housing_ownership] || '—'}</span>
                </div>
              ))}
            {study && <p className="ff-note" style={{ marginTop: 8 }}>أدخلها {study.created_by_name || '—'}{study.updated_by_name ? ` · آخر تعديل ${study.updated_by_name}` : ''}</p>}
          </div>
        </aside>
      </div>
    </div>
  )
}
