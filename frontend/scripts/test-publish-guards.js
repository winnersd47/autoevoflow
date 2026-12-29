'use strict'
/**
 * test-publish-guards.js — проверки КОДОМ защит публикатора от выдуманных связей и мусорных ссылок.
 * Без ИИ, без Telegram, без сети: граф для основных случаев собран тут же, чтобы тест не ломался,
 * когда в настоящем графе правят узлы. Запуск: node scripts/test-publish-guards.js (код выхода 1 при провале).
 *
 * Что закрепляют проверки (живые случаи из канала):
 *  • «Nissan Skyline» 2028 (пост 14.12.2026): слово «skyline» совпало с узлами Skyline GT-R R32/R33/R34, победил первый в массиве,
 *    в подсказку ушла цепочка старой линейки «… → R34 → GT-R R35», модель написала «заменён GT-R R35», ссылка повела на страницу R32;
 *  • «2027 Honda CR-V Hybrid» (пост 22.12.2026): бытовая история «Man Buys New … Pays $1,250 For 10-Year Warranty» принята за новинку;
 *  • ссылка на /model/{id} для узла, который скрайпер создал только в рабочей копии прогона и которого на сайте ещё нет.
 */
const assert = require('assert')
const fs = require('fs')
const path = require('path')

process.env.SITE_URL = 'https://site.test'
const { getGraphContext, resolvePageUrl, isClickbaitHeadline, isTrustedEdge, scraperNodeId } = require('./publish-new-stories.js')

let passed = 0, failed = 0
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`) }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${String(e.message).split('\n').join('\n      ')}`) }
}
const ids = list => list.map(n => n.id)

// ── Синтетический граф линейки Skyline ────────────────────────────────────────
const node = (id, label, year, brandId = 'nissan', brandName = 'Nissan') => ({ id, label, year, brandId, brandName, type: 'generation' })
const edge = (id, source, target, type = 'evolves_into') => ({ id, source, target, type })

function skylineGraph({ newNode = true, autoEdge = true } = {}) {
  const nodes = [
    node('nissan-skyline-hakosuka', 'Skyline GT-R Hakosuka', 1969),
    node('nissan-skyline-r32', 'Skyline GT-R R32', 1989),
    node('nissan-skyline-r34', 'Skyline GT-R R34', 1998),
    node('nissan-gtr-r35', 'GT-R R35', 2007),
  ]
  const edges = [
    edge('e1', 'nissan-skyline-hakosuka', 'nissan-skyline-r32'),
    edge('e2', 'nissan-skyline-r32', 'nissan-skyline-r34'),
    edge('e3', 'nissan-skyline-r34', 'nissan-gtr-r35'),
  ]
  if (newNode) nodes.push(node('ncs-nissan-2028-skyline', 'Nissan Skyline', 2028))
  if (newNode && autoEdge) edges.push(edge('sync-ev-nissan-gtr-r35-ncs-nissan-2028-skyline', 'nissan-gtr-r35', 'ncs-nissan-2028-skyline'))
  return { nodes, edges }
}
const skylineCar = { id: 'ncs-nissan-2028-skyline', brand: 'Nissan', brandSlug: 'nissan', name: 'Nissan Skyline', fullName: '2028 Nissan Skyline', year: 2028, source: 'netcarshow' }

console.log('Выбор узла и цепочка эволюции')

test('Skyline 2028: берётся узел самой статьи, а не R32; чужая автосвязь «GT-R R35 → Skyline» в цепочку не попадает', () => {
  const ctx = getGraphContext(skylineCar, skylineGraph())
  assert.strictEqual(ctx.matchedNode?.id, 'ncs-nissan-2028-skyline')
  assert.deepStrictEqual(ids(ctx.ancestorChain), [], 'предков быть не должно: единственная связь — догадка скрайпера')
  assert.deepStrictEqual(ids(ctx.descendants), [])
})

test('Skyline 2028: курированная связь с настоящим предшественником остаётся', () => {
  const g = skylineGraph({ autoEdge: false })
  g.nodes.push(node('nissan-skyline-v37', 'Skyline V37', 2013))
  g.edges.push(edge('e4', 'nissan-skyline-v37', 'ncs-nissan-2028-skyline'))
  const ctx = getGraphContext(skylineCar, g)
  assert.deepStrictEqual(ids(ctx.ancestorChain), ['nissan-skyline-v37'])
})

test('Skyline 2028 без своего узла: цепочка старой линейки не выдаётся за родословную, узел «не найден»', () => {
  const ctx = getGraphContext(skylineCar, skylineGraph({ newNode: false }))
  assert.strictEqual(ctx.matchedNode, null)
  assert.deepStrictEqual(ctx.ancestorChain, [])
  assert.deepStrictEqual(ctx.descendants, [])
})

test('без узла статьи выбор по словам прежний: при равенстве слов — первый в массиве', () => {
  const g = { nodes: [node('s35', 'Skyline V35', 2001), node('s37', 'Skyline V37', 2013)], edges: [] }
  const ctx = getGraphContext({ ...skylineCar, id: 'x', year: 2014 }, g)
  assert.strictEqual(ctx.matchedNode?.id, 's35')
})

test('без узла статьи цепочка уводит от названия и кончается давно (Corolla AE86 → GR86): узел «не найден»', () => {
  const g = { nodes: [node('a', 'Corolla AE86', 1983, 'toyota', 'Toyota'), node('b', 'GR86 ZN8', 2021, 'toyota', 'Toyota')], edges: [edge('e1', 'a', 'b')] }
  const ctx = getGraphContext({ id: 'x', brand: 'Toyota', brandSlug: 'toyota', name: '2028 Toyota Corolla', year: 2028 }, g)
  assert.strictEqual(ctx.matchedNode, null)
})

test('цепочка того же названия, пусть и старая (Kia Sportage I → V для «2028 Kia Sportage»), остаётся как раньше', () => {
  const years = [1993, 1998, 2004, 2010, 2022]
  const g = { nodes: years.map((y, i) => node('g' + i, 'Sportage ' + y, y, 'kia', 'Kia')), edges: years.slice(1).map((_, i) => edge('e' + i, 'g' + i, 'g' + (i + 1))) }
  const ctx = getGraphContext({ id: 'x', brand: 'Kia', brandSlug: 'kia', name: '2028 Kia Sportage', year: 2028 }, g)
  assert.strictEqual(ctx.matchedNode?.id, 'g0')
  assert.deepStrictEqual(ids(ctx.descendants), ['g1', 'g2', 'g3', 'g4'])
})

test('цепочка уводит от названия, но кончается недавно (разрыв меньше 4 лет): остаётся', () => {
  const g = { nodes: [node('a', 'Corolla AE86', 1983, 'toyota', 'Toyota'), node('b', 'GR86 ZN8', 2021, 'toyota', 'Toyota')], edges: [edge('e1', 'a', 'b')] }
  const ctx = getGraphContext({ id: 'x', brand: 'Toyota', brandSlug: 'toyota', name: '2024 Toyota Corolla', year: 2024 }, g)
  assert.strictEqual(ctx.matchedNode?.id, 'a')
})

test('узел без потомков, старше машины (модельный год новее запуска: «2027 Kia EV9» ↔ EV9 2023) остаётся как раньше', () => {
  const g = { nodes: [node('ev9', 'EV9', 2023, 'kia', 'Kia')], edges: [] }
  const ctx = getGraphContext({ id: 'x', brand: 'Kia', brandSlug: 'kia', name: '2027 Kia EV9', year: 2027 }, g)
  assert.strictEqual(ctx.matchedNode?.id, 'ev9')
})

test('узел статьи Torque News находится по правилу скрайпера (id узла ≠ id статьи)', () => {
  const car = { id: 'tn-1-2027-honda-cr-v-hybrid-aaaaaa', brand: 'Honda', brandSlug: 'honda', name: '2027 Honda CR-V Hybrid', year: 2027, source: 'torquenews' }
  assert.strictEqual(scraperNodeId(car), 'ncs-honda-2027-honda-cr-v-hybrid')
  assert.strictEqual(scraperNodeId(skylineCar), 'ncs-nissan-2028-skyline')
  const g = { nodes: [node('honda-old', 'CR-V Hybrid RS', 2023, 'honda', 'Honda'), node('ncs-honda-2027-honda-cr-v-hybrid', '2027 Honda CR-V Hybrid', 2027, 'honda', 'Honda')], edges: [] }
  assert.strictEqual(getGraphContext(car, g).matchedNode?.id, 'ncs-honda-2027-honda-cr-v-hybrid')
})

test('статья второго источника об уже заведённой новинке находит тот же узел (бренд, год, название одно в другом)', () => {
  const g = skylineGraph()
  const second = { id: 'cad-nissan-skyline-2028', brand: 'Nissan', brandSlug: 'nissan', name: '2028 Nissan Skyline', year: 2028, source: 'caranddriver' }
  assert.strictEqual(getGraphContext(second, g).matchedNode?.id, 'ncs-nissan-2028-skyline')
})

test('«того же узла» не ищется за пределами года и по коротким названиям', () => {
  const g = { nodes: [node('n1', 'Nissan Z Performance', 2027), node('n2', 'Nissan Skyline', 2028)], edges: [] }
  const base = { brand: 'Nissan', brandSlug: 'nissan', source: 'caranddriver' }
  assert.strictEqual(getGraphContext({ ...base, id: 'a', name: '2026 Nissan Skyline', year: 2026 }, g).matchedNode?.id, 'n2', 'другой год: узел находится по словам, как раньше, не как «тот же»')
  assert.strictEqual(getGraphContext({ ...base, id: 'b', name: 'Z', year: 2027 }, g).matchedNode, null, 'название из одной буквы не должно цепляться к «Nissan Z Performance»')
})

test('соседняя версия не принимается за «ту же машину»: «Valhalla» не цепляется к «Valhalla Spider», цепочка базовой остаётся', () => {
  const am = (id, label, year) => node(id, label, year, 'astonmartin', 'Aston Martin')
  const g = { nodes: [am('v0', 'Valhalla Concept', 2019), am('v1', 'Valhalla', 2024), am('vs', 'Aston Martin Valhalla Spider', 2028)], edges: [edge('e1', 'v0', 'v1')] }
  const car = { id: 'x', brand: 'Aston Martin', brandSlug: 'astonmartin', name: '2028 Aston Martin Valhalla', year: 2028 }
  const ctx = getGraphContext(car, g)
  assert.strictEqual(ctx.matchedNode?.id, 'v0', 'выбор по словам прежний — первый в массиве; главное, что не «Spider»')
})

test('«того же узла» находится и при годе в скобках в конце метки («Lexus RZ (2027)» ↔ «2027 Lexus RZ»)', () => {
  const g = { nodes: [node('old', 'RZ 450e', 2023, 'lexus', 'Lexus'), node('rz27', 'Lexus RZ (2027)', 2027, 'lexus', 'Lexus')], edges: [] }
  const ctx = getGraphContext({ id: 'elk-x', brand: 'Lexus', brandSlug: 'lexus', name: '2027 Lexus RZ', year: 2027 }, g)
  assert.strictEqual(ctx.matchedNode?.id, 'rz27')
})

console.log('\nДоверие к автосвязям скрайпера')

test('курированные связи (любой id, не sync-) доверенные', () => {
  assert.strictEqual(isTrustedEdge(edge('e1', 'a', 'b'), {}), true)
})
test('«GT-R R35 → Skyline»: общих слов нет — недоверенная', () => {
  const byId = Object.fromEntries(skylineGraph().nodes.map(n => [n.id, n]))
  assert.strictEqual(isTrustedEdge(edge('sync-ev-x', 'nissan-gtr-r35', 'ncs-nissan-2028-skyline'), byId), false)
})
test('«Z RZ34 → 2027 Nissan Z» и «C-Class W206 → C-Class Estate»: однобуквенное имя семейства считается', () => {
  const byId = {
    a: node('a', 'Z RZ34', 2022), b: node('b', '2027 Nissan Z', 2027),
    c: node('c', 'C-Class W206', 2021, 'mercedes', 'Mercedes-Benz'), d: node('d', 'Mercedes-Benz C-Class Estate (2027)', 2027, 'mercedes', 'Mercedes-Benz'),
  }
  assert.strictEqual(isTrustedEdge(edge('sync-ev-1', 'a', 'b', 'facelifted_to'), byId), true)
  assert.strictEqual(isTrustedEdge(edge('sync-ev-2', 'c', 'd', 'derived_from'), byId), true)
})
test('однобуквенная цифра семейства не считается: «Mazda 3» и «Mazda CX-3» — разные модели', () => {
  const byId = { a: node('a', 'Mazda 3', 2019, 'mazda', 'Mazda'), b: node('b', 'Mazda CX-3', 2022, 'mazda', 'Mazda') }
  assert.strictEqual(isTrustedEdge(edge('sync-var-1', 'a', 'b', 'variant_of'), byId), false)
})

console.log('\nСсылка поста')

test('узел уже в git → /model/{id}; узла в git нет (создан в этом прогоне) → /latest/{id статьи}', () => {
  const node1 = { id: 'ncs-nissan-2028-skyline' }
  assert.strictEqual(resolvePageUrl(skylineCar, node1, new Set(['ncs-nissan-2028-skyline'])), 'https://site.test/model/ncs-nissan-2028-skyline')
  assert.strictEqual(resolvePageUrl(skylineCar, node1, new Set(['other'])), 'https://site.test/latest/ncs-nissan-2028-skyline')
})
test('нет узла → /latest/{id}; git недоступен (null) → прежнее поведение, ссылка на узел', () => {
  assert.strictEqual(resolvePageUrl(skylineCar, null, new Set()), 'https://site.test/latest/ncs-nissan-2028-skyline')
  assert.strictEqual(resolvePageUrl(skylineCar, { id: 'n1' }, null), 'https://site.test/model/n1')
})
test('машина из графа с готовым адресом сохраняет его', () => {
  assert.strictEqual(resolvePageUrl({ id: 'g', source: 'graph', pageUrl: 'https://site.test/model/abc' }, null, new Set()), 'https://site.test/model/abc')
})

console.log('\nФильтр заголовков')

test('бытовая история: «Man Buys New 2027 Honda CR-V Hybrid And Pays…» (хук сохранился в id записи)', () => {
  assert.strictEqual(isClickbaitHeadline({ id: 'tn-3929-man-buys-new-2027-honda-cr-v-hybrid-and-pays-aea567', name: '2027 Honda CR-V Hybrid', fullName: '2027 Honda CR-V Hybrid' }), true)
})
test('бытовая история: хук в адресе статьи, а не в id', () => {
  const car = { id: 'x', name: '2027 Honda CR-V Hybrid', pageUrl: 'https://www.torquenews.com/1083/man-buys-new-2027-honda-cr-v-hybrid-and-pays-1250-warranty' }
  assert.strictEqual(isClickbaitHeadline(car), true)
})
test('бытовая история: «TRX Owner Has Ordered 2027 Ram TRX, Wondering If…»', () => {
  assert.strictEqual(isClickbaitHeadline({ id: 'tn-3768-trx-owner-has-ordered-2027-ram-trx-wondering-if-04cd3b', name: '2027 Ram TRX' }), true)
})
test('иск / коллективный иск — не новинка', () => {
  assert.strictEqual(isClickbaitHeadline({ id: 'x', name: 'Honda Hit With Class Action Lawsuit Over 2027 CR-V Hybrid' }), true)
})
test('прежний фильтр кликбейта работает как раньше', () => {
  assert.strictEqual(isClickbaitHeadline({ id: 'x', name: "Why the Porsche 911 Wasn't Supposed to Survive" }), true)
})
test('обычные новинки не задеваются (слово «warranty» в адресе — не повод)', () => {
  assert.strictEqual(isClickbaitHeadline({ id: 'tn-1083-2027-kia-ev3-undercuts-2027-nissan-leaf-5380-b505f2', name: '2027 Kia EV3 Undercuts', pageUrl: 'https://www.torquenews.com/1083/2027-kia-ev3-undercuts-2027-nissan-leaf-5380-and-beats-it-range-warranty-and-awd' }), false)
  assert.strictEqual(isClickbaitHeadline({ id: 'ncs-nissan-2028-skyline', name: 'Nissan Skyline', fullName: '2028 Nissan Skyline' }), false)
  assert.strictEqual(isClickbaitHeadline({ id: 'cad-ford-mustang-2028', name: '2028 Ford Mustang Raptor', pageUrl: 'https://www.caranddriver.com/ford/mustang-2028' }), false)
})

console.log('\nНастоящие данные (без утверждений о конкретных моделях)')

test('getGraphContext отрабатывает на всех машинах из latest-cars.json; цепочки не уходят в бесконечность', () => {
  const D = path.join(__dirname, '../public/data/')
  const graph = JSON.parse(fs.readFileSync(D + 'evolution/graph.json', 'utf8'))
  const cars = JSON.parse(fs.readFileSync(D + 'latest-cars.json', 'utf8')).cars || []
  assert.ok(graph.nodes.length > 100 && cars.length > 0, 'данных нет')
  let matched = 0
  for (const car of cars) {
    const ctx = getGraphContext(car, graph)
    assert.ok(Array.isArray(ctx.ancestorChain) && Array.isArray(ctx.descendants), car.id)
    assert.ok(ctx.ancestorChain.length <= 12 && ctx.descendants.length <= 4, car.id)
    if (ctx.matchedNode) {
      matched++
      assert.ok(!ids([...ctx.ancestorChain, ...ctx.descendants]).includes(ctx.matchedNode.id), `${car.id}: узел в собственной цепочке`)
    }
  }
  console.log(`      машин: ${cars.length}, с найденным узлом: ${matched}`)
})

console.log(`\n${failed ? '✗ ПРОВАЛ' : '✓ Всё в порядке'}: пройдено ${passed}, провалено ${failed}`)
process.exit(failed ? 1 : 0)
