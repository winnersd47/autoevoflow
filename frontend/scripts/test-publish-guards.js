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
 *  • ссылка на /model/{id} для узла, который скрайпер создал только в рабочей копии прогона и которого на сайте ещё нет;
 *  • retro-поток (пробный прогон №130, 30.12.2026): в черновике ИИ «новый решётка», «седан‑исполнитель», цифры через точку
 *    с запятой — язык вычитывает «редактор» (второй вызов ИИ), а решает код: правка принимается, только если сохранила все
 *    числа и разделы, не раздулась и не принесла «казённых» слов; иначе остаётся черновик.
 */
const assert = require('assert')
const fs = require('fs')
const path = require('path')

process.env.SITE_URL = 'https://site.test'
const {
  getGraphContext, resolvePageUrl, isClickbaitHeadline, isTrustedEdge, scraperNodeId,
  fixRetroCalques, retroNumberTokens, retroEditRejectReason, buildRetroMessages, buildRetroEditMessages, editRetroStory, whyNotWellFormed,
} = require('./publish-new-stories.js')

let passed = 0, failed = 0
function test(name, fn) {
  try { fn(); passed++; console.log(`  ✓ ${name}`) }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${String(e.message).split('\n').join('\n      ')}`) }
}
// Асинхронные проверки (редактор вызывает ИИ — здесь подставляется заглушка) идут после синхронных, по очереди.
const asyncTests = []
const testAsync = (name, fn) => asyncTests.push({ name, fn })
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

// ── Retro: язык рассказа и проход-«редактор» ──────────────────────────────────────────────────────────────────
// Образец — первый настоящий черновик retro-потока (пробный прогон №130, 30.12.2026, Groq): факты верны, а язык слабый —
// «новый решётка», «седан‑исполнитель» (executive car), цифры через точку с запятой.
console.log('\nRetro: язык рассказа и проход-редактор')

const RETRO_DRAFT = `🏛 <b>ИСТОРИЯ</b>
Alfa Romeo 90 (<i>Type 162A</i>) появился на 1984 Торино Motor Show, разработан Bertone как седан‑исполнитель между Giulietta (nuova) и Alfa 6.

🧬 <b>ЭВОЛЮЦИЯ</b>
Платформа <i>Alfetta</i> (шасси, задний трансэксл) использовалась в 1984‑1987 гг.; модель была заменена 164 в 1987.

⚡ <b>ЧТО ДЕЛАЕТ ЕЁ ОСОБЕННОЙ</b>
<b>56 428</b> автомобилей выпущено за четыре года; базовый двигатель — <i>1.8 I4</i> — <b>120 л.с.</b>; аэродинамика — Cd=0.37; в 1986 г. появился новый решётка; 1985 г. прототип «Station Wagon» от Carrozzeria Marazzi.

🧭 <b>НАСЛЕДИЕ</b>
Модель сохранила шасси Alfetta, использовала двигатели Alfa 6 и V6 с системой CEM от SPICA, а также дизель VM Motori.`

// То, что должен вернуть хороший редактор: те же факты и числа, но связные предложения и правильный русский.
const RETRO_GOOD_EDIT = `🏛 <b>ИСТОРИЯ</b>
Alfa Romeo 90 (<i>Type 162A</i>) дебютировал на Торино Motor Show 1984 года. Ателье Bertone разработало его как представительский седан между Giulietta (nuova) и Alfa 6.

🧬 <b>ЭВОЛЮЦИЯ</b>
Модель строилась на платформе <i>Alfetta</i> (шасси, задний трансэксл) с 1984 по 1987 год, а в 1987 её сменила 164.

⚡ <b>ЧТО ДЕЛАЕТ ЕЁ ОСОБЕННОЙ</b>
За четыре года выпустили <b>56 428</b> автомобилей. Базовый двигатель — <i>1.8 I4</i> мощностью <b>120 л.с.</b>, коэффициент аэродинамического сопротивления — Cd=0.37. В 1986 году машина получила новую решётку радиатора, а в 1985-м Carrozzeria Marazzi построила прототип «Station Wagon».

🧭 <b>НАСЛЕДИЕ</b>
Модель сохранила шасси Alfetta, использовала двигатели Alfa 6 и V6 с системой CEM от SPICA, а также дизель VM Motori.`

const RETRO_CAR = { brand: 'Alfa Romeo', name: 'Alfa Romeo 90', fullName: 'Alfa Romeo 90', year: 1984, _requireSections: ['🏛', '🧬', '⚡', '🧭'], _maxPlain: 880 }

test('fixRetroCalques: «седан‑исполнитель» → «представительский седан» во всех падежах', () => {
  const cases = [
    ['как седан‑исполнитель между', 'как представительский седан между'],
    ['Седан-исполнитель появился', 'Представительский седан появился'],
    ['для седана‑исполнителя', 'для представительского седана'],
    ['к седану‑исполнителю', 'к представительскому седану'],
    ['с седаном‑исполнителем', 'с представительским седаном'],
    ['о седане‑исполнителе', 'о представительском седане'],
    ['седан–исполнитель', 'представительский седан'],     // среднее тире вместо дефиса
  ]
  for (const [from, to] of cases) assert.strictEqual(fixRetroCalques(from), to, from)
})
test('fixRetroCalques: «исполнительный класс» → «бизнес-класс»; чужие слова не трогает', () => {
  assert.strictEqual(fixRetroCalques('автомобиль исполнительного класса'), 'автомобиль бизнес-класса')
  assert.strictEqual(fixRetroCalques('в исполнительном классе'), 'в бизнес-классе')
  assert.strictEqual(fixRetroCalques('Исполнительный класс'), 'Бизнес-класс')
  const untouched = 'Седан и исполнительный директор; седан-купе, спортседан-хэтчбек, исполнительность.'
  assert.strictEqual(fixRetroCalques(untouched), untouched)
})
test('retroNumberTokens: «56 428» и «56 428» (неразрывный пробел) — одно число, «0,37» = «0.37»', () => {
  const a = retroNumberTokens('Выпущено 56 428 штук, Cd = 0,37, 1984‑1987, 120 л.с.')
  const b = retroNumberTokens('Cd=0.37; 120 л.с.; 56\u00a0428 автомобилей; с 1984 по 1987')
  assert.deepStrictEqual([...a].sort(), [...b].sort())
  assert.ok(a.has('56428') && a.has('0.37') && a.has('1984') && a.has('1987') && a.has('120'))
})
test('retroEditRejectReason: хорошая правка проходит; тот же текст — тоже', () => {
  assert.strictEqual(retroEditRejectReason(RETRO_DRAFT, RETRO_GOOD_EDIT), null)
  assert.strictEqual(retroEditRejectReason(RETRO_DRAFT, RETRO_DRAFT), null)
})
test('retroEditRejectReason: потерянное число — отказ', () => {
  const r = retroEditRejectReason(RETRO_DRAFT, RETRO_GOOD_EDIT.replace('Cd=0.37', 'малый коэффициент'))
  assert.ok(/потеряны числа: 0\.37/.test(r), r)
  assert.ok(/потеряны числа: 1985/.test(retroEditRejectReason(RETRO_DRAFT, RETRO_GOOD_EDIT.replace('а в 1985-м Carrozzeria Marazzi построила прототип «Station Wagon»', ''))))
})
test('retroEditRejectReason: появившееся число — отказ', () => {
  const r = retroEditRejectReason(RETRO_DRAFT, RETRO_GOOD_EDIT.replace('За четыре года', 'За четыре года (1990–1993)'))
  assert.ok(/добавлены числа: 1990, 1993/.test(r), r)
  assert.ok(/добавлены числа: 150/.test(retroEditRejectReason(RETRO_DRAFT, RETRO_GOOD_EDIT.replace('120 л.с.', '120 л.с. (в турбоверсии 150 л.с.)'))))
})
test('retroEditRejectReason: потерян раздел или нарушен порядок — отказ', () => {
  assert.ok(/разделы/.test(retroEditRejectReason(RETRO_DRAFT, RETRO_GOOD_EDIT.replace('🧭 <b>НАСЛЕДИЕ</b>\n', ''))))
  const swapped = RETRO_GOOD_EDIT.replace('🏛', '§').replace('🧬', '🏛').replace('§', '🧬')
  assert.ok(/разделы/.test(retroEditRejectReason(RETRO_DRAFT, swapped)))
})
test('retroEditRejectReason: рост длины, сильное сокращение, «казённые» слова — отказ', () => {
  const longer = RETRO_GOOD_EDIT.replace('<b>56 428</b> автомобилей.', '<b>56 428</b> автомобилей — это немало для седана такого класса и такой непростой судьбы на рынке тех лет, когда спрос на них был непостоянным.')
  assert.ok(/вырос/.test(retroEditRejectReason(RETRO_DRAFT, longer)), 'рост длины не замечен')
  const shorter = '🏛 <b>ИСТОРИЯ</b>\nAlfa Romeo 90, 1984.\n🧬 <b>ЭВОЛЮЦИЯ</b>\n1987, 164.\n⚡ <b>ЧТО ДЕЛАЕТ ЕЁ ОСОБЕННОЙ</b>\n56 428, 1.8 I4, 120, Cd=0.37, 1986, 1985, V6, 162, 90.\n🧭 <b>НАСЛЕДИЕ</b>\nV6.'
  assert.ok(/сократился/.test(retroEditRejectReason(RETRO_DRAFT, shorter)))
  assert.ok(/появилось слово «является»/.test(retroEditRejectReason(RETRO_DRAFT, RETRO_GOOD_EDIT.replace('Модель сохранила', 'Модель является носителем'))))
  assert.ok(/появилось слово/.test(retroEditRejectReason(RETRO_DRAFT, RETRO_GOOD_EDIT.replace('Модель сохранила', 'Культовая модель сохранила'))))
})
test('retroEditRejectReason: слово, которое уже было в черновике, правке не вменяется', () => {
  const withWord = RETRO_DRAFT.replace('Модель сохранила', 'Эта модель является носителем и сохранила')
  assert.strictEqual(retroEditRejectReason(withWord, withWord.replace('Платформа', 'Основа — платформа')), null)
})
test('подсказки: у рассказа правила языка и объём 70–100 слов; у редактора — черновик дословно и все четыре раздела', () => {
  const sys = buildRetroMessages({ brand: 'Alfa Romeo', name: 'Alfa Romeo 90', year: 1984 }, 'ДАННЫЕ: тест')
  const text = sys.map(m => m.content).join('\n')
  for (const must of ['от 70 до 100 слов', 'решётка радиатора', 'согласуй', '🏛 ИСТОРИЯ', '🧭 НАСЛЕДИЕ', 'ДАННЫЕ: тест']) assert.ok(text.includes(must), `в подсказке нет: ${must}`)
  assert.ok(!text.includes('склеивать их в «единый рассказ» не нужно'), 'осталась старая установка «короткий блок фактов»')
  const ed = buildRetroEditMessages(RETRO_DRAFT).map(m => m.content).join('\n')
  for (const must of [RETRO_DRAFT, '🏛 ИСТОРИЯ', '🧬 ЭВОЛЮЦИЯ', '⚡ ЧТО ДЕЛАЕТ ЕЁ ОСОБЕННОЙ', '🧭 НАСЛЕДИЕ', 'ТОЛЬКО язык']) assert.ok(ed.includes(must), `в подсказке редактора нет: ${must}`)
  // Примеры в подсказках — обезличенные: числа и названия образца не должны подсказываться модели как «факты».
  const edInstr = ed.replace(RETRO_DRAFT, '')
  for (const leak of ['56 428', 'Cd=0.37', ' 164', '1986', '120 л.с.', 'Torino', 'Turin', 'Giulietta', 'Alfetta', 'Bertone']) assert.ok(!edInstr.includes(leak), `в подсказке редактора остался пример с реальным числом или названием: ${leak}`)
  // Правила против «дрейфа слов» (30.12, проба №131: «снятыми с производства», «неполные четыре года» — в источнике иначе).
  for (const must of ['Слова-уточнения тоже только из данных', 'Порядок и время событий — как в данных', 'без образов и метафор']) assert.ok(text.includes(must), `в подсказке рассказчика нет правила: ${must}`)
  assert.ok(ed.includes('вводить слова-уточнения') && ed.includes('менять порядок и время событий'), 'в подсказке редактора нет запрета на уточнения и смену порядка событий')
  const genInstr = buildRetroMessages({ brand: 'Марка', name: 'Модель', year: 2000 }, 'ДАННЫЕ: тест').map(m => m.content).join('\n')
  for (const leak of ['56 428', 'Cd=0.37', 'Giulietta', 'Alfetta', 'Bertone', 'Alfa', 'Torino', 'Turin']) assert.ok(!genInstr.includes(leak), `в подсказке рассказчика остался пример с реальным числом или названием: ${leak}`)
})
test('образцы: и черновик, и хорошая правка — годный по форме текст', () => {
  assert.strictEqual(whyNotWellFormed(RETRO_DRAFT, RETRO_CAR), null)
  assert.strictEqual(whyNotWellFormed(RETRO_GOOD_EDIT, RETRO_CAR), null)
})

const stub = story => { const calls = []; const fn = async (...a) => { calls.push(a); if (story instanceof Error) throw story; return story === null ? null : { story, provider: 'stub' } }; fn.calls = calls; return fn }
testAsync('editRetroStory: хорошая правка принята, кальки убраны, вызов один', async () => {
  const gen = stub(RETRO_GOOD_EDIT)
  const r = await editRetroStory(RETRO_DRAFT, RETRO_CAR, {}, { generate: gen, enabled: true })
  assert.strictEqual(r.edited, true, r.note)
  assert.strictEqual(r.provider, 'stub')
  assert.ok(r.story.includes('представительский седан') && !/исполнител/.test(r.story) && r.story.includes('решётку радиатора'))
  assert.strictEqual(gen.calls.length, 1)
  assert.ok(gen.calls[0][0].some(m => m.content.includes('Alfa Romeo 90 (<i>Type 162A</i>) появился')), 'редактору передан не черновик')
})
testAsync('editRetroStory: правка со сменой чисел отклонена — остаётся черновик (с исправленной калькой)', async () => {
  const r = await editRetroStory(RETRO_DRAFT, RETRO_CAR, {}, { generate: stub(RETRO_GOOD_EDIT.replace('56 428', '56 000')), enabled: true })
  assert.strictEqual(r.edited, false)
  assert.ok(/отклонена \(потеряны числа: 56428\)/.test(r.note), r.note)
  assert.ok(r.story.includes('представительский седан') && r.story.includes('новый решётка'), 'остался не черновик')
})
testAsync('editRetroStory: правка не прошла проверку формы (цепочка слов через дефис) — остаётся черновик', async () => {
  const r = await editRetroStory(RETRO_DRAFT, RETRO_CAR, {}, { generate: stub(RETRO_GOOD_EDIT.replace('представительский седан', 'седан-бизнес-класса')), enabled: true })
  assert.strictEqual(r.edited, false)
  assert.ok(/бессмыслица через дефис/.test(r.note), r.note)
})
testAsync('editRetroStory: провайдеры не ответили / бросили ошибку — остаётся черновик', async () => {
  const a = await editRetroStory(RETRO_DRAFT, RETRO_CAR, {}, { generate: stub(null), enabled: true })
  assert.strictEqual(a.edited, false); assert.ok(/не дал годный текст/.test(a.note))
  const b = await editRetroStory(RETRO_DRAFT, RETRO_CAR, {}, { generate: stub(new Error('сеть упала')), enabled: true })
  assert.strictEqual(b.edited, false); assert.ok(/ошибка «сеть упала»/.test(b.note))
  assert.ok(a.story.includes('представительский седан'))
})
testAsync('editRetroStory: редактор вернул тот же текст — «ничего не изменил»; выключатель не вызывает ИИ', async () => {
  const same = await editRetroStory(RETRO_DRAFT, RETRO_CAR, {}, { generate: stub(RETRO_DRAFT), enabled: true })
  assert.strictEqual(same.edited, false); assert.ok(/ничего не изменил/.test(same.note), same.note)
  const gen = stub(RETRO_GOOD_EDIT)
  const off = await editRetroStory(RETRO_DRAFT, RETRO_CAR, {}, { generate: gen, enabled: false })
  assert.strictEqual(off.edited, false); assert.strictEqual(gen.calls.length, 0)
  assert.ok(/выключен/.test(off.note) && off.story.includes('представительский седан'))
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

;(async () => {
  console.log('\nRetro: проход-редактор с заглушкой вместо ИИ')
  for (const { name, fn } of asyncTests) {
    try { await fn(); passed++; console.log(`  ✓ ${name}`) }
    catch (e) { failed++; console.log(`  ✗ ${name}\n      ${String(e.message).split('\n').join('\n      ')}`) }
  }
  console.log(`\n${failed ? '✗ ПРОВАЛ' : '✓ Всё в порядке'}: пройдено ${passed}, провалено ${failed}`)
  process.exit(failed ? 1 : 0)
})()
