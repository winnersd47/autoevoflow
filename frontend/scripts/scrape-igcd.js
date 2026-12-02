#!/usr/bin/env node
'use strict'
/**
 * scrape-igcd.js — «В каких играх встречается модель»: данные IGCD.net (Internet Game Cars Database) для узлов графа
 * → public/data/games/<brandId>.json (читает /api/models/[id]/games, показывает вкладка «В играх» на странице модели).
 *
 * Бережный обход (правила и обоснование — в scripts/lib/igcd.js): честный User-Agent, пауза между сетевыми запросами,
 * кэш страниц на диске (.cache/igcd), только марки и модели, которые есть в нашем графе, без картинок, остановка при
 * защите от роботов. Сохраняются только факты: название игры, год игры, год модели в игре, id записей IGCD.
 *
 *   node scripts/scrape-igcd.js --brand=gaz[,toyota]   — только эти марки (brandId графа)
 *   node scripts/scrape-igcd.js --all                  — все марки графа, от крупных к мелким (долго; можно прервать — кэш)
 * Опции: --delay=2000 (мс между запросами), --refresh (перекачать страницы), --refresh-makes, --dry (только сопоставление, без
 *        страниц моделей), --graph=path, --out=dir
 * Отчёт для проверки сопоставления: .cache/igcd-reports/<brandId>.json (модели IGCD без пары, узлы без игр).
 */
const fs = require('fs')
const path = require('path')
const I = require('./lib/igcd')

const ROOT = path.join(__dirname, '..')
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d }
const flag = n => process.argv.includes(`--${n}`)
const GRAPH = arg('graph', path.join(ROOT, 'public/data/evolution/graph.json'))
const OUT_DIR = arg('out', path.join(ROOT, 'public/data/games'))
const REPORT_DIR = path.join(ROOT, '.cache', 'igcd-reports')
const dry = flag('dry')

async function loadMakesIndex(f) {
  // v2: список по каждой стране постраничный (120 марок на страницу) — первая версия брала только первую страницу и теряла Toyota, Porsche…
  const file = path.join(ROOT, '.cache', 'igcd-makes-v2.json')
  if (!flag('refresh-makes') && fs.existsSync(file) && Date.now() - fs.statSync(file).mtimeMs < 30 * 864e5) return JSON.parse(fs.readFileSync(file, 'utf8'))
  console.log('Список всех марок IGCD (80 стран, все страницы, один раз в месяц)…')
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
function addEntry(map, e, igcdModel) {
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
  const pairs = I.makesForBrand(brandId, brandName, makesIndex)
  if (!pairs.length) {
    writeBrand({ brandId, brandName, source: 'IGCD.net', sourceUrl: 'https://www.igcd.net/', fetchedAt: new Date().toISOString(), makes: [], nodes: {}, shared: [] })
    return { brandId, status: 'марки нет в IGCD', pairs: 0 }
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
    for (const n of mm.hit) { if (!nodeModels.has(n.id)) nodeModels.set(n.id, []); nodeModels.get(n.id).push({ make: mm.make, pays: mm.pays, title: mm.title, count: mm.count, url: I.BASE + mm.url }) }
    if (dry || !mm.count) continue
    const modelPages = await f.getPaged(mm.url) // у модели с сотнями записей страницы тоже постраничные
    if (!modelPages.length) continue // офлайн и страницы нет в кэше
    const byVehicle = new Map()
    for (const html of modelPages) for (const e of I.parseModelGames(html)) byVehicle.set(e.vehicleId, e)
    const entries = [...byVehicle.values()]
    fetched++; entriesTotal += entries.length
    const sharedMap = new Map()
    for (const e of entries) {
      const target = mm.hit.length === 1 ? mm.hit[0] : I.pickGeneration(mm.hit, e.modelYear)
      if (target) { if (!perNode.has(target.id)) perNode.set(target.id, new Map()); addEntry(perNode.get(target.id), e) }
      else addEntry(sharedMap, e)
    }
    if (sharedMap.size) shared.push({ nodeIds: mm.hit.map(n => n.id), model: mm.title, games: finish(sharedMap) })
  }
  const out = {
    brandId, brandName, source: 'IGCD.net', sourceUrl: 'https://www.igcd.net/', fetchedAt: new Date().toISOString(),
    makes: pairs.map(p => `${p.make}[${p.pays}]`), nodes: {}, shared,
  }
  for (const [id, models] of nodeModels) out.nodes[id] = { models, games: perNode.has(id) ? finish(perNode.get(id)) : [] }
  const gamesCount = Object.values(out.nodes).reduce((a, n) => a + n.games.length, 0) + shared.reduce((a, s) => a + s.games.length, 0)
  const noPair = nodes.filter(n => !nodeModels.has(n.id)).map(n => ({ id: n.id, label: n.label, year: n.year }))
  fs.mkdirSync(REPORT_DIR, { recursive: true })
  fs.writeFileSync(path.join(REPORT_DIR, `${brandId}.json`), JSON.stringify({
    brandId, pairs: pairs.map(p => `${p.make}[${p.pays}]`),
    unmatchedModels: unmatched.sort((a, b) => b.count - a.count).slice(0, 120).map(m => ({ title: m.title, count: m.count, pays: m.pays })),
    nodesWithoutIgcdModel: noPair,
  }, null, 1))
  writeBrand(out)
  return { brandId, status: 'ok', pairs: pairs.length, models: matched.length + unmatched.length, matched: matched.length, nodesWithModel: nodeModels.size, nodesTotal: nodes.length, fetched, entries: entriesTotal, games: gamesCount }
}

async function main() {
  const graph = JSON.parse(fs.readFileSync(GRAPH, 'utf8'))
  const byBrand = new Map()
  for (const n of graph.nodes) { if (!byBrand.has(n.brandId)) byBrand.set(n.brandId, []); byBrand.get(n.brandId).push(n) }
  const want = arg('brand', null) ? arg('brand').split(',') : flag('all') ? [...byBrand.keys()].sort((a, b) => byBrand.get(b).length - byBrand.get(a).length) : null
  if (!want) { console.log('Укажите --brand=gaz[,toyota] или --all'); process.exit(2) }
  const f = new I.Fetcher({ cacheDir: path.join(ROOT, '.cache', 'igcd'), delayMs: Number(arg('delay', 2000)), refresh: flag('refresh'), offline: flag('offline') })
  const makesIndex = await loadMakesIndex(f)
  console.log(`Марок IGCD в индексе: ${makesIndex.length} · марок графа в работе: ${want.length}${dry ? ' · режим --dry' : ''}`)
  const rows = []
  let failed = 0, netFails = 0
  for (const brandId of want) {
    const nodes = byBrand.get(brandId)
    if (!nodes) { console.log(`— ${brandId}: такой марки нет в графе`); continue }
    try {
      const r = await processBrand(brandId, nodes, makesIndex, f)
      rows.push(r); netFails = 0
      console.log(r.status === 'ok'
        ? `✓ ${brandId.padEnd(16)} страниц марки: ${r.pairs} · моделей IGCD: ${String(r.models).padStart(4)} · сопоставлено: ${String(r.matched).padStart(3)} · узлов с парой: ${r.nodesWithModel}/${r.nodesTotal} · игр: ${r.games}`
        : `— ${brandId.padEnd(16)} ${r.status}`)
    } catch (e) {
      if (e instanceof I.BlockedError) { console.error(`\n⛔ ${e.message}\nОбход остановлен: защиту сайта не обходим. Уже скачанное сохранено в кэше.`); process.exit(3) }
      console.error(`✗ ${brandId}: ${e.message}`)
      failed++
      // сайт молчит (две марки подряд не скачались по сети) — не тратим часы на таймауты: стоп, продолжение позже по кэшу
      if (/fetch failed|timeout|aborted|ECONN|ETIMEDOUT|попытки исчерпаны/i.test(e.message)) {
        if (++netFails >= 2) { console.error('\n⚠️ IGCD не отвечает (две марки подряд) — обход остановлен; продолжится позже, скачанное сохранено в кэше.'); process.exit(5) }
      } else netFails = 0
    }
  }
  console.log(`\nГотово. Сеть: ${f.stats.network} запросов, из кэша: ${f.stats.cached}. Данные: ${OUT_DIR}`)
  console.log('Источник обязан быть указан на сайте: IGCD.net (Internet Game Cars Database).')
  if (failed) process.exitCode = 4 // часть марок не скачалась — запуск стоит повторить (кэш сохранён)
}

if (require.main === module) main().catch(e => { console.error('❌', e); process.exit(1) })
module.exports = { addEntry, finish, processBrand }
