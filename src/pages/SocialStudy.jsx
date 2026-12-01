import { useEffect, useState } from 'react'
import { useDialogs } from '../dialogs.jsx'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, todayLocal, RELATIONS } from '../api.js'
import { useRole } from '../RoleContext.jsx'
import { NumbersCard } from '../components/family/FamilyAside.jsx'
import {
  HOUSING_OWNERSHIP, CONDITIONS, FURNITURE, CHILD_RELATIONS, RESOURCE_KINDS, PROPERTY_OWNERSHIP,
  ageOf, familyNumbers, fmtAmount, fmtYmd, parseAmount, workText,
} from '../family-file.js'

// ═══ الدراسة الاجتماعية — من ورقة لجنة الدراسة ═══
// اللي بالملف أصلاً يظهر جاهزاً (شغل رب الأسرة، الأولاد المنتجون، موارد الأسرة)،
// والموظفة تكتب الجديد فقط. كل دراسة لقطةٌ بتاريخها؛ الجديدة لا تمسح القديمة.
// /families/:id/study/new  ⇒ دراسة جديدة · /social-studies/:sid ⇒ عرض وتعديل

const PCTS = [25, 40, 50, 60, 75, 100]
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
  const navigate = useNavigate()
  const { role } = useRole()
  const dlg = useDialogs()
  const [family, setFamily] = useState(null)
  const [study, setStudy] = useState(null)          // الدراسة المحفوظة (للتعديل)
  const [form, setForm] = useState(blankStudy)
  const [people, setPeople] = useState({})          // person_id ⇒ { lives_separately, monthly_support }
  const [smokers, setSmokers] = useState([])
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
          setPeople(Object.fromEntries(s.members.map((m) => [String(m.person_id), {
            lives_separately: m.lives_separately, monthly_support: m.monthly_support == null ? '' : String(Number(m.monthly_support)),
          }])))
          setSmokers(s.smoker_ids || [])
        } else {
          const f = await api.family(familyParam)
          setFamily(f)
          setPeople(Object.fromEntries(f.members.filter(isProductive).map((m) => [String(m.id), {
            lives_separately: !!m.lives_separately, monthly_support: '',
          }])))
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
  }, [familyParam, sid])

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
  // في التعديل: من كانوا بالدراسة بلقطتهم؛ في الجديدة: المنتجون الحاليون
  const productive = study
    ? study.members.map((m) => ({ ...byId.get(String(m.person_id)), ...m, id: String(m.person_id) }))
    : family.members.filter(isProductive).map((m) => ({ ...m, id: String(m.id) }))
  const rentApplies = form.housing_ownership === 'rent'

  // الأرقام كما سيراها المجلس: «ساكن لحاله» و«مساعدته» من الدراسة نفسها
  const membersNow = family.members.map((m) => (people[String(m.id)]
    ? { ...m, lives_separately: people[String(m.id)].lives_separately } : m))
  const supportList = Object.values(people).map((p) => ({ monthly_support: p.monthly_support }))
  const n = familyNumbers({
    members: membersNow, resources: family.resources || [], properties: family.properties || [],
    study: { members: supportList, housing_ownership: form.housing_ownership, rent_amount: form.rent_amount },
  })

  const save = async () => {
    setErr(null); setBusy(true)
    const body = {
      ...form,
      rent_amount: rentApplies ? parseAmount(form.rent_amount) : null,
      members: productive.map((m) => ({
        person_id: m.id,
        lives_separately: !!people[m.id]?.lives_separately,
        monthly_support: parseAmount(people[m.id]?.monthly_support),
      })),
      smoker_ids: smokers,
    }
    try {
      if (study) await api.updateSocialStudy(study.id, { ...body, version: study.version })
      else await api.addSocialStudy(family.id, body)
      navigate(`/families/${family.id}`)
    } catch (e) { setErr(e.message); setBusy(false) }
  }

  const remove = async () => {
    const reason = await dlg.prompt({
      title: `حذف دراسة ${fmtYmd(study.study_ymd)}`,
      body: 'للدراسة اللي انعملت بالغلط. بتختفي من الملف وبتضل محفوظة بسجل التعديلات مع السبب.',
      placeholder: 'مثلاً: انعملت مرتين', confirmLabel: 'حذف الدراسة', danger: true, required: true,
    })
    if (!reason || !reason.trim()) return
    try { await api.deleteSocialStudy(study.id, reason.trim()); navigate(`/families/${family.id}`) }
    catch (e) { await dlg.alert({ title: 'ما انحذفت', body: e.message }) }
  }

  return (
    <div className="ff-page">
      <div className="ff-head">
        <div>
          <p className="subtitle" style={{ margin: 0 }}>
            <Link className="plain" to="/families">ملفات العائلات</Link> ‹{' '}
            <Link className="plain" to={`/families/${family.id}`}>{family.file_number} — {family.head_name}</Link> ‹{' '}
            {study ? `دراسة ${fmtYmd(study.study_ymd)}` : 'دراسة جديدة'}
          </p>
          <h2 style={{ margin: '2px 0 0' }}>الدراسة الاجتماعية</h2>
          <p className="subtitle" style={{ margin: 0 }}>من ورقة لجنة الدراسة — اللي بالملف أصلاً ظاهر جاهز، بتكتبي بس الجديد</p>
        </div>
        {canEdit && (
          <div className="ff-actions">
            {study && <button type="button" className="ghost" style={{ color: 'var(--status-bad)' }} onClick={remove}>حذف الدراسة</button>}
            <button type="button" className="ghost" onClick={() => navigate(`/families/${family.id}`)}>{study ? 'رجوع' : 'بعدين'}</button>
            <button type="button" disabled={busy} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ الدراسة'}</button>
          </div>
        )}
      </div>
      {err && <div className="ff-error-bar" role="alert">{err}</div>}
      {locked && <div className="warn-box" style={{ marginBottom: 14 }}>هالدراسة مقفلة لأنه انبنى عليها قرار مجلس — بتنقرا بس. إذا تغيّر وضع العائلة، اعملي دراسة جديدة.</div>}

      <div className="ff-layout">
        <fieldset className="ff-main ff-fieldset" disabled={!canEdit}>
          <section className="card" aria-labelledby="st-1">
            <h3 id="st-1" className="ff-sec-h"><span className="ff-num">1</span>السكن</h3>
            <p className="ff-sec-sub">وضع البيت كما شافته اللجنة{!study && family.studies?.[0] ? ' — معبّى من الدراسة السابقة، غيّري اللي تغيّر' : ''}</p>
            <div className="ff-stack">
              <Seg name="own" label="البيت" value={form.housing_ownership} options={HOUSING_OWNERSHIP} onChange={setVal('housing_ownership')} />
              <div className="ff-grid3">
                <div className="field">
                  <label htmlFor="st-rent">الإيجار الشهري</label>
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
            <p className="ff-sec-sub">من أفراد الملف — بتضيفي بس وين ساكن الابن وقدّيش بيساعد أهله</p>
            <div className="ff-auto-box ff-row-between">
              <div>
                <b>رب الأسرة: {head ? (workText(head) === '—' ? 'الشغل غير محدّد' : workText(head)) : '—'}</b>
                <div className="ff-note">{head?.name} · من سطره بالأفراد{head?.pension_amount != null && Number(head.pension_amount) > 0 ? ` · تقاعد ${fmtAmount(head.pension_amount)}` : ''}</div>
              </div>
              <b dir="ltr" className="ff-big">{head?.employment_status === 'not_working' ? '—' : fmtAmount(head?.monthly_wage)}</b>
            </div>
            <span className="ff-lbl" style={{ display: 'block', marginTop: 14 }}>الأولاد المنتجون</span>
            {productive.length === 0
              ? <p className="ff-empty">ما في ابن أو بنت إله مهنة أو أجر بالملف. إذا في، ضيفي مهنته من صفحة الملف.</p>
              : (
                <div className="ff-prod">
                  <div className="ff-prod-row ff-prod-head" aria-hidden="true">
                    <span>الابن</span><span>عمله</span><span>راتبه</span><span>ساكن</span><span>بيساعد أهله بالشهر</span>
                  </div>
                  {productive.map((m) => {
                    const p = people[m.id] || {}
                    const age = ageOf(m.birth_year)
                    return (
                      <div key={m.id} className="ff-prod-row">
                        <div><b>{m.name}</b><div className="ff-note">{[RELATIONS[m.relation], age != null && `${age} سنة`, m.sons_count != null && `${(m.sons_count || 0) + (m.daughters_count || 0)} أولاد`].filter(Boolean).join(' · ')}</div></div>
                        <span>{m.occupation || '—'}</span>
                        <b dir="ltr">{fmtAmount(m.monthly_wage)}</b>
                        <div className="ff-seg" role="group" aria-label={`سكن ${m.name}`}>
                          <button type="button" aria-pressed={!p.lives_separately} className={!p.lives_separately ? 'on' : ''}
                                  onClick={() => setPerson(m.id, 'lives_separately', false)}>معهم</button>
                          <button type="button" aria-pressed={!!p.lives_separately} className={p.lives_separately ? 'on' : ''}
                                  onClick={() => setPerson(m.id, 'lives_separately', true)}>منفصل</button>
                        </div>
                        <div className="field">
                          <label htmlFor={`sup-${m.id}`} className="sr-only">مساعدة {m.name} لأهله</label>
                          <input id={`sup-${m.id}`} value={p.monthly_support ?? ''} dir="ltr" inputMode="numeric"
                                 disabled={!p.lives_separately} placeholder={p.lives_separately ? '' : 'دخله محسوب'}
                                 onChange={(e) => setPerson(m.id, 'monthly_support', e.target.value)} />
                        </div>
                      </div>
                    )
                  })}
                </div>)}
          </section>

          <section className="card" aria-labelledby="st-3">
            <h3 id="st-3" className="ff-sec-h"><span className="ff-num">3</span>المساعدات والأملاك</h3>
            <p className="ff-sec-sub">المساعدات والأملاك من ملف العائلة، وما بتنكتب مرّة تانية — بتتعدّل من صفحة الملف</p>
            <div className="ff-auto-box ff-list">
              {(family.resources || []).map((r) => (
                <div key={r.id} className="ff-row-between">
                  <span>{r.name}{r.relation ? ` — ${r.relation}` : ''} <span className="ff-note">({RESOURCE_KINDS[r.source_kind]})</span></span>
                  <b dir="ltr">{fmtAmount(r.monthly_amount)}</b>
                </div>
              ))}
              {productive.filter((m) => people[m.id]?.lives_separately && parseAmount(people[m.id]?.monthly_support)).map((m) => (
                <div key={m.id} className="ff-row-between">
                  <span>{m.name} — {RELATIONS[m.relation]} (من فوق)</span>
                  <b dir="ltr">{fmtAmount(parseAmount(people[m.id].monthly_support))}</b>
                </div>
              ))}
              {!(family.resources || []).length && !productive.some((m) => people[m.id]?.lives_separately) &&
                <span className="ff-note">ما في موارد بالملف</span>}
            </div>
            <div className="ff-grid2" style={{ marginTop: 14 }}>
              <div className="field">
                <span className="ff-lbl">الأملاك والعقارات</span>
                <div className="ff-auto-box ff-list">
                  {(family.properties || []).length === 0 && <span className="ff-note">ما في أملاك بالملف</span>}
                  {(family.properties || []).map((p) => (
                    <div key={p.id} className="ff-row-between">
                      <span><b>{p.kind}</b> — {PROPERTY_OWNERSHIP[p.ownership]}{p.notes ? ` · ${p.notes}` : ''}</span>
                      {p.monthly_rent != null && <span dir="ltr">مأجّر {fmtAmount(p.monthly_rent)}</span>}
                    </div>
                  ))}
                </div>
              </div>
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
            <h3 id="st-4" className="ff-sec-h"><span className="ff-num">4</span>رأي لجنة الدراسة</h3>
            <p className="ff-sec-sub">هاد اللي بيشوفه المجلس جنب الطلب</p>
            <div className="ff-stack">
              <div className="field">
                <label htmlFor="st-need">المريض بحاجة إلى</label>
                <input id="st-need" value={form.patient_needs} onChange={set('patient_needs')} />
              </div>
              <div className="field">
                <label htmlFor="st-more">إضافات أخرى</label>
                <textarea id="st-more" rows={2} value={form.other_notes} onChange={set('other_notes')} placeholder="أي شي شافته اللجنة وما إله خانة" />
              </div>
              <div className="field">
                <label htmlFor="st-prop2">اقتراح اللجنة</label>
                <textarea id="st-prop2" rows={2} value={form.committee_proposal} onChange={set('committee_proposal')} />
              </div>
              <div className="field">
                <span className="ff-lbl" id="st-pct">النسبة المقترحة</span>
                <div className="ff-pct">
                  <div className="ff-seg" role="group" aria-labelledby="st-pct">
                    {PCTS.map((p) => (
                      <button key={p} type="button" aria-pressed={form.proposed_percentage === String(p)}
                              className={form.proposed_percentage === String(p) ? 'on' : ''}
                              onClick={() => setVal('proposed_percentage')(form.proposed_percentage === String(p) ? '' : String(p))}>{p}%</button>
                    ))}
                  </div>
                  <label className="ff-pct-other">
                    <span>أو</span>
                    <input value={PCTS.map(String).includes(form.proposed_percentage) ? '' : form.proposed_percentage}
                           onChange={set('proposed_percentage')} dir="ltr" inputMode="numeric" aria-label="نسبة أخرى" placeholder="%" />
                  </label>
                </div>
              </div>
              <div className="ff-grid3">
                <div className="field">
                  <label htmlFor="st-c1">عضو اللجنة</label>
                  <input id="st-c1" value={form.committee_member_1} onChange={set('committee_member_1')} />
                </div>
                <div className="field">
                  <label htmlFor="st-c2">عضو اللجنة</label>
                  <input id="st-c2" value={form.committee_member_2} onChange={set('committee_member_2')} />
                </div>
                <div className="field">
                  <label htmlFor="st-date">تاريخ الدراسة</label>
                  <input id="st-date" type="date" value={form.study_date} max={todayLocal()} onChange={set('study_date')} />
                </div>
              </div>
            </div>
          </section>
        </fieldset>

        <aside className="ff-aside" aria-label="ملخص للمجلس">
          <NumbersCard n={n} title="ملخص للمجلس" withRent
            note={`السكن: ${[HOUSING_OWNERSHIP[form.housing_ownership], form.rooms_count && `${form.rooms_count} غرف`, CONDITIONS[form.house_condition] && `حالة ${CONDITIONS[form.house_condition]}`].filter(Boolean).join(' · ') || '—'}`} />
          {form.proposed_percentage !== '' && (
            <div className="card ff-side-card ff-good">
              <span>النسبة المقترحة</span><b>{form.proposed_percentage}%</b>
            </div>
          )}
          <div className="card ff-side-card">
            <h3>الدراسات السابقة</h3>
            {(family.studies || []).filter((s) => String(s.id) !== String(study?.id)).length === 0
              ? <p className="ff-note">ما في دراسة غيرها. كل دراسة بتنحفظ بتاريخها، والجديدة ما بتمسح القديمة.</p>
              : (family.studies || []).filter((s) => String(s.id) !== String(study?.id)).map((s) => (
                <div key={s.id} className="ff-row-between">
                  <Link to={`/social-studies/${s.id}`}>{fmtYmd(s.study_ymd)}</Link>
                  <span>{s.proposed_percentage != null ? `${Number(s.proposed_percentage)}%` : '—'}</span>
                </div>
              ))}
            {study && <p className="ff-note" style={{ marginTop: 8 }}>أدخلها {study.created_by_name || '—'}{study.updated_by_name ? ` · آخر تعديل ${study.updated_by_name}` : ''}</p>}
          </div>
        </aside>
      </div>
    </div>
  )
}
