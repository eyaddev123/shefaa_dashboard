// مين بيتمرّر بالصفحة؟ على اللابتوب (≥1024) الوسط وحده (.main-scroll، أو عمود [data-page-scroll] جوّاه) والشريط الجانبي ثابت؛
// على الموبايل والصفحات العامّة (الحجز، الشاشة) النافذة نفسها. كل كود بيقرا أو بيحرّك التمرير يمرق من هون.
const scrolls = (el) => el && /(auto|scroll)/.test(getComputedStyle(el).overflowY)
export function scrollRoot() {
  // صفحة إلها عمود متمرّر خاصّ (صفحة الطلب: الأقسام بتتمرّر ولوحة القرار ثابتة جنبها)
  const page = document.querySelector('[data-page-scroll]')
  if (scrolls(page)) return page
  const el = document.getElementById('main-scroll')
  if (el && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) return el
  return document.scrollingElement || document.documentElement
}
export const scrollY = () => scrollRoot().scrollTop
export function scrollToY(top = 0, behavior) {
  const r = scrollRoot()
  if (r.scrollTo) r.scrollTo(behavior ? { top, behavior } : { top })
  else r.scrollTop = top
}
// التمرير وصل لآخر الصفحة؟
export function atScrollEnd(slack = 4) {
  const r = scrollRoot()
  return r.scrollTop > 0 && r.scrollTop + r.clientHeight >= r.scrollHeight - slack
}
// الاشتراك بالتمرير من الاتنين (النافذة والوسط): لو تبدّل العرض بين لابتوب وموبايل ما بيضيع الحدث
export function onPageScroll(fn) {
  const els = [document.getElementById('main-scroll'), document.querySelector('[data-page-scroll]')].filter(Boolean)
  window.addEventListener('scroll', fn, { passive: true })
  els.forEach((el) => el.addEventListener('scroll', fn, { passive: true }))
  return () => { window.removeEventListener('scroll', fn); els.forEach((el) => el.removeEventListener('scroll', fn)) }
}
// لوحة المفاتيح (Page Down، الأسهم، المسافة…) قبل أيّ كبسة: المتصفّح ما بيعرف مين يمرّر لأنّ النافذة ما بتتمرّر،
// فمنعطي الوسط التركيز (بلا ما يتحرّك) لحتى نفس الضغطة تمرّره. حقول الكتابة والأزرار ما بتنمسّ.
const SCROLL_KEYS = new Set(['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '])
export function installKeyboardScroll() {
  const onKey = (e) => {
    if (!SCROLL_KEYS.has(e.key) || e.ctrlKey || e.metaKey || e.altKey) return
    const a = document.activeElement
    if (a && a !== document.body && a !== document.documentElement) return
    const el = scrollRoot()
    if (el === document.scrollingElement || el === document.documentElement) return
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1
    el.focus({ preventScroll: true })
  }
  document.addEventListener('keydown', onKey, true)
  return () => document.removeEventListener('keydown', onKey, true)
}
