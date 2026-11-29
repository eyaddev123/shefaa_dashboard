import { useEffect, useState } from 'react'
import { setThemePref } from '../theme.js'

// ═══ مبدّل الفاتح/الداكن: زرٌّ واحد بشمسٍ أو قمر ═══
// كان شريطاً بثلاثة خيارات (فاتح/داكن/تلقائي) بأيقونات إيموجي — عريضاً ومزعجاً على الجوال
// (طلب المستخدم 2026-11-29، كزرّ موقع الحجز الذي أعجبه). بلا اختيار يبقى «تلقائياً» يتبع
// الجهاز كما كان (theme.js)؛ والضغط يثبّت عكس ما يظهر الآن.
//   variant="plain"   زرٌّ مدوّر عائم في زاوية صفحة الدخول
//   variant="sidebar" سطرٌ صغير بأيقونة وكلمة أسفل الشريط الجانبي الداكن
const isDark = () => document.documentElement.dataset.theme === 'dark'

const Sun = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
  </svg>
)
const Moon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
  </svg>
)

export default function ThemeToggle({ variant = 'sidebar' }) {
  const [dark, setDark] = useState(isDark)
  // الوضع قد يتغيّر من خارج الزرّ (الجهاز في «تلقائي»، أو زرٌّ آخر) — نتبع data-theme نفسه
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(isDark()))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  const label = dark ? 'الوضع الفاتح' : 'الوضع الداكن'
  return (
    <button type="button" className={`theme-btn ${variant === 'plain' ? 'plain' : 'side'}`}
      onClick={() => setThemePref(dark ? 'light' : 'dark')} aria-label={label} title={label}>
      {dark ? <Sun /> : <Moon />}
      {variant !== 'plain' && <span>{label}</span>}
    </button>
  )
}
