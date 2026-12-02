'use strict'
/**
 * Проверка разбора IGCD и сопоставления моделей БЕЗ сети: образцы разметки встроены (структура страниц проверена 02.12.2026).
 * Запуск: node scripts/test-igcd.js   (код выхода ≠ 0 при провале)
 */
const assert = require('assert/strict')
const I = require('./lib/igcd')

let passed = 0
const pending = [] // асинхронные проверки дожидаемся перед итогом
const check = (name, fn) => {
  const ok = () => { passed++; console.log('  ✓', name) }
  const fail = e => { console.log('  ✗', name, '\n     ', String((e && e.message) || e).split('\n').slice(0, 3).join('\n      ')); process.exitCode = 1 }
  try {
    const r = fn()
    if (r && typeof r.then === 'function') pending.push(r.then(ok, fail)); else ok()
  } catch (e) { fail(e) }
}

// ── образцы разметки ────────────────────────────────────────────────────────────────────────────────────────
const MAKE_PAGE = `<div class="row"><div class="col"> <div class="card card-custom2"> <a href="marque2.php?id=GAZ&amp;pays=RU&amp;model=3110+Volga&amp;mk="> <img alt="3110 Volga" /> </a>
 <div class="card-body"> <h5 class="card-title text-center">GAZ 3110 Volga</h5> <div class="d-flex"> <div class="badge badge-danger" style="font-size: 1rem; padding: 5px;"> <i class="fas fa-car"></i> <span>43</span> </div> </div> </div> </div></div>
 <div class="col"> <div class="card card-custom2"> <a href="marque2.php?id=GAZ&amp;pays=RU&amp;model=3302+Gazelle&amp;mk=1"> <img /> </a>
 <div class="card-body"> <h5 class="card-title text-center">GAZ 3302 Gazelle Mk1</h5> <div class="badge badge-danger"> <span>1</span> </div> </div> </div></div></div>`
const MODEL_PAGE = `<div class="card card-custom2"> <a href="vehicle.php?id=191353"> <img alt="3110 Volga" /> </a> <div class="card-body"> <div class="text-center"> <h5 class="card-title"> 1997 GAZ 3110 Volga</h5> <p class="text-muted">Russian Taxi Simulator 2016 (2016)</p> </div></div></div>
 <div class="card card-custom2"> <a href="vehicle.php?id=113284"> <img /> </a> <div class="card-body"> <div class="text-center"> <h5 class="card-title"> GAZ 3110 Volga</h5> <p class="text-muted">PDD. Uchebnoe posobie dlja avtoshkol. Vozhdenie (2010)</p> </div></div></div>
 <div class="card card-custom2"> <a href="vehicle.php?id=9484"> <img /> </a> <div class="card-body"> <div class="text-center"> <h5 class="card-title"> GAZ 3110 Volga</h5> <p class="text-muted">Russian Voyage: USSR Roads Sim (0)</p> </div></div></div>`
const MAKES_INDEX = `<a href="marque.php?id=Alfa+Romeo&amp;pays=IT">x</a><a href="marque.php?id=GAZ&amp;pays=RU">x</a><a href="marque.php?id=GAZ&amp;pays=RS">x</a><a href="marque.php?id=GAZ&amp;pays=RS">дубль</a><a href="marque.php?id=Moskvitch&amp;pays=RS">x</a>`

const node = (id, label, year, extra = {}) => ({ id, label, year, brandId: 'gaz', brandName: 'GAZ', modelSlug: id, ...extra })
const GAZ = [
  node('gaz-pobeda-m20', 'Победа М-20', 1946, { codeName: 'M-20', modelSlug: 'gaz-pobeda' }),
  node('gaz-volga-m21', 'Волга М-21', 1956, { codeName: 'М-21' }),
  node('gaz-volga-m24', 'Волга ГАЗ-24', 1970, { codeName: 'ГАЗ-24', modelSlug: 'gaz-volga-24' }),
  node('gaz-volga-24-10', 'Волга ГАЗ-24-10', 1987, { codeName: 'ГАЗ-24-10', modelSlug: 'gaz-volga-24' }),
  node('gaz-volga-3102', 'Волга ГАЗ-3102', 1981, { codeName: 'ГАЗ-3102' }),
  node('gaz-volga-3110', 'Волга ГАЗ-3110', 1997, { codeName: 'ГАЗ-3110' }),
  node('gaz-siber', 'Волга Сайбер', 2008, { codeName: 'Siber' }),
]
const ids = (title, nodes = GAZ) => I.matchModel(title, 'GAZ', nodes).map(n => n.id)

console.log('Разбор и сопоставление IGCD (без сети):')

check('страница марки: название, число записей, адрес модели, параметр mk', () => {
  const ms = I.parseMakeModels(MAKE_PAGE)
  assert.equal(ms.length, 2)
  assert.deepEqual([ms[0].title, ms[0].count, ms[0].model, ms[0].mk], ['GAZ 3110 Volga', 43, '3110 Volga', ''])
  assert.equal(ms[0].url, 'marque2.php?id=GAZ&pays=RU&model=3110+Volga&mk=')
  assert.deepEqual([ms[1].title, ms[1].count, ms[1].mk], ['GAZ 3302 Gazelle Mk1', 1, '1'])
})

check('страница модели: год модели, игра, год игры, «(0)» = год неизвестен', () => {
  const es = I.parseModelGames(MODEL_PAGE)
  assert.equal(es.length, 3)
  assert.deepEqual(es[0], { vehicleId: 191353, vehicle: 'GAZ 3110 Volga', modelYear: 1997, game: 'Russian Taxi Simulator 2016', gameYear: 2016 })
  assert.deepEqual([es[1].modelYear, es[1].game, es[1].gameYear], [null, 'PDD. Uchebnoe posobie dlja avtoshkol. Vozhdenie', 2010])
  assert.equal(es[2].gameYear, null)
})

check('индекс марок: марка и страна, дубли склеиваются, у марки несколько стран', () => {
  const idx = I.parseMakeIndex(MAKES_INDEX)
  assert.equal(idx.length, 4)
  assert.deepEqual(I.makesForBrand('gaz', 'GAZ', idx).map(m => `${m.make}[${m.pays}]`), ['GAZ[RU]', 'GAZ[RS]'])
  assert.deepEqual(I.makesForBrand('azlk', 'Moskvich', idx).map(m => m.make), ['Moskvitch'])
  assert.deepEqual(I.makesForBrand('alfa-romeo', 'Alfa Romeo', idx).map(m => m.make), ['Alfa Romeo'])
})

check('сопоставление: код модели обязан совпасть (3110 ≠ 3102)', () => {
  assert.deepEqual(ids('GAZ 3110 Volga'), ['gaz-volga-3110'])
  assert.deepEqual(ids('GAZ 3102 Volga'), ['gaz-volga-3102'])
  assert.deepEqual(ids('GAZ 31105 Volga'), [])
})

check('сопоставление: кириллические названия узлов (Победа, М-21) находят латинские записи IGCD', () => {
  assert.deepEqual(ids('GAZ M-20 Pobeda'), ['gaz-pobeda-m20'])
  assert.deepEqual(ids('GAZ 21 Volga'), ['gaz-volga-m21'])
  assert.deepEqual(ids('GAZ M-21 Volga'), ['gaz-volga-m21'])
})

check('сопоставление: семейство из нескольких поколений возвращает все узлы, поколение выбирает год', () => {
  const hit = I.matchModel('GAZ 24 Volga', 'GAZ', GAZ)
  assert.deepEqual(hit.map(n => n.id).sort(), ['gaz-volga-24-10', 'gaz-volga-m24'])
  assert.equal(I.pickGeneration(hit, 1975).id, 'gaz-volga-m24')
  assert.equal(I.pickGeneration(hit, 1990).id, 'gaz-volga-24-10')
  assert.equal(I.pickGeneration(hit, null), null)
  assert.equal(I.pickGeneration(hit, 1960).id, 'gaz-volga-m24')
})

check('сопоставление: слова без кода — подмножество слов узла; чужая модель не цепляется', () => {
  assert.deepEqual(ids('GAZ Siber'), ['gaz-siber'])
  assert.deepEqual(ids('GAZ Gazelle Next'), [])
  assert.deepEqual(ids('GAZ BTR-80A'), [])
})

check('сопоставление другой марки: бренд вычитается из названия, регистр и знаки не мешают', () => {
  const toyota = [{ id: 'toyota-camry-xv70', label: 'Camry XV70', year: 2017, brandId: 'toyota', brandName: 'Toyota', modelSlug: 'toyota-camry' }]
  assert.deepEqual(I.matchModel('Toyota Camry XV70', 'Toyota', toyota).map(n => n.id), ['toyota-camry-xv70'])
  assert.deepEqual(I.matchModel('Toyota Camry', 'Toyota', toyota).map(n => n.id), ['toyota-camry-xv70'])
  assert.deepEqual(I.matchModel('Toyota Corolla', 'Toyota', toyota), [])
})

check('сущности HTML: числовые коды кириллицы и амперсанды', () => {
  assert.equal(I.decodeEntities('&#1048;&#1085;&#1089;&#1090;&amp;'), 'Инст&')
})

// Навигация IGCD: 120 карточек на страницу; в середине номера скрыты за «…» (у BMW видны 1 2 3 … 5)
const NAV = (cur, shown) => `<nav class="mt-4"> <ul class="pagination justify-content-center">${shown.map(p => `<li class='page-item ${p === cur ? 'active' : ''}'><a class='page-link' href='?id=BMW&pays=DE&sortStyle=alpha&page=${p}'>${p}</a></li>`).join('<li class="page-item disabled"><span class="page-link">...</span></li>')}</ul></nav>`

check('постраничность: наибольший номер берётся из ссылок (номера за «…» не видны) и строится адрес любой страницы', () => {
  const p = I.parsePagination(`<div>${NAV(1, [1, 2, 3])}${NAV(1, [5])}</div>`)
  assert.equal(p.max, 5)
  assert.equal(p.template(4), '?id=BMW&pays=DE&sortStyle=alpha&page=4')
  assert.equal(I.parsePagination('<p>без навигации</p>').max, 1)
  assert.equal(I.parsePagination('<p>без навигации</p>').template, null)
  // адрес на странице модели — без sortStyle, с экранированными амперсандами
  const m = I.parsePagination(`<a class='page-link' href='?id=Honda&amp;pays=JP&amp;model=Accord&amp;page=2'>2</a>`)
  assert.equal(m.template(2), '?id=Honda&pays=JP&model=Accord&page=2')
})

check('постраничность: getPaged обходит ВСЕ страницы, включая скрытые за «…», и не выходит за предел', async () => {
  const f = new I.Fetcher({ delayMs: 0 })
  const asked = []
  const site = { 'marque.php?id=BMW&pays=DE': NAV(1, [1, 2, 3]) + '<i>p1</i>' }
  for (let p = 2; p <= 5; p++) site[`marque.php?id=BMW&pays=DE&sortStyle=alpha&page=${p}`] = NAV(p, p < 3 ? [1, 2, 3] : [1, 3, 4, 5]) + `<i>p${p}</i>`
  f.get = async rel => { asked.push(rel); return rel in site ? site[rel] : null }
  const pages = await f.getPaged('marque.php?id=BMW&pays=DE')
  assert.equal(pages.length, 5)
  assert.deepEqual(pages.map(h => /<i>(p\d)<\/i>/.exec(h)[1]), ['p1', 'p2', 'p3', 'p4', 'p5'])
  assert.equal(asked.length, 5)
  // страница без навигации — один запрос; офлайн без кэша — пусто
  f.get = async () => '<p>одна страница</p>'
  assert.equal((await f.getPaged('marque.php?id=X&pays=Y')).length, 1)
  f.get = async () => null
  assert.deepEqual(await f.getPaged('marque.php?id=X&pays=Y'), [])
})

Promise.all(pending).then(() => console.log(`\nПройдено проверок: ${passed}${process.exitCode ? ' — ЕСТЬ ПРОВАЛЫ' : ' — все'}`))
