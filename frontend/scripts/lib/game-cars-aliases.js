'use strict'
/**
 * game-cars-aliases.js — ручные соответствия «название в базе игр → узлы нашего графа» там, где названия расходятся по сути, а не по написанию
 * (внутренние японские имена, номера моделей BMW). Общий разбор (scripts/lib/game-cars.js: matchModel) такие модели не находит.
 *
 * Правила проверены по реальным спискам базы и графу (02.12.2026):
 *  • title — регулярное выражение по ОЧИЩЕННОМУ названию: слова латиницей через пробел, без марки, без «Mk N» и слов-«кузова»
 *    (Coupé, Cabrio, Touring, Roadster…): «Nissan Fairlady Z Roadster Mk5» → «fairlady z»;
 *  • node — какие узлы марки подходят (по id или функцией); поколение внутри выбирает год записи (pickGeneration).
 * Добавляйте правило только после сверки с обеими сторонами: неверная пара хуже отсутствующей.
 */
const seriesNode = n => d => new RegExp(`^${d} series\\b`, 'i').test(n.label)

module.exports = [
  // ── Toyota ────────────────────────────────────────────────────────────────────────────────────────────────
  // AE86 = Corolla Levin / Sprinter Trueno 4-го поколения (1983–87); в базе «Mk4» — отдельные записи (≈480 шт. в играх про дрифт и Initial D)
  { brand: 'toyota', title: /^(sprinter trueno|corolla levin)( initial d)?$/, node: n => /^toyota-ae86/.test(n.id), why: 'AE86: Sprinter Trueno / Corolla Levin Mk4' },
  // MR-S — японское имя MR2 Spyder (W30)
  { brand: 'toyota', title: /^mr s$/, node: n => n.id === 'toyota-mr2-w30', why: 'MR-S = MR2 Spyder W30' },
  // ── Nissan ────────────────────────────────────────────────────────────────────────────────────────────────
  // Fairlady Z — японское имя Z-серии (240Z … Z): в графе семейство nissan-z-*
  { brand: 'nissan', title: /^fairlady z$/, node: n => /^nissan-z-/.test(n.id), why: 'Fairlady Z = линейка Z' },
  // 240SX / 180SX / Sileighty — кузова Silvia S13 и S14
  { brand: 'nissan', title: /^(240sx|180sx|sileighty)$/, node: n => /^nissan-silvia-s1[34]/.test(n.id), why: '240SX/180SX/Sileighty = Silvia S13/S14' },
  // ── BMW ───────────────────────────────────────────────────────────────────────────────────────────────────
  // Номер модели «330i», «850CSi», «635 CSi», «750iL», «135i»: первая цифра — серия. Нужен буквенный суффикс: голые «326/327/328» —
  // довоенные модели, а не 3 Series.
  {
    brand: 'bmw', title: /^[1-8]\d{2} ?(i|d|ci|si|ti|is|il|csi|cs|xi|ix|tds?|e|a|d)$/,
    node: (n, cleaned) => { const d = /^([1-8])/.exec(cleaned.replace(/\s/g, ''))[1]; return seriesNode(n)(d) },
    why: 'BMW: первая цифра номера модели = серия (330i → 3 Series)',
  },
]
