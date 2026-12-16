import { useEffect, useMemo, useState } from 'react'
import { api, fmtMoney } from '../../api.js'
import Combobox from '../Combobox.jsx'
import { Modal } from '../inventory/shared.jsx'

// ═══ أسعار الجهات — المشترك بين صفحة الأسعار ولوحة القرار ونموذج الطلب ═══

/** «حسم 50% (3,000 ل.س)» · «حسم 100 ل.س» · «بلا حسم» */
export const discountText = (p) => (p.discount_percent != null ? `حسم ${Number(p.discount_percent)}% (${fmtMoney(p.discount)})`
  : p.discount_amount != null ? `حسم ${fmtMoney(p.discount)}` : 'بلا حسم')
export const placesAr = (n) => (n === 1 ? 'جهة واحدة' : n === 2 ? 'جهتين' : n <= 10 ? `${n} جهات` : `${n} جهة`)

export const servicesAr = (n) => (n === 1 ? 'خدمة واحدة' : n === 2 ? 'خدمتين' : n <= 10 ? `${n} خدمات` : `${n} خدمة`)

/**
 * الرقم أوّل والأسعار بنافذة (المستخدم 12-16): الحالة العادية — متل الأدوية الدائمة — بلا سعر مسجّل، فالكلفة بتنكتب
 * والجهة بتنختار من خانتها، والأسعار ما بتاخد مكان إلا إذا فتحوا «مقارنة الأسعار». كبسة على جهة بالنافذة
 * بتعبّي الجهة والكلفة والحسم بخاناتهن، وبيضلّوا يتعدّلوا باليد.
 * تبديل الجهة من خانتها: إذا الأرقام جاية من سعر مسجّل بتتبع الجهة الجديدة، وإذا مكتوبة باليد ما بتنلمس.
 * cost/disc: نصوص الخانات نفسها، وset* تبعهم.
 */
export function usePriceOffers({ serviceId, setServiceId, partyId, setPartyId, cost, setCost, disc, setDisc, currentService }) {
  const [data, setData] = useState(null)
  const [auto, setAuto] = useState(null)      // { cost, disc, base: { cost, disc } } — base: المكتوب قبل ما نعبّي
  const [comparing, setComparing] = useState(false)
  useEffect(() => { api.prices.list().then(setData).catch(() => {}) }, [])

  const offersOf = (sid) => (data?.prices || [])
    .filter((p) => String(p.service_id) === String(sid) && (p.party_active || String(p.party_id) === String(partyId)))
    .sort((a, b) => a.net - b.net || a.party_name.localeCompare(b.party_name, 'ar'))
  const services = useMemo(() => {
    const priced = new Set((data?.prices || []).filter((p) => p.party_active).map((p) => String(p.service_id)))
    const list = (data?.services || []).filter((s) => priced.has(String(s.id)))
      .map((s) => ({ value: String(s.id), label: s.name, meta: s.section || undefined }))
    if (list.length && currentService && !list.some((s) => s.value === String(currentService.id)))
      list.unshift({ value: String(currentService.id), label: currentService.name })
    return list
  }, [data, currentService?.id])

  const offerAt = (sid, pid) => (sid && pid ? offersOf(sid).find((o) => String(o.party_id) === String(pid)) : null)
  const same = (o) => !!o && Number(cost) === Number(o.price) && Number(disc || 0) === Number(o.discount)
  const sel = offerAt(serviceId, partyId)
  const fromPrice = same(sel)
  const untouched = !!auto && auto.cost === cost && auto.disc === disc
  const take = (o) => {
    const next = { cost: String(Number(o.price)), disc: o.discount > 0 ? String(Number(o.discount)) : '' }
    setAuto({ ...next, base: untouched ? auto.base : { cost, disc } })
    setCost(next.cost); setDisc(next.disc)
  }
  const restore = () => {
    if (untouched) { setCost(auto.base.cost); setDisc(auto.base.disc) }
    setAuto(null)
  }
  // نموذج الطلب: الجهة ⇐ خدماتها هي بس ⇐ السعر فوراً (المستخدم 12-16). تبديل الجهة ما بيترك سعر جهة تانية وراه
  const partyServices = (pid) => {
    const list = (data?.prices || []).filter((p) => pid && String(p.party_id) === String(pid))
      .map((p) => ({ value: String(p.service_id), label: p.service_name ?? data.services.find((s) => s.id === p.service_id)?.name,
        meta: `${fmtMoney(p.price)}${p.discount > 0 ? ` · بعد الحسم ${fmtMoney(p.net)}` : ''}` }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ar'))
    if (serviceId && !list.some((s) => s.value === String(serviceId))) {
      const cur = services.find((s) => s.value === String(serviceId))
      if (cur) list.unshift({ value: cur.value, label: cur.label, meta: 'بلا سعر مسجّل' })
    }
    return list
  }
  const dropPrice = () => {
    if (!untouched && fromPrice) { setCost(''); setDisc(''); setAuto(null) } else restore()
  }
  return {
    partyServices,
    chooseService: (sid) => {
      setServiceId(sid)
      const o = offerAt(sid, partyId)
      if (o) take(o); else dropPrice()
    },
    switchParty: (pid) => {
      setPartyId(pid)
      const o = offerAt(serviceId, pid)
      if (!o) setServiceId('')
      if (!untouched && !fromPrice && Number(cost)) return       // رقم مكتوب باليد
      if (o) take(o); else dropPrice()
    },
    ready: !!data && services.length > 0, services, offersOf, sel, fromPrice,
    serviceName: serviceId ? services.find((s) => s.value === String(serviceId))?.label : null,
    comparing, setComparing,
    chooseParty: (pid) => {
      setPartyId(pid)
      if (!untouched && !fromPrice && Number(cost)) return       // رقم مكتوب باليد
      const o = offerAt(serviceId, pid)
      if (o) take(o); else restore()
    },
    // من النافذة: الاختيار صريح، فبيحلّ محلّ المكتوب
    pick: (sid, o) => { setServiceId(sid); setPartyId(String(o.party_id)); take(o); setComparing(false) },
    clearService: () => { restore(); setServiceId(''); setComparing(false) },
  }
}

/** السطر تحت خانة الجهة: من وين الرقم، ورابط المقارنة — ما بيظهر أبداً إذا ما في أسعار مسجّلة */
export function PriceLink({ po, partyId, named }) {
  if (!po.ready) return null
  return (
    <div className="po-line">
      {/* named: اسم الخدمة ظاهر بخانته فوق، فما بنكرّره */}
      {named ? po.serviceName && (
        <span className={po.sel ? '' : 'po-miss'}>
          {po.fromPrice ? 'الكلفة حسب السعر المسجّل'
            : po.sel ? <>السعر المسجّل: <b>{fmtMoney(po.sel.price)}</b>، {discountText(po.sel)}</>
              : 'لا يوجد سعر مسجّل لهذه الخدمة عند هذه الجهة'}
        </span>
      ) : po.serviceName && (
        <span className={partyId && !po.sel ? 'po-miss' : ''}>
          {po.fromPrice ? <>حسب السعر المسجّل: <b>{po.serviceName}</b></>
            : po.sel ? <>السعر المسجّل ({po.serviceName}): <b>{fmtMoney(po.sel.price)}</b>، {discountText(po.sel)}</>
              : partyId ? <>لا يوجد سعر مسجّل ({po.serviceName}) عند هذه الجهة</>
                : <>الخدمة: <b>{po.serviceName}</b></>}
        </span>
      )}
      <button type="button" className="link-btn" onClick={() => po.setComparing(true)}>مقارنة الأسعار</button>
    </div>
  )
}

/** نافذة «مقارنة الأسعار»: الخدمة ⇐ الجهات الأرخص أوّل ⇐ كبسة بتعبّي وبتسكّر. بتنرسم برّا الفورم. */
export function PriceCompare({ po, serviceId, partyId }) {
  const [sid, setSid] = useState(serviceId)
  const offers = sid ? po.offersOf(sid) : []
  const cheapest = offers.length > 1 ? offers[0].net : null
  return (
    <Modal title="مقارنة الأسعار" sheet onClose={() => po.setComparing(false)}>
      <div className="field po">
        <label htmlFor="po-service">الخدمة</label>
        <Combobox id="po-service" value={sid} onChange={setSid} placeholder="اختيار الخدمة" options={po.services} />
      </div>
      {offers.length > 0 && (
        <div className="po-list" role="group" aria-label="أسعار الجهات">
          {offers.map((o) => {
            const on = String(sid) === String(serviceId) && String(o.party_id) === String(partyId)
            return (
              <button key={o.id} type="button" aria-pressed={on} className={`po-row${on ? ' on' : ''}`} onClick={() => po.pick(sid, o)}>
                <span className="po-name">{o.party_name}{o.net === cheapest && <>{' '}<em>الأرخص</em></>}</span>
                <b className="po-net">{fmtMoney(o.net)}</b>
                <span className="po-how">{o.discount > 0 ? <>السعر {fmtMoney(o.price)} · {discountText(o)}</> : 'بلا حسم'}</span>
                {o.note && <span className="po-note">{o.note}</span>}
              </button>
            )
          })}
        </div>
      )}
      {sid && !offers.length && <p className="empty">لا يوجد سعر مسجّل لهذه الخدمة.</p>}
      <div className="bf-actions inv-actions">
        {serviceId && <button type="button" className="ghost po-clear" onClick={po.clearService}>إزالة الخدمة</button>}
        <button type="button" className="ghost" onClick={() => po.setComparing(false)}>إغلاق</button>
      </div>
    </Modal>
  )
}
