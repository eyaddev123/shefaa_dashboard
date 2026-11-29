// ═══ شعار الجمعية: هلالٌ أزرق وخطّ «داووا مرضاكم بالصدقة» ═══
// الخطّ أسود في الأصل فلا يُرى على خلفيةٍ غامقة — فنسختان (public/brand):
//   on="dark"  → الخطّ أبيض: الشريط الجانبي، شريط الجوال، شاشات الصالة، رأس صفحة الحجز
//   on="theme" → يتبع الثيم: أسود على الفاتح وأبيض على الداكن (بطاقة الدخول وصفحة «دوري»)
//                صورتان تختار بينهما CSS بـ data-theme — بلا JS ولا وميضٍ عند التحميل
export default function BrandLogo({ on = 'dark', className = '' }) {
  if (on === 'dark') return <img className={`brand-img ${className}`} src="/brand/logo-white.png" alt="" />
  return (
    <span className={`brand-img brand-img-theme ${className}`}>
      <img className="brand-img-light" src="/brand/logo.png" alt="" />
      <img className="brand-img-dark" src="/brand/logo-white.png" alt="" />
    </span>
  )
}
