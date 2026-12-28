'use strict'
// Сид справочника «Смартфоны, ноутбуки, видеокарты»: курируемая родословная (поколения и связи между ними).
// Структура — наша; ФАКТЫ (годы) на веру не принимаются: build-industry-pack.js сверяет каждое поколение
// со статьёй Wikipedia и помечает узлы verified: true/false. Расширять — добавлять строки в line(...).
//
// Формат записи: [id, подпись, год выхода, заголовок статьи Wikipedia | null, { platform?, note?, via?, from? }]
//   via  — тип связи с предыдущим узлом (по умолчанию evolves_into; variant_of — вариант той же архитектуры)
//   from — id узла-источника, если связь идёт не от предыдущей записи (ветвление)
// platform — архитектура/чип (указываем только там, где уверены).

const categories = [
  { id: 'gpu', title: 'Видеокарты' },
  { id: 'phone', title: 'Смартфоны' },
  { id: 'laptop', title: 'Ноутбуки' },
]

const companies = [
  { id: 'nvidia', name: 'NVIDIA', country: 'США', color: '#76B900' },
  { id: 'amd', name: 'AMD', country: 'США', color: '#ED1C24' },
  { id: 'intel', name: 'Intel', country: 'США', color: '#0071C5' },
  { id: 'apple', name: 'Apple', country: 'США', color: '#C7C7CC' },
  { id: 'samsung', name: 'Samsung', country: 'Южная Корея', color: '#4F6BFF' },
  { id: 'google', name: 'Google', country: 'США', color: '#4285F4' },
]

const families = [
  { id: 'nvidia-geforce', company: 'nvidia', category: 'gpu', title: 'GeForce' },
  { id: 'amd-radeon', company: 'amd', category: 'gpu', title: 'Radeon' },
  { id: 'intel-arc', company: 'intel', category: 'gpu', title: 'Arc' },
  { id: 'apple-iphone', company: 'apple', category: 'phone', title: 'iPhone' },
  { id: 'samsung-galaxy-s', company: 'samsung', category: 'phone', title: 'Galaxy S' },
  { id: 'google-pixel', company: 'google', category: 'phone', title: 'Pixel' },
  { id: 'apple-macbook-air', company: 'apple', category: 'laptop', title: 'MacBook Air' },
  { id: 'apple-macbook-pro', company: 'apple', category: 'laptop', title: 'MacBook Pro' },
]

const nodes = []
const edges = []

function line(familyId, entries) {
  const fam = families.find(f => f.id === familyId)
  if (!fam) throw new Error('нет семейства ' + familyId)
  entries.forEach((e, i) => {
    const [id, label, year, wiki, extra = {}] = e
    nodes.push({
      id, label, year, family: fam.id, company: fam.company, category: fam.category,
      wiki, platform: extra.platform || null, note: extra.note || null,
    })
    if (i > 0) edges.push({ source: extra.from || entries[i - 1][0], target: id, type: extra.via || 'evolves_into' })
  })
}

// ── Видеокарты ──────────────────────────────────────────────────────────────
line('nvidia-geforce', [
  ['gf-256', 'GeForce 256', 1999, 'GeForce 256'],
  ['gf-2', 'GeForce 2', 2000, 'GeForce 2 series'],
  ['gf-3', 'GeForce 3', 2001, 'GeForce 3 series'],
  ['gf-4', 'GeForce 4', 2002, 'GeForce 4 series'],
  ['gf-fx', 'GeForce FX (5)', 2003, 'GeForce FX series'],
  ['gf-6', 'GeForce 6', 2004, 'GeForce 6 series'],
  ['gf-7', 'GeForce 7', 2005, 'GeForce 7 series'],
  ['gf-8', 'GeForce 8', 2006, 'GeForce 8 series', { platform: 'Tesla' }],
  ['gf-9', 'GeForce 9', 2008, 'GeForce 9 series', { platform: 'Tesla' }],
  ['gf-200', 'GeForce 200', 2008, 'GeForce 200 series', { platform: 'Tesla' }],
  ['gf-400', 'GeForce 400', 2010, 'GeForce 400 series', { platform: 'Fermi' }],
  ['gf-500', 'GeForce 500', 2010, 'GeForce 500 series', { platform: 'Fermi' }],
  ['gf-600', 'GeForce 600', 2012, 'GeForce 600 series', { platform: 'Kepler' }],
  ['gf-700', 'GeForce 700', 2013, 'GeForce 700 series', { platform: 'Kepler' }],
  ['gf-900', 'GeForce 900', 2014, 'GeForce 900 series', { platform: 'Maxwell' }],
  ['gf-10', 'GeForce 10', 2016, 'GeForce 10 series', { platform: 'Pascal' }],
  ['gf-20', 'GeForce 20 (RTX)', 2018, 'GeForce 20 series', { platform: 'Turing' }],
  ['gf-16', 'GeForce 16 (GTX)', 2019, 'GeForce 16 series', { platform: 'Turing', via: 'variant_of' }],
  ['gf-30', 'GeForce 30', 2020, 'GeForce 30 series', { platform: 'Ampere', from: 'gf-20' }],
  ['gf-40', 'GeForce 40', 2022, 'GeForce 40 series', { platform: 'Ada Lovelace' }],
  ['gf-50', 'GeForce 50', 2025, 'GeForce 50 series', { platform: 'Blackwell' }],
])

line('amd-radeon', [
  ['rd-r100', 'Radeon R100', 2000, 'Radeon R100 series'],
  ['rd-r200', 'Radeon R200 (8000)', 2001, 'Radeon R200 series'],
  ['rd-r300', 'Radeon 9000 (R300)', 2002, 'Radeon 9000 series'],
  ['rd-r400', 'Radeon X800 (R400)', 2004, 'Radeon X800 series'],
  ['rd-r500', 'Radeon X1000 (R500)', 2005, 'Radeon X1000 series'],
  ['rd-hd2000', 'Radeon HD 2000', 2007, 'Radeon HD 2000 series', { platform: 'TeraScale' }],
  ['rd-hd3000', 'Radeon HD 3000', 2007, 'Radeon HD 3000 series', { platform: 'TeraScale' }],
  ['rd-hd4000', 'Radeon HD 4000', 2008, 'Radeon HD 4000 series', { platform: 'TeraScale' }],
  ['rd-hd5000', 'Radeon HD 5000', 2009, 'Radeon HD 5000 series', { platform: 'TeraScale' }],
  ['rd-hd6000', 'Radeon HD 6000', 2010, 'Radeon HD 6000 series', { platform: 'TeraScale' }],
  ['rd-hd7000', 'Radeon HD 7000', 2012, 'Radeon HD 7000 series', { platform: 'GCN' }],
  ['rd-200', 'Radeon Rx 200', 2013, 'Radeon Rx 200 series', { platform: 'GCN' }],
  ['rd-300', 'Radeon 300', 2015, 'Radeon 300 series', { platform: 'GCN' }],
  ['rd-rx400', 'Radeon RX 400', 2016, 'Radeon RX 400 series', { platform: 'GCN (Polaris)' }],
  ['rd-rx500', 'Radeon RX 500', 2017, 'Radeon RX 500 series', { platform: 'GCN (Polaris)' }],
  ['rd-vega', 'Radeon RX Vega', 2017, 'Radeon RX Vega series', { platform: 'GCN (Vega)' }],
  ['rd-vii', 'Radeon VII', 2019, 'Radeon VII', { platform: 'GCN (Vega)' }],
  ['rd-rx5000', 'Radeon RX 5000', 2019, 'Radeon RX 5000 series', { platform: 'RDNA' }],
  ['rd-rx6000', 'Radeon RX 6000', 2020, 'Radeon RX 6000 series', { platform: 'RDNA 2' }],
  ['rd-rx7000', 'Radeon RX 7000', 2022, 'Radeon RX 7000 series', { platform: 'RDNA 3' }],
  ['rd-rx9000', 'Radeon RX 9000', 2025, 'Radeon RX 9000 series', { platform: 'RDNA 4' }],
])

line('intel-arc', [
  ['arc-alchemist', 'Arc Alchemist (A-серия)', 2022, 'Intel Arc', { platform: 'Xe-HPG' }],
  ['arc-battlemage', 'Arc Battlemage (B-серия)', 2024, 'Intel Arc', { platform: 'Xe2' }],
])

// ── Смартфоны ───────────────────────────────────────────────────────────────
line('apple-iphone', [
  ['ip-1', 'iPhone (1-го поколения)', 2007, 'iPhone (1st generation)'],
  ['ip-3g', 'iPhone 3G', 2008, 'iPhone 3G'],
  ['ip-3gs', 'iPhone 3GS', 2009, 'iPhone 3GS'],
  ['ip-4', 'iPhone 4', 2010, 'iPhone 4'],
  ['ip-4s', 'iPhone 4S', 2011, 'iPhone 4S'],
  ['ip-5', 'iPhone 5', 2012, 'iPhone 5'],
  ['ip-5s', 'iPhone 5s', 2013, 'iPhone 5S'],
  ['ip-6', 'iPhone 6', 2014, 'iPhone 6'],
  ['ip-6s', 'iPhone 6s', 2015, 'iPhone 6S'],
  ['ip-7', 'iPhone 7', 2016, 'iPhone 7'],
  ['ip-8', 'iPhone 8', 2017, 'iPhone 8'],
  ['ip-x', 'iPhone X', 2017, 'iPhone X', { via: 'variant_of' }],
  ['ip-xs', 'iPhone XS', 2018, 'iPhone XS'],
  ['ip-11', 'iPhone 11', 2019, 'iPhone 11'],
  ['ip-12', 'iPhone 12', 2020, 'iPhone 12'],
  ['ip-13', 'iPhone 13', 2021, 'iPhone 13'],
  ['ip-14', 'iPhone 14', 2022, 'iPhone 14'],
  ['ip-15', 'iPhone 15', 2023, 'iPhone 15'],
  ['ip-16', 'iPhone 16', 2024, 'iPhone 16'],
  ['ip-17', 'iPhone 17', 2025, 'iPhone 17'],
])

line('samsung-galaxy-s', [
  ['gs-1', 'Galaxy S', 2010, 'Samsung Galaxy S'],
  ['gs-2', 'Galaxy S II', 2011, 'Samsung Galaxy S II'],
  ['gs-3', 'Galaxy S III', 2012, 'Samsung Galaxy S III'],
  ['gs-4', 'Galaxy S4', 2013, 'Samsung Galaxy S4'],
  ['gs-5', 'Galaxy S5', 2014, 'Samsung Galaxy S5'],
  ['gs-6', 'Galaxy S6', 2015, 'Samsung Galaxy S6'],
  ['gs-7', 'Galaxy S7', 2016, 'Samsung Galaxy S7'],
  ['gs-8', 'Galaxy S8', 2017, 'Samsung Galaxy S8'],
  ['gs-9', 'Galaxy S9', 2018, 'Samsung Galaxy S9'],
  ['gs-10', 'Galaxy S10', 2019, 'Samsung Galaxy S10'],
  ['gs-20', 'Galaxy S20', 2020, 'Samsung Galaxy S20'],
  ['gs-21', 'Galaxy S21', 2021, 'Samsung Galaxy S21'],
  ['gs-22', 'Galaxy S22', 2022, 'Samsung Galaxy S22'],
  ['gs-23', 'Galaxy S23', 2023, 'Samsung Galaxy S23'],
  ['gs-24', 'Galaxy S24', 2024, 'Samsung Galaxy S24'],
  ['gs-25', 'Galaxy S25', 2025, 'Samsung Galaxy S25'],
])

line('google-pixel', [
  ['px-1', 'Pixel / Pixel XL', 2016, 'Pixel (smartphone)'],
  ['px-2', 'Pixel 2', 2017, 'Pixel 2'],
  ['px-3', 'Pixel 3', 2018, 'Pixel 3'],
  ['px-4', 'Pixel 4', 2019, 'Pixel 4'],
  ['px-5', 'Pixel 5', 2020, 'Pixel 5'],
  ['px-6', 'Pixel 6', 2021, 'Pixel 6', { platform: 'Google Tensor' }],
  ['px-7', 'Pixel 7', 2022, 'Pixel 7', { platform: 'Google Tensor G2' }],
  ['px-8', 'Pixel 8', 2023, 'Pixel 8', { platform: 'Google Tensor G3' }],
  ['px-9', 'Pixel 9', 2024, 'Pixel 9', { platform: 'Google Tensor G4' }],
  ['px-10', 'Pixel 10', 2025, 'Pixel 10', { platform: 'Google Tensor G5' }],
])

// ── Ноутбуки ────────────────────────────────────────────────────────────────
line('apple-macbook-air', [
  ['mba-2008', 'MacBook Air (2008)', 2008, 'MacBook Air (Intel-based)'],
  ['mba-2010', 'MacBook Air (2010)', 2010, 'MacBook Air (Intel-based)'],
  ['mba-2018', 'MacBook Air Retina (2018)', 2018, 'MacBook Air (Intel-based)'],
  ['mba-m1', 'MacBook Air (M1)', 2020, 'MacBook Air (Apple silicon)', { platform: 'Apple M1' }],
  ['mba-m2', 'MacBook Air (M2)', 2022, 'MacBook Air (Apple silicon)', { platform: 'Apple M2' }],
  ['mba-m3', 'MacBook Air (M3)', 2024, 'MacBook Air (Apple silicon)', { platform: 'Apple M3' }],
  ['mba-m4', 'MacBook Air (M4)', 2025, 'MacBook Air (Apple silicon)', { platform: 'Apple M4' }],
])

line('apple-macbook-pro', [
  ['mbp-2006', 'MacBook Pro (2006)', 2006, 'MacBook Pro (Intel-based)'],
  ['mbp-2012', 'MacBook Pro Retina (2012)', 2012, 'MacBook Pro (Intel-based)'],
  ['mbp-2016', 'MacBook Pro Touch Bar (2016)', 2016, 'MacBook Pro (Intel-based)'],
  ['mbp-2021', 'MacBook Pro 14/16 (M1 Pro/Max)', 2021, 'MacBook Pro (Apple silicon)', { platform: 'Apple M1 Pro / M1 Max' }],
  ['mbp-2023a', 'MacBook Pro (M2 Pro/Max)', 2023, 'MacBook Pro (Apple silicon)', { platform: 'Apple M2 Pro / M2 Max' }],
  ['mbp-2023b', 'MacBook Pro (M3)', 2023, 'MacBook Pro (Apple silicon)', { platform: 'Apple M3 / M3 Pro / M3 Max' }],
  ['mbp-2024', 'MacBook Pro (M4)', 2024, 'MacBook Pro (Apple silicon)', { platform: 'Apple M4 / M4 Pro / M4 Max' }],
])

module.exports = {
  industry: 'electronics',
  title: 'Смартфоны, ноутбуки, видеокарты',
  // Семейство, которое видно без подписки (превью): показывает ценность продукта, не отдавая всё.
  previewFamily: 'apple-iphone',
  categories, companies, families, nodes, edges,
}
