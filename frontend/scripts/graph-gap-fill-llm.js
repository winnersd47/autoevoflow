#!/usr/bin/env node
'use strict'
/**
 * graph-gap-fill-llm.js — ЧАСТЬ А регулярной задачи графа («новые модели из скрайпера, которых нет в графе»)
 * на БЕСПЛАТНЫХ ИИ вместо Claude. Только ПРЕДЛОЖЕНИЯ: в graph.json скрипт НИЧЕГО не пишет.
 *
 * Схема (та же, что у публикатора Telegram: код ищет и проверяет, модель только оформляет):
 *   1. код: кандидаты (find-graph-gaps.js) → источники (страница скрайпера, DuckDuckGo, Wikipedia) — lib/web-research.js;
 *   2. модель №1 получает ТОЛЬКО эти тексты + соседние узлы бренда и отвечает JSON-ом (вердикт, узел, связи, цитаты);
 *   3. код проверяет (lib/graph-guards.js): цитаты дословно есть в источниках, год/двигатель/мощность/числа подтверждены,
 *      нет дубля, связи допустимы по правилам графа, validate-graph.js не находит новых ERROR;
 *   4. модель №2 (другой провайдер) — строгий проверяющий; без него предложение получает оценку B, при замечаниях — C;
 *   5. предложения → public/data/graph-llm-proposals.json (+ .md-сводка); человек или Claude раз в неделю подтверждает.
 * Часть Б (поиск родителя для узлов без связей) здесь НЕ делается — остаётся за Claude.
 *
 * Usage: node scripts/graph-gap-fill-llm.js [--limit=6] [--cand=file.json] [--out=path] [--md=path] [--state=path]
 *          [--graph=path] [--latest=path] [--chain=gemini,groq,...] [--no-judge] [--ignore-state]
 *   --cand — явный список кандидатов [{brand, brandSlug, name, year, pageUrl?, description?}] вместо find-graph-gaps (для проверок)
 *
 * Оценки: A — все проверки + проверяющий согласен; B — проверки пройдены, проверяющего не было; C — есть замечания (нужен человек).
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const { loadEnv, Chain } = require('./lib/llm-chain')
const { gatherSources } = require('./lib/web-research')
const G = require('./lib/graph-guards')

const ROOT = path.join(__dirname, '..')
const VERDICTS = ['add', 'duplicate', 'not_a_node', 'rumor', 'insufficient']
const TTL_DAYS = { proposal: 30, duplicate: 30, not_a_node: 30, rumor: 14, insufficient: 3, rejected: 3, error: 1, needs_human: 7 }

// ── подсказки моделям ───────────────────────────────────────────────────────────────────────────────────────
const SYSTEM_PROPOSE = `You are a meticulous automotive data editor for a car-evolution graph. Decide whether a scraped CANDIDATE deserves its own NEW node and, if so, describe it, using ONLY facts stated in the numbered SOURCES. Never use your memory for numbers or dates.

WHAT IS A NODE: one distinct model or generation (a new nameplate, a new generation, or a clearly standalone special car such as a halo/limited model, or a concept presented as a car). NOT a node: a trim, option package, paint/edition, model-year update, regional variant, rebadge of a tracked car, or a mere hybrid/electrified version of an already tracked generation (unless it is a distinct, separately announced model).

VERDICTS:
 "add"          - a real, officially announced car that is not in EXISTING NODES yet.
 "duplicate"    - the same car is already in EXISTING NODES (put its id in duplicate_of).
 "not_a_node"   - a trim/package/edition/update/version of an existing node (put that node id in duplicate_of if known).
 "rumor"        - render, speculation, spy shots, "expected/may/could/reportedly" without an official reveal.
 "insufficient" - SOURCES do not say enough about what it is, its year or its powertrain.

EVIDENCE: every key fact needs a short VERBATIM quote (copy character by character, 12-200 chars) from a source, with its id (S1, S2...). Required quotes: field "year" (the quote must contain the year you chose) and field "engineType" (the quote must show the powertrain). Give "hp" only if a source states power output (hp, PS, kW); otherwise hp = null.

YEAR: the model year if the manufacturer names it; otherwise the year of the world premiere / start of sales stated in SOURCES.

EDGES (optional): only between ids that appear in EXISTING NODES and the new car (write the new car as "NEW"), each with a verbatim quote supporting the relation:
 evolves_into (source = previous generation of the same nameplate, target = NEW), variant_of (source = base generation, target = NEW),
 facelifted_to (source = pre-facelift, target = NEW), derived_from (source = donor, target = NEW), concept_to_production (concept -> NEW),
 shares_platform, inspired_by. Omit any edge you cannot support. A node without edges is fine.

OUTPUT: exactly one JSON object, no prose, no markdown fences:
{"verdict":"add|duplicate|not_a_node|rumor|insufficient","duplicate_of":null,"reason":"<one sentence in Russian>",
 "node":{"label":"...","fullName":"...","year":2027,"codeName":null,"bodyType":"<from BODY>","segment":"<from SEGMENT>","zone":"<from ZONE>","engineType":"<from ENGINE>","hp":null,"note":"<2-4 sentences in Russian>"} or null,
 "edges":[{"source":"<existing id>","target":"NEW","type":"...","quote":"...","source_id":"S1"}],
 "evidence":[{"field":"year","quote":"...","source_id":"S1"},{"field":"engineType","quote":"...","source_id":"S2"}]}
FIELD RULES: label = short model name WITHOUT the brand and without the year in brackets, not repeating codeName (e.g. "Highlander Gen5", "Ignis"). fullName = brand + model. note (Russian): what the car is, when and where it was shown, key specs, why this year; mention the source outlet; every number in the note must appear in SOURCES.`

const SYSTEM_JUDGE = `You are a strict fact-checker for a car-evolution graph. An editor proposes a new graph node for a car using ONLY the numbered SOURCES. Check the proposal against SOURCES and EXISTING NODES.
Reject (approve=false) when: the car is a trim/package/edition/update/hybrid-version of an existing node or already present in EXISTING NODES; any claimed fact (year, powertrain, output, body type) is not supported by SOURCES; SOURCES describe rumors or renders instead of an official reveal; label/fullName do not match the car in SOURCES; an edge links the wrong generations or is not supported.
Be concise and never invent facts. Answer with exactly one JSON object: {"approve": true|false, "issues": ["short problem", ...], "weak_edges": ["<source>><target>", ...]}`

const listNodes = near => near.map(n => `${n.id} | ${n.label} | ${n.year} | ${n.bodyType || '?'} | ${n.engineType || '?'}${n.family ? ' | ' + n.family : ''}`).join('\n')
const listSources = sources => sources.map(s => `[${s.id}] (${s.kind}${s.url ? ', ' + s.url : ''})\n${s.text}`).join('\n\n')

function buildProposeMessages(cand, sources, near, enums) {
  const user = [
    `ALLOWED VALUES\nBODY: ${enums.body.join(', ')}\nSEGMENT: ${enums.segment.join(', ')}\nZONE: ${enums.zone.join(', ')}\nENGINE: ${enums.engine.join(', ')}\n(${G.ENGINE_HELP})`,
    `CANDIDATE\nbrand: ${cand.brand}\nname: ${cand.name}\nyear hint from the scraper (may be wrong): ${cand.year || 'unknown'}`,
    `EXISTING NODES of this brand (id | label | year | body | engine | family)\n${listNodes(near) || '(none)'}`,
    `SOURCES\n${listSources(sources)}`,
  ].join('\n\n')
  return [{ role: 'system', content: SYSTEM_PROPOSE }, { role: 'user', content: user }]
}

function buildJudgeMessages(cand, sources, near, node, edges, evidence) {
  const proposal = {
    node: { id: node.id, label: node.label, fullName: node.fullName, year: node.year, bodyType: node.bodyType, engineType: node.engineType, hp: node.hp ?? null, note: node.note },
    edges: edges.map(e => ({ source: e.source, target: e.target, type: e.type, quote: e._quote })),
    evidence: evidence.map(e => ({ field: e.field, quote: e.quote, source_id: e.sourceId })),
  }
  const user = `CANDIDATE: ${cand.brand} ${cand.name} (year hint ${cand.year || 'unknown'})\n\nPROPOSAL\n${JSON.stringify(proposal)}\n\nEXISTING NODES (id | label | year | body | engine | family)\n${listNodes(near) || '(none)'}\n\nSOURCES\n${listSources(sources)}`
  return [{ role: 'system', content: SYSTEM_JUDGE }, { role: 'user', content: user }]
}

function proposalShapeProblem(d) {
  if (!d || typeof d !== 'object') return 'не объект'
  if (!VERDICTS.includes(d.verdict)) return `verdict «${d.verdict}» вне списка`
  if (d.verdict === 'add') {
    const n = d.node
    if (!n || typeof n !== 'object') return 'verdict=add без node'
    for (const f of ['label', 'year', 'bodyType', 'segment', 'zone', 'engineType', 'note']) if (n[f] == null || n[f] === '') return `в node нет поля ${f}`
    if (!Number.isFinite(Number(n.year))) return 'year не число'
  }
  return null
}

// Цитаты модели → только те, что дословно найдены в источниках; год и двигатель обязаны быть подтверждены
function verifyEvidence(p, node, prepared) {
  const good = [], warnings = [], issues = []
  for (const ev of Array.isArray(p.evidence) ? p.evidence : []) {
    const sid = G.quoteSource(ev.quote, prepared, ev.source_id)
    if (sid) good.push({ field: String(ev.field || '').toLowerCase(), quote: String(ev.quote), sourceId: sid })
    else warnings.push(`цитата «${String(ev.quote || '').slice(0, 70)}» (${ev.field}) не найдена в источниках — отброшена`)
  }
  const yearRe = new RegExp(`(^|\\D)${node.year}(\\D|$)`)
  if (!good.some(e => e.field === 'year' && yearRe.test(e.quote))) issues.push(`год ${node.year} не подтверждён дословной цитатой`)
  const cls = G.engineClass(node.engineType)
  if (!good.some(e => e.field === 'enginetype' && G.ENGINE_EVIDENCE[cls].test(e.quote))) issues.push(`тип двигателя ${node.engineType} не подтверждён дословной цитатой`)
  return { good, warnings, issues }
}

// Числа из note, которых нет ни в источниках, ни в контексте (годы соседей, год кандидата)
function noteUnsupported(node, sources, near, cand) {
  const ok = G.supportedNumbers(sources, [cand.year, node.year, ...near.map(n => n.year)])
  return [...G.numbersInText(node.note)].filter(n => !ok.has(n))
}

/**
 * Один кандидат → результат { status, reason, ...подробности }.
 * status: proposal | duplicate | not_a_node | rumor | insufficient | rejected | needs_human | error
 * ctx: { graph, chain, enums, log?, noJudge?, gather? (подмена сбора источников в тестах), baselineErrors? }
 */
async function processCandidate(cand, ctx) {
  const { graph, chain, enums, log = () => {}, noJudge = false, gather = gatherSources } = ctx
  const brandId = G.toBrandId(cand.brandSlug, cand.brand)
  const base = { candidate: { brand: cand.brand, name: cand.name, year: cand.year, pageUrl: cand.pageUrl || null }, brandId }
  const done = (status, reason, extra = {}) => ({ ...base, status, reason, ...extra })

  if (!graph.nodes.some(n => n.brandId === brandId)) return done('needs_human', 'бренда нет в графе — нужен BRAND_WHITELIST и решение человека')
  log('   🔎 собираю источники…')
  const { sources, notes } = await gather(cand)
  const chars = sources.reduce((a, s) => a + s.text.length, 0)
  const srcInfo = sources.map(s => ({ id: s.id, kind: s.kind, url: s.url, chars: s.text.length }))
  if (chars < 600) return done('insufficient', `мало текста в источниках (${chars} знаков)`, { sources: srcInfo, notes })
  const prepared = G.prepSources(sources)
  const near = G.nearbyNodes(graph, brandId, cand)

  log(`   🤖 предложение: ${chain.available().join(', ') || 'нет ключей'}`)
  let r
  try { r = await chain.ask(buildProposeMessages(cand, sources, near, enums), { json: true, maxTokens: 2500, accept: proposalShapeProblem }) }
  catch (e) { return done('error', e.message.slice(0, 300), { sources: srcInfo, notes }) }
  const p = r.data
  const info = { sources: srcInfo, notes, provider: r.provider, modelReason: p.reason || null }
  if (p.verdict !== 'add') return done(p.verdict, p.reason || '', { ...info, duplicateOf: p.duplicate_of || null })

  const node = G.buildNode(p, cand, graph, brandId)
  const warnings = []
  const issues = G.checkNodeShape(node, graph, enums)
  const dup = G.dupOf(graph, node)
  if (dup) issues.push(`дубль: ${dup.why} [${dup.id}]`)
  const ev = verifyEvidence(p, node, prepared)
  issues.push(...ev.issues); warnings.push(...ev.warnings)

  // мощность без подтверждения источниками не оставляем: пусть будет пусто, чем выдумано
  if (node.hp && !G.hpSupported(node.hp, sources.map(s => s.text))) { warnings.push(`hp ${node.hp} не подтверждён источниками — убран`); delete node.hp }

  // числа в note: одна попытка переписать без неподтверждённых, дальше — оценка C
  let unsupported = noteUnsupported(node, sources, near, cand)
  if (unsupported.length) {
    log(`   ✏️  в note числа вне источников (${unsupported.join(', ')}) — прошу переписать`)
    try {
      const fix = await chain.ask([
        ...buildProposeMessages(cand, sources, near, enums),
        { role: 'assistant', content: JSON.stringify(p) },
        { role: 'user', content: `The note contains numbers that are NOT in SOURCES: ${unsupported.join(', ')}. Rewrite ONLY the note (Russian, 2-4 sentences) without those numbers or any claim you cannot quote. Answer with exactly {"note": "..."}.` },
      ], { json: true, maxTokens: 700, accept: d => (typeof d.note === 'string' && d.note.length > 40) ? null : 'нет note' })
      node.note = String(fix.data.note).trim()
      unsupported = noteUnsupported(node, sources, near, cand)
    } catch (e) { warnings.push(`не удалось переписать note: ${e.message.slice(0, 100)}`) }
  }
  if (unsupported.length) warnings.push(`в note остались числа вне источников: ${unsupported.join(', ')}`)

  const E = G.checkEdges(p.edges, graph, node, prepared)
  if (issues.length) return done('rejected', issues.join('; '), { ...info, nodeDraft: node, evidence: ev.good, warnings, droppedEdges: E.dropped })

  ctx.baselineErrors = ctx.baselineErrors ?? G.runValidator(graph).errors
  const v = G.runValidator(G.withAdditions(graph, node, E.edges))
  if (v.errors > ctx.baselineErrors) return done('rejected', `validate-graph.js: ERROR вырос ${ctx.baselineErrors} → ${v.errors}: ${v.tail.join(' | ').slice(0, 200)}`, { ...info, nodeDraft: node, evidence: ev.good, warnings })

  let judge = { unavailable: true, reason: 'отключён (--no-judge)' }
  if (!noJudge) {
    log('   🧐 проверяющий (другой провайдер)…')
    try {
      const j = await chain.ask(buildJudgeMessages(cand, sources, near, node, E.edges, ev.good), {
        json: true, exclude: [r.provider], maxTokens: 900, accept: d => (typeof d.approve === 'boolean') ? null : 'нет поля approve',
      })
      judge = { provider: j.provider, approve: j.data.approve, issues: Array.isArray(j.data.issues) ? j.data.issues.slice(0, 6) : [], weakEdges: Array.isArray(j.data.weak_edges) ? j.data.weak_edges : [] }
    } catch (e) { judge = { unavailable: true, reason: e.message.slice(0, 160) } }
  }
  // связи, которые проверяющий счёл слабыми, — в «непроверенные»
  const weak = new Set((judge.weakEdges || []).map(String))
  const edges = E.edges.filter(e => !weak.has(`${e.source}>${e.target}`))
  const unverified = [...E.unverified, ...E.edges.filter(e => weak.has(`${e.source}>${e.target}`))]

  let grade = judge.unavailable ? 'B' : (judge.approve ? 'A' : 'C')
  if (unsupported.length) grade = 'C'
  const strip = ({ _quote, _source, ...e }) => ({ ...e, quote: _quote || null, sourceId: _source || null })
  return done('proposal', p.reason || '', { ...info, grade, node, edges: edges.map(strip), edgesUnverified: unverified.map(strip), evidence: ev.good, warnings, judge, droppedEdges: E.dropped, validator: { errors: v.errors, baseline: ctx.baselineErrors } })
}

// ── кандидаты, состояние, вывод ─────────────────────────────────────────────────────────────────────────────
const stateKey = c => `${c.brandSlug || c.brand}|${c.name}|${c.year}`
function skipByState(state, c) {
  const s = state[stateKey(c)]
  if (!s) return false
  return Date.now() - new Date(s.at).getTime() < (TTL_DAYS[s.status] ?? 3) * 864e5
}

function collectCandidates({ latestPath }) {
  const tmp = path.join(os.tmpdir(), `ggf-cands-${process.pid}.json`)
  execFileSync(process.execPath, [path.join(__dirname, 'find-graph-gaps.js'), `--out=${tmp}`], { cwd: ROOT, stdio: 'ignore' })
  const res = JSON.parse(fs.readFileSync(tmp, 'utf8'))
  try { fs.unlinkSync(tmp) } catch { /* временный файл */ }
  const cars = (JSON.parse(fs.readFileSync(latestPath, 'utf8')).cars) || []
  const list = res.missingKnownBrand.map(c => {
    const car = cars.find(x => x.brandSlug === c.brandSlug && x.name === c.name && x.year === c.year) || {}
    return { ...c, pageUrl: car.pageUrl || null, description: car.description || null }
  })
  return { list, newBrands: res.unknownBrand.length }
}

const cell = s => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 140)
function toMarkdown(run) {
  const L = [`### Предложения графа от бесплатных ИИ — ${run.generatedAt.slice(0, 10)}`, '',
    `Проверено кандидатов: **${run.stats.processed}** · предложений: **${run.stats.proposals}** · отброшено: ${run.stats.processed - run.stats.proposals}` +
    (run.stats.newBrands ? ` · новых брендов (решает человек): ${run.stats.newBrands}` : ''), '',
    '| Кандидат | Итог | Оценка | ИИ | Комментарий |', '|---|---|---|---|---|']
  for (const r of run.results) {
    const note = r.status === 'proposal' ? [...(r.warnings || []), ...((r.judge && r.judge.issues) || [])].join('; ') : r.reason
    L.push(`| ${cell(`${r.candidate.brand} ${r.candidate.name} (${r.candidate.year || '?'})`)} | ${r.status} | ${r.grade || '—'} | ${r.provider || '—'}${r.judge?.provider ? ' + ' + r.judge.provider : ''} | ${cell(note)} |`)
  }
  for (const r of run.results.filter(x => x.status === 'proposal')) {
    L.push('', `#### ${r.node.fullName} — оценка ${r.grade}`, '',
      `\`${r.node.id}\` · ${r.node.year} · ${r.node.bodyType}/${r.node.segment}/${r.node.zone} · ${r.node.engineType}${r.node.hp ? ' · ' + r.node.hp + ' л.с.' : ''}`, '', r.node.note, '',
      ...(r.edges.length ? ['Связи: ' + r.edges.map(e => `\`${e.source}\` —${e.type}→ \`${e.target}\``).join(', ')] : ['Связей нет.']),
      ...(r.edgesUnverified.length ? ['', 'Без подтверждения (на ревью): ' + r.edgesUnverified.map(e => `\`${e.source}\` —${e.type}→ \`${e.target}\``).join(', ')] : []),
      '', '<details><summary>JSON</summary>', '', '```json', JSON.stringify({ node: r.node, edges: r.edges, evidence: r.evidence }, null, 2), '```', '</details>')
  }
  return L.join('\n')
}

async function main() {
  loadEnv()
  const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d }
  const flag = n => process.argv.includes(`--${n}`)
  const limit = Number(arg('limit', 6))
  const graphPath = arg('graph', path.join(ROOT, 'public/data/evolution/graph.json'))
  const latestPath = arg('latest', path.join(ROOT, 'public/data/latest-cars.json'))
  const outPath = arg('out', path.join(ROOT, 'public/data/graph-llm-proposals.json'))
  const mdPath = arg('md', null)
  const statePath = arg('state', path.join(ROOT, 'public/data/graph-llm-state.json'))
  const log = s => console.log(s)

  const graph = JSON.parse(fs.readFileSync(graphPath, 'utf8'))
  const chain = new Chain({ names: arg('chain', null) ? arg('chain').split(',') : undefined, log })
  if (!chain.available().length) { console.log('❌ нет ни одного доступного ключа ИИ (GEMINI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY …)'); process.exit(2) }
  const enums = G.graphEnums(graph)
  const state = (() => { try { return JSON.parse(fs.readFileSync(statePath, 'utf8')) } catch { return {} } })()

  let candidates, newBrands = 0, total
  if (arg('cand', null)) { candidates = JSON.parse(fs.readFileSync(arg('cand'), 'utf8')); total = candidates.length }
  else { const c = collectCandidates({ latestPath }); candidates = c.list; total = c.list.length; newBrands = c.newBrands }
  const fresh = flag('ignore-state') ? candidates : candidates.filter(c => !skipByState(state, c))
  const batch = fresh.slice(0, limit)
  console.log(`Кандидатов: ${total} · уже смотрели недавно: ${candidates.length - fresh.length} · берём: ${batch.length} (лимит ${limit}) · ИИ: ${chain.available().join(' → ')}`)

  const ctx = { graph, chain, enums, log, noJudge: flag('no-judge') }
  const results = []
  for (const cand of batch) {
    console.log(`\n▶ ${cand.brand} ${cand.name} (${cand.year || '?'})`)
    let r
    try { r = await processCandidate(cand, ctx) } catch (e) { r = { candidate: { brand: cand.brand, name: cand.name, year: cand.year }, status: 'error', reason: `сбой скрипта: ${e.message.slice(0, 200)}` } }
    results.push(r)
    state[stateKey(cand)] = { status: r.status, at: new Date().toISOString() }
    console.log(`   → ${r.status}${r.grade ? ' · оценка ' + r.grade : ''} — ${String(r.reason || '').slice(0, 160)}`)
  }

  const stats = { processed: results.length, proposals: results.filter(r => r.status === 'proposal').length, newBrands }
  const run = { generatedAt: new Date().toISOString(), chain: chain.names, usage: chain.usage, stats, results }
  fs.writeFileSync(outPath, JSON.stringify(run, null, 2), 'utf8')
  try { fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8') } catch { /* состояние — необязательно */ }
  if (mdPath) fs.writeFileSync(mdPath, toMarkdown(run), 'utf8')
  console.log(`\nГотово: предложений ${stats.proposals} из ${stats.processed}. Файл: ${outPath}`)
  console.log('Граф НЕ менялся: предложения ждут подтверждения человеком или Claude.')
}

if (require.main === module) main().catch(e => { console.error('❌', e); process.exit(1) })
module.exports = { processCandidate, collectCandidates, buildProposeMessages, buildJudgeMessages, verifyEvidence, noteUnsupported, proposalShapeProblem, toMarkdown, skipByState, stateKey }
