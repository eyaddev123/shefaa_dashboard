import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, todayLocal, MARITAL_STATUS } from '../../api.js'
import { useDialogs } from '../../dialogs.jsx'

// ═══ ملاحظات الأرشيف داخل ملف العائلة (فرع family-issues، 2026-12-01) ═══
// ما وُجد ناقصاً أو غير صحيح في الورق عند نقله، للملف وأفراده (لا الطلبات القديمة).
// «صحّح» يفتح الحقل المعنيّ وحده، والخادم يُغلق الملاحظة حين يتغيّر الحقل؛
// «ما في شي يتصحّح» يُغلقها بلا تعديل (ما لا حقل له، أو الأرشيف فيه صحيح). كلّ إغلاقٍ بسجلّ التعديلات.
// «ملف مكرّر»: «قارن وادمج» يفتح شاشة الدمج (FamilyMerge.jsx)، و«مو مكرّر» يُغلقها (2026-12-03:
// «شو يعني راجعتها؟ خليه يفتح واجهة مراجعة ويدمج»).

const FIX = {
  mobile: { label: 'رقم الجوال', dir: 'ltr', inputMode: 'tel', hint: '10 أرقام تبدأ بـ 09.' },
  opened_at: { label: 'تاريخ فتح الملف', type: 'date' },
  file_number: { label: 'رقم الملف', dir: 'ltr', hint: 'كما هو مكتوب على الإضبارة.' },
  current_address: { label: 'العنوان الحالي' },
  national_id: { label: 'الرقم الوطني', dir: 'ltr', inputMode: 'numeric', hint: '10 أرقام بالضبط.' },
  birth_year: { label: 'سنة الميلاد', dir: 'ltr', inputMode: 'numeric', hint: 'أربعة أرقام، مثل 1975.' },
  name: { label: 'الاسم', hint: 'اكتب الاسم وحده، والملاحظة (مثل «معاقة») في خانة الملاحظات.' },
  relation: { label: 'القرابة', choices: [['son', 'ابن'], ['daughter', 'ابنة']] },
}

// القيمة الحالية للحقل في الملف أو عند الفرد
const currentOf = (h, iss) => {
  if (iss.scope === 'family') return iss.fix_field === 'opened_at' ? (h.opened_ymd || '') : (h[iss.fix_field] ?? '')
  const m = h.members.find((x) => x.id === iss.entity_id)
  return m?.[iss.fix_field] ?? ''
}
// قاعدة الخادم (validateSocial): الابن/الابنة بعمر 15 فأكثر، أو بلا سنة ميلاد، لا يُحفظ بلا حالة اجتماعية.
// وأكثر أبناء الأرشيف بلا حالة — فتُطلب في النافذة نفسها بدل رفضٍ بعد الحفظ.
const WITH_CHILDREN = new Set(['married', 'divorced', 'widowed'])
const needsMarital = (m, field, value) => {
  if (!m || !['son', 'daughter'].includes(m.relation) || m.marital_status) return false
  const by = Number(field === 'birth_year' ? value : m.birth_year) || null
  return !by || Number(todayLocal().slice(0, 4)) - by >= 15
}

// الرسالة بلا ذيل «— راجع الأصل»: العنوان يقول المشكلة، والرسالة تقول القيمة
const shortMsg = (m) => (m || '').split(' — ')[0]
// العنوان والشرح بكلامٍ واضح — «اضبارة مكررة أو خطأ» وحدها لم تُفهم (المستخدم 2026-12-02)
const titleOf = (iss) => (iss.code === 'duplicate_marker' ? 'ملف مكرّر في الأرشيف الورقي' : iss.label)
const textOf = (iss) => {
  if (iss.code !== 'duplicate_marker') return shortMsg(iss.message)
  if (iss.ref_file) return `مكتوبٌ في الأرشيف الورقي أنّ هذا الملف مكرّر عن ملف ${iss.ref_file}. قارِن الملفين وادمجهما.`
  return `مكتوبٌ بجانبه في الأرشيف الورقي: «${iss.archive_note || '—'}». ابحث عن الملف الأصلي وادمجهما.`
}
const isDup = (iss) => iss.code === 'duplicate_marker'
// شاشة الدمج — بالملف الأصلي إن كان رقمه معروفاً
export const mergeHref = (familyId, iss) => `/families/${familyId}/merge${iss.ref_family_id ? `?with=${iss.ref_family_id}` : ''}`
const DONE_LABEL = 'ما في شي يتصحّح'
// رابط الملف الأصلي في تبويبٍ جديد — تبقى الصفحة (والنافذة) كما هي
const RefLink = ({ iss }) => (iss.ref_family_id
  ? <a className="ai-ref" href={`/families/${iss.ref_family_id}`} target="_blank" rel="noreferrer">افتح ملف {iss.ref_file} ↗</a>
  : null)

function FixDialog({ h, iss, onClose, onSaved }) {
  const f = FIX[iss.fix_field]
  const [value, setValue] = useState(String(currentOf(h, iss) ?? ''))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const member = iss.scope === 'person' ? h.members.find((x) => x.id === iss.entity_id) : null
  const [marital, setMarital] = useState('')
  const [kids, setKids] = useState({ daughters_count: '', sons_count: '' })
  const askMarital = needsMarital(member, iss.fix_field, value)
  const askKids = askMarital && WITH_CHILDREN.has(marital)
  // الصيغة تتبع القرابة المختارة في النافذة نفسها (ابن ⇐ ابنة ⇒ «عزباء»)
  const female = (iss.fix_field === 'relation' ? value : member?.relation) === 'daughter'
  const ready = value.trim() && (!askMarital || marital) && (!askKids || (kids.daughters_count !== '' && kids.sons_count !== ''))
  const save = async () => {
    setBusy(true); setErr(null)
    try {
      if (iss.scope === 'family') await api.updateFamily(h.id, { version: h.version, [iss.fix_field]: value })
      else await api.updatePerson(iss.entity_id, { version: member.version, [iss.fix_field]: value,
        ...(askMarital ? { marital_status: marital, ...(askKids ? kids : {}) } : {}) })
      onSaved()
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <div className="modal-backdrop modal-sheet" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="modal-card ai-modal" role="dialog" aria-modal="true" aria-labelledby="ai-fix-h">
        <h3 id="ai-fix-h">{iss.label}</h3>
        <p className="ai-who">{iss.scope === 'person' ? iss.name : `ملف ${h.file_number}`}</p>
        <div className="ai-archive">
          <span className="ai-archive-k">المكتوب في الأرشيف</span>
          <span className="ai-archive-v">{shortMsg(iss.message)}</span>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); if (!busy && ready) save() }}>
          {f.choices ? (
            <fieldset className="ai-choices">
              <legend>{f.label}</legend>
              {f.choices.map(([v, t]) => (
                <button key={v} type="button" className={`ai-chip${value === v ? ' on' : ''}`} aria-pressed={value === v}
                        onClick={() => setValue(v)}>{t}</button>
              ))}
            </fieldset>
          ) : (
            <div className="field">
              <label htmlFor="ai-fix-v">{f.label}</label>
              <input id="ai-fix-v" autoFocus type={f.type || 'text'} dir={f.dir} inputMode={f.inputMode}
                     max={f.type === 'date' ? todayLocal() : undefined} autoComplete="off"
                     value={value} onChange={(e) => setValue(e.target.value)} />
              {f.hint && <p className="ff-note">{f.hint}</p>}
            </div>
          )}
          {askMarital && (
            <fieldset className="ai-choices">
              <legend>الحالة الاجتماعية — غير مكتوبة في الأرشيف، ومطلوبة لمن بلغ الخامسة عشرة</legend>
              {Object.entries(MARITAL_STATUS).map(([v, t]) => (
                <button key={v} type="button" className={`ai-chip${marital === v ? ' on' : ''}`} aria-pressed={marital === v}
                        onClick={() => setMarital(v)}>{female ? t.f : t.m}</button>
              ))}
            </fieldset>
          )}
          {askKids && (
            <div className="ai-kids">
              {[['daughters_count', 'عدد البنات'], ['sons_count', 'عدد الصبيان']].map(([k, t]) => (
                <div className="field" key={k}>
                  <label htmlFor={`ai-${k}`}>{t}</label>
                  <input id={`ai-${k}`} dir="ltr" inputMode="numeric" value={kids[k]}
                         onChange={(e) => setKids((x) => ({ ...x, [k]: e.target.value }))} />
                </div>
              ))}
            </div>
          )}
          {err && <p className="error" role="alert">{err}</p>}
          <div className="dialog-actions">
            <button type="submit" disabled={busy || !ready}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
            <button type="button" className="ghost" disabled={busy} onClick={onClose}>إلغاء</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function IssueRow({ iss, familyId, canEdit, onFix, onDone, busy }) {
  return (
    <li className="ai-row">
      <div className="ai-text">
        <span className="ai-label">
          {iss.scope === 'person' && <span className="ai-name">{iss.name} · </span>}
          {titleOf(iss)}
          {iss.severity === 'block' && <span className="ai-must">ضروري</span>}
        </span>
        <span className="ai-msg">{textOf(iss)} <RefLink iss={iss} /></span>
      </div>
      {canEdit && (
        <div className="ai-actions">
          {iss.fix_field && <button type="button" className="ff-btn-soft" onClick={onFix}>صحّح</button>}
          {isDup(iss) && <Link className="ff-btn-primary ai-merge" to={mergeHref(familyId, iss)}>قارن وادمج</Link>}
          <button type="button" className="ghost ai-done" disabled={busy} onClick={onDone}
                  title={isDup(iss) ? 'قارنتِ الملفين وطلع مو مكرّر: أغلقي الملاحظة بلا دمج' : 'إغلاق الملاحظة بلا تعديل: ما فيها شي يتصحّح، أو الأرشيف صحيح'}>
            {isDup(iss) ? 'مو مكرّر' : DONE_LABEL}
          </button>
        </div>
      )}
    </li>
  )
}

// ═══ «صحّح الكل»: كلّ ملاحظات الملف في نافذةٍ واحدة وحفظٌ واحد (طلب المستخدم 2026-12-02) ═══
// مجمّعة حسب صاحبها (الملف ثمّ كلّ فرد)، خانةٌ لكلّ حقل ولو كان عليه أكثر من ملاحظة،
// و«تمّ» بمربّع اختيار لما لا حقل له. الحفظ: طلبٌ واحد للملف وطلبٌ لكلّ فرد تغيّر، ثمّ الإغلاقات.
const ekey = (scope, id) => `${scope}:${id}`
const fkey = (scope, id, field) => `${scope}:${id}:${field}`
const ikey = (i) => `${i.scope}:${i.entity_id}:${i.code}`

function FieldInput({ id, field, value, onChange }) {
  const f = FIX[field]
  if (f.choices) {
    return (
      <div className="ai-choices" role="group" aria-labelledby={`${id}-l`}>
        {f.choices.map(([v, t]) => (
          <button key={v} type="button" className={`ai-chip${value === v ? ' on' : ''}`} aria-pressed={value === v}
                  onClick={() => onChange(v)}>{t}</button>
        ))}
      </div>
    )
  }
  return <input id={id} type={f.type || 'text'} dir={f.dir} inputMode={f.inputMode} autoComplete="off"
                max={f.type === 'date' ? todayLocal() : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
}

function FixAllDialog({ h, onClose, onChanged }) {
  const [vals, setVals] = useState({})       // fkey → القيمة المكتوبة
  const [done, setDone] = useState({})       // ikey → «تمّ»
  const [marital, setMarital] = useState({}) // ekey → الحالة
  const [kids, setKids] = useState({})       // ekey → {daughters_count, sons_count}
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState([])

  // المجموعات من الملاحظات الحالية: بعد حفظٍ جزئيّ يختفي ما أُغلق ويبقى الباقي بقيمه
  const groups = useMemo(() => {
    const out = new Map()
    for (const iss of h.archive_issues || []) {
      const k = ekey(iss.scope, iss.entity_id)
      if (!out.has(k)) out.set(k, { key: k, scope: iss.scope, id: iss.entity_id,
        title: iss.scope === 'family' ? `بيانات الملف ${h.file_number}` : iss.name,
        member: iss.scope === 'person' ? h.members.find((m) => m.id === iss.entity_id) : null, fields: new Map(), others: [] })
      const g = out.get(k)
      if (iss.fix_field) {
        if (!g.fields.has(iss.fix_field)) g.fields.set(iss.fix_field, { field: iss.fix_field, issues: [] })
        g.fields.get(iss.fix_field).issues.push(iss)
      } else g.others.push(iss)
    }
    const list = [...out.values()]
    list.sort((a, b) => (a.scope === 'family' ? -1 : b.scope === 'family' ? 1 : 0))
    return list
  }, [h])

  const valueOf = (g, field) => {
    const k = fkey(g.scope, g.id, field)
    return k in vals ? vals[k] : String(currentOf(h, { scope: g.scope, entity_id: g.id, fix_field: field }) ?? '')
  }
  const changedOf = (g) => [...g.fields.keys()].filter((f) => {
    const k = fkey(g.scope, g.id, f)
    return k in vals && vals[k].trim() !== String(currentOf(h, { scope: g.scope, entity_id: g.id, fix_field: f }) ?? '').trim()
  })
  const askMaritalOf = (g) => {
    if (g.scope !== 'person' || changedOf(g).length === 0) return false
    return needsMarital(g.member, 'birth_year', valueOf(g, 'birth_year') || g.member?.birth_year)
  }
  const femaleOf = (g) => (g.fields.has('relation') ? valueOf(g, 'relation') : g.member?.relation) === 'daughter'
  const pending = groups.filter((g) => changedOf(g).length > 0)
  const closes = (h.archive_issues || []).filter((i) => done[ikey(i)])
  const missingMarital = pending.filter((g) => askMaritalOf(g) && (!marital[g.key]
    || (WITH_CHILDREN.has(marital[g.key]) && (kids[g.key]?.daughters_count ?? '') === '' || WITH_CHILDREN.has(marital[g.key]) && (kids[g.key]?.sons_count ?? '') === '')))
  const nothing = pending.length === 0 && closes.length === 0

  const save = async () => {
    setBusy(true); setErrors([])
    const errs = []
    for (const g of pending) {
      const body = Object.fromEntries(changedOf(g).map((f) => [f, valueOf(g, f).trim()]))
      try {
        if (g.scope === 'family') await api.updateFamily(h.id, { version: h.version, ...body })
        else {
          if (askMaritalOf(g)) { body.marital_status = marital[g.key]; if (WITH_CHILDREN.has(marital[g.key])) Object.assign(body, kids[g.key]) }
          await api.updatePerson(g.id, { version: g.member.version, ...body })
        }
      } catch (e) { errs.push(`${g.title}: ${e.message}`) }
    }
    for (const iss of closes) {
      try { await api.closeFamilyIssue(h.id, { scope: iss.scope, entity_id: iss.entity_id, code: iss.code }) }
      catch (e) { errs.push(`${iss.name || 'الملف'} · ${iss.label}: ${e.message}`) }
    }
    setBusy(false)
    setDone({})
    await onChanged()
    if (errs.length) setErrors(errs)
    else onClose()
  }

  return (
    <div className="modal-backdrop modal-sheet" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="modal-card ai-modal ai-modal-all" role="dialog" aria-modal="true" aria-labelledby="ai-all-h">
        <h3 id="ai-all-h">صحّح ملاحظات الملف {h.file_number}</h3>
        <p className="ff-note" style={{ marginTop: -4 }}>صحّح ما تعرفه واترك الباقي فارغاً أو كما هو؛ لا يُحفظ إلا ما غيّرته.</p>
        <form className="ai-all" onSubmit={(e) => { e.preventDefault(); if (!busy && !nothing && missingMarital.length === 0) save() }}>
          {groups.map((g) => (
            <fieldset key={g.key} className="ai-group">
              <legend>{g.title}</legend>
              {[...g.fields.values()].map(({ field, issues }) => {
                const id = `ai-all-${g.scope}-${g.id}-${field}`
                return (
                  <div key={field} className="ai-all-row">
                    <div className="ai-all-k">
                      <label id={`${id}-l`} htmlFor={id}>{issues.map((i) => i.label).join(' · ')}</label>
                      <span className="ai-msg">{issues.map((i) => shortMsg(i.message)).join(' · ')}</span>
                    </div>
                    <div className="ai-all-v">
                      <FieldInput id={id} field={field} value={valueOf(g, field)}
                                  onChange={(v) => setVals((x) => ({ ...x, [fkey(g.scope, g.id, field)]: v }))} />
                    </div>
                  </div>
                )
              })}
              {askMaritalOf(g) && (
                <div className="ai-all-row">
                  <div className="ai-all-k">
                    <span className="ai-label" id={`ai-mar-${g.key}`}>الحالة الاجتماعية</span>
                    <span className="ai-msg">غير مكتوبة في الأرشيف، ومطلوبة لمن بلغ الخامسة عشرة</span>
                  </div>
                  <div className="ai-all-v">
                    <div className="ai-choices" role="group" aria-labelledby={`ai-mar-${g.key}`}>
                      {Object.entries(MARITAL_STATUS).map(([v, t]) => (
                        <button key={v} type="button" className={`ai-chip${marital[g.key] === v ? ' on' : ''}`} aria-pressed={marital[g.key] === v}
                                onClick={() => setMarital((x) => ({ ...x, [g.key]: v }))}>{femaleOf(g) ? t.f : t.m}</button>
                      ))}
                    </div>
                    {WITH_CHILDREN.has(marital[g.key]) && (
                      <div className="ai-kids">
                        {[['daughters_count', 'عدد البنات'], ['sons_count', 'عدد الصبيان']].map(([k, t]) => (
                          <div className="field" key={k}>
                            <label htmlFor={`ai-${g.key}-${k}`}>{t}</label>
                            <input id={`ai-${g.key}-${k}`} dir="ltr" inputMode="numeric" value={kids[g.key]?.[k] ?? ''}
                                   onChange={(e) => setKids((x) => ({ ...x, [g.key]: { ...x[g.key], [k]: e.target.value } }))} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
              {g.others.map((iss) => (
                <label key={ikey(iss)} className="ai-all-row ai-all-done">
                  <span className="ai-all-k">
                    <span className="ai-label">{titleOf(iss)}</span>
                    <span className="ai-msg">{textOf(iss)} <RefLink iss={iss} />
                      {isDup(iss) && <> <Link className="ai-ref" to={mergeHref(h.id, iss)}>قارن وادمج ←</Link></>}</span>
                  </span>
                  <span className="ai-all-v ai-check">
                    <input type="checkbox" checked={!!done[ikey(iss)]} onChange={(e) => setDone((x) => ({ ...x, [ikey(iss)]: e.target.checked }))} />
                    {isDup(iss) ? 'مو مكرّر، أغلق الملاحظة' : `${DONE_LABEL}، أغلق الملاحظة`}
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
          {errors.length > 0 && (
            <div className="error" role="alert">
              <strong>لم يُحفظ كلّ شيء — صحّح هذه وأعد الحفظ:</strong>
              <ul style={{ margin: '4px 0 0' }}>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </div>
          )}
          <div className="dialog-actions ai-all-actions">
            <button type="submit" disabled={busy || nothing || missingMarital.length > 0}>
              {busy ? 'جارٍ الحفظ…' : nothing ? 'لا تغيير بعد' : `حفظ (${pending.length + closes.length})`}
            </button>
            <button type="button" className="ghost" disabled={busy} onClick={onClose}>إغلاق</button>
            {missingMarital.length > 0 && <span className="ai-msg">اختر الحالة الاجتماعية لـ {missingMarital.map((g) => g.title).join('، ')}</span>}
          </div>
        </form>
      </div>
    </div>
  )
}

export default function ArchiveIssues({ h, canEdit, onChanged }) {
  const dlg = useDialogs()
  const [fixing, setFixing] = useState(null)
  const [fixAll, setFixAll] = useState(false)
  const [busyKey, setBusyKey] = useState(null)
  const issues = h.archive_issues || []
  if (issues.length === 0) return null
  const needs = issues.filter((i) => i.needs_fix)
  const info = issues.filter((i) => !i.needs_fix)
  const key = (i) => `${i.scope}-${i.entity_id}-${i.code}`

  const done = async (iss) => {
    setBusyKey(key(iss))
    try { await api.closeFamilyIssue(h.id, { scope: iss.scope, entity_id: iss.entity_id, code: iss.code }); onChanged() }
    catch (e) { await dlg.alert({ title: 'تعذّر الإغلاق', body: e.message }) }
    finally { setBusyKey(null) }
  }
  const row = (iss) => (
    <IssueRow key={key(iss)} iss={iss} familyId={h.id} canEdit={canEdit} busy={busyKey === key(iss)}
              onFix={() => setFixing(iss)} onDone={() => done(iss)} />
  )

  return (
    <section className="card ai-card" aria-labelledby="ai-h">
      <div className="ff-sec-row">
        <h3 id="ai-h" className="ff-sec-h" style={{ margin: 0 }}>
          ملاحظات من الأرشيف{needs.length > 0 && <span className="ai-count">{needs.length}</span>}
        </h3>
        {canEdit && <button type="button" onClick={() => setFixAll(true)}>صحّح الكل</button>}
      </div>
      <p className="ff-note">
        ما وُجد ناقصاً أو غير صحيح في الورق عند نقله إلى النظام.
        {canEdit && ' صحّح الحقل فتُغلق الملاحظة، أو اضغط «ما في شي يتصحّح» إن لم يكن فيها ما يُصلَح. والملف المكرّر: «قارن وادمج».'}
      </p>
      {needs.length > 0 && <ul className="ai-list">{needs.map(row)}</ul>}
      {info.length > 0 && (
        <details className="ai-info" open={needs.length === 0}>
          <summary>للعلم ({info.length}) — لا تحتاج عملاً الآن، وتُكمَل حين تراجع العائلة</summary>
          <ul className="ai-list">{info.map(row)}</ul>
        </details>
      )}
      {fixAll && <FixAllDialog h={h} onClose={() => setFixAll(false)} onChanged={onChanged} />}
      {fixing && <FixDialog h={h} iss={fixing} onClose={() => setFixing(null)}
                            onSaved={() => { setFixing(null); onChanged() }} />}
    </section>
  )
}
