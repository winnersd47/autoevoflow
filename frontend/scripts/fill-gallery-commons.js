#!/usr/bin/env node
'use strict'
/**
 * fill-gallery-commons.js — наполняет галерею моделей фотографиями из Wikimedia Commons (свободные лицензии, автор и лицензия сохраняются).
 * → public/data/gallery/<modelSlug>.json  (читает GET /api/models/[id]/gallery, показывает вкладка «Галерея»).
 *
 * По каждому узлу (поколению) модели: поиск категорий Commons по названию узла → строгая проверка категории (марка, все коды узла, никаких
 * чужих кодов — см. scripts/lib/commons.js) → фото категории: свободная лицензия, ≥ 1000 px, пропорции 1,25–2,3, не интерьер/детали, не больше
 * трёх от одного автора, до 12 на поколение. Нет надёжной категории — у узла просто нет фото (лучше пусто, чем чужая машина).
 *
 *   node scripts/fill-gallery-commons.js --model=bmw-z3m        — одна модель (modelSlug)
 *   node scripts/fill-gallery-commons.js --limit=100            — первые N моделей по числу поколений, у которых галереи ещё нет
 *   node scripts/fill-gallery-commons.js --all                  — все модели (долго: ≈ 3 с на поколение; можно прервать — готовые файлы остаются)
 * Лицензии: общественное достояние, CC0, CC BY, CC BY-SA. Подписей под фото на сайте нет (решение владельца 03.12.2026), а автор и лицензия каждого
 *   снимка сохраняются в данных и показываются на странице «Источники и авторы фото» (/model/<slug>/photos) — этого требуют CC BY / CC BY-SA.
 *   --only-free оставляет только лицензии без обязательной атрибуции (общественное достояние, CC0).
 * Опции: --delay=700 (мс между запросами), --force (пересобрать все), --upgrade (дособрать галереи, собранные до включения CC BY / CC BY-SA: готовые и пустые;
 *   возобновляемо — повторный запуск пропускает уже обработанные), --dry (только сопоставление, без записи), --per-node=12, --graph=путь, --out=каталог
 * Отчёт: .cache/gallery-report.json (по каждой обработанной модели: категория, число фото, причины отказа; в режиме --dry не пишется).
 */
const fs = require('fs')
const path = require('path')
const C = require('./lib/commons')

const ROOT = path.join(__dirname, '..')
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d }
const flag = n => process.argv.includes(`--${n}`)
const GRAPH = arg('graph', path.join(ROOT, 'public/data/evolution/graph.json'))
const OUT = arg('out', path.join(ROOT, 'public/data/gallery'))
const REPORT = path.join(ROOT, '.cache', 'gallery-report.json')
const PER_NODE = Number(arg('per-node', 12))
const dry = flag('dry')
// Автор и лицензия каждого снимка хранятся в данных и показываются на странице «Источники и авторы фото»; --only-free оставляет только фото без обязательной атрибуции.
const PICK_OPTS = { allowAttribution: !flag('only-free') }
const POLICY = PICK_OPTS.allowAttribution ? 'attribution' : 'free'

const cleanQ = s => String(s || '').replace(/\s+/g, ' ').trim()

async function processModel(client, slug, nodes, catCache, identity) {
  const brandName = nodes[0].brandName || nodes[0].brandId
  const brandTokens = [...new Set([...C.tokens(brandName), ...C.tokens(String(nodes[0].brandId).replace(/-/g, ' '))])]
  const images = [], seenTitles = new Set(), perNode = []
  for (const n of nodes.slice().sort((a, b) => (a.year || 0) - (b.year || 0))) {
    const queries = [...new Set([
      cleanQ(`${brandName} ${n.label}`), cleanQ(n.fullName), cleanQ(`${brandName} ${n.codeName || ''}`),
    ].filter(q => q.length > brandName.length + 1))]
    const candidates = new Set()
    for (const q of queries) for (const t of await client.searchCategories(q, 8)) candidates.add(t)
    const best = C.bestCategory(n, [...candidates], brandTokens, C.identityWords(slug, brandTokens))
    if (!best) { perNode.push({ node: n.id, category: null, photos: 0, why: `нет подходящей категории среди ${candidates.size} кандидатов` }); continue }
    if (!catCache.has(best.title)) catCache.set(best.title, await client.categoryFiles(best.title, 100))
    const own = [...C.tokens(n.label), ...C.tokens(n.fullName), ...C.tokens(n.codeName)]
    // в «грязных» категориях бывают снимки других моделей марки — отсекаем по названию файла
    const picked = C.pickPhotos(catCache.get(best.title).filter(f => !seenTitles.has(f.title) && !C.titleConflicts(f.title, slug, n.brandId, identity, own)), PER_NODE, 3, PICK_OPTS)
    for (const f of picked) { seenTitles.add(f.title); images.push(C.toGalleryImage(f, n)) }
    perNode.push({ node: n.id, category: best.title, photos: picked.length, why: picked.length ? '' : 'в категории нет подходящих фото' })
  }
  return { images, perNode }
}

// --refilter: без сети применить фильтр «чужая модель в названии файла» к уже собранным галереям (пустые файлы удаляются)
function refilter(graph, identity) {
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const report = fs.existsSync(REPORT) ? JSON.parse(fs.readFileSync(REPORT, 'utf8')) : {}
  let files = 0, removed = 0, deleted = 0, kept = 0
  for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT).filter(x => x.endsWith('.json')) : []) {
    const file = path.join(OUT, f), d = JSON.parse(fs.readFileSync(file, 'utf8')); files++
    // перепроверка категорий по текущим правилам (отчёт хранит категорию каждого узла): узлы, чья категория теперь не проходит, теряют фото
    const badGens = new Set()
    for (const pn of ((report[d.slug] || {}).nodes || [])) {
      const n = byId.get(pn.node); if (!n || !pn.category) continue
      const bt = [...new Set([...C.tokens(n.brandName), ...C.tokens(String(n.brandId).replace(/-/g, ' '))])]
      if (!C.matchCategory(n, pn.category, bt, C.identityWords(d.slug, bt)).ok) badGens.add(pn.node)
    }
    const left = d.images.filter(im => {
      if (badGens.has(im.gen)) return false
      const n = byId.get(im.gen)
      return !(n && C.titleConflicts(im.title, d.slug, n.brandId, identity, [...C.tokens(n.label), ...C.tokens(n.fullName), ...C.tokens(n.codeName)]))
    })
    removed += d.images.length - left.length
    if (left.length === d.images.length) { kept += left.length; continue }
    if (!left.length) { if (!dry) fs.unlinkSync(file); deleted++; continue }
    kept += left.length
    if (!dry) fs.writeFileSync(file, JSON.stringify({ ...d, images: left }))
  }
  console.log(`Проверено галерей: ${files}; убрано фото с чужой моделью в названии: ${removed}; удалено пустых галерей: ${deleted}; фото осталось: ${kept}${dry ? ' (режим --dry: файлы не менялись)' : ''}`)
}

/**
 * Какие модели обрабатывать. По умолчанию — только без готового файла. --upgrade — ещё и готовые/пустые, обработанные прежней политикой (без CC BY / CC BY-SA)
 * или с ошибкой; уже обработанные новой политикой пропускаются (прогон возобновляем). --force — все. Модели, у которых по отчёту ни у одного узла нет
 * категории, не пересматриваются (результат не зависит от лицензий — зря тратить запросы к Commons не нужно).
 */
function selectModels(order, { force = false, upgrade = false, report = {}, exists = () => false } = {}) {
  if (force) return order
  return order.filter(([k]) => {
    const r = report[k]
    if (r && Array.isArray(r.nodes) && r.nodes.length && r.nodes.every(n => !n.category)) return false
    if (upgrade) return !(r && !r.error && r.policy === 'attribution')
    return !exists(k)
  })
}

async function main() {
  const graph = JSON.parse(fs.readFileSync(GRAPH, 'utf8'))
  const identity = C.buildIdentityIndex(graph.nodes)
  if (flag('refilter')) return refilter(graph, identity)
  const groups = new Map()
  for (const n of graph.nodes) { const k = n.modelSlug || n.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n) }
  let order = [...groups.entries()].filter(([k]) => /^[a-z0-9-]+$/.test(k))
  const one = arg('model', null)
  if (one) order = order.filter(([k]) => k === one)
  else order.sort((a, b) => b[1].length - a[1].length)
  const report = fs.existsSync(REPORT) ? JSON.parse(fs.readFileSync(REPORT, 'utf8')) : {}
  // --model=<slug> — явная просьба: обрабатываем эту модель всегда; в остальных режимах отбираем по отчёту и готовым файлам
  if (!one) order = selectModels(order, { force: flag('force'), upgrade: flag('upgrade'), report, exists: k => fs.existsSync(path.join(OUT, `${k}.json`)) })
  const limit = arg('limit', null) ? Number(arg('limit')) : (flag('all') || one ? Infinity : 0)
  if (!limit) { console.log('Укажите --model=<slug>, --limit=N или --all'); process.exit(2) }
  order = order.slice(0, limit)
  if (!one && !dry) fs.mkdirSync(OUT, { recursive: true })

  const client = new C.Commons({ delayMs: Number(arg('delay', 700)) })
  const catCache = new Map()
  let done = 0, withPhotos = 0, total = 0
  console.log(`Моделей в работе: ${order.length}${dry ? ' · режим --dry' : ''} · пауза ${client.delayMs} мс`)
  for (const [slug, nodes] of order) {
    try {
      const { images, perNode } = await processModel(client, slug, nodes, catCache, identity)
      // в режиме --dry отчёт не пишется: иначе пробный прогон пометил бы модель «обработанной» и --upgrade её пропустил бы (файл остался бы прежним)
      if (!dry) report[slug] = { at: new Date().toISOString(), photos: images.length, policy: POLICY, nodes: perNode }
      if (images.length && !dry) {
        fs.mkdirSync(OUT, { recursive: true })
        fs.writeFileSync(path.join(OUT, `${slug}.json`), JSON.stringify({ v: 1, slug, generatedAt: new Date().toISOString(), images }))
      }
      done++; total += images.length; if (images.length) withPhotos++
      console.log(`${images.length ? '✓' : '·'} ${slug.padEnd(34)} поколений ${String(nodes.length).padStart(2)} · с категорией ${perNode.filter(p => p.category).length} · фото ${images.length}`)
    } catch (e) {
      console.error(`✗ ${slug}: ${e.message}`)
      if (!dry) report[slug] = { at: new Date().toISOString(), error: e.message }
    }
    if (!dry && done % 10 === 0) { fs.mkdirSync(path.dirname(REPORT), { recursive: true }); fs.writeFileSync(REPORT, JSON.stringify(report, null, 1)) }
  }
  if (!dry) { fs.mkdirSync(path.dirname(REPORT), { recursive: true }); fs.writeFileSync(REPORT, JSON.stringify(report, null, 1)) }
  console.log(`\nГотово: моделей ${done}, с фото ${withPhotos}, фото всего ${total}, запросов к Commons ${client.calls}.`)
}

module.exports = { selectModels }
if (require.main === module) main().catch(e => { console.error('❌', e); process.exit(1) })
