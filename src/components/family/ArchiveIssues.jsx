import { useState } from 'react'
import { api, todayLocal, MARITAL_STATUS } from '../../api.js'
import { useDialogs } from '../../dialogs.jsx'

// ═══ ملاحظات الأرشيف داخل ملف العائلة (فرع family-issues، 2026-12-01) ═══
// ما وُجد ناقصاً أو غير صحيح في الورق عند نقله، للملف وأفراده (لا الطلبات القديمة).
// «صحّح» يفتح الحقل المعنيّ وحده، والخادم يُغلق الملاحظة حين يتغيّر الحقل؛
// «تمّ» يُغلقها بلا تعديل (ما لا حقل له، أو الأرشيف فيه صحيح). كلّ إغلاقٍ بسجلّ التعديلات.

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

function IssueRow({ iss, canEdit, onFix, onDone, busy }) {
  return (
    <li className="ai-row">
      <div className="ai-text">
        <span className="ai-label">
          {iss.scope === 'person' && <span className="ai-name">{iss.name} · </span>}
          {iss.label}
          {iss.severity === 'block' && <span className="ai-must">ضروري</span>}
        </span>
        <span className="ai-msg">{shortMsg(iss.message)}</span>
      </div>
      {canEdit && (
        <div className="ai-actions">
          {iss.fix_field && <button type="button" className="ff-btn-soft" onClick={onFix}>صحّح</button>}
          <button type="button" className="ghost ai-done" disabled={busy} onClick={onDone}
                  title="إغلاق الملاحظة بلا تعديل: لا شيء يُصلَح فيها، أو الأرشيف صحيح">تمّ</button>
        </div>
      )}
    </li>
  )
}

export default function ArchiveIssues({ h, canEdit, onChanged }) {
  const dlg = useDialogs()
  const [fixing, setFixing] = useState(null)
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
    <IssueRow key={key(iss)} iss={iss} canEdit={canEdit} busy={busyKey === key(iss)}
              onFix={() => setFixing(iss)} onDone={() => done(iss)} />
  )

  return (
    <section className="card ai-card" aria-labelledby="ai-h">
      <h3 id="ai-h" className="ff-sec-h" style={{ margin: 0 }}>
        ملاحظات من الأرشيف{needs.length > 0 && <span className="ai-count">{needs.length}</span>}
      </h3>
      <p className="ff-note">
        ما وُجد ناقصاً أو غير صحيح في الورق عند نقله إلى النظام.
        {canEdit && ' صحّح الحقل فتُغلق الملاحظة، أو اضغط «تمّ» إن لم يكن فيها ما يُصلَح.'}
      </p>
      {needs.length > 0 && <ul className="ai-list">{needs.map(row)}</ul>}
      {info.length > 0 && (
        <details className="ai-info" open={needs.length === 0}>
          <summary>للعلم ({info.length}) — لا تحتاج عملاً الآن، وتُكمَل حين تراجع العائلة</summary>
          <ul className="ai-list">{info.map(row)}</ul>
        </details>
      )}
      {fixing && <FixDialog h={h} iss={fixing} onClose={() => setFixing(null)}
                            onSaved={() => { setFixing(null); onChanged() }} />}
    </section>
  )
}
