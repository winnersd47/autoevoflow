'use strict'
/**
 * Проверка разбора страниц базы автомобилей в играх и сопоставления моделей БЕЗ сети: образцы разметки встроены (структура страниц проверена 02.12.2026).
 * Запуск: node scripts/test-game-cars.js   (код выхода ≠ 0 при провале)
 */
const assert = require('assert/strict')
// адрес базы в репозитории не хранится; тестам нужна только любая правдоподобная заглушка (сеть в тестах подменена)
process.env.GAME_CARS_BASE_URL = process.env.GAME_CARS_BASE_URL || 'https://example.test/'
const I = require('./lib/game-cars')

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

console.log('Разбор и сопоставление (без сети):')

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

check('сопоставление: кириллические названия узлов (Победа, М-21) находят латинские записи базы', () => {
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
  // запись раньше первого известного поколения — не наша (раньше все такие записи «сбрасывались» на первое: Corolla 1969–1981 → AE86 1983)
  assert.equal(I.pickGeneration(hit, 1960), null)
  assert.equal(I.pickGeneration(hit, 1969).id, 'gaz-volga-m24') // допуск 2 года
})

// ── ужесточение v2: примеры ложных пар, найденные аудитом реальных данных (Ford, Toyota, Chevrolet, Porsche) ──
const mk = (id, label, year, brandId, brandName, extra = {}) => ({ id, label, year, brandId, brandName, modelSlug: id, ...extra })
const FORD = [
  mk('ford-fiesta-1', 'Fiesta Mk1', 1976, 'ford', 'Ford'), mk('ford-fiesta-3', 'Fiesta Mk3', 1989, 'ford', 'Ford'),
  mk('ford-bronco-6', 'Bronco (2021)', 2021, 'ford', 'Ford'), mk('ford-escort-mk5', 'Escort Mk5', 1990, 'ford', 'Ford'),
  mk('ford-f150-11', 'F-150 Gen.11', 2004, 'ford', 'Ford'),
]
const fid = (t, nodes = FORD) => I.matchModel(t, 'Ford', nodes).map(n => n.id)

check('v2: ложные пары отброшены — «F-1», «B-6», «Escort WRC», «F-150 Raptor R» не цепляются к чужим узлам', () => {
  assert.deepEqual(fid('Ford F-1 Mk1'), [])
  assert.deepEqual(fid('Ford B-6'), [])
  assert.deepEqual(fid('Ford Escort WRC Mk5'), [])
  assert.deepEqual(fid('Ford F-150 SVT Raptor R'), [])
  assert.deepEqual(fid('Ford F-150'), ['ford-f150-11'])
  // слова «f» и «5» есть в «F-150 Gen.5» по отдельности, но кода f5 там нет → не пара (склеенные коды)
  const f150g5 = [mk('ford-f150-5', 'F-150 Gen.5', 1967, 'ford', 'Ford')]
  assert.deepEqual(fid('Ford F-5', f150g5), [])
  assert.deepEqual(fid('Ford F-150', f150g5), ['ford-f150-5'])
  const ae = [mk('ae86', 'AE86 Series II', 1985, 'toyota', 'Toyota')]
  assert.deepEqual(I.matchModel('Toyota FT-86 II', 'Toyota', ae), [])
})

check('v2: «Mk N» — точное совпадение с узлом, иначе номер отбрасывается и поколение решает год', () => {
  assert.deepEqual(fid('Ford Fiesta Mk3'), ['ford-fiesta-3'])
  assert.deepEqual(fid('Ford Fiesta Mk2').sort(), ['ford-fiesta-1', 'ford-fiesta-3'])
  const bmw = [mk('bmw-3-e36', '3 Series E36', 1990, 'bmw', 'BMW'), mk('bmw-3-e46', '3 Series E46', 1998, 'bmw', 'BMW'), mk('bmw-m3-e46', 'M3 E46', 2000, 'bmw', 'BMW')]
  const hit = I.matchModel('BMW 3 Mk3', 'BMW', bmw) // в базе «Mk3» = E36, в графе заводские коды
  assert.deepEqual(hit.map(n => n.id).sort(), ['bmw-3-e36', 'bmw-3-e46'])
  assert.equal(I.pickGeneration(hit, 1994).id, 'bmw-3-e36')
  assert.equal(I.pickGeneration(hit, 1999).id, 'bmw-3-e46')
})

check('v2: гоночная версия (C5.R) не цепляется к дорожной C5, но находит свой гоночный узел; кузовные слова не мешают', () => {
  const cor = [
    mk('c5', 'Corvette C5', 1997, 'chevrolet', 'Chevrolet'), mk('c5-z06', 'Corvette C5 Z06', 2001, 'chevrolet', 'Chevrolet'),
    mk('c5r', 'Corvette C5-R', 1999, 'chevrolet', 'Chevrolet', { isRacing: true }),
  ]
  assert.deepEqual(I.matchModel('Chevrolet Corvette C5.R', 'Chevrolet', cor).map(n => n.id), ['c5r'])
  assert.deepEqual(I.matchModel('Chevrolet Corvette C5', 'Chevrolet', cor).map(n => n.id).sort(), ['c5', 'c5-z06', 'c5r'])
  const z4 = [mk('z4-e85', 'Z4 E85', 2002, 'bmw', 'BMW')]
  assert.deepEqual(I.matchModel('BMW Z4 Roadster', 'BMW', z4).map(n => n.id), ['z4-e85'])
  const g = [mk('g-w463', 'G-Class W463', 1989, 'mercedes', 'Mercedes-Benz')]
  assert.deepEqual(I.matchModel('Mercedes-Benz G-Klasse Mk2', 'Mercedes-Benz', g).map(n => n.id), ['g-w463'])
})

check('v2: общее название («Porsche 911») идёт на базовые поколения, а не на GT3/Turbo; Mustang 2021 — не Mach-E', () => {
  const p = [
    mk('p996', '911 996', 1997, 'porsche', 'Porsche'), mk('p996-gt3', '911 GT3 996', 1999, 'porsche', 'Porsche'), mk('p996-t', '911 Turbo 996', 2000, 'porsche', 'Porsche'),
    mk('p997', '911 997', 2004, 'porsche', 'Porsche'),
  ]
  assert.equal(I.pickGeneration(p, 1999).id, 'p996')
  assert.equal(I.pickGeneration(p, 2001).id, 'p996')
  assert.equal(I.pickGeneration(p, 2005).id, 'p997')
  assert.deepEqual(I.baseNodes(p).map(n => n.id).sort(), ['p996', 'p997'])
  const m = [mk('s550', 'Mustang S550', 2015, 'ford', 'Ford'), mk('mache', 'Mustang Mach-E', 2020, 'ford', 'Ford'), mk('gt500', 'Mustang Shelby GT500', 2020, 'ford', 'Ford')]
  assert.equal(I.pickGeneration(m, 2021).id, 's550')
  // у узла «Boss 302» слова «mustang» в названии нет — общее «Ford Mustang» идёт на «Mustang …», а не на него
  const fm = [mk('g1', 'Mustang Gen.1', 1964, 'ford', 'Ford'), mk('boss', 'Boss 302', 1969, 'ford', 'Ford', { modelSlug: 'ford-mustang-boss302' }), mk('s197', 'Mustang S197', 2005, 'ford', 'Ford'), mk('boss12', 'Boss 302 2012', 2012, 'ford', 'Ford', { modelSlug: 'ford-mustang-boss302-2012' })]
  assert.equal(I.pickGeneration(fm, 1970, ['mustang']).id, 'g1')
  assert.equal(I.pickGeneration(fm, 2012, ['mustang']).id, 's197')
  // «общее» по модели (записи без года) — на базовые узлы с названием модели: Boss 302 не получает, самое короткое название выигрывает
  assert.deepEqual(I.baseNodes(fm, ['mustang']).map(n => n.id), ['s197'])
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

check('ручные соответствия: Sprinter Trueno/Corolla Levin = AE86, MR-S = MR2 W30, Fairlady Z = линейка Z, 330i = 3 Series (но не довоенная 328)', () => {
  const T = [mk('toyota-ae86', 'AE86 Corolla', 1983, 'toyota', 'Toyota'), mk('toyota-ae86-fl', 'AE86 Series II', 1985, 'toyota', 'Toyota'), mk('toyota-corolla-e90', 'Corolla E90', 1987, 'toyota', 'Toyota'), mk('toyota-mr2-w30', 'MR2 Spyder W30', 1999, 'toyota', 'Toyota')]
  const ids = (t, mkr, nodes) => I.matchModel(t, mkr, nodes).map(n => n.id).sort()
  assert.deepEqual(ids("Toyota Sprinter Trueno 'Initial D' Mk4", 'Toyota', T), ['toyota-ae86', 'toyota-ae86-fl'])
  assert.deepEqual(ids('Toyota Corolla Levin Mk4', 'Toyota', T), ['toyota-ae86', 'toyota-ae86-fl'])
  assert.deepEqual(ids('Toyota MR-S Mk3', 'Toyota', T), ['toyota-mr2-w30'])
  const N = [mk('nissan-z-z33', '350Z Z33', 2002, 'nissan', 'Nissan'), mk('nissan-z-z34', '370Z Z34', 2008, 'nissan', 'Nissan'), mk('nissan-silvia-s13', 'Silvia S13', 1988, 'nissan', 'Nissan')]
  assert.deepEqual(ids('Nissan Fairlady Z Roadster Mk5', 'Nissan', N), ['nissan-z-z33', 'nissan-z-z34'])
  assert.deepEqual(ids('Nissan 180SX', 'Nissan', N), ['nissan-silvia-s13'])
  const B = [mk('b3-e36', '3 Series E36', 1990, 'bmw', 'BMW'), mk('b3-e46', '3 Series E46', 1998, 'bmw', 'BMW'), mk('b8-e31', '8 Series E31', 1989, 'bmw', 'BMW'), mk('bm3', 'M3 E30', 1986, 'bmw', 'BMW')]
  assert.deepEqual(ids('BMW 330i', 'BMW', B), ['b3-e36', 'b3-e46'])
  assert.deepEqual(ids('BMW 850CSi', 'BMW', B), ['b8-e31'])
  assert.deepEqual(ids('BMW 328', 'BMW', B), []) // довоенный 328 — не 3 Series
  assert.deepEqual(ids('BMW 320si WTCC', 'BMW', B), []) // гоночная версия не цепляется
})

check('открытые данные: только соответствия «узел → игры» (название и год), без источника, ссылок, id записей и лишних полей', () => {
  process.env.GAME_CARS_HIDE_TITLES = 'zzsource'
  const { toPublic } = require('./build-games-data')
  const raw = {
    brandId: 'ford', brandName: 'Ford', source: 'game-cars-db', sourceUrl: 'https://example.test/', fetchedAt: '2026-12-02T10:00:00Z', makes: ['Ford[US]'],
    nodes: {
      'ford-mustang-s550': { models: [{ title: 'Ford Mustang', url: 'https://example.test/marque2.php?id=Ford' }], games: [
        { title: 'Forza Motorsport 7', year: 2017, vehicles: 2, modelYears: [2015, 2016], vehicleIds: [111, 112] },
        { title: 'Gran Turismo Sport', year: 2017, vehicles: 10, modelYears: [2016], vehicleIds: [113] }] },
      'ford-mustang-s650': { models: [], games: [{ title: 'Forza Motorsport 7', year: 2017, vehicles: 1, modelYears: [], vehicleIds: [114] }] },
      'ford-local-only': { models: [], games: [{ title: 'Fake', year: 1999, vehicles: 1, modelYears: [], vehicleIds: [1] }] },
      'ford-empty': { models: [{ title: 'x' }], games: [] },
      'ford-fan-game': { models: [], games: [{ title: 'ZZSource Rally Raid', year: 2016, vehicles: 1, modelYears: [], vehicleIds: [9] }] }, // игра с именем источника в названии
    },
    shared: [{ nodeIds: ['ford-mustang-s550', 'ford-local-only'], model: 'Ford Mustang', games: [{ title: 'Need for Speed', year: null, vehicles: 1, modelYears: [], vehicleIds: [115] }] }],
  }
  const pub = toPublic(raw, new Set(['ford-mustang-s550', 'ford-mustang-s650', 'ford-empty', 'ford-fan-game']))
  assert.deepEqual(Object.keys(pub).sort(), ['games', 'nodes', 'shared', 'v'])
  assert.deepEqual(pub.games, [['Forza Motorsport 7', 2017], ['Gran Turismo Sport', 2017], ['Need for Speed', null]]) // одна строка на игру
  assert.deepEqual(pub.nodes, { 'ford-mustang-s550': [0, 1], 'ford-mustang-s650': [0] }) // узлы без игр и чужие узлы не попадают
  assert.deepEqual(pub.shared, [{ nodeIds: ['ford-mustang-s550'], games: [2] }])
  const text = JSON.stringify(pub)
  for (const bad of [/zzsource/i, /https?:/i, /sourceUrl|source|fetchedAt|makes|brandName|vehicleIds|modelYears|vehicles|models/]) assert.ok(!bad.test(text), `в открытых данных остался след источника: ${bad}`)
})

check('403 на одной странице при живом сайте — страница пропускается и запоминается; 403 и на robots.txt — стоп', async () => {
  const realFetch = global.fetch, calls = []
  const reply = status => ({ status, ok: status >= 200 && status < 300, headers: { get: () => null }, text: async () => '<html>ok</html>' })
  try {
    global.fetch = async url => { calls.push(String(url)); return reply(/Phantom/.test(url) ? 403 : 200) }
    const f = new I.Fetcher({ delayMs: 0, forbiddenFile: null })
    assert.equal(await f.get('marque2.php?id=RR&model=Phantom+Drophead'), null)
    assert.equal(f.stats.forbidden, 0); assert.equal(f.forbidden.size, 1)
    const before = calls.length
    assert.equal(await f.get('marque2.php?id=RR&model=Phantom+Drophead'), null) // повторно в сеть не ходим
    assert.equal(calls.length, before)
    assert.equal(await f.get('marque2.php?id=RR&model=Ghost'), '<html>ok</html>') // обход продолжается
    // сайт закрыт целиком: robots.txt тоже 403
    global.fetch = async () => reply(403)
    const g = new I.Fetcher({ delayMs: 0, forbiddenFile: null })
    await assert.rejects(() => g.get('marque.php?id=X'), I.BlockedError)
    // слишком много «закрытых» страниц за один запуск — тоже стоп
    global.fetch = async url => reply(/robots/.test(url) ? 200 : 403)
    const h = new I.Fetcher({ delayMs: 0, forbiddenFile: null })
    await assert.rejects(async () => { for (let i = 0; i < 9; i++) await h.get('p' + i + '.php') }, I.BlockedError)
  } finally { global.fetch = realFetch }
})

// Навигация базы: 120 карточек на страницу; в середине номера скрыты за «…» (у BMW видны 1 2 3 … 5)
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
