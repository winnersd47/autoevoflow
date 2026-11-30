'use strict'
/**
 * Проверка барьеров graph-gap-fill-llm.js БЕЗ сети и без настоящих моделей: ответы «моделей» и источники подставлены.
 * Запуск: node scripts/test-graph-gap-fill-llm.js   (код выхода ≠ 0, если хоть одна проверка не прошла)
 * Граф читается только на чтение (реальный, нужен для проверок дублей, связей и validate-graph.js).
 */
const fs = require('fs')
const path = require('path')
const assert = require('assert/strict')
const { processCandidate } = require('./graph-gap-fill-llm')
const G = require('./lib/graph-guards')
const { extractJson } = require('./lib/llm-chain')

const graph = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public/data/evolution/graph.json'), 'utf8'))
const enums = G.graphEnums(graph)
for (const id of ['toyota-highlander-4', 'toyota-highlander-5', 'ford-mustang-s650']) assert.ok(graph.nodes.some(n => n.id === id), `в графе нет опорного узла ${id}`)

const ARTICLE = 'The 2027 Foobar Aurora is a new battery-electric crossover from Toyota, revealed on 12 November 2026 at the Los Angeles show. ' +
  'It produces 338 hp from two electric motors and carries a 95 kWh battery pack. The Aurora replaces the Highlander in North America and goes on sale in 2027. ' +
  'Toyota says a three-row interior and a range of about 300 miles are planned for the Foobar Aurora electric crossover lineup.'
const SNIPPET = 'Toyota Foobar Aurora electric SUV: dual-motor output is quoted at 250 kW by some outlets. Toyota calls the Aurora a new nameplate for the North American market. More details will follow closer to launch.'
const gather = async () => ({
  sources: [{ id: 'S1', kind: 'article', url: 'https://example.test/aurora', text: ARTICLE }, { id: 'S2', kind: 'snippets', url: null, text: SNIPPET }], notes: [],
})
const CAND = { brand: 'Toyota', brandSlug: 'toyota', name: 'Foobar Aurora', year: 2027, pageUrl: 'https://example.test/aurora' }

const goodProposal = () => ({
  verdict: 'add', duplicate_of: null, reason: 'Новая электрическая модель.',
  node: {
    label: 'Aurora', fullName: 'Toyota Aurora', year: 2027, codeName: null, bodyType: 'suv', segment: 'midsize_suv', zone: 'suv_mid', engineType: 'ev', hp: 338,
    note: 'Aurora — новый электрический кроссовер Toyota для Северной Америки: показан 12 ноября 2026 г. в Лос-Анджелесе, продажи в 2027 г. Две электромотора дают 338 л.с., батарея 95 кВт·ч.',
  },
  edges: [{ source: 'toyota-highlander-4', target: 'NEW', type: 'evolves_into', quote: 'The Aurora replaces the Highlander in North America', source_id: 'S1' }],
  evidence: [
    { field: 'year', quote: 'The 2027 Foobar Aurora is a new battery-electric crossover from Toyota', source_id: 'S1' },
    { field: 'engineType', quote: 'a new battery-electric crossover from Toyota', source_id: 'S1' },
    { field: 'hp', quote: 'It produces 338 hp from two electric motors', source_id: 'S1' },
  ],
})
const judgeOk = { approve: true, issues: [], weak_edges: [] }

function fakeChain(queue) {
  return {
    available: () => ['fakeA', 'fakeB'], usage: {},
    async ask(messages, opts = {}) {
      const next = queue.shift()
      if (next === undefined) throw new Error('очередь ответов пуста')
      if (next instanceof Error) throw next
      const data = typeof next === 'function' ? next(messages, opts) : next
      if (opts.accept) { const why = opts.accept(data); if (why) throw new Error('accept: ' + why) }
      return { provider: (opts.exclude || []).includes('fakeA') ? 'fakeB' : 'fakeA', label: 'fake', text: JSON.stringify(data), data }
    },
  }
}
const ctx0 = { graph, enums, gather, log: () => {} }
const run = (queue, cand = CAND, extra = {}) => processCandidate(cand, { ...ctx0, chain: fakeChain(queue), ...extra })
const clone = o => JSON.parse(JSON.stringify(o))

let passed = 0
async function check(name, fn) {
  try { await fn(); passed++; console.log('  ✓', name) } catch (e) { console.log('  ✗', name, '\n     ', e.message.split('\n').slice(0, 4).join('\n      ')); process.exitCode = 1 }
}

;(async () => {
  console.log('Барьеры graph-gap-fill-llm (без сети):')
  const baseline = G.runValidator(graph).errors
  await check('валидатор запускается на копии графа (базовая линия ERROR известна)', () => assert.ok(baseline >= 0, `ERROR=${baseline}`))

  await check('хорошее предложение → proposal, оценка A, узел и связь собраны правильно', async () => {
    const r = await run([goodProposal(), judgeOk])
    assert.equal(r.status, 'proposal', JSON.stringify(r.reason))
    assert.equal(r.grade, 'A')
    assert.equal(r.node.id, 'toyota-aurora')
    assert.equal(r.node.hp, 338)
    assert.equal(r.node.modelSlug, 'toyota-aurora')
    assert.deepEqual(Object.keys(r.node).slice(0, 4), ['id', 'label', 'fullName', 'type'])
    assert.equal(r.edges.length, 1)
    assert.equal(r.edges[0].id, 'e-toyota-highlander-4-toyota-aurora')
    assert.equal(r.edges[0].strength, 0.9)
    assert.equal(r.validator.errors, r.validator.baseline)
  })

  await check('мощность из воздуха убирается, предложение остаётся', async () => {
    const p = goodProposal(); p.node.hp = 420
    const r = await run([p, judgeOk])
    assert.equal(r.status, 'proposal'); assert.equal(r.node.hp, undefined)
    assert.ok(r.warnings.some(w => /hp 420/.test(w)), r.warnings.join('|'))
  })

  await check('мощность в кВт из источника засчитывается (250 кВт ≈ 335 л.с.)', async () => {
    const p = goodProposal(); p.node.hp = 335; p.evidence = p.evidence.filter(e => e.field !== 'hp')
    const r = await run([p, judgeOk])
    assert.equal(r.node.hp, 335)
  })

  await check('год без дословной цитаты → отказ', async () => {
    const p = goodProposal(); p.evidence[0].quote = 'It produces 338 hp from two electric motors'
    const r = await run([p])
    assert.equal(r.status, 'rejected'); assert.match(r.reason, /год 2027 не подтверждён/)
  })

  await check('выдуманная цитата (слова не из источника) → не засчитывается, год не подтверждён', async () => {
    const p = goodProposal(); p.evidence[0].quote = 'The 2027 Foobar Aurora is a brand new hydrogen crossover from Toyota'
    const r = await run([p])
    assert.equal(r.status, 'rejected'); assert.match(r.reason, /год 2027/)
  })

  await check('тип двигателя без цитаты → отказ', async () => {
    const p = goodProposal(); p.evidence = p.evidence.filter(e => e.field !== 'engineType')
    const r = await run([p])
    assert.equal(r.status, 'rejected'); assert.match(r.reason, /тип двигателя ev не подтверждён/)
  })

  await check('цитата про двигатель не того класса (ev, а в цитате про V8) → отказ', async () => {
    const p = goodProposal(); p.evidence[1] = { field: 'engineType', quote: 'Toyota says a three-row interior and a range of about 300 miles', source_id: 'S1' }
    const r = await run([p])
    assert.equal(r.status, 'rejected'); assert.match(r.reason, /тип двигателя/)
  })

  await check('дубль существующего узла (Highlander Gen5, 2028) → отказ', async () => {
    const p = goodProposal(); p.node.label = 'Highlander Gen5'; p.node.year = 2028
    p.evidence[0].quote = 'goes on sale in 2027'  // год 2028 цитатой не подтверждён — отказ будет по обоим причинам
    const r = await run([p])
    assert.equal(r.status, 'rejected'); assert.match(r.reason, /дубль/)
  })

  await check('связи: кросс-бренд и хронология и неизвестный узел отбрасываются, без цитаты → «непроверенные»', async () => {
    const p = goodProposal()
    p.edges = [
      { source: 'toyota-highlander-4', target: 'NEW', type: 'evolves_into', quote: 'The Aurora replaces the Highlander in North America', source_id: 'S1' },
      { source: 'ford-mustang-s650', target: 'NEW', type: 'evolves_into', quote: 'The Aurora replaces the Highlander in North America', source_id: 'S1' },
      { source: 'toyota-highlander-5', target: 'NEW', type: 'derived_from', quote: 'The Aurora replaces the Highlander in North America', source_id: 'S1' },
      { source: 'toyota-net-takogo-uzla', target: 'NEW', type: 'derived_from', quote: 'The Aurora replaces the Highlander in North America', source_id: 'S1' },
      { source: 'toyota-highlander-4', target: 'NEW', type: 'inspired_by', quote: 'цитата, которой нет в источниках совсем', source_id: 'S1' },
    ]
    const r = await run([p, judgeOk])
    assert.equal(r.status, 'proposal')
    assert.equal(r.edges.length, 1, JSON.stringify(r.edges))
    const why = r.droppedEdges.map(d => d.why).join(' | ')
    assert.match(why, /кросс-брендовое/); assert.match(why, /хронология/); assert.match(why, /узла нет/)
    assert.equal(r.edgesUnverified.length, 1)
  })

  await check('verdict=rumor → без узла', async () => {
    const r = await run([{ verdict: 'rumor', reason: 'Только слухи.', node: null, edges: [], evidence: [] }])
    assert.equal(r.status, 'rumor'); assert.equal(r.node, undefined)
  })

  await check('числа в note вне источников → одна попытка переписать, успех', async () => {
    const p = goodProposal(); p.node.note = 'Aurora — электрический кроссовер Toyota: разгон до сотни за 3,9 с, 338 л.с., показан 12 ноября 2026 г.'
    const fixed = { note: 'Aurora — электрический кроссовер Toyota для Северной Америки: показан 12 ноября 2026 г., 338 л.с. от двух электромоторов.' }
    const r = await run([p, fixed, judgeOk])
    assert.equal(r.status, 'proposal'); assert.equal(r.grade, 'A')
    assert.ok(!/3,9/.test(r.node.note))
  })

  await check('числа в note не исчезли после переписывания → оценка C с предупреждением', async () => {
    const p = goodProposal(); p.node.note = 'Aurora — электрический кроссовер Toyota: разгон до сотни за 3,9 с, 338 л.с.'
    const r = await run([p, { note: 'Aurora — электрический кроссовер Toyota, разгон за 3,9 с и мощность 338 л.с.' }, judgeOk])
    assert.equal(r.grade, 'C'); assert.ok(r.warnings.some(w => /вне источников/.test(w)))
  })

  await check('проверяющий не согласен → оценка C; проверяющего нет → оценка B', async () => {
    const r1 = await run([goodProposal(), { approve: false, issues: ['year looks wrong'], weak_edges: [] }])
    assert.equal(r1.grade, 'C'); assert.equal(r1.judge.approve, false)
    const r2 = await run([goodProposal(), new Error('все провайдеры недоступны')])
    assert.equal(r2.grade, 'B'); assert.ok(r2.judge.unavailable)
  })

  await check('связь, названная проверяющим слабой, переезжает в «непроверенные»', async () => {
    const r = await run([goodProposal(), { approve: true, issues: [], weak_edges: ['toyota-highlander-4>toyota-aurora'] }])
    assert.equal(r.edges.length, 0); assert.equal(r.edgesUnverified.length, 1)
  })

  await check('мало текста в источниках → insufficient без обращения к моделям', async () => {
    const thin = async () => ({ sources: [{ id: 'S1', kind: 'article', url: null, text: 'Short text about the Aurora, nothing more here to see at all, really.' }], notes: [] })
    const r = await run([], CAND, { gather: thin })
    assert.equal(r.status, 'insufficient')
  })

  await check('нового бренда нет в графе → needs_human', async () => {
    const r = await run([], { ...CAND, brand: 'Zzbrand', brandSlug: 'zzbrand' })
    assert.equal(r.status, 'needs_human')
  })

  await check('кривая форма ответа модели (verdict вне списка) не принимается', async () => {
    const r = await run([{ verdict: 'maybe' }])
    assert.equal(r.status, 'error'); assert.match(r.reason, /verdict/)
  })

  await check('extractJson: ограждения ```, текст вокруг, висячая запятая', () => {
    assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 })
    assert.deepEqual(extractJson('Вот ответ: {"a":[1,2,],"b":"x",} спасибо'), { a: [1, 2], b: 'x' })
    assert.equal(extractJson('нет json'), null)
  })

  await check('цитата: знаки/регистр можно, слова менять нельзя; короткие цитаты не принимаются', () => {
    const prep = G.prepSources([{ id: 'S1', text: 'The Aurora replaces the Highlander, in North America.' }])
    assert.equal(G.quoteSource('the aurora REPLACES the highlander in north america', prep), 'S1')
    assert.equal(G.quoteSource('The Aurora replaces the Sequoia in North America', prep), null)
    assert.equal(G.quoteSource('Aurora', prep), null)
  })

  const { compare } = require('./backtest-graph-gap-fill')
  await check('бэктест: сверка с эталоном считает год, двигатель, мощность и родителей', () => {
    const truth = { year: 2027, engineType: 'ev', hp: 338 }
    const r = { status: 'proposal', grade: 'A', provider: 'gemini', node: { id: 'x-new', year: 2027, engineType: 'ev', hp: 340 }, edges: [{ source: 'p1', target: 'x-new' }], edgesUnverified: [{ source: 'p9', target: 'x-new' }] }
    const c = compare(truth, ['p1', 'p2'], r)
    assert.equal(c.yearOk, true); assert.equal(c.engineOk, true); assert.equal(c.hpOk, true); assert.equal(c.parentHit, true); assert.deepEqual(c.parentExtra, ['p9'])
    const bad = compare({ year: 2027, engineType: 'ev', hp: 338 }, [], { ...r, node: { id: 'x-new', year: 2030, engineType: 'v8t', hp: 700 }, edges: [], edgesUnverified: [] })
    assert.equal(bad.yearOk, false); assert.equal(bad.engineOk, false); assert.equal(bad.hpOk, false); assert.equal(bad.parentHit, null)
    assert.equal(compare(truth, [], { status: 'rumor', reason: 'слух' }).verdict, 'rumor')
  })

  console.log(`\nПройдено проверок: ${passed}${process.exitCode ? ' — ЕСТЬ ПРОВАЛЫ' : ' — все'}`)
})()
