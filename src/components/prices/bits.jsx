import { useEffect, useRef, useState } from 'react'

// ═══ أيقونات وحركات صفحات الأسعار (12-13: «رتّب لنا التصميم… اعمل عليها شوية حركات») ═══
const svg = (...d) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d.map((x) => <path key={x} d={x} />)}
  </svg>
)
export const IC = {
  plus: svg('M12 5v14M5 12h14'),
  check: svg('m5 12.5 4.5 4.5L19 7.5'),
  pencil: svg('M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z'),
  sheet: svg('M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6M8 13h8M8 17h8M12 13v4'),
  go: svg('M19 12H5M11 6l-6 6 6 6'),
  back: svg('M5 12h14M13 6l6 6-6 6'),
}
const KIND = {
  hospital: svg('M3 21h18M5 21V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v15', 'M12 7.5v5M9.5 10h5M10 21v-4h4v4'),
  lab: svg('M9 3h6M10 3v6.5L4.8 18a2 2 0 0 0 1.7 3h11a2 2 0 0 0 1.7-3L14 9.5V3', 'M7.2 15h9.6'),
  imaging: svg('M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3', 'M12 7v10M8.5 9.5h7M8 13h8M9.5 16.5h5'),
  doctor: svg('M5 3H4a1 1 0 0 0-1 1v5a5 5 0 0 0 10 0V4a1 1 0 0 0-1-1h-1', 'M8 14v2a5 5 0 0 0 10 0v-2M20 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z'),
  pharmacy: svg('m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7zM8.5 8.5l7 7'),
  center: svg('M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z', 'M12 10.5v6M9 13.5h6'),
  other: svg('M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2 21h20M8 7h4M8 11h4M8 15h4'),
}
export const KindIcon = ({ kind }) => <span className="pgs-kind">{KIND[kind] || KIND.other}</span>

const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** الرقم بيعدّ لقيمته الجديدة لمّا يتغيّر (مو أوّل ما تنفتح الصفحة) */
export function Rolling({ value, format }) {
  const [shown, setShown] = useState(value)
  const at = useRef(value)
  useEffect(() => {
    const from = at.current, t0 = performance.now()
    if (from === value) return undefined
    if (still()) { at.current = value; setShown(value); return undefined }
    let raf
    const step = (t) => {
      const k = Math.min((t - t0) / 420, 1), v = k === 1 ? value : Math.round(from + (value - from) * (1 - (1 - k) ** 3))
      at.current = v; setShown(v)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return format(shown)
}
