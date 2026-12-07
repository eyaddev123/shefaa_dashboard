import { useCallback, useEffect, useMemo, useState } from 'react'
import { useDialogs } from '../dialogs.jsx'
import { api, todayLocal, fmtDay, NUM_LOCALE } from '../api.js'
import { useToast } from '../action-feedback.jsx'
import { useRole } from '../RoleContext.jsx'
import { canWriteCampaigns } from '../permissions.js'
import { matchesAr } from '../arabic-search.js'
import { Modal } from '../components/inventory/shared.jsx'

// ═══ العيادات — الحملات المجانية ═══
// «مرة سرطان الثدي حملة شهر لدكتورة وحدة، ومرة 3 أيام معاينة مجانية بعيد التحرير» (المستخدم 2026-12-04).
// الصفحة تجيب أسئلة المشرفة بترتيبها:
//   ١) هل في حملة الآن أو قريباً؟ وعلى مَن؟         — بطاقات الجارية والقادمة أعلى الصفحة
//   ٢) كم مريضاً استفاد، وكم تنازل المركز؟          — الأرقام على البطاقة، والتفصيل لكل دكتور بنافذة
//   ٣) إنشاء حملة أو تعديلها أو إلغاؤها              — نافذة واحدة (المشرفة وحدها)
//   ٤) ما الذي جرى سابقاً؟                          — الحملات المنتهية والملغاة تحت
// الحساب كلّه في الخادم (clinic-campaigns.js): الحجز يأخذ سعر الحملة تلقائياً، والحجز السابق الذي
// لم يحضر يتبعها، ومن حضر لا يتغيّر.
// المتبرّعون حسب الدكتور (2026-12-05): «في منهم تبرّع وفي منهم لا» — أجر الدكتور ثلاثة خيارات، وزرّ
// «المتبرّعون» على البطاقة يعلّم من يردّ على الإعلان. التبرّع يشمل كلّ مرضاه بالحملة، والردّ ينبّه
// بالأيام الماضية «إن كان قبض». الوصل لا يذكر التبرّع (للإدارة وحدها، قرار المستخدم).

const fmtNum = (n) => Number(n || 0).toLocaleString(NUM_LOCALE, { maximumFractionDigits: 2 })
const asDate = (s) => new Date(`${s}T00:00:00`)
const day = (s) => fmtDay(asDate(s))
const dayShort = (s) => fmtDay(asDate(s), { year: false })
const rangeText = (c) => (c.starts_on === c.ends_on ? `يوم ${fmtDay(asDate(c.starts_on), { weekday: true })}`
  : `من ${dayShort(c.starts_on)} إلى ${day(c.ends_on)}`)
// كم بقي: «آخر يوم» / «بقي يومان» للجارية، و«تبدأ غداً» / «تبدأ بعد 3 أيام» للقادمة
function timeLeft(c, today) {
  const span = (a, b) => Math.round((asDate(b) - asDate(a)) / 86400000)
  if (c.state === 'running') {
    const n = span(today, c.ends_on) + 1
    return n <= 1 ? 'آخر يوم اليوم' : `بقي ${plural(n, 'يوم واحد', 'يومان', 'أيام', 'يوماً')}`
  }
  if (c.state === 'upcoming') {
    const n = span(today, c.starts_on)
    return n === 1 ? 'تبدأ غداً' : `تبدأ بعد ${plural(n, 'يوم واحد', 'يومين', 'أيام', 'يوماً')}`
  }
  return null
}
const daysCount = (c) => Math.round((asDate(c.ends_on) - asDate(c.starts_on)) / 86400000) + 1
function plural(n, one, two, few, many) {
  if (n === 1) return one
  if (n === 2) return two
  return `${fmtNum(n)} ${n % 100 >= 3 && n % 100 <= 10 ? few : many}`
}
const patientsText = (n) => plural(n, 'مريض واحد', 'مريضان', 'مرضى', 'مريضاً')
const daysText = (n) => plural(n, 'يوم واحد', 'يومان', 'أيام', 'يوماً')

// «المعاينة مجاناً» · «المعاينة والمراجعة بخصم 50%»
export function offerText(c) {
  const what = [c.includes_consultation && 'المعاينة', c.includes_followup && 'المراجعة'].filter(Boolean).join(' و')
  return Number(c.discount_percent) >= 100 ? `${what} مجاناً` : `${what} بخصم ${fmtNum(c.discount_percent)}%`
}
const whoText = (c) => (c.all_doctors ? 'عند كل الدكاترة' : `عند ${c.doctors.map((d) => d.name).join('، ')}`)
const payText = (paid) => (paid ? 'المركز يدفع للدكتور حقّه عن كل مريض كالعادة' : 'الدكتور متبرّع — مرضى الحملة لا يُحسبون في أجره')
// أجر الدكتور بالحملة: center = المركز يدفع للكل، all = الكل متبرّع، per = حسب الدكتور (المتبرّعون بأسمائهم)
const payModeOf = (c) => (!c.doctor_paid ? 'all' : c.volunteers?.length ? 'per' : 'center')
const names = (list) => list.map((d) => d.name).join('، ')
function payLine(c) {
  if (!c.doctor_paid) return 'الدكاترة متبرّعون — مرضى الحملة لا يُحسبون في أجرهم'
  if (c.volunteers?.length) return `متبرّع: ${names(c.volunteers)} — والباقي المركز يدفع لهم حقّهم كالعادة`
  return payText(true)
}

/**
 * تنبيه الأيام الماضية بعد تعليم متبرّع أو إزالته: النظام لا يعرف من قبض (الكشف ورقة يوقّعها الدكتور)،
 * فيذكر الأيام والمبلغ «إن كان». ⇒ نصّ بأسطر، أو null
 */
export function pastPaidText(list) {
  if (!list?.length) return null
  return list.map((p) => {
    const when = `${patientsText(p.patients)} حضروا ${p.days.map(dayShort).join('، ')}`
    if (!p.amount) return `${p.doctor_name}: ${when} — حسابه لا يتغيّر.`
    // المبلغ = سعر مرضاه + يومية تلك الأيام وساعاتها (الحملة تحذف اليوم — 2026-12-06)
    return p.volunteer
      ? `${p.doctor_name}: ${when}. إذا كان قبض عن تلك الأيام، فقد أخذ ${fmtNum(p.amount)} ل.س زيادة.`
      : `${p.doctor_name}: ${when}. إذا كان انحاسب بدونها، فله ${fmtNum(-p.amount)} ل.س.`
  }).join('\n\n')
}

// قائمة دكاترة بمربّع «متبرّع» وبحث — في نافذة الحملة ونافذة «المتبرّعون»
function VolunteerPicker({ candidates, value, onChange }) {
  const [q, setQ] = useState('')
  const shown = q.trim() ? candidates.filter((d) => matchesAr(`${d.name} ${d.specialty || ''}`, q)) : candidates
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
  return (
    <div className="cmp-doctors cmp-vol">
      {candidates.length > 6 && (
        <input type="search" className="cmp-doc-search" placeholder="ابحث بالاسم أو الاختصاص" value={q}
          onChange={(e) => setQ(e.target.value)} aria-label="بحث في الدكاترة" />
      )}
      <ul>
        {shown.map((d) => {
          const id = Number(d.id)
          const on = value.includes(id)
          return (
            <li key={id}>
              <label className={on ? 'on' : ''}>
                <input type="checkbox" checked={on} onChange={() => toggle(id)} />
                <span className="cmp-doc-name">{d.name}</span>
                {d.specialty && <span className="cmp-doc-spec">{d.specialty}</span>}
                <span className={`cmp-vol-tag${on ? ' is-on' : ''}`}>{on ? 'متبرّع' : 'المركز يدفع'}</span>
              </label>
            </li>
          )
        })}
        {!shown.length && <li className="muted cmp-doc-empty">لا نتائج</li>}
      </ul>
      <small className="hint">{value.length ? `${plural(value.length, 'متبرّع واحد', 'متبرّعان', 'متبرّعين', 'متبرّعاً')}، والباقي المركز يدفع لهم` : 'علّمي من ردّ أنّه متبرّع — الباقي المركز يدفع لهم'}</small>
    </div>
  )
}

const STATE = {
  running: { label: 'جارية الآن', cls: 'good' },
  upcoming: { label: 'قادمة', cls: 'blue' },
  ended: { label: 'انتهت', cls: '' },
  cancelled: { label: 'ملغاة', cls: 'bad' },
}

// ═══════ نافذة الإنشاء والتعديل ═══════
const blank = (today) => ({
  name: '', starts_on: today, ends_on: today, all_doctors: true, doctor_ids: [],
  includes_consultation: true, includes_followup: false, free: true, discount_percent: '50',
  pay_mode: 'center', volunteer_ids: [], note: '',
})
const fromCampaign = (c) => ({
  name: c.name, starts_on: c.starts_on, ends_on: c.ends_on, all_doctors: c.all_doctors,
  doctor_ids: c.doctors.map((d) => d.id), includes_consultation: c.includes_consultation,
  includes_followup: c.includes_followup, free: Number(c.discount_percent) >= 100,
  discount_percent: Number(c.discount_percent) >= 100 ? '50' : String(c.discount_percent),
  pay_mode: payModeOf(c), volunteer_ids: (c.volunteers || []).map((d) => d.id), note: c.note || '',
})

function Seg({ name, value, options, onChange, label }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <label key={String(v)} className={value === v ? 'on' : ''}>
          <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
          {text}
        </label>
      ))}
    </div>
  )
}

function CampaignDialog({ campaign, doctors, today, onClose, onSaved }) {
  const [form, setForm] = useState(() => (campaign ? fromCampaign(campaign) : blank(today)))
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const onInput = (k) => (e) => set(k)(e.target.value)

  // الموقوفون لا يظهرون إلا إن كانوا مختارين أصلاً في حملةٍ قديمة
  const pool = doctors.filter((d) => d.is_active !== false || form.doctor_ids.includes(Number(d.id)))
  const shown = q.trim() ? pool.filter((d) => matchesAr(`${d.name} ${d.specialty || ''}`, q)) : pool
  const toggleDoctor = (id) => setForm((f) => ({ ...f, doctor_ids: f.doctor_ids.includes(id)
    ? f.doctor_ids.filter((x) => x !== id) : [...f.doctor_ids, id] }))

  const percent = form.free ? 100 : Number(form.discount_percent)
  // مرشّحو التبرّع: دكاترة الحملة نفسها (كل الفعّالين، أو المختارون)
  const volCandidates = form.all_doctors ? pool.filter((d) => d.is_active !== false || form.volunteer_ids.includes(Number(d.id)))
    : pool.filter((d) => form.doctor_ids.includes(Number(d.id)))
  const volIds = form.pay_mode === 'per' ? form.volunteer_ids.filter((id) => volCandidates.some((d) => Number(d.id) === id)) : []
  const preview = {
    ...form, discount_percent: percent, doctor_paid: form.pay_mode !== 'all',
    doctors: pool.filter((d) => form.doctor_ids.includes(Number(d.id))),
    volunteers: pool.filter((d) => volIds.includes(Number(d.id))),
  }
  const ready = form.name.trim() && form.starts_on && form.ends_on && form.ends_on >= form.starts_on
    && (form.includes_consultation || form.includes_followup)
    && (form.all_doctors || form.doctor_ids.length > 0)
    && percent > 0 && percent <= 100

  const submit = async (e) => {
    e.preventDefault()
    if (!ready || busy) return
    setBusy(true); setErr(null)
    const body = {
      name: form.name, starts_on: form.starts_on, ends_on: form.ends_on, all_doctors: form.all_doctors,
      doctor_ids: form.all_doctors ? [] : form.doctor_ids, includes_consultation: form.includes_consultation,
      includes_followup: form.includes_followup, discount_percent: percent, doctor_paid: form.pay_mode !== 'all',
      volunteer_doctor_ids: volIds, note: form.note,
    }
    try {
      const r = campaign ? await api.clinic.updateCampaign(campaign.id, body) : await api.clinic.addCampaign(body)
      onSaved(r)
    } catch (ex) { setErr(ex.message); setBusy(false) }
  }

  return (
    <Modal title={campaign ? `تعديل حملة «${campaign.name}»` : 'حملة جديدة'} busy={busy} onClose={onClose} sheet
      subtitle="الحجز في أيام الحملة يأخذ سعرها تلقائياً، ومن حضر ودفع لا يتغيّر.">
      <form className="cmp-form" onSubmit={submit}>
        <div className="cmp-row">
          <label className="cmp-k" htmlFor="cmp-name">اسم الحملة</label>
          <div className="cmp-v">
            <input id="cmp-name" value={form.name} maxLength={150} autoFocus required
              placeholder="مثال: عيد التحرير" onChange={onInput('name')} />
          </div>
        </div>

        <div className="cmp-row">
          <label className="cmp-k" htmlFor="cmp-from">الأيام</label>
          <div className="cmp-v cmp-dates">
            <input id="cmp-from" type="date" aria-label="من" value={form.starts_on} required onChange={(e) => {
              const v = e.target.value
              setForm((f) => ({ ...f, starts_on: v, ends_on: f.ends_on < v ? v : f.ends_on }))
            }} />
            <span className="cmp-to">إلى</span>
            <input id="cmp-to" type="date" aria-label="إلى" value={form.ends_on} min={form.starts_on} required onChange={onInput('ends_on')} />
            {form.starts_on && form.ends_on >= form.starts_on && <span className="cmp-days">{daysText(daysCount(form))}</span>}
          </div>
        </div>

        <div className="cmp-row">
          <span className="cmp-k">تشمل</span>
          <div className="cmp-v">
            <div className="cmp-checks">
              <label className={form.includes_consultation ? 'on' : ''}><input type="checkbox" checked={form.includes_consultation}
                onChange={(e) => set('includes_consultation')(e.target.checked)} /> المعاينة</label>
              <label className={form.includes_followup ? 'on' : ''}><input type="checkbox" checked={form.includes_followup}
                onChange={(e) => set('includes_followup')(e.target.checked)} /> المراجعة</label>
            </div>
            <small className="hint">الإجراءات تبقى بأسعارها.</small>
          </div>
        </div>

        <div className="cmp-row">
          <span className="cmp-k">السعر</span>
          <div className="cmp-v cmp-inline">
            <Seg name="cmp-free" label="السعر" value={form.free} onChange={set('free')}
              options={[[true, 'مجاناً'], [false, 'خصم بنسبة']]} />
            {!form.free && (
              <span className="cmp-pct">
                <input type="number" min="1" max="99" step="1" aria-label="نسبة الخصم" value={form.discount_percent}
                  onChange={onInput('discount_percent')} />
                <span>%</span>
              </span>
            )}
          </div>
        </div>

        <div className="cmp-row">
          <span className="cmp-k">الدكاترة</span>
          <div className="cmp-v">
            <Seg name="cmp-all" label="الدكاترة" value={form.all_doctors} onChange={set('all_doctors')}
              options={[[true, 'كل الدكاترة'], [false, 'دكاترة محدّدون']]} />
            {!form.all_doctors && (
              <div className="cmp-doctors">
                <input type="search" className="cmp-doc-search" placeholder="ابحث بالاسم أو الاختصاص" value={q}
                  onChange={(e) => setQ(e.target.value)} aria-label="بحث في الدكاترة" />
                <ul>
                  {shown.map((d) => {
                    const id = Number(d.id)
                    return (
                      <li key={id}>
                        <label className={form.doctor_ids.includes(id) ? 'on' : ''}>
                          <input type="checkbox" checked={form.doctor_ids.includes(id)} onChange={() => toggleDoctor(id)} />
                          <span className="cmp-doc-name">{d.name}</span>
                          {d.specialty && <span className="cmp-doc-spec">{d.specialty}</span>}
                        </label>
                      </li>
                    )
                  })}
                  {!shown.length && <li className="muted cmp-doc-empty">لا نتائج</li>}
                </ul>
                <small className="hint">{form.doctor_ids.length ? `اخترتِ ${plural(form.doctor_ids.length, 'دكتوراً واحداً', 'دكتورين', 'دكاترة', 'دكتوراً')}` : 'اختاري دكتوراً واحداً على الأقل'}</small>
              </div>
            )}
          </div>
        </div>

        <div className="cmp-row">
          <span className="cmp-k">أجر الدكتور</span>
          <div className="cmp-v">
            <Seg name="cmp-pay" label="أجر الدكتور" value={form.pay_mode} onChange={set('pay_mode')}
              options={[['center', 'المركز يدفع للكل'], ['all', 'الكل متبرّع'], ['per', 'حسب الدكتور']]} />
            {form.pay_mode === 'all' && <small className="hint">مرضى الحملة لا يُحسبون في أجر أيّ دكتور.</small>}
            {form.pay_mode === 'per' && (
              <VolunteerPicker candidates={volCandidates} value={form.volunteer_ids} onChange={set('volunteer_ids')} />
            )}
          </div>
        </div>

        <div className="cmp-row">
          <label className="cmp-k" htmlFor="cmp-note">ملاحظة</label>
          <div className="cmp-v">
            <input id="cmp-note" value={form.note} maxLength={500} onChange={onInput('note')}
              placeholder="اختيارية — مثال: بالتنسيق مع مديرية الصحة" />
          </div>
        </div>

        {ready && (
          <p className="cmp-preview" aria-live="polite">
            <b>{rangeText(preview)}</b> ({daysText(daysCount(preview))}): {offerText(preview)} {whoText(preview)}.
            {' '}{payLine(preview)}.
          </p>
        )}
        {err && <div className="error" role="alert">{err}</div>}
        <div className="dialog-actions">
          <button type="submit" disabled={!ready || busy}>{busy ? 'جارٍ الحفظ…' : campaign ? 'حفظ التعديل' : 'إنشاء الحملة'}</button>
          <button type="button" className="ghost" onClick={onClose} disabled={busy}>إلغاء</button>
        </div>
      </form>
    </Modal>
  )
}

// ═══════ التفصيل لكل دكتور ═══════
function ReportDialog({ campaign, onClose }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => { api.clinic.campaignReport(campaign.id).then(setData).catch((e) => setErr(e.message)) }, [campaign.id])
  const rows = data?.doctors || []
  const sum = (k) => rows.reduce((t, r) => t + Number(r[k] || 0), 0)
  const hasVol = !campaign.doctor_paid || campaign.volunteers?.length > 0
  return (
    <Modal title={`حملة «${campaign.name}» — حسب الدكتور`} subtitle={`${rangeText(campaign)} · ${offerText(campaign)}`} wide onClose={onClose}>
      {err && <div className="error">{err}</div>}
      {!data && !err && <p className="muted">جارٍ التحميل…</p>}
      {data && !rows.length && <p className="muted">لم يُحجز أحد بهذه الحملة بعد.</p>}
      {rows.length > 0 && (
        <table className="rtable cmp-report">
          <thead><tr><th>الدكتور</th><th>حضروا</th><th>تنازل المركز عن</th><th>ينتظرون</th>
            {hasVol && <th>أجره</th>}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.doctor_id}>
                <td data-label="الدكتور">{r.doctor_name}</td>
                <td className="num" data-label="حضروا">{fmtNum(r.patients)}
                  {r.followups > 0 && <span className="muted"> ({fmtNum(r.consultations)} معاينة، {fmtNum(r.followups)} مراجعة)</span>}</td>
                <td className="num" data-label="تنازل المركز عن">{fmtNum(r.waived)} ل.س</td>
                <td className="num" data-label="ينتظرون">{r.waiting ? fmtNum(r.waiting) : '—'}</td>
                {hasVol && <td data-label="أجره">{r.volunteer ? <span className="cmp-vol-tag is-on">متبرّع</span> : <span className="cmp-vol-tag">المركز يدفع</span>}
                  {r.volunteered > 0 && <span className="muted"> لا يُحسب له {plural(Number(r.volunteered), 'مريض واحد', 'مريضان', 'مرضى', 'مريضاً')}</span>}</td>}
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot><tr><td>المجموع</td><td className="num">{fmtNum(sum('patients'))}</td>
              <td className="num">{fmtNum(sum('waived'))} ل.س</td><td className="num">{sum('waiting') ? fmtNum(sum('waiting')) : '—'}</td>
              {hasVol && <td>{sum('volunteered') ? `لا يُحسب ${plural(sum('volunteered'), 'مريض واحد', 'مريضان', 'مرضى', 'مريضاً')}` : '—'}</td>}</tr></tfoot>
          )}
        </table>
      )}
      <div className="dialog-actions"><button type="button" className="ghost" onClick={onClose}>إغلاق</button></div>
    </Modal>
  )
}

// ═══════ المتبرّعون: كلّما ردّ دكتور على الإعلان ═══════
function VolunteersDialog({ campaign, doctors, onClose, onSaved }) {
  const candidates = campaign.all_doctors
    ? doctors.filter((d) => d.is_active !== false || campaign.volunteers.some((v) => v.id === Number(d.id)))
    : campaign.doctors.map((d) => doctors.find((x) => Number(x.id) === d.id) || d)
  const [ids, setIds] = useState(() => campaign.volunteers.map((d) => d.id))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const same = ids.length === campaign.volunteers.length && ids.every((id) => campaign.volunteers.some((v) => v.id === id))
  const save = async () => {
    setBusy(true); setErr(null)
    try { onSaved(await api.clinic.setCampaignVolunteers(campaign.id, ids)) } catch (ex) { setErr(ex.message); setBusy(false) }
  }
  return (
    <Modal title={`المتبرّعون — حملة «${campaign.name}»`} busy={busy} onClose={onClose} sheet
      subtitle="علّمي من قال إنّه متبرّع. التبرّع يشمل كلّ مرضاه بالحملة من أوّل يوم، والباقي المركز يدفع لهم حقّهم كالعادة.">
      <VolunteerPicker candidates={candidates} value={ids} onChange={setIds} />
      {err && <div className="error" role="alert">{err}</div>}
      <div className="dialog-actions">
        <button type="button" onClick={save} disabled={busy || same}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        <button type="button" className="ghost" onClick={onClose} disabled={busy}>إلغاء</button>
      </div>
    </Modal>
  )
}

// ═══════ بطاقة حملة ═══════
function CampaignCard({ c, today, canWrite, onEdit, onCancel, onReport, onVolunteers }) {
  const st = STATE[c.state] || STATE.ended
  const live = c.state === 'running' || c.state === 'upcoming'
  const left = timeLeft(c, today)
  return (
    <article className={`card cmp-card is-${c.state}`}>
      <header className="cmp-card-head">
        <h3>{c.name} <span className={`badge sm ${st.cls}`}>{st.label}</span></h3>
        <div className="cmp-actions">
          {(c.patients > 0 || c.waiting > 0) && <button type="button" className="ghost" onClick={() => onReport(c)}>حسب الدكتور</button>}
          {/* ردٌّ متأخّر على الإعلان مسموح بعد انتهاء الحملة كذلك */}
          {canWrite && c.doctor_paid && c.state !== 'cancelled' && (
            <button type="button" className="ghost" onClick={() => onVolunteers(c)}>المتبرّعون{c.volunteers?.length ? ` (${fmtNum(c.volunteers.length)})` : ''}</button>
          )}
          {canWrite && live && <button type="button" className="ghost" onClick={() => onEdit(c)}>تعديل</button>}
          {canWrite && live && <button type="button" className="ghost cmp-cancel" onClick={() => onCancel(c)}>إلغاء الحملة</button>}
        </div>
      </header>
      <p className="cmp-when">
        {rangeText(c)} <span className="cmp-sep">·</span> {daysText(daysCount(c))}
        {left && <> <span className="cmp-sep">·</span> <b className="cmp-left">{left}</b></>}
      </p>
      <p className="cmp-offer"><b>{offerText(c)}</b> {whoText(c)}. <span className="cmp-pay">{payLine(c)}.</span></p>
      {c.note && <p className="cmp-note">{c.note}</p>}
      <footer className="cmp-foot">
        <dl className="cmp-stats">
          <div><dt>حضروا</dt><dd>{c.patients ? patientsText(c.patients) : 'لا أحد بعد'}</dd></div>
          <div><dt>تنازل المركز عن</dt><dd>{fmtNum(c.waived)} <small>ل.س</small></dd></div>
          {live && <div><dt>حجوزات تنتظر</dt><dd>{c.waiting ? fmtNum(c.waiting) : '—'}</dd></div>}
        </dl>
        <p className="cmp-meta">
          أنشأتها {c.created_by_name || '—'}
          {c.updated_by_name && <> · عدّلها {c.updated_by_name}</>}
          {c.state === 'cancelled' && <> · ألغاها {c.cancelled_by_name || '—'}: {c.cancel_reason}</>}
        </p>
      </footer>
    </article>
  )
}

export default function ClinicCampaigns() {
  const { clinicRole } = useRole()
  const canWrite = canWriteCampaigns(clinicRole)
  const dlg = useDialogs()
  const [toast, showToast] = useToast()
  const [data, setData] = useState(null)
  const [doctors, setDoctors] = useState([])
  const [err, setErr] = useState(null)
  const [editing, setEditing] = useState(null)   // null | 'new' | campaign
  const [report, setReport] = useState(null)
  const [volFor, setVolFor] = useState(null)
  const [showPast, setShowPast] = useState(false)

  const load = useCallback(async () => {
    try { setData(await api.clinic.campaigns()); setErr(null) } catch (e) { setErr(e.message) }
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => { if (canWrite) api.clinic.doctors().then((d) => setDoctors(Array.isArray(d) ? d : d?.doctors || [])).catch(() => {}) }, [canWrite])

  const today = data?.today || todayLocal()
  const list = data?.campaigns || []
  const current = useMemo(() => list.filter((c) => c.state === 'running' || c.state === 'upcoming')
    .sort((a, b) => a.starts_on.localeCompare(b.starts_on)), [list])
  const past = list.filter((c) => c.state === 'ended' || c.state === 'cancelled')

  // ما قبضه الدكتور بأيامٍ مضت لا يعرفه النظام — فتنبيهٌ بالأيام والمبلغ «إن كان» (قرار المستخدم)
  const warnPast = (r) => {
    const text = pastPaidText(r.pastPaid)
    if (text) dlg.alert({ title: 'تنبيه: أيام مضت تغيّر فيها حساب الدكتور', body: text })
  }
  const saved = (r) => {
    setEditing(null)
    const n = r.resynced || 0
    showToast(n ? `حُفظت الحملة — وتغيّر سعر ${plural(n, 'حجز واحد', 'حجزين', 'حجوزات', 'حجزاً')} لم يحضر أصحابها بعد`
      : 'حُفظت الحملة', 'success', 5000)
    warnPast(r)
    load()
  }
  const volSaved = (r) => {
    setVolFor(null)
    const n = r.doctorPaidChanged || 0
    showToast(n ? `حُفظ المتبرّعون — وتغيّر حساب ${plural(n, 'مريض واحد', 'مريضين', 'مرضى', 'مريضاً')}` : 'حُفظ المتبرّعون', 'success', 5000)
    warnPast(r)
    load()
  }
  const cancel = async (c) => {
    const reason = await dlg.prompt({
      title: `إلغاء حملة «${c.name}»`,
      body: 'الحجوزات التي لم يحضر أصحابها ترجع لسعرها العادي. ومن حضر ودفع يبقى كما هو.',
      placeholder: 'سبب الإلغاء', confirmLabel: 'إلغاء الحملة', cancelLabel: 'رجوع', danger: true, required: true,
    })
    if (!reason || !reason.trim()) return
    try {
      const r = await api.clinic.cancelCampaign(c.id, reason.trim())
      showToast(r.resynced ? `أُلغيت — ورجع ${plural(r.resynced, 'حجز واحد', 'حجزان', 'حجوزات', 'حجزاً')} لسعره العادي` : 'أُلغيت الحملة', 'success', 5000)
      load()
    } catch (e) { showToast(e.message) }
  }

  return (
    <div className="cmp-page">
      <div className="page-head cmp-head">
        <div>
          <h2>الحملات</h2>
          <p className="subtitle">أيامٌ تكون فيها المعاينة مجانية أو بخصم. الاستقبال يحجز كالعادة، والسعر يتغيّر وحده.</p>
        </div>
        {canWrite && <button type="button" onClick={() => setEditing('new')}>+ حملة جديدة</button>}
      </div>
      {toast}
      {err && <div className="error">{err}</div>}
      {!data && !err && <p className="muted">جارٍ التحميل…</p>}

      {data && !current.length && (
        <div className="card cmp-empty">
          <p>لا حملة جارية ولا قادمة.</p>
          {canWrite && <p className="muted">أنشئي حملة قبل موعدها، فتصير الحجوزات في أيامها بسعرها تلقائياً.</p>}
        </div>
      )}
      {current.map((c) => <CampaignCard key={c.id} c={c} today={today} canWrite={canWrite}
        onEdit={setEditing} onCancel={cancel} onReport={setReport} onVolunteers={setVolFor} />)}

      {past.length > 0 && (
        <section className="cmp-past">
          <button type="button" className="link-btn" onClick={() => setShowPast((v) => !v)} aria-expanded={showPast}>
            {showPast ? 'إخفاء' : 'عرض'} الحملات السابقة ({fmtNum(past.length)})
          </button>
          {showPast && past.map((c) => <CampaignCard key={c.id} c={c} today={today} canWrite={canWrite}
            onEdit={setEditing} onCancel={cancel} onReport={setReport} onVolunteers={setVolFor} />)}
        </section>
      )}

      {editing && <CampaignDialog campaign={editing === 'new' ? null : editing} doctors={doctors} today={today}
        onClose={() => setEditing(null)} onSaved={saved} />}
      {report && <ReportDialog campaign={report} onClose={() => setReport(null)} />}
      {volFor && <VolunteersDialog campaign={volFor} doctors={doctors} onClose={() => setVolFor(null)} onSaved={volSaved} />}
    </div>
  )
}
