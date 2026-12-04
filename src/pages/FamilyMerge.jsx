import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, RELATIONS, MARITAL_STATUS } from '../api.js'
import { useDialogs } from '../dialogs.jsx'
import { useRole } from '../RoleContext.jsx'
import FamilyCombobox from '../components/FamilyCombobox.jsx'
import Combobox from '../components/Combobox.jsx'
import { normalizeAr } from '../arabic-search.js'
import { fmtYmd, isFemale, isWife, WIVES, FATHER_STATUS } from '../family-file.js'

// ═══ «قارن وادمج»: دمج ملفّي عائلة (family-merge، 2026-12-03) ═══
// من ملاحظة «ملف مكرّر في الأرشيف الورقي». الملفان جنباً إلى جنب، والموظفة تختار:
//   • أيّهما يبقى (الافتراضي: الملف الفارغ «[بلا اسم…]» هو المكرّر، وإلا فالذي فتحت منه)،
//   • قيمة كلّ خانة مختلفة في رأس الملف (الفارغة تتعبّى من الآخر بنفسها)،
//   • كلّ فردٍ من المكرّر: نفس شخصٍ في الباقي (النظام يقترح بالاسم وهي تؤكّد)، أو فرد جديد ينتقل،
//     أو فارغ/غلط يُحذف (لمن لا طلب له).
// المكرّر بعدها يختفي من القوائم ورقمه يوصل للباقي (قرار المستخدم).

const FIELDS = [
  ['opened_at', 'تاريخ فتح الملف', 'opened_ymd'],
  ['mobile', 'الجوال (واتساب)'], ['phone', 'هاتف أرضي'],
  ['current_address', 'العنوان الحالي'], ['previous_address', 'العنوان في داريا سابقاً'],
  ['applicant_name', 'مقدّم الطلب'], ['applicant_phone', 'هاتف مقدّم الطلب'],
  ['family_card_no', 'رقم البطاقة العائلية'], ['family_card_date', 'تاريخ البطاقة', 'family_card_ymd'],
  ['civil_registry', 'مكان ورقم القيد'], ['notes', 'ملاحظات'],
  ['father_status', 'وضع الأب'], ['father_status_year', 'من سنة (الأب)'], ['father_status_notes', 'ملاحظة عن الأب'],
]
const LTR = new Set(['mobile', 'phone', 'applicant_phone', 'family_card_no'])
// عدد بكلمته: «طلب» للواحد و«طلبات» لغيره (لا «1 طلبات»)
const cnt = (n, one, many) => (n === 1 ? `${one} واحد` : `${n} ${many}`)
const isEmpty = (v) => v == null || String(v).trim() === ''
const isPlaceholder = (name) => !name || /^\s*[[\\]/.test(name)
// ليش اقترحناه — جملة لا شارات
const candWhy = (c) => [
  c.same_nid && 'نفس الرقم الوطني',
  c.same_name && 'نفس اسم رب العائلة',
  c.same_phone && 'نفس الجوال',
  c.same_card && 'نفس دفتر العائلة',
  c.same_kids && `نفس ${c.same_kids} أولاد بأسمائهم وأعمارهم`,
].filter(Boolean).join(' · ')
const valOf = (f, key, ymdKey) => (ymdKey ? f[ymdKey] : f[key])
const show = (key, v) => (isEmpty(v) ? '—' : key === 'father_status' ? (FATHER_STATUS[v] || v)
  : (/_at$|_date$/.test(key) ? fmtYmd(v) : v))
const personLine = (p) => [RELATIONS[p.relation] || p.relation, p.birth_year && `${p.birth_year}`,
  p.marital_status && (MARITAL_STATUS[p.marital_status]?.[isFemale(p.relation) ? 'f' : 'm'])].filter(Boolean).join(' · ')

// كلمات الاسم بلا «ال» ولا مسافة «عبد ال…»: «محي الدين محمد مكعوك» = «محي الدين محمد المكعوك»،
// «عبده محمود غزال» ≈ «عبدو محمود غزال» (كلمتان مشتركتان)
const nameWords = (n) => normalizeAr(n || '').replace(/(^|\s)عبد\s+/g, '$1عبد').split(' ')
  .map((w) => w.replace(/^ال(?=..)/, '')).filter(Boolean)
const sameHead = (a, b) => {
  const x = nameWords(a), y = nameWords(b)
  if (!x.length || !y.length) return false
  if (x.join('') === y.join('')) return true
  return x.filter((w) => y.includes(w)).length >= Math.min(2, x.length, y.length)
}

// اقتراح النظير: الاسم نفسه بعد التطبيع، أو رب الأسرة مع رب الأسرة إن تشابه الاسمان.
// رب أسرة باسمٍ مختلف لا يُقترح نظيراً: ملف 42 «مكررة برقم (2102)» ربّه فوزي (1939) وربّ 2102 عمر (1966)
function suggestMatches(src, tgt) {
  const used = new Set()
  const out = {}
  const norm = (n) => normalizeAr(n || '').replace(/\s+/g, ' ').trim()
  for (const p of src) {
    if (isPlaceholder(p.name)) continue
    const t = tgt.find((x) => !used.has(String(x.id)) && norm(x.name) === norm(p.name))
      || (p.is_head && tgt.find((x) => x.is_head && !used.has(String(x.id)) && sameHead(x.name, p.name)))
    if (t) { used.add(String(t.id)); out[p.id] = { action: 'match', target_id: String(t.id), suggested: true } }
  }
  for (const p of src) {
    if (out[p.id]) continue
    out[p.id] = isPlaceholder(p.name) && !(p.requests_count > 0)
      ? { action: 'drop', suggested: true }
      : { action: 'move' }
  }
  return out
}

function FileBox({ f, role, onSwap }) {
  const stays = role === 'target'
  return (
    <div className={`fm-file ${stays ? 'is-target' : 'is-source'}`}>
      <div className="fm-file-top">
        <span className={`fm-role ${stays ? 'stays' : 'goes'}`}>{stays ? 'بيبقى' : 'بيندمج وبيختفي'}</span>
        <Link to={`/families/${f.id}`} target="_blank" rel="noreferrer" className="fm-open">افتح ↗</Link>
      </div>
      <div className="fm-file-no">ملف {f.file_number}</div>
      <div className="fm-file-head">{isPlaceholder(f.head_name) ? <span className="muted">بلا اسم (سطر فارغ بالأرشيف)</span> : f.head_name}</div>
      <div className="fm-file-meta">
        فُتح {f.opened_ymd ? fmtYmd(f.opened_ymd) : '—'} · {cnt(f.members.length, 'فرد', 'أفراد')} · {cnt(f.requests.length, 'طلب', 'طلبات')}
        {f.studies?.length > 0 && ` · ${f.studies.length === 1 ? 'دراسة واحدة' : `${f.studies.length} دراسات`}`}
      </div>
      {onSwap && <button type="button" className="ghost fm-swap" onClick={onSwap}>خلّي هاد هو اللي بيبقى</button>}
    </div>
  )
}

export default function FamilyMerge() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const dlg = useDialogs()
  const { role } = useRole()
  const canMerge = role === 'officer'

  const [here, setHere] = useState(null)
  const [other, setOther] = useState(null)
  const [otherErr, setOtherErr] = useState(null)
  const [hereIsSource, setHereIsSource] = useState(true)
  const [fields, setFields] = useState({})
  const [persons, setPersons] = useState({})
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  useEffect(() => { api.family(id).then(setHere).catch((e) => setErr(e.message)) }, [id])
  const pickOther = (fid) => {
    setOtherErr(null); setOther(null)
    if (!fid) return
    if (String(fid) === String(id)) { setOtherErr('هاد نفس الملف — اختاري الملف التاني'); return }
    api.family(fid).then((f) => {
      if (f.merged_into) { setOtherErr(`ملف ${f.file_number} مدموج من قبل في ملف ${f.merged_into_file}`); return }
      setOther(f)
    }).catch((e) => setOtherErr(e.message))
  }
  useEffect(() => { if (params.get('with')) pickOther(params.get('with')) }, [id]) // eslint-disable-line
  // ملفات بتشبهه — تُجلب مرّة لكل ملف، وتظهر حين لا ملف تانٍ مختار
  const [cands, setCands] = useState(null)
  useEffect(() => {
    setCands(null)
    if (!canMerge) return
    api.mergeCandidates(id).then((r) => setCands(r.items || [])).catch(() => setCands([]))
  }, [id, canMerge])

  const dupIssue = here?.archive_issues?.find((i) => i.code === 'duplicate_marker')
  // الاتجاه الافتراضي والاقتراحات تتجدّد كلّما تغيّر الملف الآخر
  useEffect(() => {
    if (!here || !other) return
    const srcIsHere = isPlaceholder(here.head_name) || !isPlaceholder(other.head_name)
    setHereIsSource(srcIsHere)
    setReason(dupIssue
      ? `مكرّر في الأرشيف الورقي: «${dupIssue.archive_note || 'مكرّرة'}»`
      : `ملف ${here.file_number} وملف ${other.file_number} للعائلة نفسها`)
  }, [here?.id, other?.id]) // eslint-disable-line

  const src = here && other ? (hereIsSource ? here : other) : null
  const tgt = here && other ? (hereIsSource ? other : here) : null
  useEffect(() => {
    if (!src || !tgt) return
    setPersons(suggestMatches(src.members, tgt.members))
    setFields({})
  }, [src?.id, tgt?.id]) // eslint-disable-line

  // رأس الملف: الصفوف التي فيها قيمة بأحد الملفين
  const rows = useMemo(() => (src && tgt ? FIELDS.map(([key, label, ymdKey]) => {
    const a = valOf(tgt, key, ymdKey), b = valOf(src, key, ymdKey)
    const same = String(a ?? '').trim() === String(b ?? '').trim()
    const kind = isEmpty(a) && isEmpty(b) ? 'none' : same ? 'same' : isEmpty(b) ? 'target' : isEmpty(a) ? 'fill' : 'choose'
    return { key, label, a, b, kind }
  }).filter((r) => r.kind !== 'none') : []), [src, tgt])
  const pickOf = (r) => fields[r.key] || (r.kind === 'fill' ? 'source' : 'target')

  if (err) return <p className="error">{err}</p>
  if (!here) return <p className="empty">جارٍ التحميل…</p>
  if (here.merged_into) {
    return <div className="card"><p>ملف {here.file_number} مدموج من قبل في <Link to={`/families/${here.merged_into}`}>ملف {here.merged_into_file}</Link>.</p></div>
  }

  // الأفراد
  const tgtOptions = tgt ? tgt.members.map((t) => ({ value: `match:${t.id}`, label: `نفس الشخص: ${t.name}`, meta: personLine(t) })) : []
  const takenBy = {}
  for (const [sid, x] of Object.entries(persons)) if (x.action === 'match') (takenBy[x.target_id] ||= []).push(sid)
  const movedWives = src ? src.members.filter((p) => isWife(p.relation) && (persons[p.id]?.action || 'move') === 'move').length : 0
  const tgtWives = tgt ? tgt.members.filter((p) => isWife(p.relation)).length : 0
  const tooManyWives = tgtWives + movedWives > WIVES.length
  const doubleMatch = Object.values(takenBy).some((l) => l.length > 1)
  // ربّا الملفين باسمين مختلفين ⇒ ربما مو نفس العائلة (أو رقم الأرشيف غلط)
  const srcHead = src?.members.find((p) => p.is_head), tgtHead = tgt?.members.find((p) => p.is_head)
  const headsDiffer = !!(srcHead && tgtHead && !isPlaceholder(srcHead.name) && !isPlaceholder(tgtHead.name)
    && !sameHead(srcHead.name, tgtHead.name))
  const nextNo = tgt ? Math.max(0, ...tgt.requests.map((r) => Number(r.request_no) || 0)) : 0

  const submit = async () => {
    setErr(null)
    const counts = src.members.reduce((a, p) => { a[persons[p.id]?.action || 'move']++; return a }, { match: 0, move: 0, drop: 0 })
    const ok = await dlg.confirm({
      title: `دمج ملف ${src.file_number} في ملف ${tgt.file_number}`,
      body: `ملف ${src.file_number} رح يختفي من القوائم، ورقمه رح يوصل لملف ${tgt.file_number}. `
        + `بينتقل: ${cnt(src.requests.length, 'طلب', 'طلبات')}، ${cnt(counts.move, 'فرد جديد', 'أفراد جداد')}، `
        + `و${cnt(counts.match, 'فرد بيندمج', 'أفراد بيندمجوا')} بنظيرهم${counts.drop ? `، و${cnt(counts.drop, 'فرد بينحذف', 'أفراد بينحذفوا')}` : ''}. `
        + 'الدمج ما بيرجع من الشاشة.',
      confirmLabel: 'ادمج الملفين', danger: true,
    })
    if (!ok) return
    setBusy(true)
    try {
      const body = {
        target_id: tgt.id, reason,
        fields: Object.fromEntries(rows.filter((r) => r.kind === 'choose' || r.kind === 'fill').map((r) => [r.key, pickOf(r)])),
        persons: src.members.map((p) => {
          const x = persons[p.id] || { action: 'move' }
          return x.action === 'match' ? { source_id: p.id, action: 'match', target_id: x.target_id } : { source_id: p.id, action: x.action }
        }),
      }
      await api.mergeFamily(src.id, body)
      navigate(`/families/${tgt.id}?merged=${encodeURIComponent(src.file_number)}`, { replace: true })
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="ff-page fm-page">
      <h2>قارن وادمج</h2>
      <p className="subtitle">
        الملف المكرّر بيختفي، وكل شي فيه بينتقل للملف اللي بيبقى: الأفراد والطلبات والموارد والأملاك والدراسات.
        رقمه بيضل يوصل للملف الباقي.
      </p>
      {dupIssue && (
        <p className="fm-note">مكتوب بالأرشيف الورقي جنب ملف {here.file_number}: <b>«{dupIssue.archive_note || '—'}»</b></p>
      )}

      <section className="card">
        <h3 className="ff-sec-h">1 · الملفين</h3>
        {!other && (
          <div className="fm-pick">
            <p className="fm-pick-lead">
              {dupIssue
                ? <>ملف <b>{here.file_number}</b> مكتوب عليه إنه مكرّر. لاقي <b>الملف التاني لنفس العائلة</b> لتقارنيهن.</>
                : <>لاقي <b>الملف التاني لنفس العائلة</b> لتقارنيه مع ملف {here.file_number}.</>}
            </p>
            {cands === null && <p className="muted">عم دوّر على ملفات بتشبهه…</p>}
            {cands?.length > 0 && (
              <>
                <h4 className="fm-cands-h">ملفات بتشبهه</h4>
                <div className="fm-cands">
                  {cands.map((c) => (
                    <button key={c.id} type="button" className="fm-cand" onClick={() => pickOther(c.id)}>
                      <span className="fm-cand-no">ملف {c.file_number}</span>
                      <span className="fm-cand-name">{isPlaceholder(c.head_name) ? <span className="muted">بلا اسم</span> : c.head_name}</span>
                      <span className="fm-cand-why">{candWhy(c)}</span>
                      <span className="fm-cand-meta">
                        فُتح {c.opened_ymd ? fmtYmd(c.opened_ymd) : '—'} · {cnt(c.members_count, 'فرد', 'أفراد')} · {cnt(c.requests_count, 'طلب', 'طلبات')}
                      </span>
                      <span className="fm-cand-go">قارني معه ←</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {cands?.length === 0 && <p className="muted">ما لقيت ملف بنفس الاسم أو الجوال أو دفتر العائلة.</p>}
            <label>{cands?.length ? 'مو بينهن؟ دوّري عليه:' : 'دوّري عليه:'}</label>
            <FamilyCombobox value={null} onChange={(f) => pickOther(f?.id)} excludeId={id}
              placeholder="اسم رب العائلة، رقم الملف، أو الجوال…" autoFocus={cands?.length === 0} />
            {otherErr && <p className="error" role="alert">{otherErr}</p>}
          </div>
        )}
        {other && (
          <>
            <div className="fm-files">
              <FileBox f={src} role="source" onSwap={() => setHereIsSource((v) => !v)} />
              <div className="fm-arrow" aria-hidden="true">←</div>
              <FileBox f={tgt} role="target" />
            </div>
            {headsDiffer && (
              <p className="fm-warn" role="alert">
                رب الأسرة مختلف بالملفين: <b>{srcHead.name}</b> ({srcHead.birth_year || '—'}) و<b>{tgtHead.name}</b> ({tgtHead.birth_year || '—'}).
                تأكّدي إنهن نفس العائلة قبل الدمج — وإذا كانوا نفس الشخص اختاريه بالأفراد تحت.
              </p>
            )}
            <button type="button" className="link-btn fm-change" onClick={() => { setOther(null); setOtherErr(null) }}>غيّري الملف التاني</button>
          </>
        )}
      </section>

      {src && tgt && (
        <>
          <section className="card">
            <h3 className="ff-sec-h">2 · بيانات الملف</h3>
            <p className="ff-note">رقم الملف والمسلسل للملف الباقي. الخانة الفاضية بتتعبّى من التاني، والمختلفة اختاري وحدة منهن.</p>
            <table className="fm-table">
              <thead><tr><th>الخانة</th><th>الملف الباقي ({tgt.file_number})</th><th>المكرّر ({src.file_number})</th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={3} className="empty">ما في بيانات بالملفين</td></tr>}
                {rows.map((r) => {
                  const pick = pickOf(r)
                  const cell = (side, v) => {
                    const on = pick === side || (r.key === 'notes' && pick === 'both')
                    if (r.kind !== 'choose') {
                      const taken = (r.kind === 'fill' && side === 'source') || (r.kind !== 'fill' && side === 'target')
                      return <td className={taken && !isEmpty(v) ? 'fm-cell is-on' : 'fm-cell'} dir={LTR.has(r.key) ? 'ltr' : undefined}>
                        {show(r.key, v)}{r.kind === 'fill' && side === 'source' && <span className="ff-tag">بيتعبّى</span>}
                        {r.kind === 'same' && side === 'target' && <span className="fm-same">متطابق</span>}
                      </td>
                    }
                    return (
                      <td className="fm-cell">
                        <button type="button" className={`fm-choice${on ? ' on' : ''}`} aria-pressed={on}
                                dir={LTR.has(r.key) ? 'ltr' : undefined}
                                onClick={() => setFields((x) => ({ ...x, [r.key]: side }))}>
                          {show(r.key, v)}{on && <span className="fm-check" aria-hidden="true">✓</span>}
                        </button>
                      </td>
                    )
                  }
                  return (
                    <tr key={r.key}>
                      <th scope="row">{r.label}
                        {r.key === 'notes' && r.kind === 'choose' && (
                          <button type="button" className={`fm-both${pick === 'both' ? ' on' : ''}`} aria-pressed={pick === 'both'}
                                  onClick={() => setFields((x) => ({ ...x, notes: 'both' }))}>الاتنين</button>)}
                      </th>
                      {cell('target', r.a)}
                      {cell('source', r.b)}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>

          <section className="card">
            <h3 className="ff-sec-h">3 · الأفراد</h3>
            <p className="ff-note">
              لكل فرد بالملف المكرّر: إذا هو نفس شخص موجود بالملف الباقي اختاري اسمه، وإلا بينتقل فرد جديد.
              النظام اقترح الأسماء المتطابقة — تأكّدي منها.
            </p>
            {src.members.length === 0 && <p className="empty">ما في أفراد بالملف المكرّر</p>}
            {src.members.length > 0 && (
              <table className="fm-table fm-people">
                <thead><tr><th>بالملف المكرّر ({src.file_number})</th><th>شو بيصير فيه</th></tr></thead>
                <tbody>
                  {src.members.map((p) => {
                    const x = persons[p.id] || { action: 'move' }
                    const value = x.action === 'match' ? `match:${x.target_id}` : x.action
                    const options = [
                      ...tgtOptions,
                      { value: 'move', label: 'فرد جديد — بينتقل للملف الباقي' },
                      ...(p.requests_count > 0 ? [] : [{ value: 'drop', label: 'فارغ أو غلط — احذفه' }]),
                    ]
                    const clash = x.action === 'match' && takenBy[x.target_id]?.length > 1
                    return (
                      <tr key={p.id} className={clash ? 'fm-clash' : undefined}>
                        <td>
                          <div className="fm-pname">{isPlaceholder(p.name) ? <span className="muted">{p.name}</span> : p.name}</div>
                          <div className="fm-pmeta">{personLine(p)}{p.requests_count > 0 && ` · مستفيد من ${p.requests_count === 1 ? 'طلب' : `${p.requests_count} طلبات`}`}</div>
                        </td>
                        <td>
                          <div className="fm-pick-row">
                            <Combobox id={`fm-p${p.id}`} search={tgtOptions.length > 8} value={value} options={options}
                                      onChange={(v) => setPersons((s) => ({ ...s, [p.id]: v.startsWith('match:')
                                        ? { action: 'match', target_id: v.slice(6) } : { action: v } }))} />
                            {x.suggested && <span className="fm-sug">مقترح</span>}
                          </div>
                          {clash && <div className="error fm-inline-err">نفس الشخص مختار لأكتر من فرد</div>}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
            {tooManyWives && (
              <p className="ff-error-bar" role="alert">
                الملف الباقي فيه {tgtWives} زوجات، والمنقولات {movedWives} — الحد 4. اختاري للزوجة المكرّرة نظيرتها.
              </p>)}
          </section>

          <section className="card">
            <h3 className="ff-sec-h">4 · اللي بينتقل للملف الباقي</h3>
            <ul className="fm-moves">
              {src.requests.length > 0 && (
                <li><b>{cnt(src.requests.length, 'طلب', 'طلبات')}</b> بأرقام جديدة:{' '}
                  {src.requests.map((r, i) => `طلب ${r.request_no} ← ${nextNo + i + 1}`).join('، ')}</li>)}
              {src.studies?.length > 0 && <li><b>{src.studies.length === 1 ? 'دراسة اجتماعية واحدة' : `${src.studies.length} دراسات اجتماعية`}</b> بمساعداتها وأملاكها</li>}
              <li>سجل تعديلات الملف المكرّر</li>
            </ul>
            <div className="field fm-reason">
              <label htmlFor="fm-reason">سبب الدمج</label>
              <textarea id="fm-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
            {err && <p className="ff-error-bar" role="alert">{err}</p>}
            <div className="ff-add-row">
              <button type="button" disabled={!canMerge || busy || !reason.trim() || tooManyWives || doubleMatch} onClick={submit}>
                {busy ? 'جارٍ الدمج…' : `ادمج ملف ${src.file_number} في ملف ${tgt.file_number}`}
              </button>
              <Link className="ff-btn-ghost fm-cancel" to={`/families/${here.id}`}>إلغاء</Link>
              {!canMerge && <span className="ff-note">الدمج لموظفة الإدخال</span>}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
