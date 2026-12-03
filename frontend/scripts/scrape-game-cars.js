#!/usr/bin/env node
'use strict'
/**
 * scrape-game-cars.js — «В каких играх встречается модель»: обход публичной базы автомобилей в играх (адрес — GAME_CARS_BASE_URL) для узлов графа
 * → СЫРЫЕ данные в закрытом кэше .cache/games-raw/<brandId>.json. Открытые данные для /api/models/[id]/games и вкладки «В играх»
 * строит из них scripts/build-games-data.js (только соответствия «модель → игры, где она есть», без источника).
 *
 * Бережный обход (правила и обоснование — в scripts/lib/game-cars.js): честный User-Agent, пауза между сетевыми запросами,
 * кэш страниц на диске (.cache/game-cars), только марки и модели, которые есть в нашем графе, без картинок, остановка при
 * защите от роботов. В сырых данных: название игры, год игры, год модели в игре, id записей источника.
 *
 *   node scripts/scrape-game-cars.js --brand=gaz[,toyota]   — только эти марки (brandId графа)
 *   node scripts/scrape-game-cars.js --all                  — все марки графа, от крупных к мелким (долго; можно прервать — кэш)
 * Опции: --delay=2000 (мс между запросами), --refresh (перекачать страницы), --refresh-makes, --dry (только сопоставление, без
 *        страниц моделей), --graph=path, --out=dir
 * Отчёт для проверки сопоставления: .cache/game-cars-reports/<brandId>.json (модели базы без пары, узлы без игр).
 */
const fs = require('fs')
const path = require('path')
const I = require('./lib/game-cars')

const ROOT = path.join(__dirname, '..')
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d }
const flag = n => process.argv.includes(`--${n}`)
const GRAPH = arg('graph', path.join(ROOT, 'public/data/evolution/graph.json'))
// СЫРЫЕ данные обхода (со ссылками, id записей и названиями страниц источника) — только в закрытом кэше; в открытые данные попадает
// лишь урезанный результат: node scripts/build-games-data.js → public/data/games/<brandId>.json (только «модель → игры, где она есть»)
const OUT_DIR = arg('out', path.join(ROOT, '.cache', 'games-raw'))
const REPORT_DIR = path.join(ROOT, '.cache', 'game-cars-reports')
const dry = flag('dry')

async function loadMakesIndex(f) {
  // v2: список по каждой стране постраничный (120 марок на страницу) — первая версия брала только первую страницу и теряла Toyota, Porsche…
  const file = path.join(ROOT, '.cache', 'game-cars-makes-v2.json')
  if (!flag('refresh-makes') && fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 30 * 864e5) return JSON.parse(fs.readFileSync(file, 'utf8'))
  console.log('Список всех марок базы (80 стран, все страницы, один раз в месяц)…')
  const idx = await f.get('marquespays.php?p=2')
  const codes = [...new Set([...idx.matchAll(/marques\.php\?pays=([A-Za-z]*)&amp;p=2/g)].map(m => m[1]))]
  const all = new Map()
  for (const c of codes) for (const html of await f.getPaged(`marques.php?pays=${c}&p=2`)) for (const m of I.parseMakeIndex(html)) all.set(`${m.make}|${m.pays}`, m)
  const list = [...all.values()]
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(list))
  return list
}

// Запись «машина в игре» → строка списка игр узла (одна игра = одна строка, варианты машины считаются)
function addEntry(map, e) {
  const key = `${I.norm(e.game)}|${e.gameYear || 0}`
  let g = map.get(key)
  if (!g) { g = { title: e.game, year: e.gameYear, vehicles: 0, modelYears: new Set(), vehicleIds: [] }; map.set(key, g) }
  g.vehicles++
  if (e.modelYear) g.modelYears.add(e.modelYear)
  if (g.vehicleIds.length < 3) g.vehicleIds.push(e.vehicleId)
}
const finish = map => [...map.values()]
  .map(g => ({ title: g.title, year: g.year, vehicles: g.vehicles, modelYears: [...g.modelYears].sort(), vehicleIds: g.vehicleIds }))
  .sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title))

// Файл марки пишем и когда игр не нашли: наличие файла = «марка обработана» (API отдаёт covered: true → «записей не нашли», а не «ещё собирается»)
function writeBrand(out) {
  if (dry) return
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(path.join(OUT_DIR, `${out.brandId}.json`), JSON.stringify(out))
}

async function processBrand(brandId, nodes, makesIndex, f) {
  const brandName = nodes[0].brandName
  const missing0 = f.stats.missing || 0 // офлайн: сколько страниц не нашлось в кэше (до этой марки)
  const pairs = I.makesForBrand(brandId, brandName, makesIndex)
  if (!pairs.length) {
    // (индекс марок v2 полный, поэтому «марки нет в базе» — настоящий ответ; в офлайне индекс берётся из кэша файла game-cars-makes-v2.json)
    writeBrand({ brandId, brandName, source: 'game-cars-db', sourceUrl: I.baseUrl(), fetchedAt: new Date().toISOString(), makes: [], nodes: {}, shared: [] })
    return { brandId, status: 'марки нет в базе', pairs: 0 }
  }
  const matched = [], unmatched = []
  for (const { make, pays } of pairs) {
    const seen = new Set() // список моделей марки постраничный: берём все страницы, повторы по адресу отбрасываем
    for (const makeHtml of await f.getPaged(`marque.php?id=${encodeURIComponent(make)}&pays=${pays}`)) {
      for (const m of I.parseMakeModels(makeHtml)) {
        if (seen.has(m.url)) continue
        seen.add(m.url)
        const hit = I.matchModel(m.title, make, nodes); (hit.length ? matched : unmatched).push({ ...m, make, pays, hit })
      }
    }
  }
  const perNode = new Map(), shared = []
  let fetched = 0, entriesTotal = 0
  const nodeModels = new Map()
  for (const mm of matched) {
    for (const n of mm.hit) { if (!nodeModels.has(n.id)) nodeModels.set(n.id, []); nodeModels.get(n.id).push({ make: mm.make, pays: mm.pays, title: mm.title, count: mm.count, url: I.baseUrl() + mm.url }) }
    if (dry || !mm.count) continue
    const modelPages = await f.getPaged(mm.url) // у модели с сотнями записей страницы тоже постраничные
    if (!modelPages.length) continue // офлайн и страницы нет в кэше
    const byVehicle = new Map()
    for (const html of modelPages) for (const e of I.parseModelGames(html)) byVehicle.set(e.vehicleId, e)
    const entries = [...byVehicle.values()]
    fetched++; entriesTotal += entries.length
    const sharedMap = new Map()
    const plain = I.analyzeTitle(mm.title, mm.make).plain // слова модели: узлы с ними в собственном названии предпочтительнее вариантов
    for (const e of entries) {
      const target = mm.hit.length === 1 ? mm.hit[0] : I.pickGeneration(mm.hit, e.modelYear, plain)
      if (target) { if (!perNode.has(target.id)) perNode.set(target.id, new Map()); addEntry(perNode.get(target.id), e) }
      else addEntry(sharedMap, e)
    }
    // «общее» по модели (запись без года / раньше первого поколения): показываем на страницах БАЗОВЫХ узлов семейства, не на всех вариантах
    if (sharedMap.size) shared.push({ nodeIds: I.baseNodes(mm.hit, plain).map(n => n.id), model: mm.title, games: finish(sharedMap) })
  }
  const out = {
    brandId, brandName, source: 'game-cars-db', sourceUrl: I.baseUrl(), fetchedAt: new Date().toISOString(),
    makes: pairs.map(p => `${p.make}[${p.pays}]`), nodes: {}, shared,
  }
  for (const [id, models] of nodeModels) out.nodes[id] = { models, games: perNode.has(id) ? finish(perNode.get(id)) : [] }
  const gamesCount = Object.values(out.nodes).reduce((a, n) => a + n.games.length, 0) + shared.reduce((a, s) => a + s.games.length, 0)
  const noPair = nodes.filter(n => !nodeModels.has(n.id)).map(n => ({ id: n.id, label: n.label, year: n.year }))
  fs.mkdirSync(REPORT_DIR, { recursive: true })
  fs.writeFileSync(path.join(REPORT_DIR, `${brandId}.json`), JSON.stringify({
    brandId, pairs: pairs.map(p => `${p.make}[${p.pays}]`),
    unmatchedModels: unmatched.sort((a, b) => b.count - a.count).slice(0, 120).map(m => ({ title: m.title, count: m.count, pays: m.pays })),
    nodesWithoutModel: noPair,
  }, null, 1))
  // офлайн с неполным кэшем файл марки НЕ пишем: пустой/неполный файл выглядел бы как «марка обработана, игр нет» (covered:true)
  const missing = (f.stats.missing || 0) - missing0
  if (missing > 0) return { brandId, status: `офлайн: в кэше нет ${missing} стр. — марка не записана`, pairs: pairs.length, missing }
  writeBrand(out)
  return { brandId, status: 'ok', pairs: pairs.length, models: matched.length + unmatched.length, matched: matched.length, nodesWithModel: nodeModels.size, nodesTotal: nodes.length, fetched, entries: entriesTotal, games: gamesCount }
}

async function main() {
  const graph = JSON.parse(fs.readFileSync(GRAPH, 'utf8'))
  const byBrand = new Map()
  for (const n of graph.nodes) { if (!byBrand.has(n.brandId)) byBrand.set(n.brandId, []); byBrand.get(n.brandId).push(n) }
  const want = arg('brand', null) ? arg('brand').split(',') : flag('all') ? [...byBrand.keys()].sort((a, b) => byBrand.get(b).length - byBrand.get(a).length) : null
  if (!want) { console.log('Укажите --brand=gaz[,toyota] или --all'); process.exit(2) }
  const f = new I.Fetcher({ cacheDir: path.join(ROOT, '.cache', 'game-cars'), delayMs: Number(arg('delay', 2000)), refresh: flag('refresh'), offline: flag('offline') })
  const makesIndex = await loadMakesIndex(f)
  console.log(`Марок базы в индексе: ${makesIndex.length} · марок графа в работе: ${want.length}${dry ? ' · режим --dry' : ''}`)
  const rows = []
  let failed = 0, netFails = 0
  for (const brandId of want) {
    const nodes = byBrand.get(brandId)
    if (!nodes) { console.log(`— ${brandId}: такой марки нет в графе`); continue }
    try {
      const r = await processBrand(brandId, nodes, makesIndex, f)
      rows.push(r); netFails = 0
      console.log(r.status === 'ok'
        ? `✓ ${brandId.padEnd(16)} страниц марки: ${r.pairs} · моделей базы: ${String(r.models).padStart(4)} · сопоставлено: ${String(r.matched).padStart(3)} · узлов с парой: ${r.nodesWithModel}/${r.nodesTotal} · игр: ${r.games}`
        : `— ${brandId.padEnd(16)} ${r.status}`)
    } catch (e) {
      if (e instanceof I.BlockedError) { console.error(`\n⛔ ${e.message}\nОбход остановлен: защиту сайта не обходим. Уже скачанное сохранено в кэше.`); process.exit(3) }
      console.error(`✗ ${brandId}: ${e.message}`)
      failed++
      // сайт молчит (две марки подряд не скачались по сети) — не тратим часы на таймауты: стоп, продолжение позже по кэшу
      if (/fetch failed|timeout|aborted|ECONN|ETIMEDOUT|попытки исчерпаны/i.test(e.message)) {
        if (++netFails >= 2) { console.error('\n⚠️ База не отвечает (две марки подряд) — обход остановлен; продолжится позже, скачанное сохранено в кэше.'); process.exit(5) }
      } else netFails = 0
    }
  }
  console.log(`\nГотово. Сеть: ${f.stats.network} запросов, из кэша: ${f.stats.cached}. Данные: ${OUT_DIR}`)
  if (failed) process.exitCode = 4 // часть марок не скачалась — запуск стоит повторить (кэш сохранён)
}

if (require.main === module) main().catch(e => { console.error('❌', e); process.exit(1) })
module.exports = { addEntry, finish, processBrand }
