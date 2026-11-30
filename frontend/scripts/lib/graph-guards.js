'use strict'
/**
 * graph-guards.js — проверки КОДОМ над предложением бесплатной модели (узел + связи). Модель только предлагает,
 * эти проверки решают, что из предложения вообще можно показывать человеку. Правила — те же, что в
 * add-premieres-nov2026.js и validate-graph.js, плюс главный барьер против выдумок: каждый факт обязан
 * иметь ДОСЛОВНУЮ цитату из источников, а числа в тексте узла — находиться в источниках.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const { tokenize, distinctiveTokens } = require('./web-research')

const FE = path.join(__dirname, '..', '..')
const SAME_BRAND = new Set(['evolves_into', 'variant_of', 'facelifted_to'])
const AUTO_EDGE_TYPES = new Set(['evolves_into', 'variant_of', 'facelifted_to', 'derived_from', 'concept_to_production', 'shares_platform', 'inspired_by'])
const STRENGTH_BY_TYPE = { evolves_into: 0.9, facelifted_to: 0.9, variant_of: 0.9, concept_to_production: 0.9, derived_from: 0.85, shares_platform: 0.85, inspired_by: 0.6 }

// Соответствие бренда из скрайпера и brandId графа (как в find-graph-gaps.js)
const BRAND_SLUG_MAP = {
  'mercedes-benz': 'mercedes', merc: 'mercedes', vw: 'volkswagen', 'aston-martin': 'astonmartin', 'aston martin': 'astonmartin', aston: 'astonmartin',
  'rolls-royce': 'rolls-royce', 'rolls royce': 'rolls-royce', 'land rover': 'land-rover', 'range rover': 'land-rover',
  gordon: 'gordon-murray', 'gordon murray': 'gordon-murray',
}
function toBrandId(brandSlug, brand) {
  const b = String(brand || '').toLowerCase()
  if (BRAND_SLUG_MAP[b]) return BRAND_SLUG_MAP[b]
  const s = String(brandSlug || brand || '').toLowerCase().replace(/\s+/g, '-')
  return BRAND_SLUG_MAP[s] || s
}

const slug = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const normLabel = s => String(s || '').toLowerCase().replace(/^\d{4}\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim()
// «склеенное» сравнение без пробелов/знаков: переживает разное форматирование («Z9GT» и «Z9 GT», кавычки, тире)
const squash = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

// ── допустимые значения полей ───────────────────────────────────────────────────────────────────────────────
const ENGINE_CANON = ['ev', 'phev', 'hybrid', 'erev', 'i3', 'i3t', 'i4', 'i4t', 'i4h', 'i4d', 'i5t', 'i6', 'i6t', 'i6h', 'v6', 'v6t', 'v6h', 'v8', 'v8t', 'v8h', 'v10', 'v12', 'v12t', 'v12h', 'flat4', 'flat4t', 'flat6', 'flat6t', 'flat6h', 'w16', 'rotary']
function graphEnums(graph) {
  const count = k => { const m = new Map(); for (const n of graph.nodes) if (n[k] != null && n[k] !== '') m.set(n[k], (m.get(n[k]) || 0) + 1); return m }
  const pick = (k, min, re) => [...count(k)].filter(([v, c]) => c >= min && re.test(v)).sort((a, b) => b[1] - a[1]).map(([v]) => v)
  const engines = count('engineType')
  return {
    engine: ENGINE_CANON.filter(e => engines.has(e)),
    body: pick('bodyType', 6, /^[a-z_]+$/),
    zone: pick('zone', 5, /^[a-z_]{3,}$/),
    segment: pick('segment', 10, /^[a-z_]+$/),
  }
}
const ENGINE_HELP = 'ev = battery-electric; phev = plug-in hybrid; hybrid = hybrid with unspecified engine; erev = range-extender EV; i4/v6/v8… = pure combustion (i = inline, v = V, flat = boxer, number = cylinders, t = turbo/supercharged, d = diesel); i4h/v6h/v8h… = hybrid built on that engine'

function engineClass(code) {
  if (code === 'ev') return 'ev'
  if (code === 'phev' || code === 'erev' || code === 'hybrid' || /h$/.test(code)) return 'hybrid'
  return 'ice'
}
const ENGINE_EVIDENCE = {
  ev: /\b(electric|ev|bev|battery|kwh|electr\w+|zero[- ]emission)\b|электр/i,
  hybrid: /hybrid|plug-?in|phev|erev|range[- ]?extend|гибрид/i,
  ice: /\b(v\s?\d{1,2}|inline[- ]?\w*|i[2-8]|flat[- ]?\w*|boxer|turbo\w*|supercharg\w*|twin[- ]?turbo|\d(\.\d)?\s?-?\s?(l|liter|litre)|cylinders?|engine|rotary|diesel|petrol|gasoline)\b|двигател/i,
}

// ── цитаты и числа ──────────────────────────────────────────────────────────────────────────────────────────
function prepSources(sources) { return sources.map(s => ({ ...s, sq: squash(s.text) })) }
// Дословна цитата есть в источниках? → id источника или null. Сравнение «склеенное» — слова менять нельзя, знаки препинания можно
function quoteSource(quote, prepared, hintId) {
  const q = squash(quote)
  if (q.length < 12) return null
  const order = hintId ? [...prepared].sort((a, b) => (b.id === hintId) - (a.id === hintId)) : prepared
  for (const s of order) if (s.sq.includes(q)) return s.id
  return null
}

function digitsOf(s) { return String(s).replace(/\D/g, '') }
function numbersInText(t) {
  const out = new Set()
  for (const m of String(t || '').matchAll(/\d[\d\s.,]*\d|\d/g)) {
    const d = digitsOf(m[0])
    if (d.length >= 2) out.add(d)
  }
  return out
}
const HP_RE = /(\d{2,4}(?:[.,]\d)?)\s*[-–]?\s*(hp|bhp|ps|hk|cv|kw|кВт|л\.?\s?с\.?)(?![a-zA-Zа-яА-Я])/gi
// Мощность из текстов в л.с. (кВт ×1.341, PS ×0.986)
function hpValues(texts) {
  const out = []
  for (const t of texts) for (const m of String(t).matchAll(HP_RE)) {
    const v = Number(m[1].replace(',', '.')), u = m[2].toLowerCase()
    out.push(u === 'kw' || u === 'квт' ? v * 1.341 : (u === 'ps' || u === 'hk' || u === 'cv') ? v * 0.986 : v)
  }
  return out
}
const hpSupported = (hp, texts) => hpValues(texts).some(v => Math.abs(v - hp) / hp <= 0.03)

// Числа, которые вправе встретиться в тексте узла: из источников + пересчёт кВт↔л.с. + годы из контекста
function supportedNumbers(sources, extra = []) {
  const set = new Set()
  for (const s of sources) for (const n of numbersInText(s.text)) set.add(n)
  for (const v of hpValues(sources.map(s => s.text))) {
    for (const x of [v, v * 0.7457, v / 1.341]) for (const d of [-1, 0, 1]) set.add(String(Math.round(x) + d))
  }
  for (const x of extra) if (x != null) set.add(digitsOf(x))
  return set
}

// ── форма узла ──────────────────────────────────────────────────────────────────────────────────────────────
function cleanLabel(label, brandName) {
  let l = String(label || '').trim()
  const b = String(brandName || '').trim()
  if (b && l.toLowerCase().startsWith(b.toLowerCase() + ' ')) l = l.slice(b.length + 1).trim()
  return l.replace(/\s*\(\s*(19|20)\d\d\s*\)\s*/g, ' ').replace(/\s{2,}/g, ' ').trim()
}

function buildNode(p, cand, graph, brandId) {
  const n = p.node
  const brandName = graph.nodes.find(x => x.brandId === brandId)?.brandName || cand.brand
  const label = cleanLabel(n.label, brandName)
  const taken = new Set(graph.nodes.map(x => x.id))
  let id = `${brandId}-${slug(label)}`
  if (taken.has(id)) id = `${id}-${n.year}`
  const node = {
    id, label, fullName: String(n.fullName || `${brandName} ${label}`).trim(), type: 'generation', year: Number(n.year),
    brandId, brandName,
    ...(n.codeName ? { codeName: String(n.codeName).trim() } : {}),
    modelSlug: id, bodyType: n.bodyType, segment: n.segment, zone: n.zone,
    ...(n.hp ? { hp: Number(n.hp) } : {}),
    engineType: n.engineType, note: String(n.note || '').trim(),
  }
  return node
}

function checkNodeShape(node, graph, enums) {
  const issues = []
  for (const f of ['id', 'label', 'fullName', 'brandId', 'brandName', 'zone', 'year', 'note', 'modelSlug', 'bodyType', 'segment', 'engineType']) {
    if (node[f] === undefined || node[f] === null || node[f] === '') issues.push(`не хватает поля ${f}`)
  }
  const yNow = new Date().getFullYear()
  if (!(node.year >= 1990 && node.year <= yNow + 8)) issues.push(`год ${node.year} вне разумных пределов`)
  if (node.engineType && !enums.engine.includes(node.engineType)) issues.push(`engineType «${node.engineType}» не из допустимых`)
  if (node.bodyType && !enums.body.includes(node.bodyType)) issues.push(`bodyType «${node.bodyType}» не из допустимых`)
  if (node.zone && !enums.zone.includes(node.zone)) issues.push(`zone «${node.zone}» не из допустимых`)
  if (node.segment && !enums.segment.includes(node.segment)) issues.push(`segment «${node.segment}» не из допустимых`)
  if (/\(\s*(19|20)\d\d\s*\)/.test(node.label || '')) issues.push('в label год в скобках — он уже показан в подзаголовке карточки')
  if (node.codeName && normLabel(node.label).includes(normLabel(node.codeName)) && normLabel(node.codeName).length > 2) issues.push('label повторяет codeName')
  if (node.hp !== undefined && !(node.hp > 0 && node.hp < 3000)) issues.push('некорректный hp')
  if (node.note && !/[а-яё]/i.test(node.note)) issues.push('note должен быть по-русски')
  if (!graph.nodes.some(x => x.brandId === node.brandId)) issues.push(`бренда ${node.brandId} нет в графе`)
  return issues
}

// Нечёткий дубль: тот же бренд, год в пределах ±3, имя включает друг друга или совпадает без пробелов
function dupOf(graph, node) {
  const nl = normLabel(node.label)
  for (const x of graph.nodes) {
    if (x.id === node.id) return { id: x.id, why: 'такой id уже есть' }
    if (x.brandId !== node.brandId || Math.abs((x.year || 0) - node.year) > 3) continue
    const xl = normLabel(x.label)
    if (!xl || !nl) continue
    if (xl.replace(/ /g, '') === nl.replace(/ /g, '') || xl.includes(nl) || nl.includes(xl)) return { id: x.id, why: `похоже на «${x.label}» (${x.year})` }
  }
  return null
}

// Соседи по бренду для подсказки модели: совпавшие по названию + самые новые
function nearbyNodes(graph, brandId, cand, k = 40) {
  const bucket = graph.nodes.filter(n => n.brandId === brandId)
  const toks = distinctiveTokens(cand)
  const score = n => { const nt = tokenize(`${n.label} ${n.codeName || ''} ${n.familyKey || ''} ${n.id}`); return toks.filter(t => nt.includes(t)).length }
  const byOverlap = bucket.filter(n => score(n) > 0).sort((a, b) => score(b) - score(a) || b.year - a.year).slice(0, 18)
  const newest = bucket.slice().sort((a, b) => b.year - a.year)
  const seen = new Set(), out = []
  for (const n of [...byOverlap, ...newest]) {
    if (seen.has(n.id) || out.length >= k) continue
    seen.add(n.id)
    out.push({ id: n.id, label: n.label, year: n.year, bodyType: n.bodyType, engineType: n.engineType, family: n.familyKey || null })
  }
  return out
}

// ── связи ───────────────────────────────────────────────────────────────────────────────────────────────────
// → { edges: принятые (с id и strength), unverified: структурно верные, но без цитаты, dropped: [{edge, why}] }
function checkEdges(rawEdges, graph, node, prepared) {
  const byId = new Map(graph.nodes.map(n => [n.id, n]))
  const have = new Set(graph.edges.map(e => `${e.source}>${e.target}:${e.type}`))
  const haveIds = new Set(graph.edges.map(e => e.id).filter(Boolean))
  const out = { edges: [], unverified: [], dropped: [] }
  for (const e of Array.isArray(rawEdges) ? rawEdges : []) {
    const src = e.source === 'NEW' ? node.id : e.source, tgt = e.target === 'NEW' ? node.id : e.target
    const sN = src === node.id ? node : byId.get(src), tN = tgt === node.id ? node : byId.get(tgt)
    const why = []
    if (!AUTO_EDGE_TYPES.has(e.type)) why.push(`тип «${e.type}» не разрешён`)
    if (!sN || !tN) why.push('узла нет в графе')
    else {
      if (src !== node.id && tgt !== node.id) why.push('ребро не касается нового узла')
      if (SAME_BRAND.has(e.type) && sN.brandId !== tN.brandId) why.push('кросс-брендовое ребро этого типа запрещено')
      if (sN.year > tN.year) why.push(`хронология (${sN.year} → ${tN.year})`)
    }
    if (src === tgt) why.push('петля')
    const edge = { id: `e-${src}-${tgt}`, source: src, target: tgt, type: e.type, strength: STRENGTH_BY_TYPE[e.type] ?? 0.6 }
    if (have.has(`${src}>${tgt}:${e.type}`) || haveIds.has(edge.id)) why.push('такое ребро уже есть')
    if (why.length) { out.dropped.push({ edge: { source: src, target: tgt, type: e.type }, why: why.join('; ') }); continue }
    const qs = quoteSource(e.quote, prepared, e.source_id)
    if (qs) out.edges.push({ ...edge, _quote: e.quote, _source: qs })
    else out.unverified.push({ ...edge, _quote: e.quote || null })
  }
  return out
}

// ── валидатор графа на копии ────────────────────────────────────────────────────────────────────────────────
function runValidator(graph) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggf-'))
  try {
    fs.mkdirSync(path.join(dir, 'scripts'))
    fs.mkdirSync(path.join(dir, 'public', 'data', 'evolution'), { recursive: true })
    fs.copyFileSync(path.join(FE, 'scripts', 'validate-graph.js'), path.join(dir, 'scripts', 'validate-graph.js'))
    fs.writeFileSync(path.join(dir, 'public', 'data', 'evolution', 'graph.json'), JSON.stringify(graph))
    let out
    try { out = execFileSync(process.execPath, [path.join(dir, 'scripts', 'validate-graph.js')], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }) }
    catch (e) { out = `${e.stdout || ''}${e.stderr || ''}` }
    const m = /ERROR \((\d+)\)/.exec(out)
    return { errors: m ? Number(m[1]) : (/Валидация пройдена/.test(out) ? 0 : -1), tail: out.split('\n').filter(l => /ERROR|✖|❌/.test(l)).slice(0, 6) }
  } finally { try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* временная папка */ } }
}
const withAdditions = (graph, node, edges) => ({ ...graph, nodes: [...graph.nodes, node], edges: [...graph.edges, ...edges.map(({ _quote, _source, ...e }) => e)] })

module.exports = {
  toBrandId, slug, normLabel, squash, graphEnums, ENGINE_HELP, engineClass, ENGINE_EVIDENCE,
  prepSources, quoteSource, numbersInText, hpValues, hpSupported, supportedNumbers,
  cleanLabel, buildNode, checkNodeShape, dupOf, nearbyNodes, checkEdges, runValidator, withAdditions,
  AUTO_EDGE_TYPES, STRENGTH_BY_TYPE,
}
