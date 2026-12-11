import { useEffect, useState } from 'react'
import { api } from '../../api.js'
import Combobox from '../Combobox.jsx'
import PropertyFields from './PropertyFields.jsx'
import { DEFAULT_PROPERTY_KINDS, PROPERTY_OWNERSHIP, RESOURCE_KINDS, fmtAmount, parseAmount } from '../../family-file.js'
import MoneyHint from '../MoneyHint.jsx'

// ═══ المساعدات والأملاك داخل الدراسة (study-assets، 2026-12-03) ═══
// قرار المستخدم: تُكتب بالدراسة لا بالملف. الجديدة تبدأ بنسخة عن الماضية (origin_id = سطرها هناك)،
// والموظفة تعدّل ما تغيّر. المقارنة مع الماضية تُظهر «جديد / تغيّر — كان … / انحذف بهالدراسة».
// القوائم حالةٌ محليّة تُرسل مع «حفظ الدراسة» — لا حفظ لكل سطر.

const RES_FIELDS = ['source_kind', 'name', 'relation', 'monthly_amount', 'notes']
const PROP_FIELDS = ['kind', 'ownership', 'monthly_rent', 'notes']
const asText = (v) => (v == null ? '' : /^\d+\.0+$/.test(String(v)) ? String(Number(v)) : String(v))
let seq = 0
const newKey = () => `k${++seq}`

// سطر من الخادم ⇒ سطر للتحرير (copy: نسخة لدراسة جديدة — بلا id وأصلها السطر نفسه)
export function toDraft(row, kind, { copy = false } = {}) {
  const fields = kind === 'resource' ? RES_FIELDS : PROP_FIELDS
  return {
    key: newKey(),
    id: copy ? null : String(row.id),
    origin_id: copy ? String(row.id) : (row.origin_id ? String(row.origin_id) : null),
    ...Object.fromEntries(fields.map((f) => [f, asText(row[f])])),
  }
}
// سطر للتحرير ⇒ جسم الطلب
export function toBody(row, kind) {
  if (kind === 'resource') {
    return { id: row.id, origin_id: row.origin_id, source_kind: row.source_kind, name: row.name,
      relation: row.source_kind === 'person' ? row.relation : null, monthly_amount: parseAmount(row.monthly_amount), notes: row.notes }
  }
  return { id: row.id, origin_id: row.origin_id, kind: row.kind, ownership: row.ownership,
    monthly_rent: parseAmount(row.monthly_rent), notes: row.notes }
}

const same = (a, b) => {
  const x = asText(a).trim(), y = asText(b).trim()
  if (x === y) return true
  const nx = parseAmount(x), ny = parseAmount(y)
  return nx != null && ny != null && nx === ny
}

// الفرق مع الماضية: { status: 'new'|'changed'|null, was }
function diffOf(row, baseBy, fields, amountKey, hasBase) {
  if (!hasBase) return { status: null }
  const old = row.origin_id && baseBy.get(row.origin_id)
  if (!old) return { status: 'new' }
  const changed = fields.filter((f) => !same(row[f], old[f]))
  if (!changed.length) return { status: null }
  if (changed.length === 1 && changed[0] === amountKey)
    return { status: 'changed', was: old[amountKey] == null ? 'بلا مبلغ' : fmtAmount(old[amountKey]) }
  if (changed.length === 1 && changed[0] === 'ownership') return { status: 'changed', was: PROPERTY_OWNERSHIP[old.ownership] }
  return { status: 'changed' }
}

function Badge({ d, fem }) {
  if (d.status === 'new') return <span className="badge good sm sa-badge">{fem ? 'جديدة' : 'جديد'}</span>
  if (d.status === 'changed') return <span className="badge warn sm sa-badge">{d.was ? `تغيّر — كان ${d.was}` : 'تغيّر'}</span>
  return null
}

function ResourceEditor({ draft, setDraft, onSave, onCancel }) {
  const setF = (k) => (e) => setDraft((x) => ({ ...x, [k]: e.target.value }))
  const ok = draft.name.trim() && draft.source_kind
  return (
    <div className="sa-editor">
      <div className="ff-lbl sa-editor-h">{draft.key ? 'تعديل المساعدة' : 'مساعدة جديدة'}</div>
      <div className="ff-res-row">
        <div className="field">
          <label htmlFor="sa-rk">من</label>
          <Combobox id="sa-rk" search={false} value={draft.source_kind} onChange={(v) => setDraft((x) => ({ ...x, source_kind: v }))}
                    options={Object.entries(RESOURCE_KINDS).map(([value, label]) => ({ value, label }))} />
        </div>
        <div className="field"><label htmlFor="sa-rn">الاسم</label><input id="sa-rn" value={draft.name} onChange={setF('name')} autoFocus /></div>
        <div className="field">
          <label htmlFor="sa-rr">القرابة</label>
          <input id="sa-rr" value={draft.source_kind === 'person' ? draft.relation : ''} disabled={draft.source_kind !== 'person'} onChange={setF('relation')} />
        </div>
        <div className="field money-field"><label htmlFor="sa-ra">بالشهر</label><MoneyHint value={draft.monthly_amount} /><input id="sa-ra" value={draft.monthly_amount} onChange={setF('monthly_amount')} dir="ltr" inputMode="numeric" /></div>
        <div className="field"><label htmlFor="sa-rx">ملاحظات</label><input id="sa-rx" value={draft.notes} onChange={setF('notes')} /></div>
        <span />
      </div>
      <div className="ff-add-row" style={{ marginTop: 10 }}>
        <button type="button" disabled={!ok} onClick={onSave}>تمام</button>
        <button type="button" className="ghost" onClick={onCancel}>إلغاء</button>
      </div>
    </div>
  )
}

function PropertyEditor({ draft, setDraft, onSave, onCancel }) {
  const [kinds, setKinds] = useState(DEFAULT_PROPERTY_KINDS)
  useEffect(() => { api.propertyKinds().then((r) => setKinds(r.kinds)).catch(() => {}) }, [])
  return (
    <div className="sa-editor">
      <div className="ff-lbl sa-editor-h">{draft.key ? 'تعديل الملك' : 'ملك جديد'}</div>
      <PropertyFields idx="sa" p={draft} kinds={kinds}
                      set={(k) => (v) => setDraft((x) => ({ ...x, [k]: v?.target ? v.target.value : v }))} />
      <div className="ff-add-row" style={{ marginTop: 10 }}>
        <button type="button" disabled={!draft.kind?.trim()} onClick={onSave}>تمام</button>
        <button type="button" className="ghost" onClick={onCancel}>إلغاء</button>
      </div>
    </div>
  )
}

// القسم كاملاً بالدراسة: lists = { resources, properties } سطور تحرير، base = سطور الدراسة الماضية
export default function StudyAssets({ lists, setLists, base, baseLabel, canEdit }) {
  const [editing, setEditing] = useState(null)   // { list, key|null, draft }
  const hasBase = base.resources.length + base.properties.length > 0 || !!baseLabel

  const start = (list, row) => setEditing({ list, key: row?.key || null,
    draft: row ? { ...row } : list === 'resources'
      ? { key: null, id: null, origin_id: null, source_kind: 'charity', name: '', relation: '', monthly_amount: '', notes: '' }
      : { key: null, id: null, origin_id: null, kind: '', ownership: 'owned', monthly_rent: '', notes: '' } })
  const commit = () => {
    const { list, key, draft } = editing
    setLists((l) => ({ ...l, [list]: key ? l[list].map((r) => (r.key === key ? { ...draft, key } : r)) : [...l[list], { ...draft, key: newKey() }] }))
    setEditing(null)
  }
  const drop = (list, key) => setLists((l) => ({ ...l, [list]: l[list].filter((r) => r.key !== key) }))
  const restore = (list, kind, old) => setLists((l) => ({ ...l, [list]: [...l[list], toDraft(old, kind, { copy: true })] }))

  const sections = [
    { list: 'resources', kind: 'resource', title: 'المساعدات الثابتة — من جمعيات أو أقارب', add: '+ مساعدة', fem: true,
      fields: RES_FIELDS, amount: 'monthly_amount', empty: 'ما في مساعدات ثابتة.',
      head: ['من', 'الاسم', 'القرابة', 'بالشهر', 'ملاحظات'],
      cells: (r) => [RESOURCE_KINDS[r.source_kind] || '—', r.name, r.source_kind === 'person' && r.relation ? r.relation : '—',
        fmtAmount(parseAmount(r.monthly_amount)), r.notes || '—'],
      total: (rows) => ({ label: 'المجموع', at: 3, value: rows.reduce((s, r) => s + (parseAmount(r.monthly_amount) || 0), 0), always: true }),
      Editor: ResourceEditor, removedWord: 'انحذفت بهالدراسة', restoreWord: 'رجّعيها' },
    { list: 'properties', kind: 'property', title: 'الأملاك والعقارات', add: '+ ملك', fem: false,
      fields: PROP_FIELDS, amount: 'monthly_rent', empty: 'ما في أملاك.',
      head: ['النوع', 'الملكية', 'مأجّر بالشهر', 'ملاحظة'],
      cells: (r) => [<b key="k">{r.kind}</b>, PROPERTY_OWNERSHIP[r.ownership] || '—', r.monthly_rent ? fmtAmount(parseAmount(r.monthly_rent)) : '—', r.notes || '—'],
      total: (rows) => ({ label: 'إيجار الأملاك (داخل بالدخل)', at: 2, value: rows.reduce((s, r) => s + (parseAmount(r.monthly_rent) || 0), 0) }),
      Editor: PropertyEditor, removedWord: 'انحذف بهالدراسة', restoreWord: 'رجّعه' },
  ]

  return (
    <>
      {sections.map((S) => {
        const rows = lists[S.list]
        const baseRows = base[S.list]
        const baseBy = new Map(baseRows.map((r) => [String(r.id), r]))
        const used = new Set(rows.map((r) => r.origin_id).filter(Boolean))
        const removed = baseRows.filter((r) => !used.has(String(r.id)))
        const t = S.total(rows)
        const cols = S.head.length + (canEdit ? 1 : 0)
        const isEditing = editing?.list === S.list
        return (
          <div key={S.list} className="sa-block">
            <div className="ff-sec-row">
              <span className="ff-lbl sa-title">{S.title}</span>
              {canEdit && !isEditing && <button type="button" className="ff-btn-soft" onClick={() => start(S.list)}>{S.add}</button>}
            </div>
            {rows.length === 0 && removed.length === 0 && !isEditing && <p className="ff-empty">{S.empty}</p>}
            {(rows.length > 0 || removed.length > 0) && (
              <table className="rtable sa-table">
                <thead><tr>{S.head.map((h) => <th key={h}>{h}</th>)}{canEdit && <th aria-label="إجراءات" />}</tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const d = diffOf(r, baseBy, S.fields, S.amount, hasBase)
                    const c = S.cells(r)
                    return (
                      <tr key={r.key} className={editing?.key === r.key ? 'sa-row-editing' : ''}>
                        {c.map((v, i) => (
                          <td key={i} data-label={S.head[i]} className={i === t.at ? 'num' : ''}>
                            {v}{i === (S.list === 'resources' ? 1 : 0) && <> <Badge d={d} fem={S.fem} /></>}
                          </td>
                        ))}
                        {canEdit && (
                          <td className="ff-row-actions">
                            <button type="button" className="ghost" onClick={() => start(S.list, r)}>تعديل</button>
                            <button type="button" className="ghost" onClick={() => drop(S.list, r.key)}>حذف</button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                  {removed.map((old) => {
                    const c = S.cells(toDraft(old, S.kind))
                    return (
                      <tr key={`x${old.id}`} className="sa-removed">
                        {c.map((v, i) => (
                          <td key={i} data-label={S.head[i]} className={i === t.at ? 'num' : ''}>
                            {i === (S.list === 'resources' ? 1 : 0) ? <><s>{v}</s> <span className="badge bad sm sa-badge">{S.removedWord}</span></> : <s>{v}</s>}
                          </td>
                        ))}
                        {canEdit && (
                          <td className="ff-row-actions">
                            <button type="button" className="ghost" onClick={() => restore(S.list, S.kind, old)}>{S.restoreWord}</button>
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
                {(t.always || t.value > 0) && rows.length > 0 && (
                  <tfoot><tr>
                    <td colSpan={t.at}>{t.label}</td>
                    <td className="num"><b>{fmtAmount(t.value)}</b></td>
                    <td colSpan={cols - t.at - 1} />
                  </tr></tfoot>
                )}
              </table>
            )}
            {isEditing && (
              <S.Editor draft={editing.draft} setDraft={(fn) => setEditing((e) => ({ ...e, draft: typeof fn === 'function' ? fn(e.draft) : fn }))}
                        onSave={commit} onCancel={() => setEditing(null)} />
            )}
          </div>
        )
      })}
    </>
  )
}

// للقراءة: ملف العائلة يعرض قوائم آخر دراسة
export function AssetsTables({ resources, properties }) {
  return (
    <div className="sa-read">
      <div className="sa-block">
        <span className="ff-lbl sa-title">المساعدات الثابتة</span>
        {resources.length === 0 ? <p className="ff-empty">ما في مساعدات ثابتة.</p> : (
          <table className="rtable sa-table">
            <thead><tr><th>من</th><th>الاسم</th><th>القرابة</th><th>بالشهر</th><th>ملاحظات</th></tr></thead>
            <tbody>
              {resources.map((r) => (
                <tr key={r.id}>
                  <td data-label="من">{RESOURCE_KINDS[r.source_kind]}</td>
                  <td data-label="الاسم">{r.name}</td>
                  <td data-label="القرابة">{r.relation || '—'}</td>
                  <td data-label="بالشهر" className="num">{fmtAmount(r.monthly_amount)}</td>
                  <td data-label="ملاحظات">{r.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={3}>المجموع</td><td className="num"><b>{fmtAmount(resources.reduce((s, r) => s + (Number(r.monthly_amount) || 0), 0))}</b></td><td /></tr></tfoot>
          </table>)}
      </div>
      <div className="sa-block">
        <span className="ff-lbl sa-title">الأملاك والعقارات</span>
        {properties.length === 0 ? <p className="ff-empty">ما في أملاك.</p> : (
          <table className="rtable sa-table">
            <thead><tr><th>النوع</th><th>الملكية</th><th>مأجّر بالشهر</th><th>ملاحظة</th></tr></thead>
            <tbody>
              {properties.map((p) => (
                <tr key={p.id}>
                  <td data-label="النوع"><b>{p.kind}</b></td>
                  <td data-label="الملكية">{PROPERTY_OWNERSHIP[p.ownership]}</td>
                  <td data-label="مأجّر" className="num">{p.monthly_rent != null ? fmtAmount(p.monthly_rent) : '—'}</td>
                  <td data-label="ملاحظة">{p.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>)}
      </div>
    </div>
  )
}
