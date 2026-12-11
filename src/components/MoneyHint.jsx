import { moneyWords } from '../money-words.js'

// المبلغ بالكلمات بسطر الـ label فوق الخانة (بلا ما تنزل الخانة لمّا يبيّن) — الأب لازم يكون .field.money-field
export default function MoneyHint({ value }) {
  const w = moneyWords(value)
  return w ? <span className="money-words" aria-live="polite">{w}</span> : null
}
