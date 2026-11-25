import { useEffect, useState } from 'react'
import { api, fmtTime } from '../api.js'
import { Modal } from './inventory/shared.jsx'
import { MessageRow } from './NoShowWhatsApp.jsx'

// ═══ تغيّر وقت الطبيب اليوم — من يُبلَّغ (فرع online-booking، 2026-11-25) ═══
// المسؤولة أخّرت/قدّمت الطبيب من «الدكاترة والاعتذارات» والمحجوزون أُزيحت أوقاتهم تلقائياً.
// هنا شريطٌ في صفحة الدور: «تغيّر الوقت — N لم يُبلَّغوا»، وزرٌّ يفتح رسائل واتساب جاهزة لكلّ واحد
// (النصّ من الخادم وحده، بلا السبب). الموظفة تضغط «إرسال» في واتساب بنفسها — لا إرسال آليّ.
export default function TimeChangeNotice({ sessionId, refreshKey }) {
  const [info, setInfo] = useState(null)
  const [open, setOpen] = useState(false)
  const [opened, setOpened] = useState(() => new Set())
  const load = () => api.clinic.timeChange(sessionId).then(setInfo).catch(() => setInfo(null))
  useEffect(() => { load() }, [sessionId, refreshKey])
  if (!info?.changed || info.patients.length === 0) return null

  const isOpened = (p) => p.opened || opened.has(p.appointment_id)
  const left = info.patients.filter((p) => !isOpened(p)).length
  const onOpened = (id) => {
    setOpened((s) => new Set(s).add(id))
    api.clinic.timeChangeOpened(id).catch(() => {})
  }
  return (
    <>
      <div className="tc-banner" role="status">
        <span>
          تغيّر وقت الطبيب اليوم: <b><bdi dir="ltr">{fmtTime(info.start_time)} – {fmtTime(info.end_time)}</bdi></b> بدل <bdi dir="ltr">{fmtTime(info.from_start)}</bdi>
          {info.reason ? ` · ${info.reason}` : ''} — {left ? `${left} من المحجوزين لم يُبلَّغوا بعد` : 'فُتحت الرسائل للجميع'}
        </span>
        <button type="button" className="ghost" onClick={() => setOpen(true)}>{left ? 'أبلغهم بواتساب' : 'عرض الرسائل'}</button>
      </div>
      {open && (
        <Modal sheet title={`إبلاغ المحجوزين بتغيّر الوقت (${info.patients.length})`} onClose={() => { setOpen(false); load() }}
          subtitle="أوقاتهم التقريبية أُزيحت تلقائياً. لكلّ مريض زرّه: يفتح واتساب العيادة على رقمه والرسالة مكتوبة — راجعها واضغط «إرسال» هناك.">
          <div className="nsw-body">
            {info.patients.map((p) => (
              <MessageRow key={p.appointment_id} m={p} showText={info.patients.length === 1}
                opened={isOpened(p)} onOpened={onOpened} />
            ))}
            {info.patients.length > 1 && (
              <details className="nsw-preview">
                <summary>نصّ الرسالة (لأوّل مريض)</summary>
                <pre className="nsw-text" dir="rtl">{info.patients[0].text}</pre>
              </details>
            )}
            <div className="nsw-actions">
              <button type="button" className="ghost" onClick={() => { setOpen(false); load() }}>إغلاق</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
