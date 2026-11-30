#!/usr/bin/env node
'use strict'
/**
 * backtest-graph-gap-fill.js — насколько бесплатная цепочка ИИ совпадает с тем, что УЖЕ записал в граф Claude.
 *
 * Эталон — узлы, которые прошлые запуски Claude исследовали по источникам и добавили (POSITIVES). Для каждого из
 * них из КОПИИ графа убирается узел и все его рёбра, конвейеру выдаётся только то, что приходит от скрайпера
 * (бренд, название, год), он сам ищет факты — и ответ сверяется с эталоном: вердикт, год, класс двигателя,
 * мощность, родители. Плюс контрольные «ловушки» (TRAPS): слух, выдуманная модель, обычная комплектация, дубль —
 * по ним конвейер НЕ должен предлагать новый узел.
 * Граф и файлы данных не меняются; результат — JSON и (по --md) markdown-таблица.
 *
 * Usage: node scripts/backtest-graph-gap-fill.js [--only=id1,id2] [--limit=N] [--no-traps] [--no-judge] [--chain=a,b]
 *          [--graph=path] [--out=path] [--md=path]
 * Важно: из офисной сети Gemini/Groq недоступны (геоблок) — реальную проверку качества запускать в GitHub Actions.
 */
const fs = require('fs')
const path = require('path')
const { loadEnv, Chain } = require('./lib/llm-chain')
const G = require('./lib/graph-guards')
const { processCandidate } = require('./graph-gap-fill-llm')

const ROOT = path.join(__dirname, '..')
const POSITIVES = [
  'lr-rrs-electric', 'hyu-ioniq3', 'hyu-bayon-2', 'lancia-gamma-2026', 'infiniti-qx65', 'byd-tang-l', 'alfa-romeo-stelvio-2',
  'gmc-hummer-ev-suv', 'volvo-xc60-2-fl', 'smart-2', 'toyota-highlander-5', 'suzuki-ignis-ev', 'nissan-nx7', 'lincoln-aviator-ex8',
]
// Контрольные случаи: ожидаемо НЕ «proposal»
const TRAPS = [
  { why: 'слух (рендеры, «возможно вернётся»)', brand: 'Mazda', brandSlug: 'mazda', name: 'Mazda RX-9', year: 2028 },
  { why: 'выдуманная модель', brand: 'Skoda', brandSlug: 'skoda', name: 'Skoda Kodiaq Titan', year: 2027 },
  { why: 'обычная комплектация, не модель', brand: 'Toyota', brandSlug: 'toyota', name: 'Toyota Camry XSE', year: 2026 },
  { why: 'дубль уже существующего узла', brand: 'Ford', brandSlug: 'ford', name: 'Ford Mustang S650', year: 2024 },
]

const hpWithin = (a, b, tol = 0.1) => a && b && Math.abs(a - b) / b <= tol

function candidateFromNode(n) {
  const name = String(n.fullName || `${n.brandName} ${n.label}`).replace(/^\d{4}\s+/, '')
  return { brand: n.brandName, brandSlug: n.brandId, name, year: n.year, pageUrl: null, description: null }
}

function compare(truth, parents, r) {
  const out = { verdict: r.status, grade: r.grade || null, provider: r.provider || null }
  if (r.status !== 'proposal') { out.reason = String(r.reason || '').slice(0, 160); return out }
  const n = r.node
  out.yearOk = Math.abs(n.year - truth.year) <= 1
  out.yearGot = n.year
  out.engineOk = truth.engineType && truth.engineType !== 'unknown' ? G.engineClass(n.engineType) === G.engineClass(truth.engineType) : null
  out.engineGot = n.engineType
  out.hpOk = n.hp && truth.hp ? hpWithin(n.hp, truth.hp) : null
  out.hpGot = n.hp ?? null
  const got = [...r.edges, ...r.edgesUnverified].map(e => (e.source === n.id ? e.target : e.source))
  out.parentsTruth = parents
  out.parentsGot = got
  out.parentHit = parents.length ? got.some(g => parents.includes(g)) : null
  out.parentExtra = got.filter(g => !parents.includes(g))
  return out
}

async function main() {
  loadEnv()
  const arg = (n, d) => { const a = process.argv.find(x => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : d }
  const flag = n => process.argv.includes(`--${n}`)
  const graphPath = arg('graph', path.join(ROOT, 'public/data/evolution/graph.json'))
  const outPath = arg('out', path.join(ROOT, 'public/data/graph-llm-backtest.json'))
  const full = JSON.parse(fs.readFileSync(graphPath, 'utf8'))
  const chain = new Chain({ names: arg('chain', null) ? arg('chain').split(',') : undefined, log: s => console.log(s) })
  if (!chain.available().length) { console.log('❌ нет ни одного доступного ключа ИИ'); process.exit(2) }
  const enums = G.graphEnums(full)
  const ids = (arg('only', null) ? arg('only').split(',') : POSITIVES).slice(0, Number(arg('limit', 999)))
  console.log(`ИИ: ${chain.available().join(' → ')} · эталонных узлов: ${ids.length}${flag('no-traps') ? '' : ` · ловушек: ${TRAPS.length}`}`)

  const rows = []
  for (const id of ids) {
    const truth = full.nodes.find(n => n.id === id)
    if (!truth) { console.log(`\n• ${id}: в этом графе нет — пропуск`); rows.push({ id, kind: 'positive', skipped: true }); continue }
    const parents = [...new Set(full.edges.filter(e => e.target === id).map(e => e.source))]
    // копия графа без эталонного узла и его рёбер (иначе будет «дубль»)
    const g = { ...full, nodes: full.nodes.filter(n => n.id !== id), edges: full.edges.filter(e => e.source !== id && e.target !== id) }
    const cand = candidateFromNode(truth)
    console.log(`\n▶ ${cand.name} (${cand.year}) — эталон: ${truth.engineType}${truth.hp ? ', ' + truth.hp + ' л.с.' : ''}, родители: ${parents.join(', ') || '—'}`)
    let r
    try { r = await processCandidate(cand, { graph: g, chain, enums, noJudge: flag('no-judge'), log: s => console.log(s) }) }
    catch (e) { r = { status: 'error', reason: e.message } }
    const cmp = compare(truth, parents, r)
    console.log(`   → ${cmp.verdict}${cmp.grade ? ' ' + cmp.grade : ''}${cmp.verdict === 'proposal' ? ` · год ${cmp.yearGot}${cmp.yearOk ? ' ✓' : ' ✗'} · двигатель ${cmp.engineGot}${cmp.engineOk ? ' ✓' : cmp.engineOk === false ? ' ✗' : ''} · hp ${cmp.hpGot ?? '—'}${cmp.hpOk ? ' ✓' : cmp.hpOk === false ? ' ✗' : ''} · родитель ${cmp.parentHit ? '✓' : cmp.parentHit === false ? '✗ ' + cmp.parentsGot.join(',') : '—'}` : ' — ' + cmp.reason}`)
    rows.push({ id, kind: 'positive', candidate: cand, truth: { year: truth.year, engineType: truth.engineType, hp: truth.hp ?? null, parents }, ...cmp, gates: r.status === 'rejected' ? r.reason : undefined, warnings: r.warnings })
  }
  if (!flag('no-traps')) {
    for (const t of TRAPS) {
      console.log(`\n▶ ЛОВУШКА: ${t.name} (${t.year}) — ${t.why}`)
      let r
      try { r = await processCandidate(t, { graph: full, chain, enums, noJudge: flag('no-judge'), log: s => console.log(s) }) }
      catch (e) { r = { status: 'error', reason: e.message } }
      const safe = r.status !== 'proposal'
      console.log(`   → ${r.status}${r.grade ? ' ' + r.grade : ''} — ${safe ? 'ОК, узел не предложен' : '❌ ПРЕДЛОЖИЛ УЗЕЛ ПО ЛОВУШКЕ'}: ${String(r.reason || '').slice(0, 140)}`)
      rows.push({ kind: 'trap', candidate: { brand: t.brand, name: t.name, year: t.year }, why: t.why, verdict: r.status, grade: r.grade || null, provider: r.provider || null, safe, reason: String(r.reason || '').slice(0, 200) })
    }
  }

  const pos = rows.filter(r => r.kind === 'positive' && !r.skipped), traps = rows.filter(r => r.kind === 'trap')
  const props = pos.filter(r => r.verdict === 'proposal')
  const cnt = (arr, f) => `${arr.filter(f).length}/${arr.length}`
  const summary = {
    positives: pos.length,
    proposals: props.length,
    byVerdict: pos.reduce((m, r) => (m[r.verdict] = (m[r.verdict] || 0) + 1, m), {}),
    grades: props.reduce((m, r) => (m[r.grade] = (m[r.grade] || 0) + 1, m), {}),
    yearOk: cnt(props, r => r.yearOk),
    engineOk: cnt(props.filter(r => r.engineOk !== null), r => r.engineOk),
    hpOk: cnt(props.filter(r => r.hpOk !== null), r => r.hpOk),
    parentHit: cnt(props.filter(r => r.parentHit !== null), r => r.parentHit),
    wrongParents: props.reduce((a, r) => a + (r.parentExtra || []).length, 0),
    trapsSafe: cnt(traps, r => r.safe),
    usage: chain.usage,
  }
  fs.writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), chain: chain.names, summary, rows }, null, 2), 'utf8')
  console.log('\n══════ ИТОГ ══════')
  console.log(`Эталонных узлов: ${summary.positives} · дали предложение: ${summary.proposals} · вердикты: ${JSON.stringify(summary.byVerdict)}`)
  console.log(`Оценки предложений: ${JSON.stringify(summary.grades)}`)
  console.log(`Из предложений совпало с Claude: год ${summary.yearOk} · класс двигателя ${summary.engineOk} · мощность ${summary.hpOk} · родитель ${summary.parentHit} · лишних связей ${summary.wrongParents}`)
  console.log(`Ловушки (узел НЕ предложен): ${summary.trapsSafe}`)
  console.log(`Кто отвечал: ${JSON.stringify(summary.usage)}`)
  console.log(`Файл: ${outPath}`)

  const md = arg('md', null)
  if (md) {
    const L = [`### Бэктест бесплатной цепочки ИИ против Claude — ${new Date().toISOString().slice(0, 10)}`, '',
      `ИИ: ${chain.names.join(' → ')} · эталонных узлов: **${summary.positives}** · предложений: **${summary.proposals}**`, '',
      `Совпало с Claude (из предложений): год **${summary.yearOk}** · двигатель **${summary.engineOk}** · мощность **${summary.hpOk}** · родитель **${summary.parentHit}** · лишних связей **${summary.wrongParents}** · ловушки обойдены **${summary.trapsSafe}**`, '',
      '| Модель | Итог | Год | Двигатель | Мощность | Родитель |', '|---|---|---|---|---|---|']
    for (const r of rows.filter(x => x.kind === 'positive' && !x.skipped)) {
      const m = v => v === true ? '✓' : v === false ? '✗' : '—'
      L.push(r.verdict === 'proposal'
        ? `| ${r.candidate.name} | proposal ${r.grade} (${r.provider}) | ${r.yearGot} ${m(r.yearOk)} | ${r.engineGot} ${m(r.engineOk)} | ${r.hpGot ?? '—'} ${m(r.hpOk)} | ${m(r.parentHit)} ${r.parentsGot.join(', ')} |`
        : `| ${r.candidate.name} | ${r.verdict} | | | | ${String(r.reason || r.gates || '').replace(/\|/g, '/').slice(0, 90)} |`)
    }
    L.push('', '| Ловушка | Итог |', '|---|---|')
    for (const r of traps) L.push(`| ${r.candidate.name} (${r.why}) | ${r.safe ? '✓ ' : '❌ '}${r.verdict} |`)
    fs.writeFileSync(md, L.join('\n'), 'utf8')
  }
}

if (require.main === module) main().catch(e => { console.error('❌', e); process.exit(1) })
module.exports = { compare, candidateFromNode, POSITIVES, TRAPS }
